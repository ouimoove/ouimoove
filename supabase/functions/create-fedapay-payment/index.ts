// Starts a FedaPay payment: prices the cart (or resale listing) from the
// database, creates a FedaPay transaction for exactly that amount, records
// the pending order, and returns FedaPay's checkout link.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { isRateLimited, rateLimitedResponse } from './_shared/rateLimit.ts'
import { priceCart, priceListing } from './_shared/pricing.ts'
import { adminClient, fedapay, fedapayError, splitName, togoLocalNumber, unwrap } from './_shared/fedapay.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const SITE_URL = Deno.env.get('SITE_URL') ?? 'https://ouimoove.app'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

// Only ever send the buyer back to our own site. FedaPay appends
// ?id=<transaction>&status=<…> to this URL.
function safeReturnUrl(candidate: unknown) {
  try {
    const u = new URL(String(candidate))
    if (u.origin === new URL(SITE_URL).origin || u.hostname === 'localhost') return `${u.origin}/paiement`
  } catch { /* fall through */ }
  return `${SITE_URL}/paiement`
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  // 10 payment starts per IP per 5 minutes.
  if (await isRateLimited(req, 'create-fedapay-payment', 10, 300)) return rateLimitedResponse(CORS)

  try {
    const admin = adminClient()

    // Who pays comes from the verified session, never from the body.
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: authData } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } }
    const user = authData?.user
    if (!user) return json({ error: 'Connexion requise.' }, 401)

    // The browser sends only WHAT it wants. Prices and the total come from the DB.
    const { type, cart, listingId, promoCode, returnUrl, method, phone } = await req.json()

    let total = 0
    let description = ''
    let orderType: 'purchase' | 'resale' = 'purchase'
    let payload: Record<string, unknown> = {}
    let listingToReserve: string | null = null

    if (type === 'resale') {
      orderType = 'resale'
      // Listings held by checkouts abandoned more than 40 minutes ago go back on sale.
      await admin.rpc('release_expired_reservations')
      const priced = await priceListing(admin, listingId, user.id, 'active')
      if (!priced.ok) return json({ error: priced.error }, 400)
      total = priced.total
      description = `OuiMoove — ${priced.listing.eventTitle} — ${priced.listing.ticketName} (revente)`
      payload = { listingId: priced.listing.id }
      listingToReserve = priced.listing.id
    } else {
      const priced = await priceCart(admin, cart, promoCode)
      if (!priced.ok) return json({ error: priced.error }, 400)
      total = priced.total
      const count = priced.lines.reduce((n, l) => n + l.qty, 0)
      const titles = [...new Set(priced.lines.map((l) => l.eventTitle))].join(', ')
      description = `OuiMoove — ${count} billet(s) — ${titles}`
      payload = {
        cart: priced.lines.map((l) => ({ ticketTypeId: l.ticketTypeId, qty: l.qty })),
        promoCode: priced.promoCode,
      }
    }

    // Free after discount: nothing to charge (the free-order path handles it).
    if (total <= 0) return json({ error: 'Aucun paiement requis.' }, 400)

    // Reserve a resale listing atomically: only one buyer can flip it from 'active'.
    if (listingToReserve) {
      const { data: reserved } = await admin
        .from('ticket_listings')
        .update({ status: 'reserved', buyer_id: user.id, reserved_at: new Date().toISOString() })
        .eq('id', listingToReserve)
        .eq('status', 'active')
        .select('id')
      if (!reserved || reserved.length === 0) return json({ error: 'Cette annonce n’est plus disponible.' }, 409)
    }
    // Only ever undo OUR reservation.
    const releaseListing = async () => {
      if (listingToReserve) {
        await admin.from('ticket_listings')
          .update({ status: 'active', buyer_id: null, reserved_at: null })
          .eq('id', listingToReserve).eq('status', 'reserved').eq('buyer_id', user.id)
      }
    }

    const orderId = crypto.randomUUID()
    const email = user.email ?? ''
    const fullName = user.user_metadata?.full_name || user.email
    const local = method === 'card' ? null : togoLocalNumber(phone)

    // 1. The FedaPay transaction, for exactly the database-priced total.
    const created = await fedapay('POST', '/transactions', {
      description: description.slice(0, 250),
      amount: total,
      currency: { iso: 'XOF' },
      callback_url: safeReturnUrl(returnUrl),
      custom_metadata: { order_id: orderId, user_id: user.id, type: orderType },
      customer: {
        ...splitName(fullName, email),
        email,
        ...(local ? { phone_number: { number: local, country: 'tg' } } : {}),
      },
    })
    const tx = unwrap(created.json, 'transaction')
    if (!created.ok || !tx?.id) {
      await releaseListing()
      console.error('create-fedapay-payment: transaction create failed', created.status, created.json)
      return json({ error: fedapayError(created.json, 'Impossible de créer le paiement.') }, 502)
    }

    // 2. Its checkout link.
    const tokenRes = await fedapay('POST', `/transactions/${tx.id}/token`)
    const checkoutUrl = tokenRes.json?.url ?? unwrap(tokenRes.json, 'token')?.url
    if (!tokenRes.ok || !checkoutUrl) {
      await releaseListing()
      console.error('create-fedapay-payment: token failed', tokenRes.status, tokenRes.json)
      return json({ error: fedapayError(tokenRes.json, 'Impossible d’ouvrir la page de paiement.') }, 502)
    }

    // 3. The pending order, from the server-computed values.
    const ref = String(tx.id)
    const { error: orderError } = await admin.from('orders').insert({
      id:             orderId,
      user_id:        user.id,
      buyer_name:     fullName,
      buyer_email:    email,
      total_cfa:      total,
      payment_method: String(method ?? 'card'),
      payment_status: 'pending',
      fedapay_ref:    ref,
    })
    const { error: pendingError } = orderError ? { error: orderError } : await admin.from('pending_payments').insert({
      token:    ref,
      order_id: orderId,
      type:     orderType,
      user_id:  user.id,
      // `phone` is kept so an approved refund can be paid back to the same number.
      payload:  { ...payload, total, phone: local },
    })
    if (orderError || pendingError) {
      console.error('create-fedapay-payment: could not record order', orderError ?? pendingError)
      await admin.from('orders').delete().eq('id', orderId)
      await releaseListing()
      return json({ error: 'Impossible de créer la commande.' }, 500)
    }

    return json({ checkout_url: checkoutUrl, token: ref, order_id: orderId, total })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
})
