// Refunds. A refund is a FedaPay payout ("dépôt") of the order total to the
// buyer's mobile-money number, paid from the FedaPay balance — or, when no
// payout is possible or wanted, a bookkeeping-only "manual" refund the admin
// pays by hand. In Togo FedaPay pays out to Mixx by Yas (T-Money) only, so
// Flooz and card orders are refunded manually.
//
// Flow: an organizer REQUESTS a refund for an order on their event; an admin
// APPROVES or REJECTS it. Approval marks the order refunded, returns the
// tickets to stock and (optionally) sends the payout. Every write happens here
// with the service role; the browser only asks.
//
// Body: { action: 'request',  orderId, reason? }
//       { action: 'reject',   requestId }
//       { action: 'approve',  requestId, mode: 'payout' | 'manual', phone? }
//       { action: 'finalize', requestId }   // re-check a payout left 'processing'

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const IS_LIVE = Deno.env.get('FEDAPAY_ENV') === 'live'
const FEDAPAY_BASE = IS_LIVE ? 'https://api.fedapay.com/v1' : 'https://sandbox-api.fedapay.com/v1'

// Our payment_method values -> FedaPay payout modes (Togo: Mixx by Yas only).
const WITHDRAW_MODE: Record<string, string> = { tmoney: 'togocel' }

