/** 双端产物的共享构建配置：build.mjs 与 size-report.mjs 复用同一份预算、入口与包装模板。 */

export const PRODUCT_LIMIT = 544 * 1024
export const PRODUCT_HEADROOM_WARNING_BYTES = 2 * 1024

/** 剩余预算不足 2 KiB 时返回构建期警告；build 与 size-report 共用阈值和文案。 */
export function productSizeWarning(total, limit, format = (value) => String(value)) {
  const left = limit - total
  if (left >= PRODUCT_HEADROOM_WARNING_BYTES) return ''
  return `warning: 剩余预算不足 2 KiB（${format(left)} bytes），新增代码前先压缩产物`
}

export function serverBuildOptions(sourceDir, outfile, overrides = {}) {
  return {
    absWorkingDir: sourceDir,
    entryPoints: ['src/server/index.ts'],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    minify: true,
    legalComments: 'none',
    logLevel: 'warning',
    ...overrides,
  }
}

export function clientBuildOptions(sourceDir, overrides = {}) {
  return {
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
    logLevel: 'warning',
    ...overrides,
  }
}

export function wrapClientBundle(code, packageName) {
  return [
    `window.__ModuleLoader__.load({`,
    `  id: ${JSON.stringify(packageName)},`,
    `  factory: function (require) {`,
    `    var module = { exports: {} };`,
    `    var exports = module.exports;`,
    code,
    `    return module.exports;`,
    `  },`,
    `});`,
    '',
  ].join('\n')
}
