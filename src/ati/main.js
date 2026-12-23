// Ati (ati.ouimoove.app): private family trees with Ouimoove accounts.
// Its own page (ati/index.html), so it loads without the events app.
import './style.css'
import * as api from './backend.js'
import { arr, family, layout } from './family.js'
import { cropAt, cropCss, dragCrop, zoomCrop, MAX_ZOOM } from './crop.js'
import { loadGeo } from './geo.js'
import { example, EXAMPLE_ME } from './example.js'
import { lang, setLang, t } from './i18n.js'
import { isApp, onAppSignIn, siteOrigin, startNativeApp } from '../utils/nativeApp.js'

const $ = (s) => document.querySelector(s)
// Everything relatives type is text, never markup: escape before innerHTML.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const store = {
  get: (k) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch { /* ignore */ } },
}
const HOME = siteOrigin() + (isApp() || window.location.hostname.startsWith('ati.') ? '/' : '/ati/')
const VIEWS = ['arbre', 'famille', 'lieux', 'anniversaires']
const months = () => Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR', { month: 'long' }))

let user = null
let ready = false // the session has been checked
let trees = null // null while loading
let tree = null // { id, name, role, me }
let people = {}
let F = family(people)
let loaded = false // this tree's people have arrived
let failed = false
let demo = null // { me } while the example is on screen
let invite = null // { token, tree_name, role }
let sel = null
let view = 'arbre'
let cam = { x: 0, y: 0, k: 1 }
let map = null
let fitted = false
let form = null
let query = ''
let unwatch = null
let claims = null // person id → { user_id, name }; null when unknown
let added = null // ids of the people this account added; null when unknown
let later = false // the "claim your profile" reminder was put away
let signed = {} // photo path → { url, at }

const guest = () => !demo && tree?.role === 'guest' // looking through a link, no account
const canEdit = () => !!demo || (loaded && !!tree && (tree.role === 'owner' || tree.role === 'editor'))
// Everyone signed in may edit the profile they claimed.
// They may also edit whoever they added, until that person claims their profile.
const canEditPerson = (id) => canEdit() || (loaded && !!claims && !!me() && !!id && (id === me() || (!!added?.has(id) && !claims[id])))
const canGrow = (id) => canEdit() || (!!added && canEditPerson(id))
const canShare = (id) => !demo && !!added && !!claims && !claims[id] && id !== me() && !people[id]?.gone && canEditPerson(id)
const claimedBy = (id) => (!demo && claims?.[id] && claims[id].user_id !== user?.id ? claims[id] : null)
const me = () => (demo ? demo.me : tree?.me) || null
const setPeople = (p) => { people = p; F = family(p) }
const shown = (p) => p.nick || p.name

/* ---------- words about a person ---------- */
const born = (p) => [p.bd, p.bm && months()[p.bm - 1], p.by].filter(Boolean).join(' ')
const years = (p) => (p.gone ? `${p.by || '?'} – ${p.dy || '?'}` : p.by ? t(`${p.sex === 'f' ? 'née' : p.sex === 'm' ? 'né' : 'né(e)'} en ${p.by}`, `born ${p.by}`) : '')
function age(p) {
  if (!p.by || p.gone) return ''
  const n = new Date()
  let a = n.getFullYear() - p.by
  if (p.bm && (n.getMonth() + 1 < p.bm || (n.getMonth() + 1 === +p.bm && p.bd && n.getDate() < p.bd))) a--
  return a >= 0 && a < 125 ? t(`${a} an${a > 1 ? 's' : ''}`, String(a)) : ''
}

/* ---------- photos (private, so shown through short-lived links) ---------- */
const src = (id) => (demo && /^blob:/.test(id) ? id : signed[id]?.url || '')
const own = (id) => typeof id === 'string' && !!tree && id.startsWith(`${tree.id}/`)
let signing = false
async function signPhotos() {
  if (demo || !tree || signing) return
  const now = Date.now()
  const need = [...new Set(Object.values(people).flatMap((p) => [p.photo, ...arr(p.photos)]))]
    .filter((id) => own(id) && !(now - signed[id]?.at < 90 * 6e4))
  if (!need.length) return
  signing = true
  const at = tree.id
  try {
    const urls = await api.photoUrls(need, guest() ? invite?.token : undefined)
    need.forEach((id) => { signed[id] = { url: urls[id] || '', at: now } })
    if (tree?.id === at && !demo) render()
  } catch (e) { console.error('ati photos', e) } finally { signing = false }
}
setInterval(signPhotos, 5 * 6e4)
const HUES = ['#a8350f', '#7a2e5d', '#1c6470', '#8a5a00', '#33508f', '#2d6b3a']
function face(p) {
  const u = p.photo && src(p.photo)
  if (u) return `<span class="face"><img src="${esc(u)}" alt="" draggable="false" style="${cropCss(p.crop)}"></span>`
  let h = 0
  for (const c of String(p.name)) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const w = String(p.name || '?').trim().split(/\s+/)
  const i = [...w[0]][0] + (w.length > 1 ? [...w[w.length - 1]][0] : '')
  return `<span class="face" style="background:${HUES[h % 6]}">${esc(i.toUpperCase())}</span>`
}
const kin = (id, sub) => `<button class="kin" data-open="${esc(id)}">${face(people[id])}<span>${esc(people[id].name)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`

