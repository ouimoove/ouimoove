import { describe, expect, it } from 'vitest'
import { cropAt, cropCss, dragCrop, zoomCrop } from '../ati/crop.js'

const f = { box: 160, w: 2000, h: 1000 }
describe('Ati photo position', () => {
  it('follows the finger exactly', () => {
    const c = dragCrop({ z: 2, x: 0.5, y: 0.5 }, 24, -16, f) // photo is 640×320 on screen
    expect(c.x).toBeCloseTo(0.5 - 24 / 480)
    expect(c.y).toBeCloseTo(0.5 + 16 / 160)
  })
  it('never leaves a gap in the circle', () => {
    expect(dragCrop({ z: 2, x: 0.5, y: 0.5 }, 9999, -9999, f)).toEqual({ z: 2, x: 0, y: 1 })
    expect(zoomCrop(null, 0.2, f).z).toBe(1)
  })
  it('keeps the middle in place when zooming', () => {
    const z = zoomCrop({ z: 1.5, x: 0.4, y: 0.6 }, 3, f)
    const back = zoomCrop(z, 1.5, f)
    expect(back.x).toBeCloseTo(0.4)
    expect(back.y).toBeCloseTo(0.6)
  })
  it('ignores bad stored values', () => {
    expect(cropAt({ z: 'x', x: null, y: 'url(evil)' })).toEqual({ z: 1, x: 0.5, y: 0.3 })
    expect(cropCss({ z: '1);color:red', x: 9 })).toBe('object-position:100% 30%;transform-origin:100% 30%;transform:scale(1)')
  })
})
