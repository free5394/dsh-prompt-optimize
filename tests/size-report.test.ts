import assert from 'node:assert/strict'
import { test } from 'node:test'
import { productSizeWarning } from '../scripts/lib/bundle-products.mjs'
import { formatSizeReport } from '../scripts/size-report.mjs'

test('体积报告展示总量、剩余预算与模块增量', () => {
  const text = formatSizeReport({
    files: [
      { file: 'index.js', bytes: 1000 },
      { file: 'client.js', bytes: 2000 },
    ],
    modules: [
      { file: 'client:src/a.ts', bytes: 300 },
      { file: 'client:src/b.ts', bytes: 100 },
    ],
    baselineModules: [{ file: 'client:src/a.ts', bytes: 200 }],
    limit: 4000,
  })

  assert.match(text, /total: 3,000 \/ 4,000 bytes \(1,000 bytes left\)/)
  assert.match(text, /client:src\/a\.ts \+100/)
  assert.match(text, /client:src\/b\.ts \+100/)
  assert.match(text, /top modules by bytes:/)
  assert.match(text, /client:src\/a\.ts 300/)
})

test('体积报告在超限时给出超出字节数，并按大小列出模块', () => {
  const text = formatSizeReport({
    files: [{ file: 'client.js', bytes: 4100 }],
    modules: [
      { file: 'client:src/small.ts', bytes: 100 },
      { file: 'client:src/large.ts', bytes: 900 },
    ],
    limit: 4000,
  })

  assert.match(text, /total: 4,100 \/ 4,000 bytes \(over by 100 bytes\)/)
  assert.match(text, /top modules by bytes:/)
  assert.ok(text.indexOf('client:src/large.ts') < text.indexOf('client:src/small.ts'))
})

test('剩余预算不足 2 KiB 时提前警告', () => {
  const text = formatSizeReport({
    files: [{ file: 'client.js', bytes: 1024 * 1024 }],
    modules: [],
    limit: 1024 * 1024 + 1024,
  })

  assert.match(text, /warning: 剩余预算不足 2 KiB/)
})

test('构建与体积报告共用剩余预算警告阈值与文案', () => {
  assert.equal(productSizeWarning(0, 2 * 1024), '')
  assert.equal(productSizeWarning(1, 2 * 1024), 'warning: 剩余预算不足 2 KiB（2047 bytes），新增代码前先压缩产物')
  assert.equal(
    productSizeWarning(1024, 2 * 1024, (value) => value.toLocaleString('en-US')),
    'warning: 剩余预算不足 2 KiB（1,024 bytes），新增代码前先压缩产物',
  )
})
