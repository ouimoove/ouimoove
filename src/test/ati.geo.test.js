import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { project, readCities } from '../ati/geo.js'

const find = readCities(readFileSync('public/ati/cities.txt', 'utf8'))
describe('Ati places', () => {
  it.each([
    ['Lomé, Togo', 'TG', 6.1], ['lome', 'TG', 6.1], ['Kpalimé', 'TG', 6.9], ['Accra, Ghana', 'GH', 5.6], ['Londres', 'GB', 51.5],
    ['Paris', 'FR', 48.9], ['Paris, TX', 'US', 33.7], ['Atlanta, Georgia', 'US', 33.8], ['Tbilisi, Géorgie', 'GE', 41.7],
    ['Washington, DC', 'US', 38.9], ['Toronto, CA', 'CA', 43.7], ['Lomé Togo', 'TG', 6.1], ['lome togo', 'TG', 6.1], ['Houston TX', 'US', 29.8], ['New York USA', 'US', 40.7], ['Abidjan Cote d\'Ivoire', 'CI', 5.4], ['Abidjan, Côte d’Ivoire', 'CI', 5.4], ['Chicago, Illinois, États-Unis', 'US', 41.9],
  ])('finds %s', (place, cc, lat) => {
    const r = find(place)
    expect(r.cc).toBe(cc)
    expect(r.exact).toBe(true)
    expect(Math.abs(r.lat - lat)).toBeLessThan(0.3)
  })
  it('falls back to the country, and admits when it does not know', () => {
    expect(find('Petit village, Togo')).toMatchObject({ cc: 'TG', exact: false })
    expect(find('Chez maman')).toBeNull()
    expect(find('Chez ma')).toBeNull()
    expect(find('Petit village Togo')).toMatchObject({ cc: 'TG', exact: false })
    expect(find('')).toBeNull()
  })
  it('reads a file saved with Windows line endings', () => {
    const crlf = readCities('#US|37|-92\r\nParis|33.66|-95.56|25|TX\r\n')
    expect(crlf('Paris, TX')).toMatchObject({ cc: 'US', exact: true })
  })
  it('lines up with the drawn map', () => { // values from d3-geo, which drew it
    expect(project(6.13, 1.22)[0]).toBeCloseTo(1006.766, 2)
    expect(project(-33.87, 151.2)[1]).toBeCloseTo(718.487, 2)
  })
})
