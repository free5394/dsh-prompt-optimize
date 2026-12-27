import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { checkHostDeps } from './lib/host-deps.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function option(name) {
  const index = process.argv.indexOf(name)
  return index === -1 ? undefined : process.argv[index + 1]
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = await checkHostDeps({ root: option('--root') ?? root, distDir: option('--dist') })
  for (const [file, imports] of Object.entries(result.imports)) {
    console.log(`${file}: ${imports.length ? imports.join(', ') : 'no external imports'}`)
  }
  if (result.errors.length) {
    for (const error of result.errors) console.error(`ERROR ${error}`)
    process.exitCode = 1
  } else {
    console.log('host dependency boundary: OK')
  }
}
