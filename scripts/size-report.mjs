/**
 * 产物体积分析：构建双端产物并输出每个源文件对产物的字节贡献，以及与基线的增量。
 * 运行：pnpm size:report（默认对比 HEAD）；--no-baseline 只看当前；--json 输出机器可读结果。
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LIMIT = 420 * 1024
const number = new Intl.NumberFormat('en-US')

function findNodeModules(start) {
  let current = path.resolve(start)
  for (;;) {
    const candidate = path.join(current, 'node_modules')
    if (existsSync(candidate)) return candidate
    const parent = path.dirname(current)
    if (parent === current) return undefined
    current = parent
  }
}

const nodeModules = findNodeModules(root)

function parseLimit(argv) {
  const value = argv.find((item) => item.startsWith('--limit='))?.slice('--limit='.length)
  if (value === undefined) return LIMIT
  const limit = Number(value)
  if (!Number.isFinite(limit) || limit <= 0) throw new Error(`--limit 需要正整数，收到: ${value}`)
  return limit
}

export function formatSizeReport({ files, modules, baselineModules, limit }) {
  const total = files.reduce((sum, item) => sum + item.bytes, 0)
  const left = limit - total
  const lines = ['size report', ...files.map((item) => `  ${item.file}: ${number.format(item.bytes)} bytes`)]
  lines.push(
    `total: ${number.format(total)} / ${number.format(limit)} bytes (${
      left >= 0 ? `${number.format(left)} bytes left` : `over by ${number.format(-left)} bytes`
    })`,
  )

  if (baselineModules) {
    const baseline = new Map(baselineModules.map((item) => [item.file, item.bytes]))
    const growth = new Map()
    for (const item of modules) growth.set(item.file, item.bytes - (baseline.get(item.file) ?? 0))
    for (const file of baseline.keys())
      if (!modules.some((item) => item.file === file)) growth.set(file, -baseline.get(file))
    const rows = [...growth.entries()]
      .filter(([, bytes]) => bytes !== 0)
      .toSorted((leftRow, rightRow) => rightRow[1] - leftRow[1] || leftRow[0].localeCompare(rightRow[0]))
      .slice(0, 10)
    lines.push('top module growth:')
    if (rows.length === 0) lines.push('  (no change)')
    for (const [file, bytes] of rows) lines.push(`  ${file} ${bytes > 0 ? '+' : ''}${number.format(bytes)}`)
  } else {
    const rows = [...modules].toSorted((leftRow, rightRow) => rightRow.bytes - leftRow.bytes).slice(0, 10)
    lines.push('top modules by bytes:')
    for (const item of rows) lines.push(`  ${item.file} ${number.format(item.bytes)}`)
  }

  return `${lines.join('\n')}\n`
}

function outputInputs(metafile) {
  const output = Object.values(metafile.outputs)[0]
  return Object.entries(output?.inputs ?? {}).map(([file, meta]) => ({
    file: file.includes('node_modules/') ? file.slice(file.indexOf('node_modules/')) : file,
    bytes: meta.bytesInOutput,
  }))
}

export async function collectSizes(sourceDir) {
  const outputDir = await mkdtemp(path.join(tmpdir(), 'po-size-'))
  try {
    const manifest = JSON.parse(await readFile(path.join(sourceDir, 'package.json'), 'utf8'))
    const server = await build({
      absWorkingDir: sourceDir,
      entryPoints: ['src/server/index.ts'],
      outfile: path.join(outputDir, 'index.js'),
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node24',
      minify: true,
      legalComments: 'none',
      nodePaths: nodeModules ? [nodeModules] : [],
      logLevel: 'silent',
      metafile: true,
    })
    const serverBytes = (await stat(path.join(outputDir, 'index.js'))).size
    const client = await build({
      absWorkingDir: sourceDir,
      entryPoints: ['src/client/index.ts'],
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'cjs',
      target: 'es2022',
      external: ['react'],
      minify: true,
      legalComments: 'none',
      nodePaths: nodeModules ? [nodeModules] : [],
      logLevel: 'silent',
      metafile: true,
    })
    const code = client.outputFiles[0].text.trimEnd()
    const wrapped = [
      `window.__ModuleLoader__.load({`,
      `  id: ${JSON.stringify(manifest.name)},`,
      `  factory: function (require) {`,
      `    var module = { exports: {} };`,
      `    var exports = module.exports;`,
      code,
      `    return module.exports;`,
      `  },`,
      `});`,
      '',
    ].join('\n')
    const clientBytes = Buffer.byteLength(wrapped, 'utf8')
    const modules = [
      ...outputInputs(server.metafile).map((item) => ({ file: `server:${item.file}`, bytes: item.bytes })),
      ...outputInputs(client.metafile).map((item) => ({ file: `client:${item.file}`, bytes: item.bytes })),
    ]
    return {
      files: [
        { file: 'index.js', bytes: serverBytes },
        { file: 'client.js', bytes: clientBytes },
      ],
      modules,
    }
  } finally {
    await rm(outputDir, { recursive: true, force: true })
  }
}

async function collectBaseline() {
  const directory = await mkdtemp(path.join(tmpdir(), 'po-size-head-'))
  try {
    const archive = execFileSync('git', ['archive', 'HEAD'], { cwd: root, maxBuffer: 256 * 1024 * 1024 })
    execFileSync('tar', ['-x', '-C', directory], { input: archive })
    return await collectSizes(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

async function run() {
  const argv = process.argv.slice(2)
  const limit = parseLimit(argv)
  const current = await collectSizes(root)
  let baselineModules
  if (!argv.includes('--no-baseline')) {
    try {
      baselineModules = (await collectBaseline()).modules
    } catch (error) {
      console.warn(`[size] 无法构建 HEAD 基线，跳过增量：${error.message}`)
    }
  }
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ files: current.files, modules: current.modules, baselineModules, limit }, null, 2))
    return
  }
  process.stdout.write(formatSizeReport({ ...current, baselineModules, limit }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  run().catch((error) => {
    console.error(`[size] ${error.message}`)
    process.exitCode = 1
  })
}
