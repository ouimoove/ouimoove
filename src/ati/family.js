// Pure family logic: who is related to whom, and where everyone sits on the
// tree. `people` is { id: { name, by, parents: [ids], partners: [ids] } }.
// Links to people who are no longer in the tree are ignored.
export const arr = (v) => (Array.isArray(v) ? v : [])

const nth = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th')
const rep = (n, w) => w.repeat(Math.max(0, n))

// s is 'f', 'm' or '' (not said) for the person being described.
const by = (s, f, m, either) => (s === 'f' ? f : s === 'm' ? m : either)
const WORDS = {
  en: {
    up: (n, s) => (n === 1 ? by(s, 'mom', 'dad', 'parent') : rep(n - 2, 'great-') + by(s, 'grandmother', 'grandfather', 'grandparent')),
    down: (n, s) => (n === 1 ? by(s, 'daughter', 'son', 'child') : rep(n - 2, 'great-') + by(s, 'granddaughter', 'grandson', 'grandchild')),
    sibling: (s) => by(s, 'sister', 'brother', 'sibling'),
    half: (s) => by(s, 'half-sister', 'half-brother', 'half-sibling'),
    aunt: (n, s) => { const g = rep(n - 1, 'great-'); return by(s, `${g}aunt`, `${g}uncle`, `${g}aunt or ${g}uncle`) },
    niece: (n, s) => { const g = rep(n - 1, 'great-'); return by(s, `${g}niece`, `${g}nephew`, `${g}niece or ${g}nephew`) },
    cousin: (d, m) => `${nth(d)} cousin${m ? (m === 1 ? ' once removed' : m === 2 ? ' twice removed' : ` ${m} times removed`) : ''}`,
    your: (w) => `Your ${w}`,
    partner: 'Your partner',
    viaMine: (w) => `Your partner's ${w}`,
    viaTheirs: (w) => `Partner of your ${w}`,
  },
  fr: {
    up: (n, s) => (n === 1 ? by(s, 'mère', 'père', 'parent') : rep(n - 2, 'arrière-') + by(s, 'grand-mère', 'grand-père', 'grand-parent')),
    down: (n, s) => (n === 1 ? by(s, 'fille', 'fils', 'enfant') : rep(n - 2, 'arrière-') + by(s, 'petite-fille', 'petit-fils', 'petit-enfant')),
    sibling: (s) => by(s, 'sœur', 'frère', 'frère ou sœur'),
    half: (s) => by(s, 'demi-sœur', 'demi-frère', 'demi-frère ou demi-sœur'),
    aunt: (n, s) => {
      if (n === 1) return by(s, 'tante', 'oncle', 'oncle ou tante')
      const g = rep(n - 2, 'arrière-')
      return by(s, `${g}grand-tante`, `${g}grand-oncle`, `${g}grand-oncle ou ${g}grand-tante`)
    },
    niece: (n, s) => {
      if (n === 1) return by(s, 'nièce', 'neveu', 'neveu ou nièce')
      const g = rep(n - 2, 'arrière-')
      return by(s, `${g}petite-nièce`, `${g}petit-neveu`, `${g}petit-neveu ou ${g}petite-nièce`)
    },
    cousin: (d, m, s) => (d === 1 ? by(s, 'cousine germaine', 'cousin germain', 'cousin(e) germain(e)')
      : by(s, 'cousine', 'cousin', 'cousin(e)') + (d === 2 ? by(s, ' issue', ' issu', ' issu(e)') + ' de germain' : ` au ${d}e degré`))
      + (m ? ` (${m} génération${m > 1 ? 's' : ''} d’écart)` : ''),
    your: (w) => `Votre ${w}`,
    partner: 'Votre partenaire',
    viaMine: (w) => `${w[0].toUpperCase()}${w.slice(1)} de votre partenaire`,
    viaTheirs: (w) => `Partenaire de votre ${w}`,
  },
}

