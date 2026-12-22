// French first, English on request — same rule and same saved choice name as
// Ouimoove Weddings. Strings are written inline as t('…', '…').
const KEY = 'om_lang'
let saved = null
try { saved = localStorage.getItem(KEY) } catch { /* storage blocked */ }
export let lang = saved === 'fr' || saved === 'en' ? saved
  : (navigator.language || '').toLowerCase().startsWith('en') ? 'en' : 'fr'
export const t = (fr, en) => (lang === 'en' ? en : fr)
export function setLang(l) {
  lang = l
  try { localStorage.setItem(KEY, l) } catch { /* ignore */ }
  document.documentElement.lang = l
}
document.documentElement.lang = lang
