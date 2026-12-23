// What differs inside the Android apps (OuiMoove, and Ati: see
// vite.ati-app.config.js). There the page's own address is
// https://localhost, which exists nowhere else: a link that leaves the app
// (payment return, account emails) must use the public site, and Google or the
// payment page reopen the app through its own link, com.ouimoove.myapp://…
import { Capacitor } from '@capacitor/core'
import { App as AndroidApp } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { createClient } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase.js'
import { PUBLIC_URL } from './helpers.js'

export const isApp = () => Capacitor.isNativePlatform()
export const siteOrigin = () => (isApp() ? import.meta.env.VITE_APP_SITE || PUBLIC_URL : window.location.origin)

// Same scheme as custom_url_scheme in the app's strings.xml. 'connexion' must
// be listed in Supabase → Authentication → URL Configuration → Redirect URLs.
export const appLink = (path) => `${import.meta.env.VITE_APP_SCHEME || 'com.ouimoove.myapp'}://${path}`

const SIGNED_IN = 'om:app-sign-in'
const GOOGLE_KEY = 'om-google'

// Google refuses to sign people in inside an app's own page, so it opens in
// the browser sheet. Only a one-time code comes back through the app link, and
// it is useless without the secret kept here (PKCE). A separate client, because
// the links in our emails open in another browser and can't use that method.
const googleClient = () => createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
  auth: { flowType: 'pkce', storageKey: GOOGLE_KEY, detectSessionInUrl: false, autoRefreshToken: false },
})

export async function startGoogleInApp() {
  const { data, error } = await googleClient().auth.signInWithOAuth({
    provider: 'google', options: { redirectTo: appLink('connexion'), skipBrowserRedirect: true },
  })
  if (error) throw error
  await Browser.open({ url: data.url })
}

async function finishGoogleInApp(params) {
  let error = params.get('error_description') || params.get('error') || null
  const code = params.get('code')
  if (!error && code) {
    const { data, error: failed } = await googleClient().auth.exchangeCodeForSession(code)
    // The main client owns the session from here on: leave no second copy.
    localStorage.removeItem(GOOGLE_KEY)
    if (failed) error = failed.message
    else {
      const { access_token, refresh_token } = data.session
      const { error: refused } = await supabase.auth.setSession({ access_token, refresh_token })
      if (refused) error = refused.message
    }
  }
  window.dispatchEvent(new CustomEvent(SIGNED_IN, { detail: { error } }))
}

// Tells a sign-in window that Google finished: fn(error or null).
export function onAppSignIn(fn) {
  const heard = (e) => fn(e.detail.error)
  window.addEventListener(SIGNED_IN, heard)
  return () => window.removeEventListener(SIGNED_IN, heard)
}

// Calls fn when the visitor is back in the app, for example from the payment page.
export function onAppResume(fn) {
  if (!isApp()) return () => {}
  const listener = AndroidApp.addListener('resume', fn)
  return () => { listener.then((l) => l.remove()) }
}

// Once, at startup. onBack may close something of its own: it then returns true.
export function startNativeApp(onBack) {
  if (!isApp()) return
  AndroidApp.addListener('appUrlOpen', ({ url }) => {
    Browser.close().catch(() => {})
    let link
    try { link = new URL(url) } catch { return }
    if (link.href.startsWith(appLink('connexion'))) finishGoogleInApp(link.searchParams)
  })
  // Back closes the open window or returns to the previous page. With nothing
  // left to close it sends the app to the background, as Android apps do.
  AndroidApp.addListener('backButton', ({ canGoBack }) => {
    if (onBack?.()) return
    if (canGoBack && window.history.state?.om !== 'spare') window.history.back()
    else AndroidApp.minimizeApp()
  })
}