/* ---------- the tree ---------- */
function drawTree() {
  const ids = Object.keys(people)
  const stage = $('#stage')
  $('#empty').hidden = ids.length > 0
  $('#tools').hidden = !ids.length
  $('#add').hidden = !canEdit()
  if (!ids.length) { stage.innerHTML = ''; map = null; return }
  map = layout(people, F)
  const { pos, unions } = map
  const A = 84 // middle of the photo
  let br = ''
  let lf = ''
  const leaf = (x, y, r) => `<path d="M0 0q9-10 20 0q-11 10-20 0" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${r})"/>`
  for (const a of ids) for (const b of F.partners(a)) {
    if (a > b) continue
    const p = pos[a]
    const q = pos[b]
    br += `<path d="M${p.x} ${p.y + A}${p.y === q.y && Math.abs(p.x - q.x) <= 209 ? `L${q.x} ${q.y + A}` : `Q${(p.x + q.x) / 2} ${Math.min(p.y, q.y) - 46} ${q.x} ${q.y + A}`}" stroke-width="7"/>`
  }
  for (const u of unions) {
    const pp = u.parents.map((i) => pos[i])
    const x = pp.reduce((s, p) => s + p.x, 0) / pp.length
    const y = Math.max(...pp.map((p) => p.y)) + (pp.length > 1 ? A : 236)
    for (const c of u.kids) {
      const q = pos[c]
      const m = (q.y - y) * 0.62 - (pp.length > 1 ? 0 : 40)
      const c1 = y + m + 40
      const c2 = q.y - m + 20
      br += `<path d="M${x} ${y}C${x} ${c1} ${q.x} ${c2} ${q.x} ${q.y}" stroke-width="${Math.max(4, 9 - q.g)}"/>`
      for (const k of [0.42, 0.6, 0.78]) {
        const s = 1 - k
        lf += leaf(s * s * s * x + 3 * s * s * k * x + 3 * s * k * k * q.x + k * k * k * q.x, s * s * s * y + 3 * s * s * k * c1 + 3 * s * k * k * c2 + k * k * k * q.y, k === 0.6 ? 205 : -25)
      }
    }
  }
  const mine = me()
  stage.innerHTML = `<svg width="1" height="1" aria-hidden="true"><g fill="none" stroke="var(--wood)" stroke-linecap="round">${br}</g><g fill="var(--sprig)">${lf}</g></svg>${
    ids.sort((a, b) => pos[a].y - pos[b].y || pos[a].x - pos[b].x).map((i) => `<button class="node${people[i].gone ? ' gone' : ''}${i === sel ? ' sel' : ''}" data-open="${esc(i)}" style="left:${pos[i].x}px;top:${pos[i].y}px">${face(people[i])}<b>${esc(shown(people[i]))}</b><small>${esc([i === mine ? t('Vous', 'You') : '', years(people[i])].filter(Boolean).join(', '))}</small></button>`).join('')}`
  if (!fitted && view === 'arbre') { firstView(); fitted = true }
}
function move(ease) {
  const s = $('#stage')
  s.classList.toggle('ease', !!ease)
  s.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.k})`
  // Names grow as the tree shrinks, so they stay about 11px on screen.
  s.style.setProperty('--name', `${Math.max(19, Math.min(40, 11 / cam.k))}px`)
  s.classList.toggle('far', cam.k < 0.6)
}
// Up to 700px wide the profile is a sheet over the tree (style.css); above
// that it sits beside it.
function room() {
  const el = $('#tree')
  return { w: el.clientWidth, h: el.clientHeight * (!$('#panel').hidden && window.innerWidth <= 700 ? 0.32 : 1) }
}
function edges() {
  const v = Object.values(map.pos)
  const lim = (f, k) => v.reduce((m, p) => f(m, p[k]), v[0][k])
  return { x0: lim(Math.min, 'x') - 110, x1: lim(Math.max, 'x') + 110, y0: lim(Math.min, 'y') - 60, y1: lim(Math.max, 'y') + 270 }
}
let fitW = 0 // width the tree was last fitted to
function fit(ease = true) {
  if (!map) return
  const r = room()
  fitW = r.w
  const { x0, x1, y0, y1 } = edges()
  cam.k = Math.max(0.12, Math.min(1.25, r.w / (x1 - x0), (r.h - 64) / (y1 - y0)))
  cam.x = (r.w - (x0 + x1) * cam.k) / 2
  cam.y = (r.h - 64 - (y0 + y1) * cam.k) / 2 + 4
  move(ease)
}
// How the tree opens: everyone, or for a family too big to read that way, the
// part around you, filled to the edges of the screen.
function firstView() {
  fit(false)
  const p = map?.pos[me()]
  if (!p || cam.k >= 0.27) return
  const k = cam.k = 0.27
  const r = room()
  const { x0, x1, y0, y1 } = edges()
  const place = (at, size, from, to) => (to - from) * k <= size
    ? (size - (from + to) * k) / 2
    : Math.min(-from * k, Math.max(size - to * k, size / 2 - at * k))
  cam.x = place(p.x, r.w, x0, x1)
  cam.y = place(p.y + 120, r.h - 64, y0, y1) + 4
  move(false)
}
function centre(id) {
  const p = map?.pos[id]
  if (!p || view !== 'arbre') return
  const r = room()
  cam.k = Math.max(cam.k, 0.75)
  cam.x = r.w / 2 - p.x * cam.k
  cam.y = r.h / 2 - (p.y + 120) * cam.k
  move(true)
}
function zoom(f, x, y) {
  const k = Math.max(0.12, Math.min(2.5, cam.k * f))
  cam.x = x - (x - cam.x) * k / cam.k
  cam.y = y - (y - cam.y) * k / cam.k
  cam.k = k
}

/* ---------- lists ---------- */
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
function grid() {
  const q = norm(query).trim()
  const ids = Object.keys(people)
    .filter((i) => { const p = people[i]; return norm([p.name, p.nick, p.maiden, p.lives, p.work, p.from].join(' ')).includes(q) })
    .sort((a, b) => String(people[a].name).localeCompare(people[b].name))
  return ids.map((i) => kin(i, [F.relation(me(), i, lang), people[i].lives].filter(Boolean).join(', ') || years(people[i]))).join('')
    || `<p>${t('Personne ne correspond à cette recherche.', 'Nobody matches that search.')}</p>`
}
function clearList() { dropMap(); $('#list>div').innerHTML = '' }
let atlas = null // the map on screen: { el, set, destroy }
function dropMap() { atlas?.destroy?.(); atlas = null }
function drawList() {
  const box = $('#list>div')
  const ids = Object.keys(people)
  if (view === 'famille') {
    if (!$('#q')) {
      box.innerHTML = `<h2>${t('Toute la famille', 'Everyone in the family')}</h2><input id="q" type="search" placeholder="${t('Un nom, une ville, un métier', 'Search a name, town or job')}" aria-label="${t('Chercher', 'Search')}"><div class="grid" id="grid"></div>`
      $('#q').value = query
      $('#q').oninput = (e) => { query = e.target.value; $('#grid').innerHTML = grid() }
    }
    $('#grid').innerHTML = ids.length ? grid() : `<p>${t('Encore personne ici.', 'No one here yet.')}</p>`
  }
  if (view === 'lieux') {
    const g = {}
    ids.filter((i) => !people[i].gone && people[i].lives).forEach((i) => { const n = people[i].lives.trim(); (g[norm(n)] ??= { n, i: [] }).i.push(i) })
    const v = Object.values(g).sort((a, b) => b.i.length - a.i.length || a.n.localeCompare(b.n))
    const miss = ids.filter((i) => !people[i].gone && !people[i].lives).length
    if (!$('#map')) {
      dropMap()
      box.innerHTML = `<h2>${t('Où vit la famille', 'Where everyone lives')}</h2><div id="mapw"><div id="map" role="group" aria-label="${t('Carte du monde', 'World map')}"><p>${t('On ouvre la carte.', 'Opening the map.')}</p></div><div id="mapc" hidden></div></div><p class="hint" id="mapn"></p><div id="places"></div>`
    }
    drawMap(ids)
    $('#places').innerHTML = `${
      v.map((x) => `<div class="place"><h3>${esc(x.n)}</h3><div class="grid">${x.i.map((i) => kin(i, people[i].from ? t('Origine : ', 'Born in ') + people[i].from : '')).join('')}</div></div>`).join('')
      || `<p>${t('Ajoutez une ville à un profil et elle apparaîtra ici.', 'Add a home town to someone’s profile and it shows up here.')}</p>`}${
      miss && v.length ? `<p class="hint">${t(`${miss} sans ville pour l’instant.`, `${miss} with no home town yet.`)}</p>` : ''}`
  }
  if (view === 'anniversaires') {
    const n = new Date()
    const now = new Date(n.getFullYear(), n.getMonth(), n.getDate())
    const v = ids.filter((i) => !people[i].gone && people[i].bm && people[i].bd).map((i) => {
      const p = people[i]
      let d = new Date(now.getFullYear(), p.bm - 1, p.bd)
      if (d < now) d = new Date(now.getFullYear() + 1, p.bm - 1, p.bd)
      return { i, d, in: Math.round((d - now) / 864e5), a: p.by ? d.getFullYear() - p.by : 0 }
    }).sort((a, b) => a.d - b.d)
    box.innerHTML = `<h2>${t('Prochains anniversaires', 'Next birthdays')}</h2>${
      v.map((x) => `<div class="bday"><strong>${x.d.getDate()} ${esc(x.d.toLocaleDateString(lang === 'en' ? 'en-GB' : 'fr-FR', { month: 'short' }))}</strong>${kin(x.i, x.a > 0 ? t(`Fêtera ses ${x.a} ans`, `Turning ${x.a}`) : '')}<span>${x.in === 0 ? `<b class="rel">${t('Aujourd’hui', 'Today')}</b>` : x.in === 1 ? t('Demain', 'Tomorrow') : t(`Dans ${x.in} jours`, `In ${x.in} days`)}</span></div>`).join('')
      || `<p>${t('Ajoutez un jour et un mois de naissance à un profil et il apparaîtra ici.', 'Add a day and month of birth to someone’s profile and it shows up here.')}</p>`}`
  }
}

async function drawMap(ids) {
  const el = $('#map')
  let geo
  let make
  try { [geo, { createMap: make }] = await Promise.all([loadGeo(), import('./map.js')]) } catch (e) {
    console.error('ati map', e)
    if (el.isConnected && !atlas) el.innerHTML = `<p>${t('La carte ne s’ouvre pas. Vérifiez votre connexion.', 'The map won’t open. Check your connection.')}</p>`
    return
  }
  if (!el.isConnected) return
  if (atlas?.el !== el) {
    dropMap()
    atlas = { el, ...make(el, geo, {
      face: (id) => (F.has(id) ? face(people[id]) : ''),
      onPick: (who, label) => (who.length === 1 ? open(who[0]) : mapCard(who, label)),
      words: { zin: t('Agrandir', 'Zoom in'), zout: t('Réduire', 'Zoom out'), all: t('Voir tout', 'See everyone'), pin: (n, where) => t(`${n} personne${n > 1 ? 's' : ''} : ${where}`, `${n} ${n > 1 ? 'people' : 'person'}: ${where}`) },
    }) }
  }
  const spots = {}
  const lost = []
  const lands = new Set()
  for (const i of ids) {
    if (people[i].gone || !people[i].lives) continue
    const g = geo.find(people[i].lives)
    if (!g) { lost.push(people[i].lives.trim()); continue }
    lands.add(g.cc)
    const key = `${g.lat},${g.lon}`
    ;(spots[key] ??= { key, lat: g.lat, lon: g.lon, label: people[i].lives.trim().split(',')[0], ids: [] }).ids.push(i)
  }
  const v = Object.values(spots)
  atlas.set(v)
  const n = v.reduce((s, p) => s + p.ids.length, 0)
  const names = [...new Set(lost)]
  $('#mapn').textContent = [
    n ? t(`${n} personne${n > 1 ? 's' : ''} dans ${lands.size} pays.`, `${n} ${n > 1 ? 'people' : 'person'} in ${lands.size} ${lands.size > 1 ? 'countries' : 'country'}.`) : t('Ajoutez « Vit à » dans un profil et son visage apparaîtra sur la carte.', 'Fill in “Lives in” on a profile and their face appears on the map.'),
    names.length ? t(`Introuvable : ${names.join(' ; ')}. Écrivez la ville puis le pays, par exemple « Lomé, Togo ».`, `Not found: ${names.join('; ')}. Write the city, then the country, like “Lomé, Togo”.`) : '',
    t('Villes : GeoNames, CC BY 4.0.', 'Cities: GeoNames, CC BY 4.0.'),
  ].filter(Boolean).join(' ')
}
function mapCard(who, label) {
  const c = $('#mapc')
  c.innerHTML = `<div class="row" style="justify-content:space-between;align-items:center;flex-wrap:nowrap"><h3>${esc(label)}</h3><button type="button" class="sq" aria-label="${t('Fermer', 'Close')}">✕</button></div>${who.filter(F.has).map((i) => kin(i, F.relation(me(), i, lang))).join('')}`
  c.hidden = false
  c.querySelector('.sq').onclick = () => { c.hidden = true }
}

/* ---------- one person ---------- */
// "Mom", "Son", "Sister": as precise as the profile allows.
const isA = (id, f, m, either) => ({ f, m }[people[id].sex] || either)
const kinName = {
  parent: (i) => isA(i, t('Mère', 'Mom'), t('Père', 'Dad'), 'Parent'),
  child: (i) => isA(i, t('Fille', 'Daughter'), t('Fils', 'Son'), t('Enfant', 'Child')),
  sibling: (i) => isA(i, t('Sœur', 'Sister'), t('Frère', 'Brother'), t('Frère ou sœur', 'Sibling')),
}
// Which parent can still be added.
function missing(id) {
  const has = F.parents(id).map((i) => people[i].sex)
  return has.length > 1 ? [] : [['f', t('Mère', 'Mom')], ['m', t('Père', 'Dad')]].filter(([s]) => !has.includes(s))
}
function drawPanel() {
  const b = $('#panel')
  const p = people[sel]
  if (!p) { sel = null; b.hidden = true; return }
  const mine = me()
  const rel = F.relation(mine, sel, lang)
  const ed = canEdit()
  const other = claimedBy(sel)
  const free = !p.gone && !other && !(guest() && tree.person && tree.person !== sel)
  const fam = [
    ...F.parents(sel).map((i) => [i, kinName.parent(i)]),
    ...F.partners(sel).map((i) => [i, t('Partenaire', 'Partner')]),
    ...F.siblings(sel).map((i) => [i, kinName.sibling(i)]),
    ...F.kids(sel).map((i) => [i, kinName.child(i)]),
  ]
  const facts = [
    [t('Nom complet', 'Full name'), p.nick ? p.name : ''], [t('Nom de naissance', 'Birth name'), p.maiden],
    [t('Naissance', 'Born'), [born(p), p.from].filter(Boolean).join(', ')], [t('Âge', 'Age'), age(p)],
    [t('Décès', 'Died'), p.gone ? p.dy : ''], [p.gone ? t('A vécu à', 'Lived in') : t('Vit à', 'Lives in'), p.lives],
    [t('Métier', 'Work'), p.work], [t('Téléphone', 'Phone'), p.phone], ['Email', p.email],
  ].filter((x) => x[1])
  const pics = arr(p.photos).filter(src)
  const top = b.scrollTop
  b.innerHTML = `<div class="top"><button class="x" id="close" aria-label="${t('Fermer', 'Close')}">✕</button>${face(p)}<h2>${esc(shown(p))}</h2><p>${esc(years(p))}</p>${sel === mine ? `<p class="rel">${t('C’est vous', 'This is you')}</p>` : rel ? `<p class="rel">${esc(rel)}</p>` : ''}</div>
