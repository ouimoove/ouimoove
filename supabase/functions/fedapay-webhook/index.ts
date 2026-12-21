// FedaPay webhook. Deploy with JWT verification OFF (FedaPay's servers send
// no Supabase token): authenticity comes from the X-FEDAPAY-SIGNATURE check.
//
// In the FedaPay dashboard → Webhooks, point a webhook at
//   https://<project>.supabase.co/functions/v1/fedapay-webhook
// with the events transaction.approved, transaction.declined,
// transaction.canceled (and transaction.updated if you like), then copy its
// secret into the FEDAPAY_WEBHOOK_SECRET function secret.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { confirmAndComplete, verifyWebhookSignature } from './_shared/fedapay.ts'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok')

  const raw = await req.text()
  const valid = await verifyWebhookSignature(
    raw,
    req.headers.get('x-fedapay-signature'),
    Deno.env.get('FEDAPAY_WEBHOOK_SECRET') ?? '',
  )
  if (!valid) {
    console.error('fedapay-webhook: bad or missing signature, rejecting')
    return json({ error: 'invalid signature' }, 401)
  }

  let event: Record<string, any>
  try { event = JSON.parse(raw) } catch { return json({ error: 'invalid json' }, 400) }

  const name = String(event?.name ?? '')
  if (!name.startsWith('transaction.')) return json({ ignored: name || 'unknown' })

  // The event carries the transaction as `entity` (older payloads: `object_id`).
  // Only its id is used — the status and amount are re-read from FedaPay.
  const id = event?.entity?.id ?? event?.object_id ?? event?.data?.id
  if (!id) return json({ error: 'no transaction id' }, 400)

  try {
    const result = await confirmAndComplete(String(id))
    return json(result)
  } catch (err) {
    console.error('fedapay-webhook error:', err)
    // Non-2xx: FedaPay retries (up to 9 times). Nothing was half-written.
    return json({ error: (err as Error).message }, 500)
  }
})
