/** 双端产物的共享构建配置：build.mjs 与 size-report.mjs 复用同一份预算、入口与包装模板。 */

export const PRODUCT_LIMIT = 460 * 1024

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