export function family(people) {
  const has = (id) => Object.prototype.hasOwnProperty.call(people, id)
  const byBirth = (a, b) => (+people[a].by || 9999) - (+people[b].by || 9999)
    || (+people[a].bm || 0) - (+people[b].bm || 0) || (people[a].at || 0) - (people[b].at || 0) || (a < b ? -1 : 1)
  const parents = (id) => arr(people[id]?.parents).filter(has)

  const kidsOf = {}
  const partnersOf = {}
  const pair = (a, b) => { if (a !== b) { (partnersOf[a] ??= new Set()).add(b); (partnersOf[b] ??= new Set()).add(a) } }
  for (const id of Object.keys(people)) {
    const q = parents(id)
    q.forEach((p) => (kidsOf[p] ??= []).push(id))
    if (q.length > 1) pair(q[0], q[1]) // two parents of one child are drawn as a couple
    arr(people[id].partners).filter(has).forEach((p) => pair(id, p))
  }
  Object.values(kidsOf).forEach((k) => k.sort(byBirth))
  const kids = (id) => kidsOf[id] || []
  const partners = (id) => [...(partnersOf[id] || [])]
  const siblings = (id) => [...new Set(parents(id).flatMap(kids))].filter((k) => k !== id).sort(byBirth)

  // id → number of generations up, starting with the person at 0
  const ancestors = (id) => {
    const m = new Map([[id, 0]])
    const q = [id]
    while (q.length) {
      const c = q.shift()
      for (const p of parents(c)) if (!m.has(p)) { m.set(p, m.get(c) + 1); q.push(p) }
    }
    return m
  }

  function blood(a, b, lang) {
    const A = ancestors(a)
    const B = ancestors(b)
    let best = null
    for (const [k, x] of A) if (B.has(k) && (!best || x + B.get(k) < best[0] + best[1])) best = [x, B.get(k)]
    if (!best) return ''
    const [x, y] = best
    const w = WORDS[lang]
    const s = people[b].sex
    if (!y) return w.up(x, s)
    if (!x) return w.down(y, s)
    if (x === 1 && y === 1) {
      const p = parents(a)
      const q = parents(b)
      return p.length > 1 && q.length > 1 && p.filter((z) => q.includes(z)).length === 1 ? w.half(s) : w.sibling(s)
    }
    if (y === 1) return w.aunt(x - 1, s)
    if (x === 1) return w.niece(y - 1, s)
    return w.cousin(Math.min(x, y) - 1, Math.abs(x - y), s)
  }

  // What `other` is to `me`, as a full phrase, or '' when unrelated.
  function relation(me, other, lang = 'en') {
    if (me === other || !has(me) || !has(other)) return ''
    const w = WORDS[lang]
    const direct = blood(me, other, lang)
    if (direct) return w.your(direct)
    if (partners(me).includes(other)) return w.partner
    for (const p of partners(me)) { const r = blood(p, other, lang); if (r) return w.viaMine(r) }
    for (const p of partners(other)) { const r = blood(me, p, lang); if (r) return w.viaTheirs(r) }
    return ''
  }

  return { has, byBirth, parents, kids, partners, siblings, ancestors, blood, relation }
}

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length

