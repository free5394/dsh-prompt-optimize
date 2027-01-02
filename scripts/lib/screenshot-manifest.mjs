/**
 * 证据截图清单：capture 脚本运行结束前与 evidence 测试共用同一份期望名单，
 * 避免 README / 测试 / 脚本三处硬编码张数漂移。
 */
export const SCREENSHOT_MANIFESTS = {
  'host-full-chain.json': [
    'result-light-1280.png',
    'result-dark-1280.png',
    'running-light-1280.png',
    'aborted-light-1280.png',
    'edit-light-1280.png',
    'diff-light-1280.png',
    'cap-light-1280.png',
    'copychain-light-1280.png',
    'result-light-390.png',
    'result-dark-390.png',
  ],
  'eval-full.json': [
    'eval-empty-1280.png',
    'precheck-issues-1280.png',
    'precheck-dark-1280.png',
    'precheck-light-390.png',
    'precheck-dark-390.png',
    'eval-complete-1280.png',
    'eval-complete-dark-1280.png',
    'eval-complete-light-390.png',
    'eval-complete-dark-390.png',
    'eval-stale-1280.png',
    'eval-result-1280.png',
    'eval-degraded-1280.png',
    'compare-1280.png',
    'compare-dark-1280.png',
    'compare-light-390.png',
    'compare-dark-390.png',
    'compare-override-1280.png',
    'compare-partial-1280.png',
    'compare-partial-dark-1280.png',
    'compare-partial-light-390.png',
    'compare-partial-dark-390.png',
    'compare-strict-1280.png',
    'compare-verdict-1280.png',
  ],
  'patch-rewrite-full.json': [
    'patch-plan-1280.png',
    'patch-plan-dark-1280.png',
    'patch-preview-1280.png',
    'rewrite-result-1280.png',
    'patch-applied-1280.png',
    'patch-skip-toast-1280.png',
  ],
  'quick-entry.json': [
    'quick-entry-empty-workbench-1280.png',
    'quick-entry-conversation-1280.png',
    'quick-entry-conversation-390.png',
    'quick-entry-frozen-1280.png',
    'quick-entry-frozen-dark-1280.png',
    'quick-entry-overwrite-dialog-1280.png',
    'quick-entry-running-notice-1280.png',
    'quick-entry-new-chain-1280.png',
    'quick-entry-history-1280.png',
    'quick-entry-refill-toast-1280.png',
    'quick-entry-refill-conflict-1280.png',
    'quick-entry-refill-copied-1280.png',
    'quick-entry-refill-switched-1280.png',
  ],
}

export function screenshotNames(screenshots) {
  return screenshots.map((shot) => (typeof shot === 'string' ? shot : shot.name))
}

export function screenshotManifestErrors(reportFile, screenshots) {
  const expected = SCREENSHOT_MANIFESTS[reportFile]
  if (!expected) return [`没有为 ${reportFile} 定义截图清单`]
  const actual = screenshotNames(screenshots)
  const missing = expected.filter((name) => !actual.includes(name))
  const unexpected = actual.filter((name) => !expected.includes(name))
  const duplicate = actual.filter((name, index) => actual.indexOf(name) !== index)
  const errors = []
  if (missing.length > 0) errors.push(`缺少截图：${missing.join('、')}`)
  if (unexpected.length > 0) errors.push(`多出未登记截图：${unexpected.join('、')}`)
  if (duplicate.length > 0) errors.push(`截图重复：${[...new Set(duplicate)].join('、')}`)
  return errors
}

export function assertScreenshotManifest(reportFile, screenshots) {
  const errors = screenshotManifestErrors(reportFile, screenshots)
  if (errors.length > 0) throw new Error(`截图清单不一致（${reportFile}）：${errors.join('；')}`)
}