<section class="row">${canEditPerson(sel) ? `<button class="go" data-do="edit">${sel === mine && !ed ? t('Modifier mon profil', 'Edit my profile') : t('Modifier', 'Edit')}</button>` : ''}${view !== 'arbre' ? `<button data-do="show">${t('Voir dans l’arbre', 'Show in tree')}</button>` : ''}${sel === mine || free ? `<button data-do="me"${sel !== mine && !ed ? ' class="go"' : ''}>${sel === mine ? t('Ce n’est pas moi', 'Not me') : t('C’est moi', 'This is me')}</button>` : ''}${other && tree.role === 'owner' ? `<button data-do="free">${t('Libérer ce profil', 'Release this profile')}</button>` : ''}${other ? `<p class="hint" style="margin:0;width:100%">${esc(other.name ? t(`Profil de ${other.name}, qui a un compte.`, `Claimed by ${other.name}.`) : t('Ce profil a déjà un compte.', 'This profile is already claimed.'))}</p>` : ''}</section>
${!p.sex && canEditPerson(sel) ? `<section><h3>${t('Femme ou homme ?', 'Woman or man?')}</h3><p class="hint" style="margin-bottom:8px">${t('Pour afficher « mère », « fils » ou « tante » dans l’arbre.', 'So the tree can say “Mom”, “Son” or “Aunt”.')}</p><div class="row"><button data-is="f">${t('Femme', 'Woman')}</button><button data-is="m">${t('Homme', 'Man')}</button></div></section>` : ''}
${facts.length ? `<section><dl>${facts.map((f) => `<dt>${f[0]}</dt><dd>${esc(f[1])}</dd>`).join('')}</dl></section>` : ''}
${p.story ? `<section><h3>${t('Son histoire', 'Story')}</h3><p>${esc(p.story)}</p></section>` : ''}
${arr(p.facts).length ? `<section><h3>${t('À savoir', 'Good to know')}</h3><ul class="facts">${arr(p.facts).map((f) => `<li>${esc(f)}</li>`).join('')}</ul></section>` : ''}
${pics.length ? `<section><h3>Photos</h3><div class="pics">${pics.map((i) => `<button data-pic="${esc(i)}" aria-label="${t('Agrandir la photo', 'Enlarge photo')}"><img src="${esc(src(i))}" alt=""></button>`).join('')}</div></section>` : ''}
${fam.length ? `<section><h3>${t('Famille proche', 'Close family')}</h3>${fam.map((f) => kin(...f)).join('')}</section>` : ''}
${canShare(sel) ? `<section><h3>${t('Lui donner son profil', 'Give them their profile')}</h3><p class="hint" style="margin-bottom:8px">${esc(t(`Envoyez un lien à ${shown(p)}. Après inscription, cette personne pourra modifier son profil, ajouter sa famille et inviter à son tour.`, `Send ${shown(p)} a link. Once signed up, they can edit their profile, add their own family and invite others in turn.`))}</p><button class="go" data-do="share">${t('Partager son profil', 'Share their profile')}</button></section>` : ''}
${canGrow(sel) ? `<section><h3>${t('Ajouter à la famille', 'Add to the family')}</h3><div class="row">${missing(sel).map(([s, label]) => `<button data-new="parent" data-sex="${s}">${label}</button>`).join('')}<button data-new="partner">${t('Partenaire', 'Partner')}</button><button data-new="child">${t('Enfant', 'Child')}</button>${F.parents(sel).length ? `<button data-new="sibling">${t('Frère ou sœur', 'Sibling')}</button>` : ''}</div>${F.parents(sel).length ? '' : `<p class="hint">${t('Ajoutez d’abord un parent pour pouvoir ajouter des frères et sœurs.', 'Add a parent first, then you can add siblings.')}</p>`}</section>` : ''}`
  b.hidden = false
  b.scrollTop = top
}

/* ---------- the whole screen ---------- */
function welcome() { // what fills the page while the tree has nobody in it
  const say = (title, text, buttons = []) => {
    $('#emptyT').textContent = title
    $('#emptyP').textContent = text
    $('#emptyB').innerHTML = buttons.map(([id, label, go]) => `<button id="${id}"${go ? ' class="go"' : ''}>${esc(label)}</button>`).join('')
  }
  const demoB = ['demo', t('Voir un exemple', 'See an example')]
  if (failed) return say(t('Connexion impossible', 'Can’t connect'), t('Vérifiez votre connexion internet puis réessayez.', 'Check your internet connection and try again.'), [['retry', t('Réessayer', 'Try again'), 1]])
  if (ready && !user) {
    const auth = [['up', t('Créer un compte', 'Create an account'), 1], ['in', t('Se connecter', 'Sign in')]]
    return invite
      ? say(t(`${invite.tree_name} vous attend`, `${invite.tree_name} is waiting for you`), t('On vous a invité(e) à rejoindre cet arbre de famille. Créez un compte gratuit ou connectez-vous pour l’ouvrir.', 'You’ve been invited to join this family tree. Create a free account or sign in to open it.'), auth)
      : say(t('L’arbre de votre famille', 'Your family, on one tree'), t('Ati veut dire « arbre » en éwé. Rassemblez les photos, les histoires et les anniversaires des vôtres, dans un espace privé que vous partagez avec qui vous voulez.', 'Ati means “tree” in Ewe. Gather everyone’s photos, stories and birthdays in a private place you share with the people you choose.'), [...auth, demoB])
  }
  if (!ready || !trees || (tree && !loaded)) return say(t('On ouvre l’arbre', 'Opening the tree'), t('Un instant.', 'One moment.'))
  if (!tree) return say(t('Plantez votre premier arbre', 'Plant your first tree'), t('Donnez-lui le nom de votre famille. Vous inviterez les autres ensuite.', 'Give it your family’s name. You can invite the others next.'), [['newtree', t('Créer mon arbre', 'Create my tree'), 1], demoB])
  if (!canEdit()) return say(t('Encore personne ici', 'No one here yet'), t('La famille apparaîtra dès que quelqu’un l’aura ajoutée.', 'The family will appear as soon as someone adds it.'))
  return say(t('Commencez par vous', 'Start with yourself'), t('Puis vos parents, votre partenaire, vos enfants. Chacun a sa photo, son histoire et sa place sur la branche.', 'Then your parents, partner and children. Everyone gets a photo, a story and a place on the branch.'), [['first', t('M’ajouter', 'Add yourself'), 1], demoB])
}
function chrome() {
  const labels = [t('Arbre', 'Tree'), t('Famille', 'People'), t('Carte', 'Map'), t('Anniversaires', 'Birthdays')]
  document.querySelectorAll('nav a').forEach((a, i) => {
    a.textContent = labels[i]
    if (VIEWS[i] === view) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  })
  $('nav').hidden = !Object.keys(people).length
  $('nav').setAttribute('aria-label', t('Vues', 'Views'))
  const many = !demo && trees && trees.length > 1
  $('#fam').hidden = !!many
  $('#fam').textContent = demo ? t('Famille Mensah', 'The Mensah family') : tree?.name || 'Ati'
  $('#pick').hidden = !many
  if (many) {
    $('#pick').setAttribute('aria-label', t('Changer d’arbre', 'Switch tree'))
    $('#pick').innerHTML = trees.map((x) => `<option value="${esc(x.id)}"${x.id === tree?.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')
  }
  $('#lang').textContent = lang === 'en' ? 'Français' : 'English'
  $('#acct').hidden = !user || !!demo
  $('#acct').textContent = tree ? t('Partager et compte', 'Share & account') : t('Compte', 'Account')
  $('#add').textContent = t('Ajouter', 'Add person')
  $('#fit').textContent = t('Voir tout', 'See everyone')
  $('#zin').setAttribute('aria-label', t('Agrandir', 'Zoom in'))
  $('#zout').setAttribute('aria-label', t('Réduire', 'Zoom out'))
  $('#panel').setAttribute('aria-label', t('Profil', 'Profile'))
  // One line under the header: example, visitor without an account, or a
  // member who has not said who they are yet.
  const ask = !demo && !!user && loaded && !!claims && !later && !me() && Object.keys(people).some((i) => !people[i].gone && !claims[i])
  $('#note').hidden = !(demo || (guest() && loaded) || ask)
  if (guest()) {
    $('#note span').textContent = tree.person && F.has(tree.person) ? t(`Profil de ${shown(people[tree.person])}. C’est vous ? Créez votre compte pour le compléter et ajouter votre famille.`, `This is ${shown(people[tree.person])}’s profile. Is it you? Create your account to fill it in and add your family.`) : t('Vous pouvez regarder. Connectez-vous pour retrouver votre profil et le modifier.', 'You’re just looking. Sign in to claim your profile and edit it.')
    $('#note button').textContent = tree.person ? t('C’est moi', 'That’s me') : t('Se connecter', 'Sign in')
    $('#note button').hidden = false
  } else if (ask) {
    $('#note span').textContent = t('Trouvez-vous dans l’arbre et touchez « C’est moi » pour modifier votre profil et ajouter votre famille.', 'Find yourself in the tree and tap “This is me” to edit your profile and add your family.')
    $('#note button').textContent = t('Plus tard', 'Later')
    $('#note button').hidden = false
  }
  if (demo) {
    $('#note span').textContent = t('Exemple : rien n’est enregistré.', 'Example: nothing is saved.')
    $('#note button').hidden = false
    $('#note button').textContent = t('Quitter l’exemple', 'Leave the example')
  }
  document.title = !demo && tree ? `${tree.name} · Ati` : t('Ati, l’arbre de votre famille', 'Ati, your family tree')
}
function render() {
  const act = document.activeElement
  const focus = act?.classList.contains('node') ? act.dataset.open : null
  chrome()
  if (!Object.keys(people).length) { view = 'arbre'; welcome() }
  $('#tree').hidden = view !== 'arbre'
  $('#list').hidden = view === 'arbre'
  drawPanel()
  drawTree()
  if (view === 'arbre') clearList()
  else drawList()
  if (focus) nodeOf(focus)?.focus({ preventScroll: true })
}
const nodeOf = (id) => [...document.querySelectorAll('.node')].find((n) => n.dataset.open === id)
function open(id) {
  if (!F.has(id)) return
  sel = id
  render()
  $('#panel').scrollTop = 0
  centre(id)
}
function close() {
  const was = sel
  sel = null
  render()
  nodeOf(was)?.focus({ preventScroll: true })
}
const asked = () => { const h = window.location.hash.slice(1); return VIEWS.includes(h) ? h : 'arbre' }
function route() {
  view = asked()
  clearList()
  render()
}
let toastTimer
function toast(msg, undo) {
  const el = $('#toast')
  const b = el.lastElementChild
  el.firstElementChild.textContent = msg
  b.textContent = t('Annuler', 'Undo')
  b.hidden = !undo
  b.onclick = () => { el.hidden = true; undo() }
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { el.hidden = true }, undo ? 9000 : 4500)
}

