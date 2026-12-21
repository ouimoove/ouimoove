// FedaPay: API calls, webhook signature check, and order completion.
// Docs: https://docs.fedapay.com (collectes, webhooks, dépôts).
//
// Secrets (Supabase → Edge Functions → Secrets):
//   FEDAPAY_SECRET_KEY      sk_live_… (or sk_sandbox_… while testing)
//   FEDAPAY_ENV             'live' or 'sandbox'
//   FEDAPAY_WEBHOOK_SECRET  wh_live_… from the webhook's page in the FedaPay dashboard
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { priceCart, priceListing } from './pricing.ts'

const SITE_URL = Deno.env.get('SITE_URL') ?? 'https://ouimoove.app'

export const FEDAPAY_BASE = Deno.env.get('FEDAPAY_ENV') === 'live'
  ? 'https://api.fedapay.com/v1'
  : 'https://sandbox-api.fedapay.com/v1'

export function adminClient() {
  return createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { persistSession: false } },
  )
}

// deno-lint-ignore no-explicit-any
type Json = any

// FedaPay wraps single objects by class: { "v1/transaction": { … } }.
export function unwrap(json: Json, klass: string): Json {
  return json?.[`v1/${klass}`] ?? json?.[klass] ?? json
}

export async function fedapay(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) {
  const res = await fetch(`${FEDAPAY_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${Deno.env.get('FEDAPAY_SECRET_KEY') ?? ''}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, json }
}

// Readable error from a FedaPay error response.
export function fedapayError(json: Json, fallback = 'Erreur FedaPay'): string {
  const errs = json?.errors && typeof json.errors === 'object'
    ? Object.values(json.errors).flat().filter(Boolean).join(' ')
    : ''
  return String(json?.message || errs || fallback).slice(0, 300)
}

export async function getTransaction(id: string): Promise<Json | null> {
  if (!/^\d+$/.test(id)) return null
  const r = await fedapay('GET', `/transactions/${id}`)
  return r.ok ? unwrap(r.json, 'transaction') : null
}

// 8-digit Togolese number, or null. Accepts +228 / 00228 / spaces.
export function togoLocalNumber(raw: unknown): string | null {
  let d = String(raw ?? '').replace(/\D/g, '')
  if (d.startsWith('00228')) d = d.slice(5)
  else if (d.startsWith('228') && d.length === 11) d = d.slice(3)
  return /^\d{8}$/.test(d) ? d : null
}

// "Kossi Mensah Akpé" -> { firstname: 'Kossi', lastname: 'Mensah Akpé' }
export function splitName(full: unknown, email: string) {
  const parts = String(full ?? '').trim().split(/\s+/).filter(Boolean)
  const fallback = email.split('@')[0] || 'Client'
  return {
    firstname: (parts[0] ?? fallback).slice(0, 60),
    lastname: (parts.slice(1).join(' ') || parts[0] || fallback).slice(0, 60),
  }
}

// ── Webhook signature ───────────────────────────────────────────────
// Header X-FEDAPAY-SIGNATURE: "t=<unix seconds>,s=<hex HMAC-SHA256>",
// signed over "<t>.<raw body>" with the webhook's secret (same scheme as
// FedaPay's own SDKs, 5-minute tolerance against replays).
export async function verifyWebhookSignature(payload: string, header: string | null, secret: string, toleranceSec = 300) {
  if (!header || !secret) return false
  let t = NaN
  const sigs: string[] = []
  for (const part of header.split(',')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    const k = part.slice(0, i).trim()
    const v = part.slice(i + 1).trim()
    if (k === 't') t = Number(v)
    else if (k === 's') sigs.push(v)
  }
  if (!Number.isFinite(t) || sigs.length === 0) return false
  if (Math.abs(Date.now() / 1000 - t) > toleranceSec) return false

  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${payload}`)))
  const expected = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('')
  return sigs.some((s) => timingSafeEqual(s, expected))
}

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}

// ── Completing an order ─────────────────────────────────────────────
type CompleteResult = { status: 'completed' | 'failed' | 'pending'; handled: boolean; alreadyCompleted?: boolean }

const PAID = new Set(['approved', 'transferred'])
// Statuses that mean this transaction will never be paid. Anything else
// (notably 'pending': a Mixx/Flooz approval still waiting on the buyer's
// phone) leaves the order alone.
const FINAL_FAILURES = new Set(['declined', 'canceled', 'cancelled', 'expired', 'refunded'])

// Hands a reserved resale listing back to the market — only if it is still
// reserved for THIS buyer (never someone else's newer reservation).
async function releaseListing(admin: ReturnType<typeof adminClient>, listingId: unknown, buyerId: string) {
  if (!listingId) return
  await admin.from('ticket_listings')
    .update({ status: 'active', buyer_id: null, reserved_at: null })
    .eq('id', listingId).eq('status', 'reserved').eq('buyer_id', buyerId)
}

async function currentOutcome(admin: ReturnType<typeof adminClient>, ref: string): Promise<CompleteResult> {
  const { data: now } = await admin.from('pending_payments').select('status').eq('token', ref).maybeSingle()
  if (now?.status === 'completed') return { status: 'completed', handled: false, alreadyCompleted: true }
  return { status: now?.status === 'pending' ? 'pending' : 'failed', handled: false }
}

