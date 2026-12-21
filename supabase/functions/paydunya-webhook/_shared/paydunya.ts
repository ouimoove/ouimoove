import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { priceCart, priceListing } from './pricing.ts'

const SITE_URL = Deno.env.get('SITE_URL') ?? 'https://ouimoove.app'

const PAYDUNYA_BASE = Deno.env.get('PAYDUNYA_MODE') === 'live'
  ? 'https://app.paydunya.com/api/v1'
  : 'https://app.paydunya.com/sandbox-api/v1'

const PD_HEADERS = {
  'PAYDUNYA-MASTER-KEY':  Deno.env.get('PAYDUNYA_MASTER_KEY')  ?? '',
  'PAYDUNYA-PRIVATE-KEY': Deno.env.get('PAYDUNYA_PRIVATE_KEY') ?? '',
  'PAYDUNYA-TOKEN':       Deno.env.get('PAYDUNYA_TOKEN')        ?? '',
}

export function adminClient() {
  return createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } },
  )
}

export async function confirmWithPaydunya(token: string) {
  const res = await fetch(`${PAYDUNYA_BASE}/checkout-invoice/confirm/${token}`, { headers: PD_HEADERS })
  return res.json().catch(() => null)
}

export async function sha512Hex(input: string) {
  const bytes = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest('SHA-512', bytes)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

type CompleteResult = { status: 'completed' | 'failed' | 'pending'; handled: boolean; alreadyCompleted?: boolean }

// PayDunya statuses that mean the buyer will never pay this invoice.
// Anything else (notably 'pending': a Tmoney/Flooz approval still waiting on
// the buyer's phone) must leave the order alone — failing it here used to
// delete the order, and the webhook's later 'completed' then issued nothing.
const FINAL_FAILURES = new Set(['cancelled', 'canceled', 'failed', 'expired'])

// Hands a reserved resale listing back to the market — only if it is still
// reserved for THIS buyer. Unguarded, a late failure for buyer A could wipe
// buyer B's newer reservation and let a third buyer reserve it too.
async function releaseListing(admin: ReturnType<typeof adminClient>, listingId: unknown, buyerId: string) {
  if (!listingId) return
  await admin.from('ticket_listings')
    .update({ status: 'active', buyer_id: null, reserved_at: null })
    .eq('id', listingId).eq('status', 'reserved').eq('buyer_id', buyerId)
}

async function currentOutcome(admin: ReturnType<typeof adminClient>, token: string): Promise<CompleteResult> {
  const { data: now } = await admin.from('pending_payments').select('status').eq('token', token).maybeSingle()
  if (now?.status === 'completed') return { status: 'completed', handled: false, alreadyCompleted: true }
  return { status: now?.status === 'pending' ? 'pending' : 'failed', handled: false }
}

// Confirms a PayDunya token with PayDunya's own servers, then completes the
// underlying order exactly once. Safe to call from both the browser
// return-flow and the PayDunya webhook, at the same time: every write below
// is a conditional UPDATE or runs inside one database transaction
// (complete_cart_order / complete_resale_order) that claims the order first.
export async function confirmAndComplete(token: string): Promise<CompleteResult> {
  const admin  = adminClient()
  const pdData = await confirmWithPaydunya(token)

  const { data: pending } = await admin
    .from('pending_payments')
    .select('*')
    .eq('token', token)
    .maybeSingle()

  if (!pending) {
    return { status: pdData?.status === 'completed' ? 'completed' : 'failed', handled: false }
  }

  if (pending.status === 'completed') {
    return { status: 'completed', handled: false, alreadyCompleted: true }
  }

  if (pdData?.status !== 'completed') {
    if (!FINAL_FAILURES.has(String(pdData?.status ?? ''))) {
      return { status: 'pending', handled: false }
    }
    const { data: claimed } = await admin
      .from('pending_payments')
      .update({ status: 'failed' })
      .eq('token', token)
      .eq('status', 'pending')
      .select('token')
    if (claimed && claimed.length > 0) {
      await admin.from('orders').update({ payment_status: 'failed' }).eq('id', pending.order_id).eq('payment_status', 'pending')
      if (pending.type === 'resale') await releaseListing(admin, pending.payload?.listingId, pending.user_id)
    }
    return { status: 'failed', handled: true }
  }

  // PayDunya says it was paid — but paid *how much*? Recompute what this
  // order should have cost from the database (never from the browser-visible
  // cart/prices) and refuse to issue tickets unless PayDunya confirms exactly
  // that amount. Fails closed: an unreadable amount is treated as a mismatch.
  const rawPayload = pending.payload as Record<string, any>
  const priced = pending.type === 'resale'
    ? await priceListing(admin, rawPayload.listingId, pending.user_id, 'reserved')
    : await priceCart(admin, rawPayload.cart, rawPayload.promoCode, { forCompletion: true })
  const paid = Number(pdData?.invoice?.total_amount ?? pdData?.total_amount)
  const expectedTotal = priced.ok ? priced.total : NaN

  if (!priced.ok || !Number.isFinite(paid) || paid !== expectedTotal) {
    const { data: claimed } = await admin
      .from('pending_payments')
      .update({ status: 'failed' })
      .eq('token', token)
      .eq('status', 'pending')
      .select('token')
    if (claimed && claimed.length > 0) {
      // The order row is deliberately KEPT (still 'pending', no tickets) so
      // that a real payment that didn't match can be found and refunded by hand.
      console.error('PAYMENT AMOUNT MISMATCH — no tickets issued', {
        token, order_id: pending.order_id, type: pending.type, paid, expected: expectedTotal,
        pricingError: priced.ok ? null : priced.error,
      })
      if (pending.type === 'resale') await releaseListing(admin, rawPayload.listingId, pending.user_id)
      return { status: 'failed', handled: true }
    }
    // Lost the claim: the other caller (webhook or browser) got here first —
    // typically it already completed the order, which is why the listing no
    // longer reads as 'reserved'. Report what actually happened.
    return await currentOutcome(admin, token)
  }

  // From here on, everything issued comes from the database-priced result —
  // event/ticket ids, quantities and prices are never taken from the payload.
  const payload = { ...rawPayload, total: expectedTotal } as Record<string, any>

  // One transaction: claim the order (pending -> paid), add the tickets and
  // count them, under row locks. Only the first caller gets completed=true.
  let done: { completed?: boolean; oversold?: string[]; error?: string } | null = null
  if (pending.type === 'resale' && priced.ok && 'listing' in priced) {
    const { data, error } = await admin.rpc('complete_resale_order', {
      p_order: pending.order_id, p_user: pending.user_id, p_listing: priced.listing.id,
    })
    if (error) throw error
    done = data
    if (done?.error === 'listing_not_reserved') {
      // Paid, but the listing is no longer this buyer's (reservation expired
      // and someone else took it). Keep the order for a manual refund.
      await admin.from('pending_payments').update({ status: 'failed' }).eq('token', token).eq('status', 'pending')
      console.error('PAID RESALE WITHOUT RESERVATION — refund needed', { token, order_id: pending.order_id, listing: priced.listing.id })
      return { status: 'failed', handled: true }
    }
  } else if (priced.ok && 'lines' in priced) {
    payload.cart = priced.lines
    const lines = priced.lines.map((l) => ({
      event_id: l.eventId, ticket_type_id: l.ticketTypeId, qty: l.qty, price: l.price,
    }))
    const { data, error } = await admin.rpc('complete_cart_order', { p_order: pending.order_id, p_lines: lines })
    if (error) throw error   // webhook answers 500, PayDunya retries; nothing was half-written
    done = data
    if (done?.oversold?.length) {
      console.error('OVERSOLD — paid after the last ticket went; organizer must refund or add places', {
        token, order_id: pending.order_id, ticket_types: done.oversold,
      })
    }
  }

  if (!done?.completed) {
    const { data: order } = await admin.from('orders').select('payment_status').eq('id', pending.order_id).maybeSingle()
    if (order?.payment_status === 'paid') {
      await admin.from('pending_payments').update({ status: 'completed', completed_at: new Date().toISOString() }).eq('token', token).neq('status', 'completed')
      return { status: 'completed', handled: false, alreadyCompleted: true }
    }
    console.error('PAID BUT ORDER NOT PENDING — refund needed', { token, order_id: pending.order_id, order_status: order?.payment_status ?? 'missing' })
    return { status: 'failed', handled: true }
  }

  // Notifications — fire-and-forget, only on the call that actually completed the order.
  if (pending.type !== 'resale') {
    const { data: userRes } = await admin.auth.admin.getUserById(pending.user_id)
    const email = userRes?.user?.email
    const name  = userRes?.user?.user_metadata?.full_name || email
    if (email) {
      const cart = (payload.cart ?? []) as Array<{ eventTitle: string; ticketName: string; price: number; qty: number }>
      admin.functions.invoke('send-ticket-email', {
        body: {
          to: email, userName: name, orderId: pending.order_id,
          items: cart.map((i) => ({ eventTitle: i.eventTitle, ticketName: i.ticketName, price: i.price, qty: i.qty })),
          total: payload.total, method: 'paydunya',
        },
      }).catch(() => {})
    }
  }
  admin.from('push_subscriptions').select('endpoint,p256dh,auth_key').eq('user_id', pending.user_id).then(({ data: subs }) => {
    for (const s of subs ?? []) {
      admin.functions.invoke('send-push', {
        body: {
          subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } },
          title: '🎉 Paiement confirmé !', body: 'Vos billets sont prêts.', url: SITE_URL,
        },
      }).catch(() => {})
    }
  })

  return { status: 'completed', handled: true }
}
