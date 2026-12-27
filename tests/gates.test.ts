import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkHostDeps } from '../scripts/lib/host-deps.mjs'
import { checkLocaleKeys } from '../scripts/check-locale-keys.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const metadata = (language: string) => ({
  meta: { title: language, description: 'text', detail: `docs/${language}.md` },
})

test('生产依赖、私有模块和声明 external 不允许越过宿主边界', async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), 'po-deps-'))
  try {
    await mkdir(path.join(fixture, 'dist'))
    await writeFile(
      path.join(fixture, 'package.json'),
      JSON.stringify({
        dependencies: {},
        dsh: { client: { external: ['react'], inject: ['@deepseek-ai/dsh-client-locale'] } },
      }),
    )
    await writeFile(path.join(fixture, 'dist/index.js'), 'import "./own.js"; import "node:fs";')
    await writeFile(path.join(fixture, 'dist/client.js'), 'require("react")')
    assert.deepEqual((await checkHostDeps({ root: fixture })).errors, [])
    await writeFile(
      path.join(fixture, 'package.json'),
      JSON.stringify({ dependencies: { slip: '1' }, dsh: { client: { external: ['@acme/ui'] } } }),
    )
    await writeFile(path.join(fixture, 'dist/client.js'), 'require("@deepseek-ai/dsh-client-ui-slots")')
    const errors = (await checkHostDeps({ root: fixture })).errors
    assert.ok(errors.some((error: string) => error.includes('生产依赖必须为空')))
    assert.ok(errors.some((error: string) => error.includes('@acme/ui')))
    assert.ok(errors.some((error: string) => error.includes('@deepseek-ai/dsh-client-ui-slots')))
    assert.ok(!errors.some((error: string) => error.includes('node:fs')))
  } finally {
    await rm(fixture, { recursive: true, force: true })
  }
})

test('locale 门禁在缺键、失效详情路径时失败，删除真实键后源码引用也失败', async () => {
  assert.deepEqual((await checkLocaleKeys(root)).errors, [])
  const fixture = await mkdtemp(path.join(tmpdir(), 'po-locale-'))
  try {
    for (const folder of ['src/client', 'locale', 'docs']) await mkdir(path.join(fixture, folder), { recursive: true })
    await writeFile(path.join(fixture, 'src/client/index.ts'), 't("used")')
    await writeFile(path.join(fixture, 'icon.svg'), '<svg/>')
    const runtime: { en: Record<string, string>; zh: Record<string, string> } = {
      en: { used: 'Used', omitted: 'English only' },
      zh: { used: '已用', omitted: '仅英文有，中文先补齐' },
    }
    const stage = async () => {
      await writeFile(path.join(fixture, 'src/client/messages.json'), JSON.stringify(runtime))
      await writeFile(path.join(fixture, 'locale/en.json'), JSON.stringify(metadata('en')))
      await writeFile(path.join(fixture, 'locale/zh.json'), JSON.stringify(metadata('zh')))
      await writeFile(path.join(fixture, 'docs/en.md'), '![Preview](preview.svg)')
      await writeFile(path.join(fixture, 'docs/zh.md'), '![Preview](preview.svg)')
    }
    await stage()
    assert.deepEqual((await checkLocaleKeys(fixture)).errors, [])
    Reflect.deleteProperty(runtime.zh, 'omitted')
    await stage()
    const missingKey = (await checkLocaleKeys(fixture)).errors
    assert.ok(missingKey.some((error: string) => error.includes('zh 缺少键 omitted')))
    runtime.zh.omitted = '补上'
    await stage()
    Reflect.deleteProperty(runtime.en, 'used')
    Reflect.deleteProperty(runtime.zh, 'used')
    await stage()
    assert.ok((await checkLocaleKeys(fixture)).errors.some((error: string) => error.includes('未声明的翻译键 used')))
    runtime.en.used = 'Used'
    runtime.zh.used = '已用'
    await stage()
    await rm(path.join(fixture, 'docs/zh.md'))
    assert.ok((await checkLocaleKeys(fixture)).errors.some((error: string) => error.includes('docs/zh.md')))
  } finally {
    await rm(fixture, { recursive: true, force: true })
  }
})

test('两门禁 CLI 以非零状态退出且不泄露原文', async () => {
  const dependencyFixture = await mkdtemp(path.join(tmpdir(), 'po-deps-cli-'))
  const localeFixture = await mkdtemp(path.join(tmpdir(), 'po-locale-cli-'))
  try {
    await mkdir(path.join(dependencyFixture, 'dist'))
    await writeFile(
      path.join(dependencyFixture, 'package.json'),
      JSON.stringify({ dependencies: { slip: '1' }, dsh: { client: { external: [] } } }),
    )
    const source = 'const SOURCE_SECRET = "绝不能出现在输出里"; require("react")'
    await writeFile(path.join(dependencyFixture, 'dist/client.js'), source)
    const dependency = spawnSync(process.execPath, ['scripts/check-host-deps.mjs', '--root', dependencyFixture], {
      cwd: root,
      encoding: 'utf8',
    })
    assert.equal(dependency.status, 1)
    assert.match(dependency.stderr, /生产依赖必须为空/)
    assert.equal(dependency.stdout.includes('SOURCE_SECRET'), false)
    assert.equal(dependency.stderr.includes('SOURCE_SECRET'), false)

    for (const folder of ['src/client', 'locale', 'docs']) {
      await mkdir(path.join(localeFixture, folder), { recursive: true })
    }
    await writeFile(path.join(localeFixture, 'src/client/index.ts'), 't("used")')
    await writeFile(
      path.join(localeFixture, 'src/client/messages.json'),
      JSON.stringify({ en: { used: 'Used' }, zh: {} }),
    )
    for (const language of ['en', 'zh']) {
      await writeFile(
        path.join(localeFixture, `locale/${language}.json`),
        JSON.stringify({ meta: { title: language, description: 'text', detail: `docs/${language}.md` } }),
      )
      await writeFile(path.join(localeFixture, `docs/${language}.md`), '![Preview](preview.svg)')
    }
    await writeFile(path.join(localeFixture, 'icon.svg'), '<svg/>')
    const locale = spawnSync(process.execPath, ['scripts/check-locale-keys.mjs', '--root', localeFixture], {
      cwd: root,
      encoding: 'utf8',
    })
    assert.equal(locale.status, 1)
    assert.match(locale.stderr, /缺少键 used/)
    assert.equal(locale.stdout.includes('t("used")'), false)
    assert.equal(locale.stderr.includes('t("used")'), false)
  } finally {
    await rm(dependencyFixture, { recursive: true, force: true })
    await rm(localeFixture, { recursive: true, force: true })
  }
})