// Rows are generations; couples sit side by side as one block; blocks are
// pulled towards their parents and children until the rows settle.
export function layout(people, F = family(people)) {
  const W = 150
  const GAP = 36
  const H = 250
  const ids = Object.keys(people).sort(F.byBirth)
  if (!ids.length) return { pos: {}, unions: [], F }

  const gen = {}
  for (const root of ids) {
    if (root in gen) continue
    gen[root] = 0
    const q = [root]
    const see = (k, g) => { if (!(k in gen)) { gen[k] = g; q.push(k) } }
    while (q.length) {
      const c = q.shift()
      F.partners(c).forEach((k) => see(k, gen[c]))
      F.parents(c).forEach((k) => see(k, gen[c] - 1))
      F.kids(c).forEach((k) => see(k, gen[c] + 1))
    }
  }
  for (let n = 0, changed = true; changed && n <= ids.length; n++) {
    changed = false
    for (const c of ids) for (const p of F.parents(c)) if (gen[c] <= gen[p]) { gen[c] = gen[p] + 1; changed = true }
  }
  const top = ids.reduce((m, i) => Math.min(m, gen[i]), Infinity)

  const block = {}
  const rows = []
  const makeBlock = (id) => {
    const near = (i) => F.partners(i).filter((k) => gen[k] === gen[i])
    const group = new Set([id])
    for (const c of group) near(c).forEach((k) => group.add(k))
    const order = []
    const go = (c) => { if (order.includes(c)) return; order.push(c); near(c).sort((a, b) => near(a).length - near(b).length).forEach(go) }
    go([...group].find((c) => near(c).length <= 1) || id)
    const b = { m: order, w: order.length * W, x: 0 }
    order.forEach((k) => { block[k] = b });
    (rows[gen[id] - top] ??= []).push(b)
  }
  const seen = new Set()
  for (const id of ids) {
    const stack = [id]
    while (stack.length) {
      const c = stack.pop()
      if (seen.has(c)) continue
      seen.add(c)
      if (!block[c]) makeBlock(c)
      const next = [...block[c].m, ...block[c].m.flatMap((m) => [...F.kids(m), ...F.parents(m)])]
      stack.push(...next.filter((k) => !seen.has(k)).reverse())
    }
  }

  const R = rows.filter(Boolean)
  const X = {}
  const slot = (b, i) => W * (i + 0.5) - b.w / 2
  const put = (b) => b.m.forEach((m, i) => { X[m] = b.x + slot(b, i) })
  for (const r of R) { let x = 0; for (const b of r) { b.x = x + b.w / 2; x += b.w + GAP; put(b) } }

  const want = (b, dir) => { // dir: 0 follow parents, 1 follow children, 2 both
    const t = []
    if (dir !== 1) b.m.forEach((m, i) => { const p = F.parents(m); if (p.length) t.push(mean(p.map((k) => X[k])) - slot(b, i)) })
    if (dir !== 0) {
      const c = [...new Set(b.m.flatMap(F.kids))]
      if (c.length) {
        const ps = [...new Set(c.flatMap(F.parents))].filter((k) => b.m.includes(k))
        t.push(mean(c.map((k) => X[k])) - mean(ps.map((k) => slot(b, b.m.indexOf(k)))))
      }
    }
    return t.length ? mean(t) : b.x
  }
  const settle = (r, dir, sort) => {
    for (const b of r) {
      if (sort && b.m.length > 1) {
        const l = F.parents(b.m[0])
        const z = F.parents(b.m[b.m.length - 1])
        if (l.length && z.length && mean(l.map((k) => X[k])) > mean(z.map((k) => X[k]))) b.m.reverse()
      }
      b.t = want(b, dir)
    }
    if (sort) r.sort((a, b) => a.t - b.t)
    // Closest positions to the wanted ones that keep the order and the gaps.
    let off = 0
    const g = []
    r.forEach((b, i) => {
      if (i) off += r[i - 1].w / 2 + GAP + b.w / 2
      b.o = off
      g.push({ s: b.t - off, n: 1 })
      while (g.length > 1 && g[g.length - 2].s / g[g.length - 2].n > g[g.length - 1].s / g[g.length - 1].n) {
        const z = g.pop()
        g[g.length - 1].s += z.s
        g[g.length - 1].n += z.n
      }
    })
    let i = 0
    for (const z of g) for (let n = 0; n < z.n; n++) { const b = r[i++]; b.x = z.s / z.n + b.o; put(b) }
  }
  for (let n = 0; n < 24; n++) {
    const early = n < 12
    R.forEach((r) => settle(r, early ? 0 : 2, early));
    [...R].reverse().forEach((r) => settle(r, early ? 1 : 2, false))
  }

  const pos = {}
  R.forEach((r, g) => r.forEach((b) => b.m.forEach((m) => { pos[m] = { x: X[m], y: g * H, g } })))
  const u = new Map()
  for (const c of ids) {
    const p = F.parents(c)
    if (!p.length) continue
    const k = [...p].sort().join('|')
    if (!u.has(k)) u.set(k, { parents: p, kids: [] })
    u.get(k).kids.push(c)
  }
  return { pos, unions: [...u.values()], F }
}
