import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import { transformSync } from 'esbuild'

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.tsx')) {
      return {
        format: 'module',
        source: transformSync(readFileSync(fileURLToPath(url), 'utf8'), {
          loader: 'tsx',
          format: 'esm',
          jsx: 'transform',
          tsconfigRaw: { compilerOptions: { jsx: 'react' } },
        }).code,
        shortCircuit: true,
      }
    }
    return nextLoad(url, context)
  },
})