/* ---------- saving ---------- */
function why(e) {
  const m = String(e?.message || e || '')
  if (e?.ati) return m
  if (/ati_not_allowed|row-level security|permission denied/i.test(m)) return t('Vous pouvez regarder cet arbre mais pas le modifier. Demandez l’accès à son propriétaire.', 'You can look at this tree but not change it. Ask its owner for access.')
  if (/ati_claimed/.test(m)) return t('Quelqu’un d’autre a déjà ce profil. Le propriétaire de l’arbre peut le libérer.', 'Someone else already has this profile. The tree’s owner can release it.')
  if (/ati_bad_invite/.test(m)) return t('Cette invitation n’est plus valable. Demandez un nouveau lien.', 'This invitation is no longer valid. Ask for a new link.')
  if (/ati_tree_full/.test(m)) return t('Cet arbre a atteint 3 000 personnes, le maximum.', 'This tree has reached its limit of 3,000 people.')
  if (/ati_too_many_trees/.test(m)) return t('Vous avez déjà 20 arbres, le maximum.', 'You already have 20 trees, the maximum.')
  if (/invalid login/i.test(m)) return t('Email ou mot de passe incorrect.', 'Wrong email or password.')
  if (/not confirmed/i.test(m)) return t('Confirmez d’abord votre email : ouvrez le message que nous vous avons envoyé.', 'Confirm your email first: open the message we sent you.')
  if (/already registered/i.test(m)) return t('Un compte existe déjà avec cet email. Connectez-vous.', 'An account already uses that email. Sign in instead.')
  if (/rate limit|too many/i.test(m)) return t('Trop d’essais. Attendez quelques minutes.', 'Too many tries. Wait a few minutes.')
  if (/password/i.test(m)) return t('Choisissez un mot de passe plus solide et différent de l’ancien.', 'Choose a stronger password, different from the old one.')
  return t('Cela n’a pas fonctionné. Vérifiez votre connexion et réessayez.', 'That didn’t work. Check your connection and try again.')
}
const problem = (m) => Object.assign(new Error(m), { ati: true })
async function insert(id, d) { if (!demo) await api.addPerson(tree.id, id, d); added?.add(id); setPeople({ ...people, [id]: d }) }
async function patch(id, d) { if (!demo) await api.patchPerson(tree.id, id, d); setPeople({ ...people, [id]: { ...people[id], ...d } }) }
async function remove(id) { if (!demo) await api.deletePerson(tree.id, id); const { [id]: _, ...rest } = people; setPeople(rest) }
const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
async function saveMe(id) {
  if (demo) demo.me = id
  else { await api.setMe(tree.id, id); tree.me = id; await loadClaims() }
}
const dropPhotos = (ids) => { if (!demo) api.deletePhotos(ids.filter(own)).catch((e) => console.error('ati photos', e)) }

// Phones produce 5–12 MB pictures: resize first, which also strips the GPS
// position that cameras store inside the file.
async function shrink(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    try { await img.decode() } catch { throw problem(t('Cette photo est illisible. Choisissez une image JPEG, PNG ou WebP.', 'That photo can’t be read. Use a JPEG, PNG or WebP picture.')) }
    const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.naturalWidth * k))
    c.height = Math.max(1, Math.round(img.naturalHeight * k))
    const x = c.getContext('2d')
    x.fillStyle = '#fff'
    x.fillRect(0, 0, c.width, c.height)
    x.drawImage(img, 0, 0, c.width, c.height)
    return await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85))
  } finally { URL.revokeObjectURL(url) }
}
async function upload(file) {
  const blob = await shrink(file)
  const url = URL.createObjectURL(blob)
  if (demo) return url
  const path = await api.uploadPhoto(tree.id, blob)
  signed[path] = { url, at: Date.now() }
  return path
}

/* ---------- forms ---------- */
const FIELDS = ['name', 'nick', 'sex', 'maiden', 'bd', 'bm', 'by', 'dy', 'from', 'lives', 'work', 'phone', 'email', 'story']
const NUM = ['bd', 'bm', 'by', 'dy']
const options = (list, on) => list.map(([k, label]) => `<option value="${esc(k)}"${String(k) === String(on ?? '') ? ' selected' : ''}>${esc(label)}</option>`).join('')
const byName = (a, b) => String(people[a].name).localeCompare(people[b].name)

// People already in the tree who could become this relative without making
// anybody their own ancestor.
function candidates(rel, of, sex) {
  if (!of || rel === 'sibling') return []
  const above = F.ancestors(of)
  const no = new Set([of])
  for (const i of Object.keys(people)) {
    if (rel === 'parent' && (F.parents(of).includes(i) || F.ancestors(i).has(of))) no.add(i)
    if (rel === 'child' && (above.has(i) || F.parents(i).includes(of) || F.parents(i).length > 1)) no.add(i)
    if (rel === 'partner' && F.partners(of).includes(i)) no.add(i)
    if (rel === 'parent' && sex && people[i].sex && people[i].sex !== sex) no.add(i)
    if (rel === 'child' && !canEditPerson(i)) no.add(i)
  }
  return Object.keys(people).filter((i) => !no.has(i)).sort(byName)
}
function dialog(html, focus) {
  $('#dlg').innerHTML = html
  if (!$('#dlg').open) $('#dlg').showModal()
  if (focus) $(focus)?.focus()
}
const bar = (label, extra = '') => `<p class="err" id="fe" role="alert" hidden></p><div class="bar"><button class="go" id="save">${label}</button><button type="button" id="cancel">${t('Annuler', 'Cancel')}</button>${extra}</div>`

