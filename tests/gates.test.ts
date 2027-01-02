import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { format, resolveConfig } from 'prettier'
import { checkHostDeps } from '../scripts/lib/host-deps.mjs'
import { checkLocaleKeys } from '../scripts/check-locale-keys.mjs'
import { browserPath } from '../scripts/lib/chromium.mjs'
import { formatEvidenceJson } from '../scripts/lib/evidence-json.mjs'
import { redact, requireDshPackagePath, retryStart, serverLogTail } from '../scripts/lib/host-session.mjs'
import {
  CI_FAST_STEPS,
  CI_REMAINING_STEPS,
  CI_STEPS,
  ciEnvironment,
  runCheck,
  runPnpmStepsBatch,
} from '../scripts/ci.mjs'
import {
  EVIDENCE_REFRESH_NEXT_STEP,
  EVIDENCE_REFRESH_STEPS,
  nextEvidenceCommand,
  runEvidenceSteps,
  selectEvidenceSteps,
  selectSuitesForChanges,
} from '../scripts/evidence-refresh.mjs'
import { classifyHit, resolveInput, tarExtractArgs } from '../scripts/check-agpl.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const metadata = (language: string) => ({
  meta: { title: language, description: 'text', detail: `docs/${language}.md` },
})
type LocaleRuntime = { en: Record<string, string>; zh: Record<string, string> }

const defaultDependencyManifest = () => ({
  dependencies: {},
  dsh: { client: { external: ['react'], inject: ['@deepseek-ai/dsh-client-locale'] } },
})

async function createDependencyFixture(
  manifest: object = defaultDependencyManifest(),
  clientSource = 'require("react")',
) {
  const fixture = await mkdtemp(path.join(tmpdir(), 'po-deps-'))
  await mkdir(path.join(fixture, 'dist'))
  await writeFile(path.join(fixture, 'package.json'), JSON.stringify(manifest))
  await writeFile(path.join(fixture, 'dist/index.js'), 'import "./own.js"; import "node:fs";')
  await writeFile(path.join(fixture, 'dist/client.js'), clientSource)
  return fixture
}

async function writeLocaleRuntime(fixture: string, runtime: LocaleRuntime): Promise<void> {
  await writeFile(path.join(fixture, 'src/client/messages.json'), JSON.stringify(runtime))
  for (const language of ['en', 'zh']) {
    await writeFile(path.join(fixture, `locale/${language}.json`), JSON.stringify(metadata(language)))
    await writeFile(path.join(fixture, `docs/${language}.md`), '![Preview](preview.svg)')
  }
}

async function createLocaleFixture(runtime: LocaleRuntime): Promise<string> {
  const fixture = await mkdtemp(path.join(tmpdir(), 'po-locale-'))
  for (const folder of ['src/client', 'locale', 'docs']) await mkdir(path.join(fixture, folder), { recursive: true })
  await writeFile(path.join(fixture, 'src/client/index.ts'), 't("used")')
  await writeFile(path.join(fixture, 'icon.svg'), '<svg/>')
  await writeLocaleRuntime(fixture, runtime)
  return fixture
}

