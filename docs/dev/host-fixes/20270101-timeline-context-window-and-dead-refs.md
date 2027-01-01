# 宿主侧修复：时间线摘要上下文超限与压缩死引用回退（2027-01-01）

本文件记录 Issue #8 复盘候选 5 的宿主侧落地内容。宿主安装包不在本仓库版本控制内，改动直接落在本机安装目录，并保留原始文件备份。

## 1. dsh-timeline：上下文窗口超限时降级跳过，不再每分钟重试

- 安装路径：`/root/.local/share/fnm/node-versions/v24.22.3/installation/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-timeline`
- 修改文件：`src/reports.ts` 与编译产物 `lib/index.js`
- 行为变化：
  - 新增 `isContextWindowExceeded(error)`：匹配 `CONTEXT_WINDOW_EXCEEDED` 或 `context window`。
  - `attempt(level, run)` 与 `check()` 外层 catch 在命中该错误时把 `retryAt` 设为 `Number.POSITIVE_INFINITY`，停止该层/外层重试；其他错误仍按 1 分钟重试。
  - 告警改为 `Timeline summary skipped after context window exceeded; no retry scheduled`，失败事件仍记录一次，便于排查。
- 生效方式：重启 DSH 宿主进程后加载新的 `lib/index.js`。

## 2. billion-context：死引用自动回退到最近的可见消息

- 安装路径：`/root/.local/share/fnm/node-versions/v24.22.3/installation/lib/node_modules/billion-context`
- 修改文件：`dist/chunks/bili-GMQIBOHH.js`
- 行为变化：
  - 新增 `clampNearestVisible(state, indexByMessageId, refNumber)`：在可见消息中选取 ref 距离最近的一条。
  - `resolveAnchorIndex()` 的三条死引用分支（`deadRefs`、`hiddenOrphanRefs`、消息已不可见且未被活动块覆盖）在 `snapToNeighborVisible()` 找不到相邻可见消息时，回退到 `clampNearestVisible()`，返回 `snapped` 说明并把范围锚定到相邻可见内容；只有完全没有可见消息时才继续抛错。
- 生效方式：重启 bili 代理/宿主进程后加载新 chunk；当前会话进程内已加载的旧模块不会热替换。

## 备份与回滚

原始文件备份在 `/root/.local/share/host-fix-backup-20270101/`：

- `timeline-src/reports.ts`
- `timeline-lib/index.js`
- `billion-context-dist/bili-GMQIBOHH.js`

回滚时把对应备份文件覆盖回安装路径并重启宿主/代理。安装包升级或重装会覆盖这些改动，长期方案是向上游提交等价补丁。
