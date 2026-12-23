// The app's windows (event, cart, tickets…) aren't pages, so without help the
// Back button on a phone skips them and leaves the site. Opening a window adds
// one history entry marked 'window'; Back then closes it.
//
// Closing with the ✕ doesn't call history.back(): that finishes later, and
// would shut a window opened right after (cart -> checkout -> tickets).
// Instead the entry is marked 'spare' and the next window reuses it, so at
// most one extra entry ever exists.
const WINDOW = 'window'
const SPARE = 'spare'

const mark = () => window.history.state?.om

function urlWith(params) {
  const url = new URL(window.location.href)
  url.searchParams.delete('event')
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v)
  return url
}

export function openWindowEntry(params) {
  const reuse = mark() === WINDOW || mark() === SPARE
  // Going Back, the browser would scroll to where the page was when the entry
  // was added, not to where the visitor is now. The page never moved: leave it.
  if (!reuse) window.history.scrollRestoration = 'manual'
  window.history[reuse ? 'replaceState' : 'pushState']({ om: WINDOW }, '', urlWith(params))
}

export function closeWindowEntry() {
  if (mark() === WINDOW) window.history.replaceState({ om: SPARE }, '', urlWith())
}

// Calls `fn` when the visitor goes Back (or Forward) while a window may be open.
export function onBackFromWindow(fn) {
  const onPop = () => {
    // Forward onto an old window entry: the window isn't open any more.
    if (mark() === WINDOW) window.history.replaceState({ om: SPARE }, '', urlWith())
    // Back to the address of a shared event link, whose window just closed.
    else if (new URLSearchParams(window.location.search).has('event')) window.history.replaceState(window.history.state, '', urlWith())
    fn()
  }
  // Reloading the page should still come back to the same place.
  const onLeave = () => { window.history.scrollRestoration = 'auto' }
  window.addEventListener('popstate', onPop)
  window.addEventListener('pagehide', onLeave)
  return () => {
    window.removeEventListener('popstate', onPop)
    window.removeEventListener('pagehide', onLeave)
  }
}
