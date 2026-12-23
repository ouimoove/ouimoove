import { useState, useCallback } from 'react'
import { supabase } from '../lib/supabase.js'
import { edgeErrorMessage } from '../utils/helpers.js'
import { isApp, siteOrigin } from '../utils/nativeApp.js'

// Set VITE_PAYMENT_MODE=fedapay in .env (and Vercel env vars) for real
// payments through FedaPay ('paydunya', the old value, is treated the same).
// Default is 'simulation' (development only).
const PAYMENT_MODE = import.meta.env.VITE_PAYMENT_MODE || 'simulation'
const LIVE_PAYMENTS = PAYMENT_MODE !== 'simulation'

// Cart + checkout. Consumes events/loadEvents/loadMyOrders/loadResaleListings
// as plain arguments from other domains (one-directional — nothing calls
// back into cart), so this has no cycle to resolve.
export function useCart({ user, events, loadEvents, loadMyOrders, loadResaleListings }) {
  const [cart, setCartState] = useState(() => {
    try { return JSON.parse(localStorage.getItem('om_cart')) || [] } catch { return [] }
  })

  const setCart = useCallback((v) => {
    setCartState(v)
    try { localStorage.setItem('om_cart', JSON.stringify(v)) } catch {}
  }, [])

  const addToCart = useCallback((event, selections) => {
    const today = new Date().toISOString().slice(0, 10)
    if (event.date < today) return { error: 'Cet événement est déjà passé.' }
    const items = Object.entries(selections)
      .filter(([, qty]) => qty > 0)
      .map(([key, qty]) => {
        const [, tidx] = key.split('_')
        const t = event.tickets[+tidx]
        return {
          id:           'c' + Date.now() + Math.random(),
          eventId:      event.id,
          eventTitle:   event.title,
          ticketName:   t.name,
          ticketTypeId: t.id,
          price:        t.price,
          qty,
        }
      })
    if (!items.length) return false
    const totalQty = items.reduce((s, i) => s + i.qty, 0)
    if (totalQty > 10) return { error: 'Maximum 10 billets par commande.' }
    setCart([...cart, ...items])
    return true
  }, [cart, setCart])

  const removeFromCart = useCallback((id) => {
    setCart(cart.filter((i) => i.id !== id))
  }, [cart, setCart])

  const clearCart = useCallback(() => setCart([]), [setCart])

  // ── PURCHASE (FedaPay, free tickets, or simulation) ─────────
  // `discountAmount` only feeds the local (simulation / free-order) path and the
  // on-screen total. With FedaPay the server ignores it: it receives just
  // the promo *code* and recomputes every price and the discount itself.
  const purchase = useCallback(async (method, phone = '', discountAmount = 0, promoCode = '') => {
    if (!user || !cart.length) return null

    const today = new Date().toISOString().slice(0, 10)
    const stale = cart.some((item) => {
      const ev = events.find((e) => e.id === item.eventId)
      return ev && ev.date < today
    })
    if (stale) return { error: 'Un des événements de votre panier est déjà passé. Retirez-le pour continuer.' }

    const rawTotal = cart.reduce((s, i) => s + i.price * i.qty, 0)
    const total    = Math.max(0, rawTotal - discountAmount)

    if (LIVE_PAYMENTS && total > 0) {
      // ── FedaPay flow ── (FedaPay sends the buyer back to /paiement?id=…&status=…)
      const returnUrl = `${siteOrigin()}/paiement`

      // Only ids + quantities + promo code go up. The server prices the cart
      // from the database, applies the discount, creates the order and the
      // pending payment itself, and identifies the buyer from the session
      // token — nothing the browser says about money is trusted.
      const { data: pdData, error: pdError } = await supabase.functions.invoke('create-fedapay-payment', {
        body: {
          type: 'purchase',
          cart: cart.map((i) => ({ ticketTypeId: i.ticketTypeId, qty: i.qty })),
          promoCode: promoCode || undefined,
          returnUrl, method, phone,
        },
      })

      if (pdError || !pdData?.checkout_url) {
        console.error('FedaPay create error:', pdError || pdData)
        return { pdError: (await edgeErrorMessage(pdError, pdData)) || pdData?.error || 'Erreur de paiement' }
      }

      // Lets the return page know which transaction to check. Completion itself
      // happens server-side (verify-fedapay-payment / fedapay-webhook).
      sessionStorage.setItem('om_pending', JSON.stringify({
        type: 'purchase', orderId: pdData.order_id, token: pdData.token, userId: user.id,
      }))

      clearCart()
      return { redirect: pdData.checkout_url }
    }

    // ── Free tickets ──
    // One database call locks the ticket rows, checks there are places left,
    // creates the order and counts it. (Before: separate writes from this
    // browser's copy of the counts, which raced — and buyers may not update
    // ticket counts, so free events never filled up.)
    if (cart.every((item) => !(item.price > 0))) {
      const { data: freeOrderId, error: freeError } = await supabase.rpc('claim_free_order', {
        p_lines: cart.map((item) => ({ ticket_type_id: item.ticketTypeId, qty: item.qty })),
        p_buyer_name: user.name || null,
      })
      if (freeError) {
        console.error('claim_free_order:', freeError)
        const msg = String(freeError.message || '')
        return {
          error: msg.includes('sold_out') ? 'Plus assez de places pour ce billet.'
            : msg.includes('event_past') ? 'Cet événement est déjà passé.'
            : 'Réservation impossible pour le moment.',
        }
      }
      clearCart()
      const freshFree = await loadEvents()
      await loadMyOrders(user.id, freshFree, user.name)
      if (user.email) {
        supabase.functions.invoke('send-ticket-email', { body: { to: user.email, userName: user.name, orderId: freeOrderId, items: cart.map(i => ({ eventTitle: i.eventTitle, ticketName: i.ticketName, price: 0, qty: i.qty })), total: 0, method: 'free' } }).catch(console.error)
      }
      return { ok: true, orderId: freeOrderId }
    }

    // ── Simulation flow (development only: paid orders from the browser are
    // refused by the database in production) ──
    const orderId = crypto.randomUUID()
    const { error: orderError } = await supabase.from('orders').insert({
      id:             orderId,
      user_id:        user.id,
      buyer_name:     user.name,
      buyer_email:    user.email,
      total_cfa:      total,
      payment_method: method,
      payment_status: 'paid',
    })
    if (orderError) { console.error('purchase order:', orderError); return null }

    const orderItems = cart.map((item) => ({
      order_id:       orderId,
      event_id:       item.eventId,
      ticket_type_id: item.ticketTypeId,
      quantity:       item.qty,
      unit_price_cfa: item.price,
    }))

    const { error: itemsError } = await supabase.from('order_items').insert(orderItems)
    if (itemsError) { console.error('purchase items:', itemsError); return null }

    for (const item of cart) {
      const ev = events.find((e) => e.id === item.eventId)
      const tk = ev?.tickets.find((t) => t.id === item.ticketTypeId)
      if (!tk) continue
      await supabase
        .from('ticket_types')
        .update({ quantity_sold: Math.min((tk.sold || 0) + item.qty, tk.total) })
        .eq('id', item.ticketTypeId)
    }

    clearCart()
    const freshEvents = await loadEvents()
    await loadMyOrders(user.id, freshEvents, user.name)

    // Email + push — fire-and-forget
    const cartSnap = [...cart]
    if (user.email) {
      supabase.functions.invoke('send-ticket-email', { body: { to: user.email, userName: user.name, orderId, items: cartSnap.map(i => ({ eventTitle: i.eventTitle, ticketName: i.ticketName, price: i.price, qty: i.qty })), total, method } }).catch(console.error)
    }
    supabase.from('push_subscriptions').select('endpoint,p256dh,auth_key').eq('user_id', user.id).then(({ data: subs }) => {
      for (const s of subs ?? []) {
        supabase.functions.invoke('send-push', { body: { subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } }, title: 'Paiement confirmé', body: `Vos ${cartSnap.reduce((n,i)=>n+i.qty,0)} billet(s) sont prêts.`, url: window.location.origin } }).catch(console.error)
      }
    })

    return { ok: true, orderId }
  }, [user, cart, events, clearCart, loadEvents, loadMyOrders])

  // ── VERIFY THE RETURN FROM FEDAPAY ─────────────────────────
  // Order completion (order_items, ticket counts, payment_status, resale
  // transfer, email/push) happens server-side — in verify-fedapay-payment,
  // the same code the fedapay-webhook runs. This call just asks "is it done
  // yet?" and refreshes the UI; it's safe even if the webhook already
  // completed the order. `transactionId` comes from FedaPay's ?id= on the
  // return URL; the one saved at checkout wins if both exist.
  const verifyPaymentReturn = useCallback(async (transactionId) => {
    let pending = {}
    try { pending = JSON.parse(sessionStorage.getItem('om_pending') || '{}') } catch { /* ignore */ }
    sessionStorage.removeItem('om_pending')
    const id = pending.token || transactionId
    if (!id) return { cancelled: true }

    const { data: verifyData, error: verifyError } = await supabase.functions.invoke('verify-fedapay-payment', {
      body: { id },
    })

    // Mobile money can still be waiting for the approval on the buyer's phone:
    // the webhook will finish the order, so don't call it a failure. Same when
    // no clear answer came back (no network): the buyer may well have paid.
    const status = verifyError ? null : verifyData?.status
    if (status !== 'completed' && status !== 'failed') {
      // The app asks again each time the buyer comes back to it.
      if (isApp() && pending.token) sessionStorage.setItem('om_pending', JSON.stringify(pending))
      return { pending: true, orderId: pending.orderId }
    }
    if (status === 'failed') {
      return { cancelled: true }
    }

    const freshEvents = await loadEvents()
    const uid = pending.userId || user?.id
    if (uid) await loadMyOrders(uid, freshEvents, user?.name || '')
    await loadResaleListings()

    return { ok: true, orderId: pending.orderId }
  }, [user, loadEvents, loadMyOrders, loadResaleListings])

  const cartCount = cart.reduce((s, i) => s + i.qty, 0)
  const cartTotal  = cart.reduce((s, i) => s + i.price * i.qty, 0)

  return {
    cart, cartCount, cartTotal,
    addToCart, removeFromCart, clearCart,
    purchase, verifyPaymentReturn,
  }
}