async function fedapay(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown) {
  const res = await fetch(`${FEDAPAY_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${Deno.env.get('FEDAPAY_SECRET_KEY') ?? ''}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { ok: res.ok, json: await res.json().catch(() => null) }
}
// deno-lint-ignore no-explicit-any
const unwrapPayout = (j: any) => j?.['v1/payout'] ?? j?.payout ?? (Array.isArray(j) ? j[0] : j)
// deno-lint-ignore no-explicit-any
const fedapayMessage = (j: any) => String(j?.message || (j?.errors && Object.values(j.errors).flat().join(' ')) || 'erreur inconnue').slice(0, 200)

// deno-lint-ignore no-explicit-any
type Admin = any

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

function normalizeTogoPhone(raw: unknown): string | null {
  let d = String(raw ?? '').replace(/\D/g, '')
  if (d.startsWith('00228')) d = d.slice(5)
  else if (d.startsWith('228') && d.length === 11) d = d.slice(3)
  return /^\d{8}$/.test(d) ? d : null
}

const checkedIn = (c: unknown) => Array.isArray(c) ? c.some((n) => Number(n) > 0) : Number(c) > 0

// Loads an order and decides whether it can be refunded at all.
async function loadRefundableOrder(admin: Admin, orderId: string) {
  const { data: order } = await admin
    .from('orders')
    .select('id, user_id, buyer_name, buyer_email, total_cfa, payment_method, payment_status, order_items(id, event_id, ticket_type_id, quantity, checked_in, checked_in_count, is_resale, resold)')
    .eq('id', orderId)
    .maybeSingle()
  if (!order) return { error: 'Commande introuvable.' }
  if (order.payment_status !== 'paid') return { error: 'Cette commande n’est pas payée (ou déjà remboursée).' }
  if (!(Number(order.total_cfa) > 0)) return { error: 'Commande gratuite : rien à rembourser.' }

  const items = order.order_items ?? []
  if (items.some((i: any) => i.is_resale || i.resold)) {
    return { error: 'Les commandes de revente ne peuvent pas être remboursées ici.' }
  }
  if (items.some((i: any) => i.checked_in || checkedIn(i.checked_in_count))) {
    return { error: 'Des billets de cette commande ont déjà été validés à l’entrée.' }
  }

  const eventIds = [...new Set(items.map((i: any) => i.event_id))]
  const { data: events } = await admin.from('events').select('id, title, organizer_id').in('id', eventIds)
  return { order, items, events: events ?? [] }
}

// Marks the order refunded and puts the tickets back on sale — one database
// transaction (finish_refund): 'refunding' -> 'refunded' plus the stock
// decrement, so two finalizes can't both return the tickets.
async function completeRefund(admin: Admin, requestId: string, status: 'paid_out' | 'manual', decidedBy: string, extra: Record<string, unknown> = {}) {
  const { data: req } = await admin.from('refund_requests').select('order_id').eq('id', requestId).single()
  const { error } = await admin.rpc('finish_refund', { p_order: req.order_id })
  if (error) throw error

  await admin.from('refund_requests').update({
    status, decided_by: decidedBy, decided_at: new Date().toISOString(), payout_error: null, ...extra,
  }).eq('id', requestId).eq('status', 'processing')
}

// Payout didn't go out: the order becomes a normal paid order again (check-in
// works again) and the request goes back to the admin. Guarded, so a request
// that was meanwhile completed by another call is never reopened.
async function revertToPending(admin: Admin, requestId: string, message: string, extra: Record<string, unknown> = {}) {
  const { data: req } = await admin.from('refund_requests').select('order_id').eq('id', requestId).single()
  if (req?.order_id) await admin.rpc('cancel_refund', { p_order: req.order_id })
  await admin.from('refund_requests').update({ status: 'pending', payout_error: message, ...extra }).eq('id', requestId).eq('status', 'processing')
}

const REFUND_BLOCKED: Record<string, string> = {
  not_found:  'Commande introuvable.',
  not_paid:   'Cette commande n’est pas payée (ou déjà remboursée).',
  checked_in: 'Des billets de cette commande ont déjà été validés à l’entrée.',
  resale:     'Les commandes de revente ne peuvent pas être remboursées ici.',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  // Old payout callbacks (PayDunya era): acknowledged and ignored. Payout
  // status is only ever read from the provider via 'finalize'.
  if (new URL(req.url).searchParams.get('cb') === '1') return new Response('ok', { headers: CORS })

  try {
    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { persistSession: false } },
    )

    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: authData } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } }
    const user = authData?.user
    if (!user) return json({ error: 'Connexion requise.' }, 401)

    const { data: profile } = await admin.from('profiles').select('role').eq('id', user.id).maybeSingle()
    const isAdmin = profile?.role === 'admin' || profile?.role === 'super_admin'

    const body = await req.json()
    const action = body?.action

    // ── request ────────────────────────────────────────────────────
    if (action === 'request') {
      const loaded = await loadRefundableOrder(admin, String(body.orderId ?? ''))
      if ('error' in loaded) return json({ error: loaded.error }, 400)
      const { order, events } = loaded

      // An organizer may only request refunds for orders made up entirely of
      // their own events; anything else needs an admin.
      const ownsAll = events.length > 0 && events.every((e: any) => e.organizer_id === user.id)
      if (!isAdmin && !ownsAll) return json({ error: 'Vous ne pouvez pas rembourser cette commande.' }, 403)

      const { data: pending } = await admin.from('pending_payments').select('payload').eq('order_id', order.id).maybeSingle()
      const payerPhone = pending?.payload?.phone ? String(pending.payload.phone) : null

      const { error } = await admin.from('refund_requests').insert({
        order_id: order.id,
        requested_by: user.id,
        reason: String(body.reason ?? '').slice(0, 500) || null,
        buyer_name: order.buyer_name,
        event_title: events.map((e: any) => e.title).join(', ').slice(0, 200),
        order_total: Number(order.total_cfa),
        payment_method: order.payment_method,
        payout_phone: payerPhone,
      })
      if (error) {
        if (String(error.message).includes('refund_requests_one_open_per_order')) {
          return json({ error: 'Une demande de remboursement est déjà en cours pour cette commande.' }, 409)
        }
        console.error('process-refund request insert:', error)
        return json({ error: 'Impossible d’enregistrer la demande.' }, 500)
      }
      return json({ ok: true })
    }

    // Everything below is admin-only.
    if (!isAdmin) return json({ error: 'Réservé aux administrateurs.' }, 403)
    const requestId = String(body.requestId ?? '')

    // ── reject ─────────────────────────────────────────────────────
    if (action === 'reject') {
      const { data } = await admin.from('refund_requests')
        .update({ status: 'rejected', decided_by: user.id, decided_at: new Date().toISOString() })
        .eq('id', requestId).eq('status', 'pending').select('id')
      if (!data || data.length === 0) return json({ error: 'Demande introuvable ou déjà traitée.' }, 409)
      return json({ ok: true })
    }

    // ── finalize (a payout left 'processing') ───────────────────────
    if (action === 'finalize') {
      const { data: r } = await admin.from('refund_requests').select('*').eq('id', requestId).eq('status', 'processing').maybeSingle()
      if (!r?.payout_token) return json({ error: 'Rien à vérifier pour cette demande.' }, 409)
      const res = await fedapay('GET', `/payouts/${encodeURIComponent(r.payout_token)}`)
      const status = String(unwrapPayout(res.json)?.status ?? '')
      if (status === 'sent') {
        await completeRefund(admin, requestId, 'paid_out', user.id)
        return json({ ok: true, status: 'success' })
      }
      if (status === 'failed') {
        await revertToPending(admin, requestId, 'Le paiement a échoué chez FedaPay. Vous pouvez réessayer.')
        return json({ ok: false, status: 'failed', error: 'Le paiement a échoué. Vous pouvez réessayer.' })
      }
      return json({ ok: false, status: status || 'unknown', error: 'Paiement encore en cours de traitement.' })
    }

    // ── approve ────────────────────────────────────────────────────
    if (action === 'approve') {
      const mode = body.mode === 'payout' ? 'payout' : 'manual'

      // Claim: only one approval can ever run for a request.
      const { data: claimed } = await admin.from('refund_requests')
        .update({ status: 'processing', payout_error: null })
        .eq('id', requestId).eq('status', 'pending').select('*')
      const request = claimed?.[0]
      if (!request) return json({ error: 'Demande introuvable ou déjà traitée.' }, 409)

      // Re-validate: state may have changed since it was requested.
      const loaded = await loadRefundableOrder(admin, request.order_id)
      if ('error' in loaded) {
        await revertToPending(admin, requestId, loaded.error)
        return json({ error: loaded.error }, 400)
      }
      const { order } = loaded

      // Lock the order and park it in 'refunding': from here a scan at the
      // door is refused, so nobody gets in on a ticket whose money is going back.
      const { data: begun, error: beginErr } = await admin.rpc('begin_refund', { p_order: order.id })
      if (beginErr || !begun?.ok) {
        const msg = REFUND_BLOCKED[begun?.error] ?? 'Impossible de bloquer la commande pour le remboursement.'
        await revertToPending(admin, requestId, msg)
        return json({ error: msg }, 409)
      }

      if (mode === 'manual') {
        await completeRefund(admin, requestId, 'manual', user.id)
        return json({ ok: true, mode: 'manual' })
      }

      // payout
      const withdrawMode = WITHDRAW_MODE[String(order.payment_method)]
      if (!withdrawMode) {
        const msg = 'FedaPay ne peut rembourser automatiquement que les paiements Mixx by Yas (T-Money). Marquez-la comme remboursée et payez manuellement.'
        await revertToPending(admin, requestId, msg)
        return json({ error: msg }, 400)
      }
      const phone = normalizeTogoPhone(body.phone ?? request.payout_phone)
      if (!phone) {
        const msg = 'Numéro de téléphone (8 chiffres) requis pour envoyer le remboursement.'
        await revertToPending(admin, requestId, msg)
        return json({ error: msg }, 400)
      }

      let payoutId: string | null = null
      try {
        const names = String(order.buyer_name || 'Client OuiMoove').trim().split(/\s+/)
        const created = await fedapay('POST', '/payouts', {
          amount: Number(order.total_cfa),
          currency: { iso: 'XOF' },
          mode: withdrawMode,
          description: `Remboursement billet OuiMoove ${String(order.id).slice(0, 8)}`,
          customer: {
            firstname: names[0].slice(0, 60),
            lastname: (names.slice(1).join(' ') || names[0]).slice(0, 60),
            email: order.buyer_email || `client-${String(order.user_id).slice(0, 8)}@ouimoove.app`,
            phone_number: { number: phone, country: 'tg' },
          },
        })
        const payout = unwrapPayout(created.json)
        if (!created.ok || !payout?.id) {
          const msg = `FedaPay a refusé le remboursement : ${fedapayMessage(created.json)}`
          await revertToPending(admin, requestId, msg)
          return json({ error: msg }, 502)
        }
        payoutId = String(payout.id)
        // Recorded BEFORE sending so a crash below can be resolved with 'finalize'.
        await admin.from('refund_requests').update({ payout_token: payoutId, payout_provider: `fedapay:${withdrawMode}`, payout_phone: phone }).eq('id', requestId)

        const started = await fedapay('PUT', '/payouts/start', { payouts: [{ id: Number(payoutId) }] })
        const status = String(unwrapPayout(started.json)?.status ?? '')
        if (started.ok && status === 'sent') {
          await completeRefund(admin, requestId, 'paid_out', user.id)
          return json({ ok: true, mode: 'payout' })
        }
        if (!started.ok || status === 'failed') {
          const msg = `Le remboursement n’a pas abouti : ${fedapayMessage(started.json)}`
          await revertToPending(admin, requestId, msg)
          return json({ error: msg }, 502)
        }
        // Sent to the operator but not confirmed yet: stays 'processing'
        // until « Vérifier le statut » sees 'sent' or 'failed'.
        await admin.from('refund_requests').update({ payout_error: 'Envoi en cours chez l’opérateur — vérifiez le statut dans quelques minutes.' }).eq('id', requestId)
        return json({ ok: false, status: status || 'processing', error: 'Remboursement en cours d’envoi. Utilisez « Vérifier le statut » dans quelques minutes.' })
      } catch (err) {
        // The payout may or may not have gone out — leave it 'processing' with
        // its id so the admin can 'finalize' (re-check with FedaPay).
        console.error('process-refund payout error:', err)
        await admin.from('refund_requests').update({ payout_error: 'Statut inconnu — vérifiez le paiement.' }).eq('id', requestId)
        return json({ error: 'Statut du paiement inconnu. Utilisez « Vérifier le statut ».', unknown: !!payoutId }, 502)
      }
    }

    return json({ error: 'Action inconnue.' }, 400)
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
})