test('生产依赖、私有模块和声明 external 不允许越过宿主边界', async () => {
  const fixture = await createDependencyFixture()
  try {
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
  const runtime: LocaleRuntime = {
    en: { used: 'Used', omitted: 'English only' },
    zh: { used: '已用', omitted: '仅英文有，中文先补齐' },
  }
  const fixture = await createLocaleFixture(runtime)
  try {
    const stage = () => writeLocaleRuntime(fixture, runtime)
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
    // 带插值参数的 t('key', params) 调用也必须被检测出来
    await writeFile(path.join(fixture, 'src/client/index.ts'), 't("used"); t("missingWithParam", { count: 1 })')
    runtime.en.used = 'Used'
    runtime.zh.used = '已用'
    await stage()
    assert.ok(
      (await checkLocaleKeys(fixture)).errors.some((error: string) =>
        error.includes('未声明的翻译键 missingWithParam'),
      ),
    )
    await writeFile(path.join(fixture, 'src/client/index.ts'), 't("used")')
    await rm(path.join(fixture, 'docs/zh.md'))
    assert.ok((await checkLocaleKeys(fixture)).errors.some((error: string) => error.includes('docs/zh.md')))
  } finally {
    await rm(fixture, { recursive: true, force: true })
  }
})

test('locale 门禁拒绝运行时词典与展示元数据里的重复键', async () => {
  const runtime: LocaleRuntime = { en: { used: 'Used' }, zh: { used: '已用' } }
  const fixture = await createLocaleFixture(runtime)
  try {
    await writeFile(
      path.join(fixture, 'src/client/messages.json'),
      `{
  "en": {
    "used": "First",
    "used": "Second"
  },
  "zh": {
    "used": "甲",
    "\\u0075sed": "乙"
  }
}
`,
    )
    const runtimeErrors = (await checkLocaleKeys(fixture)).errors
    assert.ok(
      runtimeErrors.includes('runtime: src/client/messages.json 存在重复键 en.used（第 4 行，首次第 3 行）'),
      runtimeErrors.join('\n'),
    )
    assert.ok(
      runtimeErrors.includes('runtime: src/client/messages.json 存在重复键 zh.used（第 8 行，首次第 7 行）'),
      runtimeErrors.join('\n'),
    )

    await writeLocaleRuntime(fixture, runtime)
    await writeFile(
      path.join(fixture, 'locale/en.json'),
      `{
  "meta": {
    "title": "en",
    "title": "duplicate",
    "description": "text",
    "detail": "docs/en.md"
  }
}
`,
    )
    const metadataErrors = (await checkLocaleKeys(fixture)).errors
    assert.ok(
      metadataErrors.includes('metadata: locale/en.json 存在重复键 meta.title（第 4 行，首次第 3 行）'),
      metadataErrors.join('\n'),
    )
  } finally {
    await rm(fixture, { recursive: true, force: true })
  }
})

test('browserPath 找不到浏览器时列出实际探测过的路径列表', () => {
  assert.throws(
    () =>
      browserPath({
        platform: 'win32',
        env: {
          ProgramFiles: 'Z:\\NoSuchProgramFiles',
          'ProgramFiles(x86)': 'Z:\\NoSuchProgramFilesX86',
          LOCALAPPDATA: 'Z:\\NoSuchLocalAppData',
        },
      }),
    (error: unknown) => {
      if (!(error instanceof Error)) return false
      return (
        error.message.includes('已探测路径') &&
        error.message.includes('Z:\\NoSuchProgramFiles') &&
        error.message.includes('Z:\\NoSuchLocalAppData') &&
        !error.message.includes('~/.cache/ms-playwright')
      )
    },
  )
})

test('两门禁 CLI 以非零状态退出且不泄露原文', async () => {
  const source = 'const SOURCE_SECRET = "绝不能出现在输出里"; require("react")'
  const dependencyFixture = await createDependencyFixture(
    { dependencies: { slip: '1' }, dsh: { client: { external: [] } } },
    source,
  )
  const localeFixture = await createLocaleFixture({ en: { used: 'Used' }, zh: {} })
  try {
    const dependency = spawnSync(process.execPath, ['scripts/check-host-deps.mjs', '--root', dependencyFixture], {
      cwd: root,
      encoding: 'utf8',
    })
    assert.equal(dependency.status, 1)
    assert.match(dependency.stderr, /生产依赖必须为空/)
    assert.equal(dependency.stdout.includes('SOURCE_SECRET'), false)
    assert.equal(dependency.stderr.includes('SOURCE_SECRET'), false)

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

test('requireDshPackagePath 拒绝空或无效路径，可自动搜索全局根，redact 脱敏 token 与 Bearer', async () => {
  assert.throws(() => requireDshPackagePath({}, { autoDetect: false }), /缺少 DSH_PACKAGE_PATH/)
  assert.throws(
    () => requireDshPackagePath({ DSH_PACKAGE_PATH: '   ' }, { autoDetect: false }),
    /缺少 DSH_PACKAGE_PATH/,
  )
  assert.throws(() => requireDshPackagePath({ DSH_PACKAGE_PATH: 'Z:\\NoSuchDsh' }), /DSH_PACKAGE_PATH 无效/)
  const globalRoot = await mkdtemp(path.join(tmpdir(), 'po-dsh-root-'))
  const packageDir = path.join(globalRoot, '@deepseek-ai', 'dsh')
  await mkdir(path.join(packageDir, 'lib'), { recursive: true })
  await writeFile(path.join(packageDir, 'package.json'), '{"name":"@deepseek-ai/dsh"}')
  await writeFile(path.join(packageDir, 'lib', 'bin.js'), '')
  try {
    const found = requireDshPackagePath({}, { searchRoots: [globalRoot] })
    assert.equal(found.installed, packageDir)
    assert.equal(found.pkgPath, path.join(packageDir, 'package.json'))
    assert.equal(found.binPath, path.join(packageDir, 'lib', 'bin.js'))
  } finally {
    await rm(globalRoot, { recursive: true, force: true })
  }
  assert.equal(
    redact('http://127.0.0.1:1234/?token=secret123&foo=bar Bearer tok_abc'),
    'http://127.0.0.1:1234/?token=[redacted]&foo=bar Bearer [redacted]',
  )
})

test('CI 入口按顺序跑十一项门禁，并清除宿主注入的 Git 目录变量', () => {
  assert.deepEqual(CI_STEPS, [
    'format',
    'lint',
    'typecheck',
    'test:fast',
    'build',
    'check:styles',
    'check:host-deps',
    'check:locale',
    'verify:prototype',
    'verify:agpl',
    'verify:evidence',
  ])
  assert.deepEqual(CI_REMAINING_STEPS, CI_STEPS.slice(CI_FAST_STEPS.length))
  const source = {
    PATH: process.env.PATH,
    GIT_DIR: 'D:/other/.git',
    GIT_WORK_TREE: 'D:/other',
    GIT_INDEX_FILE: '.git/index',
  }
  const environment = ciEnvironment(source)
  assert.equal(environment.GIT_DIR, undefined)
  assert.equal(environment.GIT_WORK_TREE, undefined)
  assert.equal(environment.GIT_INDEX_FILE, '.git/index')
  assert.equal(source.GIT_DIR, 'D:/other/.git')
})

test('CI 环境把祖先 node_modules/.bin 前置到 PATH，供 worktree 复用主检出依赖', async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), 'po-tools-'))
  const toolBin = path.join(fixture, 'node_modules', '.bin')
  const worktree = path.join(fixture, '.agents', 'worktrees', 'sample')
  try {
    await mkdir(toolBin, { recursive: true })
    await mkdir(worktree, { recursive: true })
    const environment = ciEnvironment({ Path: 'C:\\tools', GIT_DIR: 'D:/other/.git' }, worktree)
    assert.equal(environment.Path, `${toolBin}${path.delimiter}C:\\tools`)
    assert.equal(environment.GIT_DIR, undefined)
    assert.equal(ciEnvironment({ PATH: '' }, worktree).PATH, toolBin)
  } finally {
    await rm(fixture, { recursive: true, force: true })
  }
})

