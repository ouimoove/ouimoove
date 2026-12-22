import { describe, expect, it } from 'vitest'
import { family, layout } from '../ati/family.js'
import { example } from '../ati/example.js'

const people = example((fr, en) => en)
const F = family(people)

describe('Ati relationships', () => {
  const cases = [
    ['cc01', 'Your dad', 'Votre père'], ['aa01', 'Your grandmother', 'Votre grand-mère'],
    ['dd02', 'Your brother', 'Votre frère'], ['ee01', 'Your daughter', 'Votre fille'],
    ['cc03', 'Your aunt', 'Votre tante'], ['dd03', 'Your 1st cousin', 'Votre cousin germain'],
    ['dd04', 'Your partner', 'Votre partenaire'], ['cc04', 'Partner of your aunt', 'Partenaire de votre tante'],
  ]
  it.each(cases)('%s is %s', (id, en, fr) => {
    expect(F.relation('dd01', id, 'en')).toBe(en)
    expect(F.relation('dd01', id, 'fr')).toBe(fr)
  })
  it('handles removed cousins, nieces and strangers', () => {
    expect(F.relation('ee01', 'dd03', 'en')).toBe('Your 1st cousin once removed')
    expect(F.relation('dd02', 'ee01', 'en')).toBe('Your niece')
    expect(F.relation('dd03', 'ee01', 'fr')).toBe('Votre cousine germaine (1 génération d’écart)')
    expect(F.relation('dd03', 'bb01', 'en')).toBe('')
  })
  it('stays neutral when it was not said', () => {
    const G = family({ a: { name: 'A', parents: ['b'] }, b: { name: 'B', parents: ['c'] }, c: { name: 'C' }, d: { name: 'D', parents: ['c'] } })
    expect(G.relation('a', 'b', 'en')).toBe('Your parent')
    expect(G.relation('a', 'd', 'fr')).toBe('Votre oncle ou tante')
    expect(G.relation('c', 'a', 'fr')).toBe('Votre petit-enfant')
  })
  it('ignores links to people who were removed', () => {
    const { cc01: _, ...rest } = people
    expect(family(rest).parents('dd01')).toEqual(['cc02'])
  })
})

const check = (p) => {
  const { pos } = layout(p)
  const G = family(p)
  const ids = Object.keys(p)
  expect(Object.keys(pos).sort()).toEqual(ids.sort())
  ids.forEach((i) => {
    expect(Number.isFinite(pos[i].x)).toBe(true)
    G.parents(i).forEach((q) => expect(pos[q].y).toBeLessThan(pos[i].y))
  })
  const rows = {}
  ids.forEach((i) => (rows[pos[i].y] ??= []).push(pos[i].x))
  Object.values(rows).forEach((r) => r.sort((a, b) => a - b).forEach((x, i) => i && expect(x - r[i - 1]).toBeGreaterThan(149)))
}
describe('Ati tree layout', () => {
  it('places everyone without overlap', () => check(people))
  it('copes with an empty tree and one person', () => { expect(layout({}).pos).toEqual({}); check({ a: { name: 'A' } }) })
  it('copes with random families of 400 quickly', () => {
    let s = 7
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
    const p = {}
    for (let i = 0; i < 400; i++) {
      const pick = () => `n${Math.floor(rnd() * i)}`
      p[`n${i}`] = { name: `N${i}`, by: 1800 + Math.floor(i / 2), parents: i && rnd() < 0.7 ? [...new Set([pick(), ...(rnd() < 0.7 ? [pick()] : [])])] : [], partners: i && rnd() < 0.2 ? [pick()] : [] }
    }
    const t0 = performance.now()
    check(p)
    expect(performance.now() - t0).toBeLessThan(5000)
  })
})
