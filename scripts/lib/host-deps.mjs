import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

/** 宿主通过 ui-react 行一次性提供的浏览器共享模块。 */
export const BROWSER_SHARED_MODULES = new Set([
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@tanstack/react-virtual',
])

/** 本包可等待的官方浏览器插件行；这里只表示加载顺序，不是运行时导入。 */
export const ALLOWED_CLIENT_INJECT = new Set([
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-connection',
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-ui-sidebar',
  '@deepseek-ai/dsh-api-session-controller',
  '@deepseek-ai/dsh-client-ui-conversation',
  '@deepseek-ai/dsh-client-ui-workspace',
])

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

/** 从已构建的 JavaScript 中提取静态导入、动态导入和 CommonJS require。 */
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
 * 校验包的运行时依赖边界。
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
  if (production.length > 0) errors.push(`生产依赖必须为空：${production.join(', ')}`)
  for (const name of manifest.dsh?.client?.external ?? []) {
    if (!BROWSER_SHARED_MODULES.has(name)) errors.push(`package.json 声明的 external 不在白名单内：${name}`)
  }
  for (const name of manifest.dsh?.client?.inject ?? []) {
    if (!ALLOWED_CLIENT_INJECT.has(name)) errors.push(`dsh.client.inject 不是允许的宿主插件行：${name}`)
  }
  const files = await collectJavaScript(distDir)
  if (files.length === 0) errors.push(`未在 ${distDir} 找到已构建的 JavaScript`)
  const imports = {}
  for (const file of files) {
    const relative = path.relative(distDir, file).replaceAll('\\', '/')
    const specifiers = findExternalSpecifiers(await readFile(file, 'utf8'))
    imports[relative] = specifiers
    const allowBuiltins = relative === 'index.js'
    for (const specifier of specifiers) {
      const allowed = BROWSER_SHARED_MODULES.has(specifier) || (allowBuiltins && specifier.startsWith('node:'))
      if (!allowed) errors.push(`${relative}: external 说明符不在白名单内：${specifier}`)
    }
  }
  return { errors, files: files.map((file) => path.relative(distDir, file).replaceAll('\\', '/')), imports }
}
