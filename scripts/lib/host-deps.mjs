import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

/** Browser modules supplied once by the host's ui-react row. */
export const BROWSER_SHARED_MODULES = new Set([
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@tanstack/react-virtual',
])

/** Official browser plugin rows this package may wait for; this is ordering, not a runtime import. */
export const ALLOWED_CLIENT_INJECT = new Set([
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-ui-sidebar',
])

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

/** Extract static imports, dynamic imports, and CommonJS requires from built JavaScript. */
export function findExternalSpecifiers(source) {
  const code = stripComments(source)
  const found = new Set()
  const patterns = [
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bimport\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bexport\s+[^'";]*?\s+from\s+['"]([^'"]+)['"]/g,
  ]
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) found.add(match[1])
  }
  return [...found].filter((specifier) => !specifier.startsWith('.') && !specifier.startsWith('/'))
}

async function collectJavaScript(directory) {
  const entries = await readdir(directory, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const files = []
  for (const entry of entries) {
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...(await collectJavaScript(full)))
    else if (/\.[cm]?js$/.test(entry.name)) files.push(full)
  }
  return files
}

/**
 * Validate a package's runtime dependency boundary.
 * @returns {{ errors: string[], files: string[], imports: Record<string, string[]> }}
 */
export async function checkHostDeps({
  root,
  distDir = path.join(root, 'dist'),
  manifestPath = path.join(root, 'package.json'),
}) {
  const errors = []
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  const production = Object.keys(manifest.dependencies ?? {})
  if (production.length > 0) errors.push(`production dependencies must be empty: ${production.join(', ')}`)
  for (const name of manifest.dsh?.client?.external ?? []) {
    if (!BROWSER_SHARED_MODULES.has(name)) errors.push(`manifest external is not allowlisted: ${name}`)
  }
  for (const name of manifest.dsh?.client?.inject ?? []) {
    if (!ALLOWED_CLIENT_INJECT.has(name)) errors.push(`client inject is not an allowed host row: ${name}`)
  }
  const files = await collectJavaScript(distDir)
  if (files.length === 0) errors.push(`no built JavaScript found in ${distDir}`)
  const imports = {}
  for (const file of files) {
    const relative = path.relative(distDir, file).replaceAll('\\', '/')
    const specifiers = findExternalSpecifiers(await readFile(file, 'utf8'))
    imports[relative] = specifiers
    const allowBuiltins = relative === 'index.js'
    for (const specifier of specifiers) {
      const allowed = BROWSER_SHARED_MODULES.has(specifier) || (allowBuiltins && specifier.startsWith('node:'))
      if (!allowed) errors.push(`${relative}: external specifier is not allowlisted: ${specifier}`)
    }
  }
  return { errors, files: files.map((file) => path.relative(distDir, file).replaceAll('\\', '/')), imports }
}
