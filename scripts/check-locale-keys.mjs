import { access, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function flatten(value, prefix = '', target = new Map()) {
  for (const [key, child] of Object.entries(value)) {
    const keyPath = prefix ? `${prefix}.${key}` : key
    if (child && typeof child === 'object' && !Array.isArray(child)) flatten(child, keyPath, target)
    else target.set(keyPath, child)
  }
  return target
}

/** 在合法 JSON 文本中找出同一对象内重复的键；JSON.parse 会静默保留后一个值。 */
function findDuplicateKeys(source) {
  let index = 0
  let line = 1
  const duplicates = []

  const skipWhitespace = () => {
    while (index < source.length) {
      const char = source[index]
      if (char === '\n') {
        line += 1
        index += 1
      } else if (char === ' ' || char === '\t' || char === '\r') {
        index += 1
      } else {
        break
      }
    }
  }

  const readString = () => {
    const startLine = line
    const start = index
    index += 1
    while (index < source.length) {
      const char = source[index]
      if (char === '\\') {
        index += 2
        continue
      }
      if (char === '"') {
        index += 1
        break
      }
      if (char === '\n') line += 1
      index += 1
    }
    const raw = source.slice(start, index)
    let value
    try {
      value = JSON.parse(raw)
    } catch {
      value = raw.slice(1, -1)
    }
    return { value, line: startLine }
  }

  const parseValue = (prefix) => {
    skipWhitespace()
    const char = source[index]
    if (char === '{') return parseObject(prefix)
    if (char === '[') return parseArray(prefix)
    if (char === '"') {
      readString()
      return
    }
    while (index < source.length && !/[\s,\]}]/.test(source[index])) {
      if (source[index] === '\n') line += 1
      index += 1
    }
  }

  const parseObject = (prefix) => {
    index += 1
    skipWhitespace()
    const seen = new Map()
    if (source[index] === '}') {
      index += 1
      return
    }
    while (index < source.length) {
      skipWhitespace()
      if (source[index] !== '"') break
      const key = readString()
      const keyPath = prefix ? `${prefix}.${key.value}` : key.value
      if (seen.has(key.value)) {
        duplicates.push({ path: keyPath, line: key.line, firstLine: seen.get(key.value) })
      } else {
        seen.set(key.value, key.line)
      }
      skipWhitespace()
      if (source[index] === ':') index += 1
      parseValue(keyPath)
      skipWhitespace()
      if (source[index] === ',') {
        index += 1
        continue
      }
      if (source[index] === '}') index += 1
      break
    }
  }

  const parseArray = (prefix) => {
    index += 1
    skipWhitespace()
    if (source[index] === ']') {
      index += 1
      return
    }
    let item = 0
    while (index < source.length) {
      parseValue(`${prefix}[${item}]`)
      item += 1
      skipWhitespace()
      if (source[index] === ',') {
        index += 1
        continue
      }
      if (source[index] === ']') index += 1
      break
    }
  }

  parseValue('')
  return duplicates
}

function compareLanguages(label, languages, errors) {
  const baseline = [...(languages.en?.keys() ?? [])].toSorted()
  for (const [language, entries] of Object.entries(languages)) {
    for (const key of baseline) {
      if (!entries.has(key)) errors.push(`${label}: ${language} 缺少键 ${key}`)
    }
    for (const [key, value] of entries) {
      if (typeof value !== 'string' || value.trim() === '') errors.push(`${label}: ${language}.${key} 必须是非空字符串`)
      if (!baseline.includes(key)) errors.push(`${label}: ${language} 有多余键 ${key}`)
    }
  }
}

/** 校验包根下的运行时词典和宿主展示元数据。 */
export async function checkLocaleKeys(packageRoot = root) {
  const errors = []
  const runtimeSource = await readFile(path.join(packageRoot, 'src/client/messages.json'), 'utf8')
  const runtime = JSON.parse(runtimeSource)
  for (const duplicate of findDuplicateKeys(runtimeSource)) {
    errors.push(
      `runtime: src/client/messages.json 存在重复键 ${duplicate.path}（第 ${duplicate.line} 行，首次第 ${duplicate.firstLine} 行）`,
    )
  }
  const runtimeLanguages = Object.fromEntries(
    Object.entries(runtime).map(([language, messages]) => [language, flatten(messages)]),
  )
  compareLanguages('runtime', runtimeLanguages, errors)
  if (!runtime.en || !runtime.zh) errors.push('runtime: en 和 zh 字典都必须提供')

  const metadata = {}
  for (const language of ['en', 'zh']) {
    try {
      const source = await readFile(path.join(packageRoot, `locale/${language}.json`), 'utf8')
      metadata[language] = JSON.parse(source)
      for (const duplicate of findDuplicateKeys(source)) {
        errors.push(
          `metadata: locale/${language}.json 存在重复键 ${duplicate.path}（第 ${duplicate.line} 行，首次第 ${duplicate.firstLine} 行）`,
        )
      }
    } catch {
      errors.push(`metadata: locale/${language}.json 缺失或无效`)
    }
  }
  if (metadata.en && metadata.zh) {
    const metadataLanguages = Object.fromEntries(
      Object.entries(metadata).map(([language, value]) => [language, flatten(value)]),
    )
    compareLanguages('metadata', metadataLanguages, errors)
  }
  for (const language of ['en', 'zh']) {
    const meta = metadata[language]?.meta
    for (const field of ['title', 'description', 'detail']) {
      if (typeof meta?.[field] !== 'string' || meta[field].trim() === '') {
        errors.push(`metadata: ${language}.meta.${field} 必填`)
        continue
      }
      if (field !== 'detail') continue
      const target = path.resolve(packageRoot, meta.detail)
      if (
        path.isAbsolute(meta.detail) ||
        !target.startsWith(path.resolve(packageRoot) + path.sep) ||
        !/\.md$/i.test(meta.detail)
      ) {
        errors.push(`metadata: ${language}.meta.detail 必须是包内相对 Markdown 路径`)
        continue
      }
      try {
        const document = await readFile(target, 'utf8')
        if (!/!\[[^\]]+\]\([^)]+\.svg\)/.test(document))
          errors.push(`metadata: ${language} 详情文档必须嵌入一张 SVG 特性图`)
      } catch {
        errors.push(`metadata: ${language}.meta.detail 目标不存在：${meta.detail}`)
      }
    }
  }

  const clientDir = path.join(packageRoot, 'src/client')
  const clientFiles = await readdir(clientDir, { recursive: true }).catch(() => [])
  for (const file of clientFiles) {
    if (!file.endsWith('.ts') || file.endsWith('.d.ts')) continue
    const clientSource = await readFile(path.join(clientDir, file), 'utf8')
    for (const match of clientSource.matchAll(/\bt\(\s*['"]([^'"]+)['"]\s*[,)]/g)) {
      if (!runtimeLanguages.en?.has(match[1])) errors.push(`runtime: 客户端使用了未声明的翻译键 ${match[1]}`)
    }
  }
  await access(path.join(packageRoot, 'icon.svg')).catch(() => errors.push('display: icon.svg 缺失'))
  return { errors, runtimeKeys: [...(runtimeLanguages.en?.keys() ?? [])].toSorted() }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const index = process.argv.indexOf('--root')
  const result = await checkLocaleKeys(index === -1 ? root : path.resolve(process.argv[index + 1]))
  console.log(`runtime locale keys: ${result.runtimeKeys.join(', ')}`)
  if (result.errors.length) {
    for (const error of result.errors) console.error(`ERROR ${error}`)
    process.exitCode = 1
  } else {
    console.log('locale keys and display metadata: OK')
  }
}
