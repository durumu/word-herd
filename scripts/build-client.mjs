import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'

const licenses = await Promise.all(
  ['canvas-confetti', 'lucide'].map(
    async (name) =>
      '/*! ' + name + '\n' + (await readFile('node_modules/' + name + '/LICENSE', 'utf8')) + '*/'
  )
)
await build({
  entryPoints: ['client/main.mjs'],
  outfile: 'public/main.mjs',
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  banner: { js: licenses.join('\n') },
})
