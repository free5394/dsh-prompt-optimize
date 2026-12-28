#!/usr/bin/env node
// 从 src/ 的模板、样式、正文、脚本与双语字典生成单文件 docs/dev/prototype-15/index.html。
// index.html 是生成物，不手改；--check 只校验生成物与源一致，不写文件。
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const prototypeDir = path.resolve(here, '..')
const srcDir = path.join(prototypeDir, 'src')
const indexPath = path.join(prototypeDir, 'index.html')
const checkOnly = process.argv.includes('--check')
const read = (name) => readFile(path.join(srcDir, name), 'utf8')

const [shell, styles, body, script, i18nText] = await Promise.all([
  read('shell.html'),
  read('styles.css'),
  read('body.html'),
  read('script.js'),
  read('i18n.json'),
])

for (const [name, text, marker] of [
  ['shell.html', shell, '{{STYLES}}'],
  ['shell.html', shell, '{{BODY}}'],
  ['shell.html', shell, '{{SCRIPT}}'],
  ['script.js', script, '__I18N__'],
]) {
  const count = text.split(marker).length - 1
  if (count !== 1) throw new Error(`${name} 必须且只能包含一次占位符 ${marker}，实际 ${count} 次`)
}
if (!styles.includes('/* tokens:start') || !styles.includes('/* tokens:end */')) {
  throw new Error('src/styles.css 缺少 /* tokens:start */ … /* tokens:end */ 标记')
}

const i18n = JSON.parse(i18nText)
const next = shell
  .replace('{{STYLES}}', () => styles)
  .replace('{{BODY}}', () => body)
  .replace('{{SCRIPT}}', () => script.replace('__I18N__', () => JSON.stringify(i18n)))
const current = await readFile(indexPath, 'utf8').catch(() => null)
const upToDate = current === next

if (checkOnly) {
  if (!upToDate) {
    console.error('index.html 与 src/ 不一致：请运行 node docs/dev/prototype-15/tools/build.mjs 重新生成')
    process.exitCode = 1
  } else {
    console.log(`index.html 已与 src/ 一致：${Buffer.byteLength(next, 'utf8')} bytes`)
  }
} else {
  if (!upToDate) await writeFile(indexPath, next, 'utf8')
  console.log(`${upToDate ? '无需改动' : '已生成'} index.html：${Buffer.byteLength(next, 'utf8')} bytes`)
}