function edit(f) { // f: { id } to change someone, { rel, of } or { self } to add
  const p = f.id ? people[f.id] : { sex: f.sex || '' }
  form = { ...f, photo: p.photo || '', crop: p.crop || null, photos: [...arr(p.photos)], added: [] }
  const v = (k) => esc(p[k])
  const of = f.of && people[f.of]
  const ex = candidates(f.rel, f.of, f.sex)
  const co = f.rel === 'child' ? F.partners(f.of) : []
  const title = f.id ? t(`Modifier ${shown(p)}`, `Edit ${shown(p)}`)
    : f.self ? t('Commencez par vous', 'Start with yourself')
      : of ? {
        parent: f.sex === 'f' ? t(`Ajouter la mère de ${shown(of)}`, `Add ${shown(of)}’s mom`) : t(`Ajouter le père de ${shown(of)}`, `Add ${shown(of)}’s dad`),
        partner: t(`Ajouter le ou la partenaire de ${shown(of)}`, `Add a partner for ${shown(of)}`),
        child: t(`Ajouter un enfant de ${shown(of)}`, `Add a child for ${shown(of)}`),
        sibling: t(`Ajouter un frère ou une sœur de ${shown(of)}`, `Add a sibling for ${shown(of)}`),
      }[f.rel] : t('Ajouter une personne', 'Add a person')
  const linked = (i) => arr(p.partners).includes(i) || arr(people[i].partners).includes(f.id)
  const all = canEdit() || !f.id || f.id !== me() // nobody marks themselves as deceased or removes themselves
  const cuttable = (i, k) => canEdit() || k === 'parent' || (k === 'child' ? canEditPerson(i) : !arr(people[i].partners).includes(f.id) || canEditPerson(i))
  const links = f.id && canGrow(f.id) ? [
    ...F.parents(f.id).map((i) => [i, 'parent', kinName.parent(i).toLowerCase()]),
    ...F.partners(f.id).filter(linked).map((i) => [i, 'partner', t('partenaire', 'partner')]),
    ...F.kids(f.id).map((i) => [i, 'child', kinName.child(i).toLowerCase()])].filter(([i, k]) => cuttable(i, k)) : []
  const opt = `<small>${t('(facultatif)', '(optional)')}</small>`
  dialog(`<form id="pf" autocomplete="off"><h2>${esc(title)}</h2>
${ex.length ? `<label>${t('Déjà dans l’arbre ?', 'Already in the tree?')}<select id="f-ex"><option value="">${t('Non, nouvelle personne', 'No, add someone new')}</option>${options(ex.map((i) => [i, people[i].name]))}</select></label>` : ''}
${co.length ? `<label>${t('Autre parent', 'Other parent')}<select id="f-co">${options([...co.map((i) => [i, people[i].name]), ['', t('Pas dans l’arbre', 'Not in the tree')]], co[0])}</select></label>` : ''}
<div id="fresh" style="display:contents">
<div class="drop"><span id="ph"></span><div class="aim"><label>${t('Photo de profil', 'Profile photo')}<input id="f-photo" type="file" accept="image/*"></label>
<div id="aim"><label>Zoom<input id="f-zoom" type="range" min="1" max="${MAX_ZOOM}" step="0.01"></label><p class="hint" id="aimh" style="margin:0">${t('Faites glisser la photo pour placer le visage dans le cercle.', 'Drag the photo to place the face inside the circle.')}</p><button type="button" id="nophoto" class="plain">${t('Retirer la photo', 'Remove photo')}</button></div></div></div>
<label class="h">${t('Nom complet', 'Full name')}<input id="f-name" required maxlength="120" value="${v('name')}"></label>
<label class="h">${t('Surnom', 'Known as')} ${opt}<input id="f-nick" maxlength="60" value="${v('nick')}"></label>
<label class="h">${t('Femme ou homme', 'Woman or man')}<select id="f-sex">${options([['', t('Non précisé', 'Not said')], ['f', t('Femme', 'Woman')], ['m', t('Homme', 'Man')]], p.sex)}</select></label>
<label class="h">${t('Nom de naissance', 'Birth name')} <small>${t('(s’il a changé)', '(if it changed)')}</small><input id="f-maiden" maxlength="120" value="${v('maiden')}"></label>
<label class="t">${t('Jour de naissance', 'Birth day')}<select id="f-bd">${options([['', '–'], ...Array.from({ length: 31 }, (_, i) => [i + 1, i + 1])], p.bd)}</select></label>
<label class="t">${t('Mois', 'Month')}<select id="f-bm">${options([['', '–'], ...months().map((m, i) => [i + 1, m])], p.bm)}</select></label>
<label class="t">${t('Année', 'Year')}<input id="f-by" inputmode="numeric" pattern="[0-9]{4}" title="${t('Quatre chiffres, par exemple 1962', 'Four digits, like 1962')}" maxlength="4" value="${v('by')}"></label>
<label class="h">${t('Lieu de naissance', 'Birthplace')}<input id="f-from" maxlength="120" value="${v('from')}"></label>
<label class="h">${t('Vit à', 'Lives in')}<input id="f-lives" maxlength="120" placeholder="${t('Ville, pays', 'City, country')}" value="${v('lives')}"></label>
<label>${t('Métier ou études', 'Work or studies')}<input id="f-work" maxlength="160" value="${v('work')}"></label>
<label>${t('Son histoire', 'Their story')}<textarea id="f-story" maxlength="8000" placeholder="${t('Où elle ou il a grandi, son caractère, les histoires que tout le monde raconte', 'Where they grew up, what they’re like, the tales everyone tells')}">${v('story')}</textarea></label>
<label>${t('À savoir', 'Fun facts')} <small>${t('(une chose par ligne)', '(one per line)')}</small><textarea id="f-facts" maxlength="3000" placeholder="${t('Fait le meilleur fufu de la famille', 'Makes the best fufu in the family')}">${esc(arr(p.facts).join('\n'))}</textarea></label>
<label class="h">${t('Téléphone', 'Phone')}<input id="f-phone" maxlength="40" value="${v('phone')}"></label>
<label class="h">Email<input id="f-email" type="email" maxlength="160" value="${v('email')}"></label>
<label class="ck h"${all ? '' : ' hidden'}><input id="f-gone" type="checkbox"${p.gone ? ' checked' : ''}>${t('Est décédé(e)', 'Has passed away')}</label>
<label class="h" id="dyl">${t('Année du décès', 'Year of death')}<input id="f-dy" inputmode="numeric" pattern="[0-9]{4}" title="${t('Quatre chiffres, par exemple 2004', 'Four digits, like 2004')}" maxlength="4" value="${v('dy')}"></label>
<div><label>${t('Autres photos', 'More photos')}<input id="f-more" type="file" accept="image/*" multiple></label><div class="pics" id="mp" style="margin-top:8px"></div></div>
<p class="hint">${t('Tous les membres de cet arbre peuvent lire ces informations, téléphone et email compris.', 'Everyone in this tree can read all of this, phone and email included.')} ${t('Une personne qui a seulement le lien ne voit ni téléphone ni email.', 'People who only have the link see neither phone nor email.')}</p></div>
${links.length ? `<div><h3>${t('Liens', 'Connections')}</h3>${links.map(([i, k, label]) => `<div class="row" style="align-items:center">${esc(people[i].name)}, ${label}<button type="button" class="plain" data-cut="${esc(i)}" data-t="${k}">${t('Détacher', 'Disconnect')}</button></div>`).join('')}</div>` : ''}
${bar(t('Enregistrer', 'Save'), f.id && all && canGrow(f.id) ? `<button type="button" class="plain" id="rm" style="margin-left:auto">${t('Retirer de l’arbre', 'Remove person')}</button>` : '')}</form>`, f.id ? '' : '#f-name')
  thumbs()
  sync()
}
function thumbs() {
  const ph = $('#ph')
  ph.innerHTML = face({ name: $('#f-name').value || '?', photo: form.photo, crop: form.crop })
  const pic = !!ph.querySelector('img')
  ph.classList.toggle('on', pic)
  if (pic) {
    ph.tabIndex = 0
    ph.setAttribute('role', 'group')
    ph.setAttribute('aria-label', t('Cadrer la photo : flèches pour déplacer, plus et moins pour zoomer', 'Position the photo: arrow keys to move, plus and minus to zoom'))
  } else { ph.removeAttribute('tabindex'); ph.removeAttribute('role'); ph.removeAttribute('aria-label') }
  $('#aim').hidden = !form.photo
  $('#f-zoom').value = cropAt(form.crop).z
  $('#mp').innerHTML = form.photos.map((i, n) => `<button type="button" data-drop="${n}" aria-label="${t('Retirer cette photo', 'Remove this photo')}"><img src="${esc(src(i))}" alt=""><span style="position:absolute;inset:auto 0 0 0;background:#06180fcc;color:#fff;font-size:14px;border-radius:0 0 10px 10px">${t('Retirer', 'Remove')}</span></button>`).join('')
}
// Moves the picture in place, without redrawing the form.
function aim(next) {
  form.crop = next
  $('#ph img')?.setAttribute('style', cropCss(next))
  $('#f-zoom').value = next.z
}
const frame = () => { const i = $('#ph img'); return i && i.naturalWidth ? { box: $('#ph').clientWidth, w: i.naturalWidth, h: i.naturalHeight } : null }
const zoomTo = (z) => { const f = frame(); if (f) aim(zoomCrop(form.crop, z, f)) }
function sync() {
  $('#dyl').hidden = !$('#f-gone').checked
  const x = $('#f-ex')?.value
  $('#fresh').style.display = x ? 'none' : 'contents'
  $('#f-name').required = !x
  $('#save').textContent = x ? t('Relier', 'Connect') : t('Enregistrer', 'Save')
}
const fail = (m) => {
  const e = $('#fe')
  if (!e) return toast(m)
  e.textContent = m
  e.hidden = false
  e.scrollIntoView({ block: 'nearest' })
}
async function busy(b, fn) {
  if (b) b.disabled = true
  try { return await fn() } catch (e) { if (!e?.ati) console.error('ati', e); fail(why(e)) } finally { if (b) b.disabled = false }
}
async function savePerson() {
  const f = form
  const ex = $('#f-ex')?.value || ''
  const co = $('#f-co')?.value || ''
  const v = {}
  for (const k of FIELDS) { const s = $(`#f-${k}`).value.trim(); v[k] = NUM.includes(k) && s ? +s : s }
  v.gone = $('#f-gone').checked
  if (!v.gone) v.dy = ''
  v.facts = $('#f-facts').value.split('\n').map((s) => s.trim()).filter(Boolean)
  v.photo = f.photo
  v.crop = f.photo ? f.crop : null
  v.photos = f.photos
  if (!ex) {
    if (!v.name) throw problem(t('Ajoutez d’abord un nom.', 'Add a name first.'))
    if (v.bm && v.bd && v.bd > new Date(v.by || 2000, v.bm, 0).getDate()) throw problem(t('Cette date de naissance n’existe pas. Vérifiez le jour et le mois.', 'That birth date doesn’t exist. Check the day and month.'))
    if (v.by > new Date().getFullYear()) throw problem(t('L’année de naissance est dans le futur.', 'The birth year is in the future.'))
    if (v.dy && v.by && v.dy < v.by) throw problem(t('L’année du décès est avant la naissance.', 'The year of death is before the year of birth.'))
  }
  const two = (l) => [...new Set(l)].filter(F.has).slice(0, 2)
  let id = f.id || ex
  if (f.id) {
    // Only what changed is sent, so a relative's edit made meanwhile survives.
    const old = people[f.id]
    const diff = Object.fromEntries(Object.entries(v).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(old[k] ?? (Array.isArray(x) ? [] : x === false ? false : x === null ? null : ''))))
    if (Object.keys(diff).length) await patch(f.id, diff)
    f.trash = [old.photo, ...arr(old.photos)]
  } else {
    if (!id) {
      id = f.mint ??= newId()
      if (!F.has(id)) { // a retry after a half-finished save must not add twice
        await insert(id, {
          ...v, at: Date.now(),
          parents: f.rel === 'child' ? two([f.of, co]) : f.rel === 'sibling' ? F.parents(f.of) : [],
          partners: f.rel === 'partner' ? [f.of] : [],
        })
        f.keep = [v.photo, ...v.photos] // saved now, even if the next step fails
      }
    } else if (f.rel === 'child') await patch(id, { parents: two([...F.parents(id), f.of, co]) })
    else if (f.rel === 'partner') {
      const [on, who] = canEditPerson(id) ? [id, f.of] : [f.of, id] // a link on either side is enough
      await patch(on, { partners: [...arr(people[on].partners), who] })
    } else if (f.sex && !people[id].sex && canEditPerson(id)) await patch(id, { sex: f.sex })
    if (f.rel === 'parent') await patch(f.of, { parents: two([...F.parents(f.of), id]) })
  }
  if (f.self) await saveMe(id)
  f.keep = ex ? [] : [v.photo, ...v.photos]
  $('#dlg').close()
  if (!f.id && !f.rel) fitted = false
  open(id)
  if (!f.id) fit()
  toast(ex ? t('Relié', 'Connected') : f.id ? t('Enregistré', 'Saved') : t(`${people[id].name} est dans l’arbre`, `${people[id].name} is in the tree`))
}
async function cut(other, kind) {
  const a = form.id
  const was = [a, other].map((i) => [i, { parents: arr(people[i].parents), partners: arr(people[i].partners) }])
  const drop = async (id, k, x) => { if (arr(people[id][k]).includes(x)) await patch(id, { [k]: arr(people[id][k]).filter((z) => z !== x) }) }
  if (kind === 'parent') await drop(a, 'parents', other)
  if (kind === 'child') await drop(other, 'parents', a)
  if (kind === 'partner') { await drop(a, 'partners', other); await drop(other, 'partners', a) }
  $('#dlg').close()
  render()
  toast(t('Détaché', 'Disconnected'), () => redo(async () => { for (const [i, d] of was) await patch(i, d) }))
}
const redo = async (fn) => { try { await fn(); render() } catch (e) { toast(why(e)) } }
async function removePerson() {
  const id = form.id
  const d = people[id]
  await remove(id)
  sel = null
  $('#dlg').close()
  render()
  const purge = setTimeout(() => dropPhotos([d.photo, ...arr(d.photos)]), 12000) // after Undo has gone
  toast(t(`${d.name} a été retiré(e)`, `${d.name} was removed`), () => { clearTimeout(purge); redo(() => insert(id, d)) })
}

