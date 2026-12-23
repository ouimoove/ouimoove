import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

// What only happens inside the Android app: Back, app links, and coming back
// from the payment page or from Google.
const native = vi.hoisted(() => ({ on: {}, minimized: 0, closed: 0, opened: [], google: null, session: null }))

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }))
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: async (name, fn) => { native.on[name] = fn; return { remove: () => { delete native.on[name] } } },
    minimizeApp: () => { native.minimized++ },
  },
}))
vi.mock('@capacitor/browser', () => ({
  Browser: { open: async ({ url }) => { native.opened.push(url) }, close: async () => { native.closed++ } },
}))
vi.mock('@supabase/supabase-js', () => ({
  createClient: (_url, _key, options) => ({
    auth: {
      signInWithOAuth: async ({ options: o }) => { native.google = { ...options.auth, ...o }; return { data: { url: 'https://accounts.example/google' }, error: null } },
      exchangeCodeForSession: async (code) => (code === 'good'
        ? { data: { session: { access_token: 'a', refresh_token: 'r', user: {} } }, error: null }
        : { data: {}, error: { message: 'expired' } }),
    },
  }),
}))
vi.mock('../lib/supabase.js', () => ({
  supabase: { auth: { setSession: async (s) => { native.session = s; return { error: null } } } },
}))

import { startNativeApp, siteOrigin, startGoogleInApp, onAppSignIn } from '../utils/nativeApp.js'
import { useCheckoutFlow } from '../hooks/actions/useCheckoutFlow.js'

beforeEach(() => {
  Object.assign(native, { minimized: 0, closed: 0, opened: [], google: null, session: null })
  sessionStorage.clear()
  window.history.replaceState({}, '', '/')
  startNativeApp()
})

describe('Android app', () => {
  it('sends payment returns and account emails to the public site, not to https://localhost', () => {
    expect(siteOrigin()).toBe('https://ouimoove.app')
  })

  it('Back closes the open window, and leaves the app only when nothing is open', () => {
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    window.history.replaceState({ om: 'window' }, '', '/')
    native.on.backButton({ canGoBack: true })
    expect(back).toHaveBeenCalledTimes(1)
    expect(native.minimized).toBe(0)
    window.history.replaceState({ om: 'spare' }, '', '/')
    native.on.backButton({ canGoBack: true })
    native.on.backButton({ canGoBack: false })
    expect(back).toHaveBeenCalledTimes(1)
    expect(native.minimized).toBe(2)
    back.mockRestore()
  })

  it('signs in with Google through the browser sheet and hands the session to the app', async () => {
    await startGoogleInApp()
    expect(native.opened).toEqual(['https://accounts.example/google'])
    expect(native.google).toMatchObject({ flowType: 'pkce', redirectTo: 'com.ouimoove.myapp://connexion' })
    const done = new Promise((ok) => onAppSignIn(ok))
    native.on.appUrlOpen({ url: 'com.ouimoove.myapp://connexion?code=good' })
    expect(await done).toBe(null)
    expect(native.session).toEqual({ access_token: 'a', refresh_token: 'r' })
    expect(native.closed).toBe(1)
  })

  it('reports a Google sign-in that failed or was refused', async () => {
    for (const query of ['code=old', 'error=access_denied']) {
      const done = new Promise((ok) => { const off = onAppSignIn((e) => { off(); ok(e) }) })
      native.on.appUrlOpen({ url: `com.ouimoove.myapp://connexion?${query}` })
      expect(await done).toBeTruthy()
    }
    expect(native.session).toBe(null)
  })

  it('checks the payment when the buyer comes back, and says "pending" only once', async () => {
    const results = [{ pending: true, orderId: 'o1' }, { pending: true, orderId: 'o1' }, { ok: true, orderId: 'o1' }]
    const store = { verifyPaymentReturn: vi.fn(async () => results.shift()) }
    const toast = vi.fn(), open = vi.fn(), close = vi.fn()
    const { result } = renderHook(() => useCheckoutFlow(store, toast, { open, close }))
    await act(() => result.current.checkPendingPayment())
    expect(store.verifyPaymentReturn).not.toHaveBeenCalled()   // nothing being paid

    await act(() => result.current.openCheckout('https://pay.example/1'))
    expect(native.opened).toEqual(['https://pay.example/1'])
    expect(close).toHaveBeenCalled()                            // no empty checkout left behind
    sessionStorage.setItem('om_pending', '{}')
    await act(() => result.current.checkPendingPayment())
    await act(() => result.current.checkPendingPayment())
    expect(toast).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
    await act(() => result.current.checkPendingPayment())
    expect(open).toHaveBeenCalledWith('tickets')
  })
})
