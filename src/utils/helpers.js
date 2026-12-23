export function formatDate(d) {
  return new Date(d + 'T00:00:00').toLocaleDateString('fr-FR', {
    day: '2-digit', month: 'long', year: 'numeric',
  })
}

export function minPrice(event) {
  return Math.min(...event.tickets.map((t) => t.price))
}

export function fmtPrice(n) {
  if (n === 0) return 'Gratuit'
  return n.toLocaleString('fr-FR') + ' FCFA'
}

// supabase.functions.invoke() reports any non-2xx response as a generic
// "Edge Function returned a non-2xx status code"; the useful message our
// functions send ({ error: '...' }) is in the response body on error.context.
export async function edgeErrorMessage(error, data) {
  if (data?.error) return data.error
  try {
    const body = await error?.context?.json?.()
    if (body?.error) return body.error
  } catch { /* body wasn't JSON */ }
  return error?.message || null
}

// Props that make a non-button element (span/div) behave like a button for
// keyboard and screen-reader users: focusable, announced as a button, and
// activated by Enter or Space as well as click. Prefer a real <button> where
// styling allows; this is for places where an existing span/div carries the styling.
export function clickable(handler) {
  return {
    role: 'button',
    tabIndex: 0,
    onClick: handler,
    onKeyDown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handler(e) }
    },
  }
}

// The site's public address. Links that leave the app (shared events,
// invitations) must use this, not window.location.origin: inside the Android
// app the origin is https://localhost, which is useless to whoever receives
// the link (and WhatsApp won't even make it clickable).
export const PUBLIC_URL = 'https://ouimoove.app'

// Shareable event link. /e/<id> is served by api/og.js, which puts the
// event's title, date and image in the page's preview tags so WhatsApp,
// Facebook, etc. show a proper card, then hands the visitor to the app.
// Takes an event (uses its readable slug when it has one) or a bare id.
export const eventShareUrl = (event) => {
  const key = typeof event === 'object' && event ? (event.slug || event.id) : event
  return `${PUBLIC_URL}/e/${encodeURIComponent(key)}`
}

// OuiMoove's commission on every paid ticket, charged to the organizer
// (deducted from what they receive). Free tickets carry no fee.
export const ORGANIZER_FEE_PCT = 10
export const organizerNet = (gross) => Math.round((Number(gross) || 0) * (100 - ORGANIZER_FEE_PCT) / 100)

const MONTHS_FR = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
// 'YYYY-MM-DD' -> { day: '16', mon: 'oct.' } for the ticket-stub date on event cards.
export function dateParts(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date || ''))
  if (!m) return { day: '', mon: '' }
  return { day: String(Number(m[3])), mon: MONTHS_FR[Number(m[2]) - 1] || '' }
}

// Search that forgives accents, capitals and word order: "jazz lome" finds
// "Soirée Jazz" in Lomé. Every word typed must appear in one of the fields.
const plain = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export function matchesSearch(query, fields) {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const text = fields.map(plain).join(' ')
  return words.every((w) => text.includes(w))
}
