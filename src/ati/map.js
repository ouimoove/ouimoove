// The world map: our own drawing on a canvas, with faces on top. Drag, pinch,
// wheel or buttons. set(points) keeps the current view.
import { project } from './geo.js'

const NEAR = 58 // faces closer than this on screen become one
export function createMap(box, geo, { face, onPick, words }) {
  box.innerHTML = `<canvas aria-hidden="true"></canvas><div class="pins"></div><div class="mapb"><button type="button" class="sq" data-z="1.6" aria-label="${words.zin}">+</button><button type="button" class="sq" data-z=".625" aria-label="${words.zout}">−</button><button type="button" data-all>${words.all}</button></div>`
  const cv = box.querySelector('canvas')
  const pins = box.querySelector('.pins')
  const land = new Path2D(geo.land)
  const lines = new Path2D(geo.borders)
  let pts = []
  let groups = []
  let w = 0
  let h = 0
  let cam = null // screen = sheet × k + (x, y)
  let queued = false

  const least = () => Math.max(w / 2000, h / 1100)
  const hold = () => { // never lose the world off the edge
    cam.k = Math.min(24, Math.max(least(), cam.k))
    cam.x = Math.min(0, Math.max(w - 2000 * cam.k, cam.x))
    cam.y = Math.min(20, Math.max(h - 960 * cam.k, cam.y))
  }
  function paint() {
    queued = false
    if (!cam || !w) return
    const r = Math.min(2, window.devicePixelRatio || 1)
    if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r) }
    const c = cv.getContext('2d')
    const css = getComputedStyle(box)
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, cv.width, cv.height)
    c.setTransform(cam.k * r, 0, 0, cam.k * r, cam.x * r, cam.y * r)
    c.fillStyle = css.getPropertyValue('--land')
    c.fill(land)
    c.lineWidth = 1 / cam.k
    c.strokeStyle = css.getPropertyValue('--sea')
    c.stroke(lines)
    groups.forEach((g) => { g.el.style.transform = `translate(${g.x * cam.k + cam.x}px,${g.y * cam.k + cam.y}px)` })
  }
  const draw = () => { if (!queued) { queued = true; requestAnimationFrame(paint) } }

  function group() { // faces that would overlap at this zoom share one pin
    const old = document.activeElement && pins.contains(document.activeElement) ? document.activeElement.dataset.key : null
    groups = []
    for (const p of pts) {
      const g = groups.find((q) => Math.hypot(q.x - p.x, q.y - p.y) * cam.k < NEAR)
      if (g) { g.pts.push(p); g.ids.push(...p.ids) } else groups.push({ x: p.x, y: p.y, pts: [p], ids: [...p.ids] })
    }
    pins.innerHTML = ''
    for (const g of groups) {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = 'pin'
      el.dataset.key = g.pts[0].key
      el.innerHTML = face(g.ids[0]) + (g.ids.length > 1 ? `<b>${g.ids.length}</b>` : '')
      const s = document.createElement('small')
      s.textContent = g.pts[0].label + (g.pts.length > 1 ? ` +${g.pts.length - 1}` : '')
      el.append(s)
      el.setAttribute('aria-label', words.pin(g.ids.length, g.pts.map((p) => p.label).join(', ')))
      el.onclick = () => {
        if (moved) return
        if (g.pts.length > 1 && cam.k < 23) fit(g.pts, 24)
        else onPick(g.ids, g.pts.map((p) => p.label).join(', '))
      }
      g.el = el
      pins.append(el)
      if (old === el.dataset.key) el.focus({ preventScroll: true })
    }
    draw()
  }
  function fit(list = pts, max = 5) {
    if (!w) return
    if (!list.length) cam = { k: least(), x: 0, y: 0 }
    else {
      const xs = list.map((p) => p.x)
      const ys = list.map((p) => p.y)
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
      const k = Math.min(max, Math.max(least(), Math.min((w - 130) / Math.max(1, x1 - x0), (h - 170) / Math.max(1, y1 - y0))))
      cam = { k, x: w / 2 - (x0 + x1) / 2 * k, y: h / 2 - (y0 + y1) / 2 * k }
    }
    hold()
    group()
  }
  function zoom(f, x, y) {
    const k = Math.min(24, Math.max(least(), cam.k * f))
    cam.x = x - (x - cam.x) * k / cam.k
    cam.y = y - (y - cam.y) * k / cam.k
    cam.k = k
    hold()
  }

  box.querySelector('.mapb').onclick = (e) => {
    const b = e.target.closest('button')
    if (!b || !cam) return
    if (b.dataset.z) { zoom(+b.dataset.z, w / 2, h / 2); group() } else fit()
  }
  const pt = new Map()
  let moved = false
  let from = null
  const at = (e) => { const r = box.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  box.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.mapb')) return
    if (!pt.size) { moved = false; from = at(e) }
    pt.set(e.pointerId, at(e))
  })
  const onMove = (e) => {
    const o = pt.get(e.pointerId)
    if (!o || !cam) return
    const n = at(e)
    if (!moved && Math.hypot(n.x - from.x, n.y - from.y) < 5) return
    moved = true
    if (pt.size === 2) {
      const q = [...pt].find(([k]) => k !== e.pointerId)[1]
      const d = Math.hypot(o.x - q.x, o.y - q.y)
      if (d > 0) zoom(Math.hypot(n.x - q.x, n.y - q.y) / d, (n.x + q.x) / 2, (n.y + q.y) / 2)
    }
    cam.x += (n.x - o.x) / pt.size
    cam.y += (n.y - o.y) / pt.size
    pt.set(e.pointerId, n)
    hold()
    draw()
  }
  const onEnd = (e) => {
    if (!pt.delete(e.pointerId) || pt.size) return
    if (moved) setTimeout(() => { if (!pt.size) { moved = false; group() } })
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onEnd)
  window.addEventListener('pointercancel', onEnd)
  let idle
  box.addEventListener('wheel', (e) => {
    if (!cam) return
    e.preventDefault()
    const p = at(e)
    zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), p.x, p.y)
    draw()
    clearTimeout(idle)
    idle = setTimeout(group, 120)
  }, { passive: false })

  const size = () => {
    if (!box.clientWidth || (w === box.clientWidth && h === box.clientHeight)) return
    const mid = cam && [(w / 2 - cam.x) / cam.k, (h / 2 - cam.y) / cam.k]
    w = box.clientWidth
    h = box.clientHeight
    if (!cam) return fit()
    cam.x = w / 2 - mid[0] * cam.k
    cam.y = h / 2 - mid[1] * cam.k
    hold()
    group()
  }
  const ro = new ResizeObserver(size)
  ro.observe(box)
  const dark = window.matchMedia('(prefers-color-scheme: dark)')
  dark.addEventListener?.('change', draw)

  let known = ''
  return {
    set(list) {
      pts = list.map((p) => { const [x, y] = project(p.lat, p.lon); return { ...p, x, y } })
      const now = pts.map((p) => p.key).sort().join('|')
      size()
      if (!cam) return
      if (now !== known) { known = now; fit() } else group()
    },
    destroy() {
      ro.disconnect()
      clearTimeout(idle)
      dark.removeEventListener?.('change', draw)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
    },
  }
}