/* ---------- accounts ---------- */
const GOOGLE = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.29-8.16 2.29-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>'
const back = () => HOME + (invite ? `?invite=${encodeURIComponent(invite.token)}` : '')
function authForm(mode) {
  form = null
  const title = { up: t('Créer votre compte', 'Create your account'), in: t('Connexion', 'Sign in'), forgot: t('Mot de passe oublié', 'Forgot your password'), reset: t('Nouveau mot de passe', 'New password') }[mode]
  const swap = (to, label) => `<button type="button" class="plain" data-auth="${to}">${label}</button>`
  dialog(`<form id="af" data-mode="${mode}"><h2>${title}</h2>
${mode === 'up' || mode === 'in' ? `<p class="hint" style="margin:0">${t('Le même compte que pour vos billets et votre mariage sur Ouimoove.', 'The same account as your Ouimoove tickets and wedding.')}</p><button type="button" class="google" id="google">${GOOGLE} ${t('Continuer avec Google', 'Continue with Google')}</button><p class="or">${t('ou par email', 'or with email')}</p>` : ''}
${mode === 'up' ? `<label>${t('Votre nom', 'Your name')}<input id="a-name" required maxlength="80" autocomplete="name"></label>` : ''}
${mode !== 'reset' ? '<label>Email<input id="a-email" type="email" required maxlength="200" autocomplete="email"></label>' : ''}
${mode !== 'forgot' ? `<label>${t('Mot de passe', 'Password')}${mode === 'in' ? '' : ` <small>${t('(6 caractères minimum)', '(at least 6 characters)')}</small>`}<input id="a-pwd" type="password" required${mode === 'in' ? '' : ' minlength="6"'} autocomplete="${mode === 'in' ? 'current-password' : 'new-password'}"></label>` : ''}
${bar({ up: t('Créer mon compte', 'Create my account'), in: t('Se connecter', 'Sign in'), forgot: t('Envoyer le lien', 'Send the link'), reset: t('Enregistrer', 'Save') }[mode])}
<div class="row">${mode === 'in' ? swap('up', t('Pas encore de compte ?', 'No account yet?')) + swap('forgot', t('Mot de passe oublié ?', 'Forgot your password?')) : mode === 'reset' ? '' : swap('in', t('J’ai déjà un compte', 'I already have an account'))}</div>${mode === 'up' ? `<p class="hint" style="margin:0">${PRIVACY()}</p>` : ''}</form>`, mode === 'up' ? '#a-name' : mode === 'reset' ? '#a-pwd' : '#a-email')
}
const done = (title, text) => dialog(`<form id="ok"><h2>${esc(title)}</h2><p style="margin:0">${esc(text)}</p><div class="bar"><button class="go">OK</button></div></form>`)
async function submitAuth(mode) {
  const email = $('#a-email')?.value.trim()
  const pwd = $('#a-pwd')?.value
  if (mode === 'in') { await api.auth.signIn(email, pwd); $('#dlg').close() }
  if (mode === 'up') {
    const name = $('#a-name').value.trim()
    if (!name) throw problem(t('Ajoutez votre nom.', 'Add your name.'))
    const r = await api.auth.signUp(name, email, pwd, back())
    if (r.session) $('#dlg').close()
    else done(t('Vérifiez vos emails', 'Check your email'), t(`Si cette adresse est nouvelle, un message est parti vers ${email}. Ouvrez-le pour activer votre compte. Si vous avez déjà un compte Ouimoove, connectez-vous simplement.`, `If this address is new, a message is on its way to ${email}. Open it to activate your account. If you already have an Ouimoove account, just sign in.`))
  }
  if (mode === 'forgot') {
    await api.auth.forgot(email, HOME)
    done(t('Vérifiez vos emails', 'Check your email'), t('Si un compte existe pour cette adresse, un lien pour choisir un nouveau mot de passe vient de partir.', 'If an account exists for that address, a link to choose a new password is on its way.'))
  }
  if (mode === 'reset') { await api.auth.setPassword(pwd); $('#dlg').close(); toast(t('Mot de passe modifié', 'Password changed')) }
}

/* ---------- trees and sharing ---------- */
const nameForm = (id, title, value = '') => {
  form = null
  dialog(`<form id="${id}"><h2>${title}</h2><label>${t('Nom de famille', 'Family name')}<input id="f-tree" maxlength="60" required placeholder="${t('Famille Mensah', 'The Mensah family')}" value="${esc(value)}"></label>${bar(t('Enregistrer', 'Save'))}</form>`, '#f-tree')
}
const ROLE = () => ({ owner: t('Propriétaire', 'Owner'), editor: t('Peut modifier', 'Can edit'), viewer: t('Son profil et ses proches', 'Own profile and relatives') })
async function account() {
  form = null
  const owner = tree?.role === 'owner'
  dialog(`<form id="acf"><h2>${esc(tree?.name || t('Votre compte', 'Your account'))}</h2>
${tree ? `${owner ? `<div><h3>${t('Inviter la famille', 'Invite the family')}</h3><p class="hint" style="margin:0 0 8px">${t('Envoyez ce lien par WhatsApp ou SMS. Pendant 30 jours, toute personne qui l’a peut regarder l’arbre sans compte. En se connectant, elle peut réclamer son profil, le modifier et ajouter ses proches ; avec le premier lien, elle peut aussi modifier toute la famille.', 'Send a link by WhatsApp or text. For 30 days, anyone who has it can look at the tree without an account. Once signed in, they can claim their profile, edit it and add relatives; with the first link, they can edit the whole family too.')}</p><div class="row"><button type="button" class="go" data-inv="editor">${t('Lien pour tout modifier', 'Link to edit everyone')}</button><button type="button" data-inv="viewer">${t('Lien pour son profil', 'Link for own profile')}</button></div><div id="inv" style="margin-top:10px"></div></div>` : ''}
${added ? `<p class="hint" style="margin:0">${t('Pour inviter une seule personne, ouvrez son profil dans l’arbre et touchez « Partager son profil ».', 'To invite just one person, open their profile in the tree and tap “Share their profile”.')}</p>` : ''}<div><h3>${t('Membres', 'Members')}</h3><div id="mem">${t('Un instant.', 'One moment.')}</div></div>` : ''}
<div class="row">${owner ? `<button type="button" id="ren">${t('Renommer l’arbre', 'Rename tree')}</button>` : ''}<button type="button" id="new">${t('Nouvel arbre', 'New tree')}</button><button type="button" id="out">${t('Se déconnecter', 'Sign out')}</button></div>
<p class="hint" style="margin:0">${t('Connecté(e) avec', 'Signed in as')} ${esc(user.email)}. <button type="button" class="inline" id="gone">${t('Supprimer mon compte', 'Delete my account')}</button> · ${PRIVACY()}</p>
<p class="err" id="fe" role="alert" hidden></p>
<div class="bar"><button type="button" id="cancel" class="go">${t('Fermer', 'Close')}</button>${tree ? `<button type="button" class="plain" id="${owner ? 'kill' : 'leave'}" style="margin-left:auto">${owner ? t('Supprimer l’arbre', 'Delete tree') : t('Quitter cet arbre', 'Leave this tree')}</button>` : ''}</div></form>`)
  if (tree) await drawMembers()
}
const PRIVACY = () => `<a href="https://ati.ouimoove.app/ati/confidentialite.html${lang === 'en' ? '#en' : ''}" target="_blank" rel="noopener" style="color:inherit">${t('Confidentialité', 'Privacy')}</a>`
const linkBox = (url, msg) => `<div class="link"><input id="lnk" readonly value="${esc(url)}" aria-label="${t('Lien d’invitation', 'Invitation link')}"><button type="button" id="copy">${t('Copier', 'Copy')}</button></div><p style="margin:8px 0 0"><a href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener" style="color:var(--hot);font-weight:600">${t('Envoyer sur WhatsApp', 'Send on WhatsApp')}</a></p>`
async function shareProfile(id) {
  form = null
  const who = shown(people[id])
  dialog(`<form id="ok"><h2>${esc(t(`Le profil de ${who}`, `${who}’s profile`))}</h2><p style="margin:0">${esc(t(`Envoyez ce lien à ${who} seulement : la première personne qui l’ouvre et crée son compte reçoit ce profil.`, `Send this link only to ${who}: the first person who opens it and signs up gets this profile.`))}</p><div id="inv">${t('Un instant.', 'One moment.')}</div><p class="hint" style="margin:0">${t('Le lien marche une fois, pendant 30 jours. D’ici là, il montre l’arbre sans téléphone ni email. En créer un autre annule celui-ci.', 'The link works once, within 30 days. Until then it shows the tree without phone numbers or emails. Making another cancels this one.')}</p><p class="err" id="fe" role="alert" hidden></p><div class="bar"><button class="go">${t('Fermer', 'Close')}</button></div></form>`)
  try {
    const url = `${HOME}?invite=${await api.shareProfile(tree.id, id)}`
    if ($('#inv')) $('#inv').innerHTML = linkBox(url, t(`${who}, voici ton profil dans l’arbre de famille « ${tree.name} » sur Ati. Crée ton compte pour le compléter et ajouter ta famille : ${url}`, `${who}, here’s your profile in our family tree “${tree.name}” on Ati. Create your account to fill it in and add your family: ${url}`))
  } catch (e) { if (!e?.ati) console.error('ati', e); if ($('#inv')) $('#inv').textContent = ''; fail(why(e)) }
}
async function drawMembers() {
  const id = tree.id
  let list
  try { list = await api.members(id) } catch (e) { return fail(why(e)) }
  if (!$('#mem') || tree?.id !== id) return
  const R = ROLE()
  $('#mem').innerHTML = list.map((m) => {
    const who = m.name || m.email || t('Un membre', 'A member')
    const self = m.user_id === user.id
    return `<div class="mem"><span><b>${esc(who)}</b>${self ? ` ${t('(vous)', '(you)')}` : ''}${m.email && m.email !== who ? `<br><small>${esc(m.email)}</small>` : ''}</span>${
      tree.role === 'owner' && !self ? `<select data-role="${esc(m.user_id)}" aria-label="${esc(t(`Accès de ${who}`, `Access for ${who}`))}">${options(Object.entries(R), m.role)}</select><button type="button" class="plain" data-out="${esc(m.user_id)}">${t('Retirer', 'Remove')}</button>` : esc(R[m.role] || '')}</div>`
  }).join('')
}
const SURE = () => t('SUPPRIMER', 'DELETE')
const goneForm = () => {
  form = null
  dialog(`<form id="gf"><h2>${t('Supprimer votre compte ?', 'Delete your account?')}</h2><p style="margin:0">${t('Votre compte sert aussi pour Ouimoove : vous perdrez l’accès à vos billets et à votre mariage.', 'Your account is also your Ouimoove account: you will lose access to your tickets and your wedding.')}</p><p style="margin:0">${t('Un arbre partagé reste à la famille. Un arbre que personne d’autre n’a rejoint est effacé avec ses photos. C’est définitif.', 'A shared tree stays with the family. A tree nobody else has joined is erased with its photos. This can’t be undone.')}</p><label>${t(`Écrivez ${SURE()} pour confirmer`, `Type ${SURE()} to confirm`)}<input id="f-sure" required autocomplete="off" autocapitalize="characters"></label>${bar(t('Supprimer mon compte', 'Delete my account'))}</form>`, '#f-sure')
}
function confirmForm(kind, title, text, label) {
  dialog(`<form id="cf" data-kind="${kind}"><h2>${esc(title)}</h2><p style="margin:0">${esc(text)}</p>${kind === 'kill' ? `<label>${t('Écrivez le nom de l’arbre pour confirmer', 'Type the tree’s name to confirm')}<input id="f-sure" required autocomplete="off" placeholder="${esc(tree.name)}"></label>` : ''}${bar(label)}</form>`)
}

