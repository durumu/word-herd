import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'

const license = await readFile('node_modules/canvas-confetti/LICENSE', 'utf8')
await build({
  entryPoints: ['client/main.mjs'],
  outfile: 'public/main.mjs',
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  banner: { js: '/*! canvas-confetti\n' + license + '*/' },
})
