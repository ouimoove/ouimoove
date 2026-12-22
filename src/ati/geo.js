// Finds "Lomé, Togo" on the map without asking any outside service: the city
// list is a file of our own, so a family's places never leave Ati.
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/\bst\b\.?/g, 'saint').replace(/\bste\b\.?/g, 'sainte').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

const US = Object.fromEntries('AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming'
  .split(',').flatMap((x) => [[norm(x.slice(0, 2)), x.slice(0, 2)], [norm(x.slice(3)), x.slice(0, 2)]]))
Object.assign(US, { californie: 'CA', floride: 'FL', georgie: 'GA', louisiane: 'LA', pennsylvanie: 'PA', virginie: 'VA' })
const COUNTRY = { usa: 'US', us: 'US', 'u s a': 'US', 'etats unis d amerique': 'US', 'united states of america': 'US', america: 'US', amerique: 'US', uk: 'GB', 'u k': 'GB', england: 'GB', angleterre: 'GB', scotland: 'GB', ecosse: 'GB', wales: 'GB', 'pays de galles': 'GB', 'grande bretagne': 'GB', 'great britain': 'GB', 'cote d ivoire': 'CI', 'ivory coast': 'CI', rdc: 'CD', drc: 'CD', congo: 'CG', 'congo brazzaville': 'CG', 'congo kinshasa': 'CD', hollande: 'NL', holland: 'NL', uae: 'AE', emirats: 'AE', dubai: 'AE', swaziland: 'SZ', 'republique tcheque': 'CZ', 'czech republic': 'CZ', turkey: 'TR', turquie: 'TR', 'cape verde': 'CV', 'cap vert': 'CV' }
delete COUNTRY.dubai // a city people name on its own
// Cities whose usual French or English name differs from the one in the list.
const NAMES = Object.fromEntries('londres london,bruxelles brussels,geneve geneva,new york new york city,nyc new york city,washington dc washington d c,washington washington d c,la los angeles,philadelphie philadelphia,la nouvelle orleans new orleans,nouvelle orleans new orleans,lisbonne lisbon,barcelone barcelona,rome rome,milan milan,turin turin,venise venice,naples naples,vienne vienna,varsovie warsaw,moscou moscow,pekin beijing,le caire cairo,caire cairo,alger algiers,tanger tangier,copenhague copenhagen,athenes athens,munich munich,cologne koeln,koln koeln,francfort frankfurt am main,frankfurt frankfurt am main,hambourg hamburg,anvers antwerpen,antwerp antwerpen,gand gent,ghent gent,bruges brugge,la haye the hague,bale basel,berne bern,lucerne luzern,edimbourg edinburgh,douvres dover,dublin dublin,prague prague,bucarest bucharest,sao paulo sao paulo,mexico mexico city,la havane havana,le cap cape town,addis abeba addis ababa,addis addis ababa,djedda jeddah,la mecque mecca,seoul seoul,singapour singapore,montreal montreal,quebec quebec,ville de quebec quebec,yaounde yaounde,saint louis saint louis,koumassi kumasi,porto novo porto novo'
  .split(',').map((x) => { // "from words|to words": the split is where the pair first maps
    const w = x.split(' ')
    const two = { 'new york new york city': 2, 'washington dc washington d c': 2, 'la los angeles': 1, 'la nouvelle orleans new orleans': 3, 'nouvelle orleans new orleans': 2, 'le caire cairo': 2, 'la haye the hague': 2, 'sao paulo sao paulo': 2, 'la havane havana': 2, 'le cap cape town': 2, 'addis abeba addis ababa': 2, 'la mecque mecca': 2, 'ville de quebec quebec': 3, 'saint louis saint louis': 2, 'porto novo porto novo': 2 }[x] || 1
    return [w.slice(0, two).join(' '), w.slice(two).join(' ')]
  }))