async function refreshTrees(want) {
  const uid = user?.id
  const list = await api.listTrees()
  if (user?.id !== uid) return
  trees = list
  failed = false
  const id = want || tree?.id || store.get('ati_tree')
  await openTree(trees.find((x) => x.id === id) || trees[0] || null)
}
async function openTree(next) {
  if (next && tree?.id === next.id && loaded && tree.role !== 'guest') { tree = next; if (!demo) render(); return }
  unwatch?.()
  unwatch = null
  tree = next
  loaded = false
  sel = null
  fitted = false
  query = ''
  signed = {}
  claims = null
  added = null
  later = false
  setPeople({})
  if (next?.role !== 'guest') store.set('ati_tree', next?.id || null)
  render()
  if (!next) return
  await reload()
  if (tree !== next || next.role === 'guest') return
  let first = true
  unwatch = api.watchPeople(next.id, (id, data) => {
    if (tree?.id !== next.id || demo) return
    if (data) setPeople({ ...people, [id]: data })
    else { const { [id]: _, ...rest } = people; setPeople(rest) }
    render()
    signPhotos()
  }, () => { if (first) first = false; else reload().catch(() => {}) }) // catch up after a lost connection
}
const keepClaims = (rows) => { claims = rows && Object.fromEntries(rows.map((r) => [r.person_id, r])) }
async function loadClaims() {
  const seen = tree
  const rows = await api.claims(seen.id).catch(() => null)
  if (tree === seen) keepClaims(rows)
}
async function reload() {
  const id = tree?.id
  if (!id || demo) return
  const seen = tree
  let p
  if (guest()) {
    p = (await api.viewTree(invite?.token))?.people
    if (!p) { forget(); await openTree(null); toast(why('ati_bad_invite')); return }
  } else {
    const got = await Promise.all([api.loadPeople(id), api.claims(id).catch(() => null), api.mine(id).catch(() => null)])
    p = got[0]
    if (tree === seen) { keepClaims(got[1]); added = got[2] && new Set(got[2]) }
  }
  if (tree !== seen || demo) return
  setPeople(p)
  if (!loaded) view = asked() // an empty tree always shows as the tree, so go back to the page in the address
  loaded = true
  failed = false
  render()
  signPhotos()
}
const start = (want) => refreshTrees(want).catch((e) => { console.error('ati', e); if (!loaded) failed = true; if (!demo) render() })

function leaveExample() {
  if (!demo) return
  demo = null
  sel = null
  fitted = false
  setPeople({})
  if (tree) { loaded = false; render(); reload().catch(() => { failed = true; render() }) } else render()
}

/* ---------- events ---------- */
const CLICK = {
  up: () => authForm('up'),
  in: () => authForm('in'),
  first: () => edit({ self: true }),
  newtree: () => nameForm('tf', t('Votre arbre de famille', 'Your family tree')),
  retry: () => { failed = false; render(); start() },
  demo: () => { demo = { me: EXAMPLE_ME }; sel = null; fitted = false; setPeople(example(t)); render() },
}
$('#emptyB').onclick = (e) => CLICK[e.target.closest('button')?.id]?.()
$('#note button').onclick = () => { if (demo) leaveExample(); else if (guest()) authForm(tree.person ? 'up' : 'in'); else { later = true; render() } }
$('#acct').onclick = account
$('#lang').onclick = () => {
  setLang(lang === 'en' ? 'fr' : 'en')
  clearList()
  if (demo) setPeople(example(t))
  render()
}
$('#pick').onchange = (e) => openTree(trees.find((x) => x.id === e.target.value)).catch((x) => { console.error('ati', x); failed = true; render() })
$('#add').onclick = () => edit({})
$('#fit').onclick = () => fit()
const step = (f) => { const r = room(); zoom(f, r.w / 2, r.h / 2); move(true) }
$('#zin').onclick = () => step(1.35)
$('#zout').onclick = () => step(1 / 1.35)
window.addEventListener('hashchange', route)

const dlg = $('#dlg')
dlg.addEventListener('close', () => {
  // Photos uploaded or replaced in this form and not used any more go away.
  if (form && !demo) { const keep = form.keep || []; dropPhotos([...form.added, ...(form.trash || [])].filter((i) => (form.keep ? !keep.includes(i) : true))) }
  form = null
  dlg.innerHTML = ''
})
dlg.addEventListener('submit', (e) => {
  e.preventDefault()
  const f = e.target
  busy($('#save'), async () => {
    if (f.id === 'pf') return savePerson()
    if (f.id === 'af') return submitAuth(f.dataset.mode)
    if (f.id === 'ok') return dlg.close()
    if (f.id === 'gf') {
      if ($('#f-sure').value.trim().toUpperCase() !== SURE()) throw problem(t(`Écrivez ${SURE()} pour confirmer.`, `Type ${SURE()} to confirm.`))
      const refused = await api.auth.remove()
      if (refused) throw problem(refused === 'delete-account' ? t('Suppression impossible pour le moment. Réessayez.', 'Couldn’t delete it right now. Try again.') : refused)
      dlg.close()
      return toast(t('Compte supprimé', 'Account deleted'))
    }
    if (f.id === 'tf' || f.id === 'rf') {
      const name = $('#f-tree').value.trim()
      if (!name) throw problem(t('Ajoutez un nom.', 'Add a name.'))
      let id = tree?.id
      if (f.id === 'tf') id = await api.createTree(name)
      else await api.renameTree(id, name)
      dlg.close()
      return start(id)
    }
    if (f.id === 'cf') {
      const { id } = tree
      if (f.dataset.kind === 'kill') {
        if ($('#f-sure').value.trim() !== tree.name) throw problem(t('Le nom ne correspond pas.', 'That name doesn’t match.'))
        await api.deleteTree(id)
      } else await api.removeMember(id, user.id)
      dlg.close()
      await openTree(null)
      return start()
    }
  })
})
dlg.addEventListener('input', (e) => {
  if (e.target.id === 'f-zoom') zoomTo(+e.target.value)
  if (e.target.id === 'f-name' && form && !form.photo) thumbs() })
