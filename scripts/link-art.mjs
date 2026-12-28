// Run with Node and sharp when public/flock.svg changes. The Worker serves
// the generated PNGs directly, without doing any rendering at request time.
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
const file = (name) => new URL('../public/' + name, import.meta.url)
const flock = await readFile(file('flock.svg'), 'utf8')
const art = flock.slice(flock.indexOf('<defs>'), flock.indexOf('</svg>'))
const defs = art.slice(0, art.indexOf('</defs>') + 7)

async function png(name, w, h, body) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
    width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`
  const result = await sharp(Buffer.from(svg.replaceAll('<use href=', '<use xlink:href=')), {
    density: 216,
  })
    .resize(w, h)
    .png({ compressionLevel: 9 })
    .toFile(fileURLToPath(file(name)))
  console.log(name, result.width, result.height, result.size)
}

await png(
  'word-herd.png',
  1200,
  630,
  `
  <defs>
    <radialGradient id="sky" cx="50%" cy="45%" r="66%">
      <stop stop-color="#263142"/><stop offset="1" stop-color="#101318"/>
    </radialGradient>
    <path id="spark" d="M0 -1Q.1 -.1 1 0Q.1 .1 0 1Q-.1 .1 -1 0Q-.1 -.1 0 -1"/>
  </defs>
  <rect width="1200" height="630" fill="url(#sky)"/>
  <use href="#spark" transform="translate(224 166) scale(17)" fill="#ffec80"/>
  <use href="#spark" transform="translate(353 124) scale(9)" fill="#f5f7fc"/>
  <use href="#spark" transform="translate(893 137) scale(18)" fill="#63dfa1"/>
  <use href="#spark" transform="translate(1002 194) scale(10)" fill="#f5f7fc"/>
  <g transform="translate(15 125) scale(3.9)">${art}</g>`
)

// Browser tabs use the whole square for the sheep. Keep the opaque, padded
// icon for the installed app and iOS home screen.
await png('favicon.png', 96, 96, `${defs}<use href="#sheep" y="9" color="#63dfa1"/>`)

await png(
  'sheep.png',
  512,
  512,
  `
  <rect width="512" height="512" fill="#1b2029"/>
  ${defs}
  <use href="#sheep" transform="translate(47 89) scale(4.3)" color="#f5f7fc"/>`
)
await sharp(fileURLToPath(file('sheep.png')))
  .resize(192, 192)
  .png({ compressionLevel: 9 })
  .toFile(fileURLToPath(file('sheep-192.png')))