export function readCities(text) {
  const cities = new Map() // normalised name → [{ cc, lat, lon, pop, state }]
  const middle = {} // country → where most of its people live
  const states = {} // US state → its largest city
  let cc = ''
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue
    const f = line.split('|')
    if (line[0] === '#') { cc = f[0].slice(1); middle[cc] = [+f[1], +f[2]]; continue }
    const k = norm(f[0])
    const c = { cc, lat: +f[1], lon: +f[2], pop: +f[3], state: f[4] || '' }
    if (c.state && !(states[c.state]?.pop >= c.pop)) states[c.state] = c
    if (cities.has(k)) cities.get(k).push(c)
    else cities.set(k, [c])
  }
  const countries = { ...COUNTRY }
  for (const l of ['fr', 'en']) {
    let names = null
    try { names = new Intl.DisplayNames([l], { type: 'region' }) } catch { /* very old browser: aliases only */ }
    if (names) for (const c of Object.keys(middle)) { try { countries[norm(names.of(c))] ??= c } catch { /* unknown code */ } }
  }

  // → { lat, lon, cc, exact } or null. exact is false when only the country
  // was recognised.
  const look = (place) => {
    const parts = String(place || '').split(/[,;/()\n]|\s[-–]\s/).map(norm).filter(Boolean)
    if (!parts.length) return null
    let country = ''
    let state = ''
    const rest = parts.filter((p, i) => {
      if (i && US[p] && !country) { state = US[p]; return !(state || country) }
      if (!country && countries[p] && (i || parts.length === 1)) { country = countries[p]; return false }
      return true
    })
    // "Atlanta, Georgia" is a state, "Tbilisi, Georgia" a country.
    const pick = (test) => {
      for (const p of rest) {
        const hits = (cities.get(p) || []).concat(NAMES[p] ? cities.get(NAMES[p]) || [] : []).filter(test)
        if (hits.length) return hits.reduce((a, b) => (b.pop > a.pop ? b : a))
      }
      return null
    }
    const asCountry = parts.slice(1).map((p) => countries[p]).find(Boolean)
    const hit = (state && pick((c) => c.cc === 'US' && c.state === state))
      || (state === 'CA' && pick((c) => c.cc === 'CA')) // "Toronto, CA"
      || ((country || asCountry) && pick((c) => c.cc === (country || asCountry)))
      || (!country && !state && pick(() => true))
    if (hit) return { lat: hit.lat, lon: hit.lon, cc: hit.cc, exact: true }
    if (state && states[state]) return { lat: states[state].lat, lon: states[state].lon, cc: 'US', exact: false }
    const only = country || (state ? 'US' : asCountry) || countries[parts[parts.length - 1]]
    return only && middle[only] ? { lat: middle[only][0], lon: middle[only][1], cc: only, exact: false } : null
  }
  return function find(place) {
    const r = look(place)
    if (r?.exact) return r
    // "Lomé Togo", without the comma: does it end with a country or a state?
    const w = String(place || '').trim().split(/[\s,;]+/)
    let near = r
    for (let i = w.length - 1; i > 0; i--) {
      const end = norm(w.slice(i).join(' '))
      if (!countries[end] && !US[end]) continue
      const q = look(`${w.slice(0, i).join(' ')}, ${end}`)
      if (q?.exact) return q
      if (countries[end]) near ??= q
    }
    return near
  }
}

// Natural Earth projection onto the 2000 × 1000 sheet world.txt is drawn on.
const K = 1000 / (Math.PI * 0.8707)
export function project(lat, lon) {
  const l = lon * Math.PI / 180
  const p = lat * Math.PI / 180
  const a = p * p
  const b = a * a
  return [
    1000 + K * l * (0.8707 - 0.131979 * a + b * (-0.013791 + b * (0.003971 * a - 0.001529 * b))),
    500 - K * p * (1.007226 + a * (0.015085 + b * (-0.044475 + 0.028874 * a - 0.005916 * b))),
  ]
}

let ready
export const loadGeo = () => (ready ??= Promise.all(['/ati/cities.txt', '/ati/world.txt'].map(async (u) => {
  const r = await fetch(u)
  if (!r.ok) throw new Error(`map ${r.status}`)
  return r.text()
})).then(([c, w]) => { const [land, borders] = w.split(/\r?\n/); return { find: readCities(c), land, borders } })
  .catch((e) => { ready = null; throw e }))