// Looks the transaction up on FedaPay itself (never trusts the browser or the
// webhook body), then completes the order exactly once. Safe to call from
// the webhook and the buyer's return page at the same time: every write is a
// conditional UPDATE or runs inside one database transaction that claims the
// order first (complete_cart_order / complete_resale_order).
export async function confirmAndComplete(transactionId: string): Promise<CompleteResult> {
  const admin = adminClient()
  const ref = String(transactionId)
  const tx = await getTransaction(ref)

  const { data: pending } = await admin
    .from('pending_payments')
    .select('*')
    .eq('token', ref)
    .maybeSingle()

  if (!pending) {
    return { status: tx && PAID.has(tx.status) ? 'completed' : 'failed', handled: false }
  }
  if (pending.status === 'completed') {
    return { status: 'completed', handled: false, alreadyCompleted: true }
  }

  const status = String(tx?.status ?? '')
  if (!PAID.has(status)) {
    if (!FINAL_FAILURES.has(status)) return { status: 'pending', handled: false }
    const { data: claimed } = await admin
      .from('pending_payments')
      .update({ status: 'failed' })
      .eq('token', ref)
      .eq('status', 'pending')
      .select('token')
    if (claimed && claimed.length > 0) {
      await admin.from('orders').update({ payment_status: 'failed' }).eq('id', pending.order_id).eq('payment_status', 'pending')
      if (pending.type === 'resale') await releaseListing(admin, pending.payload?.listingId, pending.user_id)
      return { status: 'failed', handled: true }
    }
    return await currentOutcome(admin, ref)
  }

  // Paid — but how much? Recompute what this order should cost from the
  // database and issue nothing unless FedaPay's amount matches exactly.
  const rawPayload = pending.payload as Record<string, Json>
  const priced = pending.type === 'resale'
    ? await priceListing(admin, rawPayload.listingId, pending.user_id, 'reserved')
    : await priceCart(admin, rawPayload.cart, rawPayload.promoCode, { forCompletion: true })
  const paid = Number(tx?.amount)
  const expectedTotal = priced.ok ? priced.total : NaN

  if (!priced.ok || !Number.isFinite(paid) || paid !== expectedTotal) {
    const { data: claimed } = await admin
      .from('pending_payments')
      .update({ status: 'failed' })
      .eq('token', ref)
      .eq('status', 'pending')
      .select('token')
    if (claimed && claimed.length > 0) {
      // The order row is KEPT ('pending', no tickets) so a real payment that
      // didn't match can be found and refunded by hand.
      console.error('PAYMENT AMOUNT MISMATCH — no tickets issued', {
        transaction: ref, order_id: pending.order_id, type: pending.type, paid, expected: expectedTotal,
        pricingError: priced.ok ? null : priced.error,
      })
      if (pending.type === 'resale') await releaseListing(admin, rawPayload.listingId, pending.user_id)
      return { status: 'failed', handled: true }
    }
    // Lost the claim: the other caller already completed it.
    return await currentOutcome(admin, ref)
  }

  const payload = { ...rawPayload, total: expectedTotal } as Record<string, Json>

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
      await admin.from('pending_payments').update({ status: 'failed' }).eq('token', ref).eq('status', 'pending')
      console.error('PAID RESALE WITHOUT RESERVATION — refund needed', { transaction: ref, order_id: pending.order_id, listing: priced.listing.id })
      return { status: 'failed', handled: true }
    }
  } else if (priced.ok && 'lines' in priced) {
    payload.cart = priced.lines
    const lines = priced.lines.map((l) => ({
      event_id: l.eventId, ticket_type_id: l.ticketTypeId, qty: l.qty, price: l.price,
    }))
    const { data, error } = await admin.rpc('complete_cart_order', { p_order: pending.order_id, p_lines: lines })
    if (error) throw error   // the webhook answers 500 and FedaPay retries; nothing was half-written
    done = data
    if (done?.oversold?.length) {
      console.error('OVERSOLD — paid after the last ticket went; organizer must refund or add places', {
        transaction: ref, order_id: pending.order_id, ticket_types: done.oversold,
      })
    }
  }

  if (!done?.completed) {
    const { data: order } = await admin.from('orders').select('payment_status').eq('id', pending.order_id).maybeSingle()
    if (order?.payment_status === 'paid') {
      await admin.from('pending_payments').update({ status: 'completed', completed_at: new Date().toISOString() }).eq('token', ref).neq('status', 'completed')
      return { status: 'completed', handled: false, alreadyCompleted: true }
    }
    console.error('PAID BUT ORDER NOT PENDING — refund needed', { transaction: ref, order_id: pending.order_id, order_status: order?.payment_status ?? 'missing' })
    return { status: 'failed', handled: true }
  }

  // Notifications — fire-and-forget, only from the call that completed the order.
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
          total: payload.total, method: 'fedapay',
        },
      }).catch(() => {})
    }
  }
  admin.from('push_subscriptions').select('endpoint,p256dh,auth_key').eq('user_id', pending.user_id).then(({ data: subs }) => {
    for (const s of subs ?? []) {
      admin.functions.invoke('send-push', {
        body: {
          subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth_key } },
          title: 'Paiement confirmé', body: 'Vos billets sont prêts.', url: SITE_URL,
        },
      }).catch(() => {})
    }
  })

  return { status: 'completed', handled: true }
}
