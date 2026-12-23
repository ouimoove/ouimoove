// Draws Ati's Android and Google Play icons from public/ati-icon.svg.
// Run from the project folder: node ati-app/icons.mjs
import { mkdir, readFile } from 'node:fs/promises'
import sharp from 'sharp'

const RES = 'ati-app/android/app/src/main/res'
const svg = await readFile('public/ati-icon.svg', 'utf8')
const tree = svg.slice(svg.indexOf('<path'), svg.lastIndexOf('</svg>'))   // without the green square
const png = (body, size, file) => sharp(Buffer.from(body), { density: 72 * size / 64 * 2 }).resize(size, size).png().toFile(file)

// Adaptive icon: 108dp with the drawing inside the middle 66dp, the part every phone shows.
const foreground = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108"><g transform="translate(54 54) scale(1.02) translate(-32 -32)">${tree}</g></svg>`
const square = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#114b32"/><g transform="translate(32 32) scale(.86) translate(-32 -32)">${tree}</g></svg>`
const round = square.replace('<rect width="64" height="64"', '<circle cx="32" cy="32" r="32"')

for (const [name, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  const dir = `${RES}/mipmap-${name}`
  await mkdir(dir, { recursive: true })
  await png(foreground, 108 * k, `${dir}/ic_launcher_foreground.png`)
  await png(svg, 48 * k, `${dir}/ic_launcher.png`)
  await png(round, 48 * k, `${dir}/ic_launcher_round.png`)
}
await mkdir('store/ati', { recursive: true })
await png(square, 512, 'store/ati/icon-512.png')
