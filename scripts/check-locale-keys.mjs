import { access, readFile } from 'node:fs/promises'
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

function compareLanguages(label, languages, errors) {
  const baseline = [...(languages.en?.keys() ?? [])].toSorted()
  for (const [language, entries] of Object.entries(languages)) {
    for (const key of baseline) {
      if (!entries.has(key)) errors.push(`${label}: ${language} missing key ${key}`)
    }
    for (const [key, value] of entries) {
      if (typeof value !== 'string' || value.trim() === '')
        errors.push(`${label}: ${language}.${key} must be a non-empty string`)
      if (!baseline.includes(key)) errors.push(`${label}: ${language} has extra key ${key}`)
    }
  }
}

/** Validate runtime dictionaries and host display metadata under a package root. */
export async function checkLocaleKeys(packageRoot = root) {
  const errors = []
  const runtime = JSON.parse(await readFile(path.join(packageRoot, 'src/client/messages.json'), 'utf8'))
  const runtimeLanguages = Object.fromEntries(
    Object.entries(runtime).map(([language, messages]) => [language, flatten(messages)]),
  )
  compareLanguages('runtime', runtimeLanguages, errors)
  if (!runtime.en || !runtime.zh) errors.push('runtime: en and zh dictionaries are both required')

  const metadata = {}
  for (const language of ['en', 'zh']) {
    try {
      metadata[language] = JSON.parse(await readFile(path.join(packageRoot, `locale/${language}.json`), 'utf8'))
    } catch {
      errors.push(`metadata: locale/${language}.json is missing or invalid`)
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
        errors.push(`metadata: ${language}.meta.${field} is required`)
        continue
      }
      if (field !== 'detail') continue
      const target = path.resolve(packageRoot, meta.detail)
      if (
        path.isAbsolute(meta.detail) ||
        !target.startsWith(path.resolve(packageRoot) + path.sep) ||
        !/\.md$/i.test(meta.detail)
      ) {
        errors.push(`metadata: ${language}.meta.detail must be a relative markdown path inside the package`)
        continue
      }
      try {
        const document = await readFile(target, 'utf8')
        if (!/!\[[^\]]+\]\([^)]+\.svg\)/.test(document))
          errors.push(`metadata: ${language} detail must embed one feature SVG`)
      } catch {
        errors.push(`metadata: ${language}.meta.detail target does not exist: ${meta.detail}`)
      }
    }
  }

  const clientSource = await readFile(path.join(packageRoot, 'src/client/index.ts'), 'utf8')
  for (const match of clientSource.matchAll(/\bt\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    if (!runtimeLanguages.en?.has(match[1])) errors.push(`runtime: client uses undeclared translation key ${match[1]}`)
  }
  await access(path.join(packageRoot, 'icon.svg')).catch(() => errors.push('display: icon.svg is missing'))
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
