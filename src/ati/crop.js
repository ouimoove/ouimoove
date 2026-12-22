// Where a profile photo sits inside its circle. The picture itself is never
// cut: { z, x, y } is saved beside it, so it can be readjusted later.
//   z     zoom, 1 = the photo just fills the circle
//   x, y  0…1, how far along the photo the circle sits (left→right, top→down)
export const MAX_ZOOM = 5
const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
const num = (v, d) => (Number.isFinite(v) ? v : d)

// Always returns safe numbers, whatever was stored. Without a saved position,
// faces are usually a little above the middle.
export const cropAt = (c) => ({ z: clamp(num(c?.z, 1), 1, MAX_ZOOM), x: clamp(num(c?.x, 0.5), 0, 1), y: clamp(num(c?.y, 0.3), 0, 1) })

export function cropCss(c) {
  const { z, x, y } = cropAt(c)
  const at = `${+(x * 100).toFixed(2)}% ${+(y * 100).toFixed(2)}%`
  return `object-position:${at};transform-origin:${at};transform:scale(${+z.toFixed(3)})`
}

// Size of the whole photo on screen. frame = { box, w, h }: circle and photo.
const size = (z, { box, w, h }) => { const k = box * z / Math.min(w, h); return [w * k, h * k] }

export function dragCrop(c, dx, dy, f) {
  const p = cropAt(c)
  const [W, H] = size(p.z, f)
  const go = (v, d, S) => (S - f.box > 0.5 ? clamp(v - d / (S - f.box), 0, 1) : v)
  return { z: p.z, x: go(p.x, dx, W), y: go(p.y, dy, H) }
}

// Zooms around whatever is in the middle of the circle.
export function zoomCrop(c, z, f) {
  const p = cropAt(c)
  const q = clamp(num(z, p.z), 1, MAX_ZOOM)
  const a = size(p.z, f)
  const b = size(q, f)
  const go = (v, A, B) => (B - f.box > 0.5 ? clamp(((v * (A - f.box) + f.box / 2) / A * B - f.box / 2) / (B - f.box), 0, 1) : v)
  return { z: q, x: go(p.x, a[0], b[0]), y: go(p.y, a[1], b[1]) }
}
