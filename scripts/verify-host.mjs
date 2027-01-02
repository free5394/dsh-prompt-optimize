/**
 * 用真实 DSH 安装、临时 DSH_HOME 与打包后的 tarball 启动独立 Web profile，
 * 通过本机 Chromium 浏览器检查插件槽位、零控制台错误、目录 RPC 与未鉴权流路由 Fail-closed。
 * 不读取用户 profile、Cookie 或密钥；证据中的入口 URL 会移除 token。
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readGitState } from './lib/git-state.mjs'
import { findExternalSpecifiers } from './lib/host-deps.mjs'
import { formatEvidenceJson } from './lib/evidence-json.mjs'
import {
  dismissHostOverlays,
  redact,
  sidebarEntryExpression,
  sleep,
  waitForValue,
  withIsolatedHost,
} from './lib/host-session.mjs'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outIndex = process.argv.indexOf('--out')
const outArg = outIndex > -1 ? process.argv[outIndex + 1] : 'docs/evidence/host-mount-web.json'
// `--out -` 只把报告写到 stdout，由调用方在提交后落盘，避免证据里的 commit 因后续 amend/rebase 悬空。
const stdoutMode = outArg === '-'
const outPath = stdoutMode ? null : resolve(repository, outArg)
const artifactRoot = join(repository, 'dist')
const sha256 = (value) => createHash('sha256').update(value).digest('hex')

let exitCode = 0
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  script: 'scripts/verify-host.mjs',
  command: 'pnpm verify:host',
  hostVersion: null,
  nodeVersion: process.version,
  commit: null,
  tree: null,
  worktreeDirty: null,
  runtime: 'Web（独立临时 DSH_HOME + 打包产物）',
  testedDesktop: false,
  desktopReason: '当前环境未安装 Desktop 宿主；此脚本只验证标准 Web profile，不把 Web 结果当作 Desktop 实测。',
  install: {},
  artifact: {},
  checks: {},
  console: {},
  server: {},
  streamAuthCheck: {},
  cleanup: 'pending',
}

try {
  // 证据产物与生成命令循环依赖：worktreeDirty 只看代码/文档，docs/evidence 下的产物不计入。
  const gitState = readGitState(repository, { ignore: ['docs/evidence'] })
  report.commit = gitState.commit
  report.tree = gitState.tree
  report.worktreeDirty = gitState.worktreeDirty

  await withIsolatedHost(
    { repository, prefix: 'po-host-', buildFirst: true, captureConsole: true },
    async (session) => {
      report.hostVersion = session.dshVersion

      const [serverBundle, clientBundle, manifestText] = await Promise.all([
        readFile(join(artifactRoot, 'index.js')),
        readFile(join(artifactRoot, 'client.js')),
        readFile(join(repository, 'package.json'), 'utf8'),
      ])
      const manifest = JSON.parse(manifestText)
      const externalImports = findExternalSpecifiers(clientBundle.toString('utf8'))
      report.artifact = {
        bytes: { server: serverBundle.byteLength, client: clientBundle.byteLength },
        totalBytes: serverBundle.byteLength + clientBundle.byteLength,
        sha256: { server: sha256(serverBundle), client: sha256(clientBundle) },
        clientExternalImports: externalImports,
        clientInject: manifest.dsh.client.inject,
        productionDependencies: Object.keys(manifest.dependencies ?? {}).length,
      }
      report.install = {
        source: 'pnpm pack tarball',
        defaultProfile: 'web',
        dependencySpec: 'file:<scratch>/dsh-prompt-optimize.tgz',
        installedFromTarball:
          session.profilePackage.dependencies['@free5394/dsh-prompt-optimize']?.includes('dsh-prompt-optimize.tgz'),
        bundles: session.profilePackage.dsh.profile.bundles,
      }

      await session.cdp.send('Page.navigate', { url: session.entry })
      await waitForValue(
        () => session.evaluate('document.readyState'),
        (value) => value === 'complete' || value === 'interactive',
        '真实宿主页面可交互',
      )
      await dismissHostOverlays((expression) => session.evaluate(expression))
      const sidebar = await waitForValue(
        () => session.evaluate(sidebarEntryExpression()),
        (value) => value.found,
        'sidebar.panellist 入口出现',
      )
      await session.evaluate(sidebarEntryExpression({ click: true }))
      const main = await waitForValue(
        () =>
          session.evaluate(`(() => {
        const root = document.querySelector('.po-root')
        return {
          found: Boolean(root),
          brandTitle: root?.querySelector('.po-brandname')?.textContent?.trim() ?? null,
          inputFound: Boolean(root?.querySelector('#po-input')),
          privacyNote: root?.querySelector('.po-privacy')?.textContent?.trim() ?? null,
          hasCatalogErrorBanner: Boolean(root?.querySelector('.po-banner-warn')),
        }
      })()`),
        (value) => value.found,
        'main 面板挂载',
      )
      await sleep(600)
      const bannerAfterWait = await session.evaluate(`Boolean(document.querySelector('.po-root .po-banner-warn'))`)
      main.hasCatalogErrorBanner = bannerAfterWait

      const runtime = await session.evaluate(`({
    language: document.documentElement.lang,
    title: document.title,
    transportGlobal: typeof globalThis.__DSH_TRANSPORT__,
    promptResources: performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .filter((name) => /prompt-optimize|promptOptimize|free5394/i.test(name))
      .map((name) => new URL(name).pathname),
    moduleLoaderKeys: Object.keys(globalThis.__ModuleLoader__ ?? {}).sort(),
  })`)
      const sidebarAfter = await session.evaluate(sidebarEntryExpression())

      // 在真实宿主下验证未鉴权访问 /api/prompt-studio/stream 被 Fail-closed 拒绝（401）。
      const unauthResponse = await fetch(new URL('/api/prompt-studio/stream', session.origin), {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: session.origin },
        body: JSON.stringify({ input: 'probe' }),
        signal: AbortSignal.timeout(5000),
      })
      report.streamAuthCheck = {
        path: '/api/prompt-studio/stream',
        unauthenticatedStatus: unauthResponse.status,
      }

      const { stdout: serverStdout, stderr: serverStderr } = session.getServerLogs()
      const consoleText = session.consoleEvents.map((event) => event.text).join('\n')
      const serverText = `${serverStdout}\n${serverStderr}`
      const crashPattern = /slot entry crashed/i
      const versionPattern = /incompatible-version/i
      const errorEvents = session.consoleEvents.filter((event) => event.type === 'error' || event.kind === 'exception')

      report.console = {
        totalEvents: session.consoleEvents.length,
        errorEvents: errorEvents.length,
        slotEntryCrashed: session.consoleEvents.filter((event) => crashPattern.test(event.text)).length,
        incompatibleVersion: session.consoleEvents.filter((event) => versionPattern.test(event.text)).length,
        errors: errorEvents.slice(0, 20).map((event) => ({
          kind: event.kind,
          type: event.type,
          text: redact(event.text).slice(0, 1000),
        })),
      }
      report.server = {
        origin: session.origin,
        slotEntryCrashed: (serverText.match(crashPattern) ?? []).length,
        incompatibleVersion: (serverText.match(versionPattern) ?? []).length,
        stderrLines: serverStderr.split(/\r?\n/).filter(Boolean).length,
      }
      report.checks = {
        isolatedProfileLoadedPackedPlugin:
          Boolean(report.install.installedFromTarball) &&
          report.install.bundles.includes('@free5394/dsh-prompt-optimize'),
        sidebarPanelEntryMounted: sidebar.found && sidebarAfter.found,
        mainPanelMountedAfterSidebarClick: main.found,
        mainPanelContentRendered: Boolean(main.brandTitle && main.inputFound && main.privacyNote),
        catalogLoadedWithoutError: main.hasCatalogErrorBanner === false,
        zeroConsoleErrors: report.console.errorEvents === 0,
        zeroSlotEntryCrashed: !crashPattern.test(consoleText) && !crashPattern.test(serverText),
        zeroIncompatibleVersion: !versionPattern.test(consoleText) && !versionPattern.test(serverText),
        clientUsesOnlyReactExternal: externalImports.length === 1 && externalImports[0] === 'react',
        streamRouteUnauthenticatedRejected: unauthResponse.status === 401,
      }
      report.slots = { sidebar, sidebarAfterClick: sidebarAfter, main }
      report.runtimeFacts = runtime

      for (const [name, passed] of Object.entries(report.checks)) {
        if (!passed) {
          report.failedChecks = [...(report.failedChecks ?? []), name]
          exitCode = 1
        }
      }
      return report
    },
  )
} catch (error) {
  report.error = redact(error instanceof Error ? error.message : String(error))
  report.cleanup = error?.cleanup ?? 'failed: 宿主未启动或清理失败'
  if (process.env.PO_VERIFY_DEBUG) console.error(error)
  exitCode = 1
} finally {
  if (stdoutMode) {
    process.stdout.write(await formatEvidenceJson(report, resolve(repository, 'docs/evidence/host-mount-web.json')))
  } else {
    await mkdir(dirname(outPath), { recursive: true })
    await writeFile(outPath, await formatEvidenceJson(report, outPath), 'utf8')
    console.log(
      JSON.stringify(
        {
          out: outPath,
          ok: exitCode === 0,
          checks: report.checks,
          failedChecks: report.failedChecks,
          error: report.error,
          cleanup: report.cleanup,
        },
        null,
        2,
      ),
    )
  }
}
process.exitCode = exitCode