dlg.addEventListener('change', async (e) => {
  const el = e.target
  if (el.id === 'f-gone' || el.id === 'f-ex') sync()
  if (el.dataset.role) {
    if (el.value === 'owner') toast(t('Cette personne pourra tout gérer, y compris supprimer l’arbre.', 'This person can now manage everything, including deleting the tree.'))
    await busy(el, () => api.setRole(tree.id, el.dataset.role, el.value))
    if ($('#mem')) drawMembers()
  }
  if (el.id === 'f-photo' || el.id === 'f-more') {
    const f = form
    const b = $('#save')
    b.disabled = true
    b.textContent = t('Ajout de la photo', 'Adding photo')
    try {
      for (const file of [...el.files]) {
        const id = await upload(file)
        if (form !== f) { dropPhotos([id]); return }
        f.added.push(id)
        if (el.id === 'f-photo') { f.photo = id; f.crop = null }
        else f.photos.push(id)
        thumbs()
      }
    } catch (x) { if (!x?.ati) console.error('ati', x); if (form === f) fail(why(x)) } finally {
      el.value = ''
      if (form === f) { b.disabled = false; sync() }
    }
  }
})
{ // Drag or pinch the profile photo inside its circle.
  const pt = new Map()
  dlg.addEventListener('pointerdown', (e) => {
    const ph = e.target.closest('#ph.on')
    if (!ph) return
    e.preventDefault()
    ph.focus({ preventScroll: true })
    ph.setPointerCapture(e.pointerId)
    pt.set(e.pointerId, { x: e.clientX, y: e.clientY })
  })
  dlg.addEventListener('pointermove', (e) => {
    const o = pt.get(e.pointerId)
    const f = o && form && frame()
    if (!f) return
    const n = { x: e.clientX, y: e.clientY }
    let c = dragCrop(form.crop, (n.x - o.x) / pt.size, (n.y - o.y) / pt.size, f)
    if (pt.size === 2) {
      const q = [...pt].find(([k]) => k !== e.pointerId)[1]
      const d = Math.hypot(o.x - q.x, o.y - q.y)
      if (d > 0) c = zoomCrop(c, c.z * Math.hypot(n.x - q.x, n.y - q.y) / d, f)
    }
    pt.set(e.pointerId, n)
    aim(c)
  })
  for (const x of ['pointerup', 'pointercancel', 'lostpointercapture']) dlg.addEventListener(x, (e) => pt.delete(e.pointerId))
  dlg.addEventListener('wheel', (e) => {
    if (!e.target.closest('#ph.on')) return
    e.preventDefault()
    zoomTo(cropAt(form.crop).z * Math.exp(-e.deltaY * 0.002))
  }, { passive: false })
  dlg.addEventListener('keydown', (e) => {
    if (e.target.id !== 'ph') return
    const m = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key]
    const f = frame()
    if (m && f) aim(dragCrop(form.crop, ...m, f))
    else if (e.key === '+' || e.key === '=') zoomTo(cropAt(form.crop).z * 1.1)
    else if (e.key === '-') zoomTo(cropAt(form.crop).z / 1.1)
    else return
    e.preventDefault()
  })
}
dlg.addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) return
  const d = b.dataset
  if (b.id === 'cancel') dlg.close()
  if (b.id === 'nophoto') { form.photo = ''; form.crop = null; thumbs() }
  if (d.drop) { form.photos.splice(+d.drop, 1); thumbs() }
  if (d.cut) busy(b, () => cut(d.cut, d.t))
  if (b.id === 'rm') busy(b, removePerson)
  if (d.auth) authForm(d.auth)
  if (b.id === 'google') busy(b, async () => { if (invite) store.set('ati_invite', invite.token); await api.auth.google(back()) })
  if (b.id === 'ren') nameForm('rf', t('Renommer l’arbre', 'Rename tree'), tree.name)
  if (b.id === 'new') nameForm('tf', t('Nouvel arbre', 'New tree'))
  if (b.id === 'out') { dlg.close(); api.auth.signOut() }
  if (b.id === 'gone') goneForm()
  if (b.id === 'kill') confirmForm('kill', t('Supprimer cet arbre ?', 'Delete this tree?'), t('Toutes les personnes, histoires et photos seront effacées pour tout le monde. C’est définitif.', 'Every person, story and photo will be erased for everyone. This can’t be undone.'), t('Supprimer', 'Delete'))
  if (b.id === 'leave') confirmForm('leave', t('Quitter cet arbre ?', 'Leave this tree?'), t('Il vous faudra une nouvelle invitation pour revenir.', 'You’ll need a new invitation to come back.'), t('Quitter', 'Leave'))
  if (d.out) busy(b, async () => { await api.removeMember(tree.id, d.out); $('#inv').innerHTML = ''; toast(t('Accès retiré. Les anciens liens d’invitation ne marchent plus.', 'Access removed. Earlier invitation links no longer work.')); await drawMembers() })
  if (d.inv) {
    busy(b, async () => {
      const url = `${HOME}?invite=${await api.createInvite(tree.id, d.inv)}`
      if (!$('#inv')) return
      const msg = t(`Rejoins l’arbre de famille « ${tree.name} » sur Ati : ${url}`, `Join our family tree “${tree.name}” on Ati: ${url}`)
      $('#inv').innerHTML = `${linkBox(url, msg)}<p class="hint" style="margin:8px 0 0">${t('Un nouveau lien du même type remplace l’ancien.', 'Making a new link of the same kind replaces the old one.')}</p>`
    })
  }
  if (b.id === 'copy') navigator.clipboard.writeText($('#lnk').value).then(() => toast(t('Lien copié', 'Link copied')), () => $('#lnk').select())
})
$('#big').onclick = () => $('#big').close()
$('#panel').addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) return
  const d = b.dataset
  if (b.id === 'close') close()
  if (d.new) edit({ rel: d.new, of: sel, sex: d.sex })
  if (d.is) { const id = sel; patch(id, { sex: d.is }).then(render, (x) => { console.error('ati', x); toast(why(x)) }) }
  if (d.do === 'share') shareProfile(sel)
  if (d.pic) { $('#big').innerHTML = `<img src="${esc(src(d.pic))}" alt=""><button>${t('Fermer', 'Close')}</button>`; $('#big').showModal() }
  if (d.do === 'edit') edit({ id: sel })
  if (d.do === 'show') { window.history.replaceState(null, '', '#arbre'); const id = sel; route(); centre(id) }
  if (d.do === 'free') busy(b, async () => { await api.release(tree.id, sel); await loadClaims(); render(); toast(t('Profil libéré', 'Profile released')) })
  if (d.do === 'me' && guest()) { if (!tree.person) store.set('ati_claim', sel); authForm('up') } // claimed right after signing in
  else if (d.do === 'me') {
    const on = sel !== me()
    busy(b, async () => { await saveMe(on ? sel : null); render(); if (on) toast(canEdit() ? t('Chaque profil montre maintenant son lien avec vous', 'Every profile now shows how they’re related to you') : t('C’est votre profil : vous pouvez le modifier', 'This is your profile: you can edit it now')) })
  }
})
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sel && !dlg.open && !$('#big').open) close() })
// Android app: Back closes the photo, the form or the profile before anything else.
startNativeApp(() => {
  if ($('#big').open) $('#big').close()
  else if (dlg.open) dlg.close()
  else if (sel) close()
  else return false
  return true
})
onAppSignIn((failed) => { if (failed) toast(t('Connexion Google impossible. Réessayez.', 'Google sign-in failed. Try again.')) })

// Drag, pinch and wheel on the tree. A press that moves is not a click.
let moved = false
$('main').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b && !moved) open(b.dataset.open) })
{
  const T = $('#tree')
  const pt = new Map()
  let s = null
  const at = (e) => { const r = T.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  T.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#tools,#empty')) return
    if (!pt.size) moved = false
    pt.set(e.pointerId, at(e))
    s = at(e)
  })
  window.addEventListener('pointermove', (e) => {
    const o = pt.get(e.pointerId)
    if (!o) return
    const n = at(e)
    if (!moved && Math.hypot(n.x - s.x, n.y - s.y) < 5) return
    if (!moved) { moved = true; T.classList.add('drag') }
    if (pt.size === 2) {
      const q = [...pt].find(([k]) => k !== e.pointerId)[1]
      const d = Math.hypot(o.x - q.x, o.y - q.y)
      if (d > 0) zoom(Math.hypot(n.x - q.x, n.y - q.y) / d, (n.x + q.x) / 2, (n.y + q.y) / 2)
    }
    cam.x += (n.x - o.x) / pt.size
    cam.y += (n.y - o.y) / pt.size
    pt.set(e.pointerId, n)
    move()
  })
  const end = (e) => { pt.delete(e.pointerId); if (!pt.size) { T.classList.remove('drag'); setTimeout(() => { if (!pt.size) moved = false }) } }
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
  T.addEventListener('wheel', (e) => {
    if (e.target.closest('#empty')) return
    e.preventDefault()
    const l = at(e)
    zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), l.x, l.y)
    move()
  }, { passive: false })
  T.addEventListener('scroll', () => { T.scrollTop = 0; T.scrollLeft = 0 })
  T.addEventListener('focusin', (e) => { if (e.target.matches('.node:focus-visible') && !pt.size) centre(e.target.dataset.open) })
  new ResizeObserver(() => { if (fitted && !sel && T.clientWidth && T.clientWidth !== fitW) firstView() }).observe(T)
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && loaded && !unwatch && !dlg.open) reload().catch(() => {}) })

/* ---------- start ---------- */
function forget() { invite = null; store.set('ati_invite', null) }
{
  const params = new URLSearchParams(window.location.search)
  const token = params.get('invite') || store.get('ati_invite')
  if (params.has('invite')) { // keep the secret out of the address bar and history
    params.delete('invite')
    const q = params.toString()
    window.history.replaceState(null, '', window.location.pathname + (q ? `?${q}` : '') + window.location.hash)
  }
  if (token) { invite = { token, tree_name: 'Ati' }; store.set('ati_invite', token) }
  const looked = token
    ? api.inviteInfo(token).then((r) => { if (r) invite = { token, ...r }; else { forget(); toast(why('ati_bad_invite')) } }, () => {})
    : Promise.resolve()

  route()
  api.auth.watch(async (u, event) => {
    const changed = !ready || u?.id !== user?.id
    if (event === 'PASSWORD_RECOVERY') authForm('reset')
    if (!changed) return
    await looked
    user = u
    ready = true
    if (event === 'SIGNED_IN' && dlg.open && $('#af') && $('#af').dataset.mode !== 'reset') dlg.close()
    trees = null
    if (u && (demo || guest())) { demo = null; tree = null; loaded = false; sel = null; claims = null; added = null; signed = {}; setPeople({}) }
    if (!u && invite && !demo) {
      const r = await api.viewTree(invite.token).catch(() => null)
      if (!user && r) { await openTree({ id: r.id, name: r.name, role: 'guest', me: null, person: r.person || null }).catch(() => { failed = true; render() }); if (guest() && r.person) open(r.person); return }
    }
    if (!u) { if (!demo) { await openTree(null); setPeople({}); render() } else { unwatch?.(); unwatch = null; tree = null } return }
    render()
    let want
    if (invite) {
      try { want = await api.acceptInvite(invite.token); forget(); toast(t('Bienvenue dans l’arbre', 'Welcome to the tree')) } catch (e) { if (/ati_bad_invite/.test(e?.message)) forget(); toast(why(e)) }
    }
    if (user?.id !== u.id) return
    await start(want)
    const mine = store.get('ati_claim') // chosen before signing in
    store.set('ati_claim', null)
    if (want && me() && F.has(me())) { // the link was for this person's own profile
      open(me())
      toast(added ? t('Voici votre profil. Complétez-le et ajoutez votre famille.', 'This is your profile. Fill it in and add your family.') : t('Bienvenue dans l’arbre', 'Welcome to the tree'))
    } else if (want && mine && claims && !me() && F.has(mine)) {
      try { await saveMe(mine); open(mine); toast(t('C’est votre profil : vous pouvez le modifier', 'This is your profile: you can edit it now')) } catch (e) { toast(why(e)) }
    }
  })
}