test('CI 检出完整提交历史，证据门禁才能校验提交与树对象', async () => {
  const workflow = await readFile(path.join(root, '.github/workflows/ci.yml'), 'utf8')
  assert.match(
    workflow,
    /uses:\s*actions\/checkout@v7\s*\n\s*with:\s*\n(?:\s*#.*\n)*\s*fetch-depth:\s*0\b/,
    'checkout 步骤必须设置 fetch-depth: 0，浅克隆会缺少证据引用的提交与树对象',
  )
})

test('十一项门禁脚本名为 check，不与 pnpm 内建 ci 重名', async () => {
  const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
  assert.equal(manifest.scripts.check, 'node scripts/ci.mjs')
  assert.equal(manifest.scripts.ci, undefined, '脚本名 ci 会被 pnpm 内建 ci（按锁文件重装依赖）遮蔽')
  assert.equal(manifest.scripts['verify:agpl'], 'node scripts/check-agpl.mjs --check')
})

test('快速门禁只跑格式化、静态检查、类型检查与不含证据门禁的单元测试，并注册证据命令', async () => {
  assert.deepEqual(CI_FAST_STEPS, ['format', 'lint', 'typecheck', 'test:fast'])
  assert.ok(CI_FAST_STEPS.every((step) => CI_STEPS.includes(step)))
  assert.equal(CI_STEPS.indexOf('test:fast') < CI_STEPS.indexOf('build'), true, '快速阶段必须先于构建等慢检查')
  const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
  assert.equal(manifest.scripts['check:fast'], 'node scripts/ci.mjs --fast')
  assert.equal(manifest.scripts.test, 'node --test tests/*.test.ts tests/evidence/*.test.ts')
  assert.equal(manifest.scripts['test:fast'], 'node --test tests/*.test.ts')
  assert.equal(manifest.scripts['verify:evidence'], 'node --test tests/evidence/evidence.test.ts')
  assert.equal(manifest.scripts['capture:eval'], 'node scripts/capture-eval.mjs')
  assert.equal(manifest.scripts['capture:patch-rewrite'], 'node scripts/capture-patch-rewrite.mjs')
  assert.equal(manifest.scripts['capture:quick-entry'], 'node scripts/capture-quick-entry.mjs')
  assert.equal(manifest.scripts['evidence:refresh'], 'node scripts/evidence-refresh.mjs')
  assert.equal(manifest.scripts['verify:templates'], 'node scripts/verify-templates.mjs')
  assert.ok(existsSync(path.join(root, 'scripts/verify-templates.mjs')))
})

test('快速阶段批量执行：前一项失败不跳过后续步骤，并汇总全部失败项', () => {
  const executed: string[] = []
  const failures: Record<string, number> = { lint: 2, 'test:fast': 1 }
  const result = runPnpmStepsBatch(CI_FAST_STEPS, {
    runStep: (step) => {
      executed.push(step)
      return failures[step] ?? 0
    },
  })
  assert.deepEqual(executed, CI_FAST_STEPS)
  assert.equal(result.status, 2)
  assert.deepEqual(result.failed, [
    { step: 'lint', status: 2 },
    { step: 'test:fast', status: 1 },
  ])
})

test('完整 check 先批量跑快速阶段，失败时汇总并停在快速阶段；通过后才继续其余门禁', () => {
  const fastFailureLogs: string[] = []
  const fastFailureRun: string[] = []
  const fastStatus = runCheck({
    runStep: (step) => {
      fastFailureRun.push(step)
      return step === 'lint' ? 1 : step === 'test:fast' ? 2 : 0
    },
    log: (line) => fastFailureLogs.push(line),
  })
  assert.equal(fastStatus, 1)
  assert.deepEqual(fastFailureRun, CI_FAST_STEPS, '快速阶段失败后不得进入构建与证据门禁')
  const summary = fastFailureLogs.join('\n')
  assert.match(summary, /lint.*1/)
  assert.match(summary, /test:fast.*2/)

  const successRun: string[] = []
  const successStatus = runCheck({
    runStep: (step) => {
      successRun.push(step)
      return step === 'check:locale' ? 3 : 0
    },
    log: () => {},
  })
  assert.equal(successStatus, 3)
  assert.deepEqual(successRun, [
    ...CI_FAST_STEPS,
    ...CI_REMAINING_STEPS.slice(0, CI_REMAINING_STEPS.indexOf('check:locale') + 1),
  ])

  const fastOnlyRun: string[] = []
  const fastOnlyStatus = runCheck({
    fast: true,
    runStep: (step) => {
      fastOnlyRun.push(step)
      return 0
    },
    log: () => {},
  })
  assert.equal(fastOnlyStatus, 0)
  assert.deepEqual(fastOnlyRun, CI_FAST_STEPS)
})

test('evidence:refresh 按顺序刷新全部证据并提示下一步', () => {
  assert.deepEqual(EVIDENCE_REFRESH_STEPS, [
    'export:tokens',
    'build',
    'check:agpl',
    'capture:host',
    'capture:host:chain',
    'capture:eval',
    'capture:patch-rewrite',
    'capture:quick-entry',
    'verify:host',
    'probe:transport',
    'verify:evidence',
  ])
  assert.match(EVIDENCE_REFRESH_NEXT_STEP, /pnpm check/)
  assert.match(EVIDENCE_REFRESH_NEXT_STEP, /docs\/evidence/)
  assert.ok(
    EVIDENCE_REFRESH_NEXT_STEP.indexOf('docs/evidence') < EVIDENCE_REFRESH_NEXT_STEP.indexOf('pnpm check'),
    '提示顺序应为先提交证据再跑全量门禁',
  )
  assert.equal(nextEvidenceCommand('capture:eval'), 'pnpm evidence:refresh --only=eval')
  assert.equal(nextEvidenceCommand('verify:host'), 'pnpm evidence:refresh')
})

test('evidence:refresh 支持只重拍指定套件', () => {
  assert.deepEqual(selectEvidenceSteps([]), EVIDENCE_REFRESH_STEPS)
  assert.deepEqual(selectEvidenceSteps(['--only=eval']), [
    'export:tokens',
    'build',
    'check:agpl',
    'capture:eval',
    'verify:host',
    'probe:transport',
    'verify:evidence',
  ])
  assert.deepEqual(selectEvidenceSteps(['--only=patch,host']), [
    'export:tokens',
    'build',
    'check:agpl',
    'capture:host',
    'capture:patch-rewrite',
    'verify:host',
    'probe:transport',
    'verify:evidence',
  ])
  assert.deepEqual(selectEvidenceSteps(['--only=quick']), [
    'export:tokens',
    'build',
    'check:agpl',
    'capture:quick-entry',
    'verify:host',
    'probe:transport',
    'verify:evidence',
  ])
  assert.throws(() => selectEvidenceSteps(['--only=nope']), /未知证据套件: nope/)
  assert.throws(() => selectEvidenceSteps(['--only']), /--only=host,eval/)
})

test('evidence:refresh 支持按变更文件选择套件', () => {
  assert.deepEqual(selectSuitesForChanges(['src/client/workbench/EvaluationPane.ts']), ['eval'])
  assert.deepEqual(selectSuitesForChanges(['src/client/quick-entry/controller.ts']), ['quick'])
  assert.deepEqual(selectSuitesForChanges(['src/client/messages.json']), undefined)
  assert.deepEqual(selectSuitesForChanges([]), undefined)
  assert.deepEqual(selectEvidenceSteps(['--changed'], ['src/client/workbench/EvaluationPane.ts']), [
    'export:tokens',
    'build',
    'check:agpl',
    'capture:eval',
    'verify:host',
    'probe:transport',
    'verify:evidence',
  ])
})

test('formatEvidenceJson 生成可直接通过 Prettier 门禁的证据 JSON', async () => {
  const value = { schemaVersion: 1, checks: [{ transport: 'rpc', ok: true }], names: ['rpc', 'sse'] }
  const file = path.join(root, 'docs/evidence/transport-web.json')
  const text = await formatEvidenceJson(value, file)
  assert.match(text, /"names": \["rpc", "sse"\]/)
  assert.deepEqual(JSON.parse(text), value)
  const config = await resolveConfig(file, { editorconfig: true })
  assert.equal(await format(text, { ...config, filepath: file }), text)
})

test('启动重试在失败后重试一次并保留尝试次数与脱敏原因', async () => {
  const calls: number[] = []
  const retries: Array<[number, number, string]> = []
  const value = await retryStart(
    async (attempt: number) => {
      calls.push(attempt)
      if (attempt === 1) throw new Error('瞬时失败')
      return 'ok'
    },
    {
      attempts: 2,
      label: '浏览器启动',
      onRetry: ({ attempt, total, error }: { attempt: number; total: number; error: unknown }) => {
        retries.push([attempt, total, error instanceof Error ? error.message : String(error)])
      },
    },
  )
  assert.equal(value, 'ok')
  assert.deepEqual(calls, [1, 2])
  assert.deepEqual(retries, [[1, 2, '瞬时失败']])

  const failedCalls: number[] = []
  await assert.rejects(
    () =>
      retryStart(
        async (attempt: number) => {
          failedCalls.push(attempt)
          throw new Error('等待浏览器调试端口超时 ?token=abc123')
        },
        {
          attempts: 2,
          label: '浏览器启动',
          onRetry: async () => {
            await Promise.resolve()
          },
        },
      ),
    (error: unknown) => {
      assert.ok(error instanceof Error)
      assert.match(error.message, /浏览器启动失败（已尝试 2 次）：等待浏览器调试端口超时/)
      assert.match(error.message, /token=\[redacted\]/)
      assert.doesNotMatch(error.message, /abc123/)
      return true
    },
  )
  assert.deepEqual(failedCalls, [1, 2])
})

test('宿主日志尾部按上限截取并脱敏令牌', () => {
  const tail = serverLogTail('启动失败 ?token=abc123', 'stdout 行', 120)
  assert.match(tail, /启动失败/)
  assert.match(tail, /token=\[redacted\]/)
  assert.doesNotMatch(tail, /abc123/)
  assert.equal(serverLogTail('a'.repeat(500), '', 40).length, 40)
  assert.equal(serverLogTail('', '  '), '')
})

test('证据刷新对 capture 步骤失败重试一次，其他步骤不重试', async () => {
  const runs: string[] = []
  const retries: Array<[string, number, number]> = []
  const status = await runEvidenceSteps(['build', 'capture:host', 'capture:eval', 'verify:evidence'], {
    runStep: async (step: string, attempt: number) => {
      runs.push(`${step}#${attempt}`)
      return step === 'capture:host' && attempt === 1 ? 1 : 0
    },
    onRetry: ({ step, attempt, attempts }: { step: string; attempt: number; attempts: number }) => {
      retries.push([step, attempt, attempts])
    },
  })
  assert.equal(status, 0)
  assert.deepEqual(runs, ['build#1', 'capture:host#1', 'capture:host#2', 'capture:eval#1', 'verify:evidence#1'])
  assert.deepEqual(retries, [['capture:host', 1, 2]])
})

test('证据刷新在重试仍失败或非 capture 步骤失败时停止并返回非零退出码', async () => {
  const runs: string[] = []
  const status = await runEvidenceSteps(['build', 'capture:eval', 'verify:evidence'], {
    runStep: async (step: string, attempt: number) => {
      runs.push(`${step}#${attempt}`)
      return step === 'capture:eval' ? 2 : 0
    },
  })
  assert.equal(status, 2)
  assert.deepEqual(runs, ['build#1', 'capture:eval#1', 'capture:eval#2'])

  const buildRuns: string[] = []
  const buildStatus = await runEvidenceSteps(['build', 'verify:evidence'], {
    runStep: async (step: string, attempt: number) => {
      buildRuns.push(`${step}#${attempt}`)
      return step === 'build' ? 3 : 0
    },
  })
  assert.equal(buildStatus, 3)
  assert.deepEqual(buildRuns, ['build#1'])
  assert.equal(await runEvidenceSteps([]), 0)
})

test('AGPL 解压参数按 tar 实现选择，命中分类区分白名单、通用标识符、代码片段与文案', () => {
  assert.deepEqual(tarExtractArgs('/tmp/upstream.tar.gz', '/tmp/out', 'bsdtar 3.7.2'), [
    '--options',
    'hdrcharset=UTF-8',
    '-xzf',
    '/tmp/upstream.tar.gz',
    '-C',
    '/tmp/out',
  ])
  assert.deepEqual(tarExtractArgs('/tmp/upstream.tar.gz', '/tmp/out', 'tar (GNU tar) 1.35'), [
    '-xzf',
    '/tmp/upstream.tar.gz',
    '-C',
    '/tmp/out',
  ])
  const allowlist = new Set(['System prompt'])
  assert.equal(classifyHit('System prompt', allowlist), 'allowlisted')
  assert.equal(classifyHit('Content-Type', new Set()), 'generic-token')
  assert.equal(classifyHit('const close =', new Set()), 'code-fragment')
  assert.equal(classifyHit('请把这段提示词改写得更清晰', new Set()), 'prose')
})

test('AGPL 输入解析按显式参数、环境变量、默认缓存顺序取值', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'po-agpl-input-'))
  const defaultArchive = path.join(directory, 'default.tar.gz')
  await writeFile(defaultArchive, 'fixture')
  try {
    assert.equal(resolveInput({}, {}, defaultArchive).archive, defaultArchive)
    assert.equal(
      resolveInput({}, { PO_AGPL_ARCHIVE: path.join(directory, 'a.tar.gz') }, defaultArchive).archive,
      path.join(directory, 'a.tar.gz'),
    )
    assert.equal(
      resolveInput(
        {},
        { PO_AGPL_UPSTREAM: path.join(directory, 'up'), PO_AGPL_ARCHIVE: path.join(directory, 'a.tar.gz') },
        defaultArchive,
      ).upstreamDir,
      path.join(directory, 'up'),
    )
    assert.equal(
      resolveInput(
        { archive: path.join(directory, 'explicit.tar.gz') },
        { PO_AGPL_UPSTREAM: path.join(directory, 'up') },
        defaultArchive,
      ).archive,
      path.join(directory, 'explicit.tar.gz'),
    )
    assert.throws(() => resolveInput({}, {}, path.join(directory, 'missing.tar.gz')), /未找到上游归档/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('AGPL 门禁 --check 不写证据，proseHits 非空退出 1，写模式落盘证据', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'po-agpl-cli-'))
  try {
    const upstream = path.join(directory, 'upstream')
    await mkdir(upstream)
    await writeFile(
      path.join(upstream, 'sample.txt'),
      'With "Keep history" on, version chains are stored by the host; with it off (privacy mode), prompts and rewritten results stay in this session.',
    )
    const out = path.join(directory, 'out.json')
    const script = path.join(root, 'scripts/check-agpl.mjs')
    const check = spawnSync(process.execPath, [script, '--upstream', upstream, '--out', out, '--check'], {
      cwd: root,
      encoding: 'utf8',
    })
    assert.equal(check.status, 1, check.stderr)
    assert.match(check.stdout, /"proseHits":[1-9]\d*/)
    assert.equal(existsSync(out), false)
    const write = spawnSync(process.execPath, [script, '--upstream', upstream, '--out', out], {
      cwd: root,
      encoding: 'utf8',
    })
    assert.equal(write.status, 1, write.stderr)
    assert.ok(existsSync(out))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
