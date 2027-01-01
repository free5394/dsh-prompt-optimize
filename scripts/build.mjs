import { readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outdir = path.join(root, 'dist')
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
// 双层评估引擎与评估面板进入双端产物后，预算从 256 KiB 调整为 384 KiB；
// 对比实测/对比评估（Tab 3 面板、双档模板与 i18n）进入后调整为 400 KiB；
// 审查修复新增对比结论条、评估过期/降级提示、历史评估摘要与共享补丁计划后调整为 420 KiB；仍为双端合计硬上限。
const limit = 420 * 1024

const productionDependencies = Object.keys(manifest.dependencies ?? {})
if (productionDependencies.length > 0) {
  throw new Error(`生产依赖必须为 0，当前为: ${productionDependencies.join(', ')}`)
}

await build({
  absWorkingDir: root,
  entryPoints: ['src/server/index.ts'],
  outfile: 'dist/index.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
})

const browser = await build({
  absWorkingDir: root,
  entryPoints: ['src/client/index.ts'],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'cjs',
  target: 'es2022',
  external: ['react'],
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
})

const code = browser.outputFiles[0].text.trimEnd()
if (!code.includes('require("react")')) {
  throw new Error('客户端产物必须只依赖宿主提供的 react 模块')
}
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
await writeFile(path.join(outdir, 'client.js'), wrapped, 'utf8')

const outputs = ['index.js', 'client.js']
const sizes = await Promise.all(
  outputs.map(async (file) => ({ file, bytes: (await stat(path.join(outdir, file))).size })),
)
const total = sizes.reduce((sum, item) => sum + item.bytes, 0)
for (const item of sizes) console.log(`${item.file}: ${item.bytes} bytes`)
console.log(`dist total: ${total} / ${limit} bytes`)
if (total > limit) throw new Error(`双端产物超过 ${limit / 1024} KiB: ${total} > ${limit}`)
console.log(`production dependencies: ${productionDependencies.length}`)
