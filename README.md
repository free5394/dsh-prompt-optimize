# 提示词优化与评估

> 活文档。发布入口、对外能力与当前版本状态。只记可核对的慢变量；不写函数名、行号、临时性能数字或内部实现。`docs/dev/` 是只读历史快照。

在 DeepSeek Harness 中建设 **Prompt Optimize & Evaluate / 提示词优化与评估**，侧栏短名 **Prompt Studio / 提示词工坊**。为优化、迭代与评估提供专注的工作空间，不偷换用户意图或未经请求触发额外模型调用。

## 当前交付：M0

- 宿主插件壳：主面板按 `prompt-studio` 分键，侧栏面板列表有同标识入口；中文/英文随宿主切换；顶层失败有壳内错误提示。
- 对外配置键（四个）：`defaultMode`、`defaultTemplateId`、`maxInputChars`、`persistHistory`；默认值依次为 `user`、`builtin-optimize-user`、`20000`、`true`。本票只声明契约，修改表单与业务消费待后续票。
- 包图标与 16:9 预览、双语详情页、四份活文档；接口与资源通过契约校验。
- 正式打包产物、独立 profile 的能力边界与可选宿主实测是验证目标，具体限制与证据以实施记录为准。
- 优化、评估、历史与 Agent 工具待实现。
- 预留 Agent 工具：`prompt_optimize`、`prompt_evaluate`。
- 预留 Skill：`prompt-engineering-workflow`。

## 本地命令

在仓库根目录执行；`pnpm install --frozen-lockfile` 安装开发工具。

| 命令                   | 用途                               |
| ---------------------- | ---------------------------------- |
| `pnpm ci`              | 七项门禁全跑。                     |
| `pnpm format`          | 格式检查；`pnpm format:fix` 修复。 |
| `pnpm lint`            | 静态检查。                         |
| `pnpm typecheck`       | TypeScript 类型检查。              |
| `pnpm test`            | 前后端接缝与文档一致性测试。       |
| `pnpm build`           | 双端构建、零生产依赖与体积门禁。   |
| `pnpm check:host-deps` | 宿主依赖白名单检查。               |
| `pnpm check:locale`    | 双语键与展示元数据检查。           |
| `pnpm export:tokens`   | 从实际 DSH 安装刷新令牌表。        |

传输层探针：`node scripts/probe-desktop.mjs` 在临时宿主中运行，需要将 `DSH_PACKAGE_PATH` 指向已安装的 `@deepseek-ai/dsh`。Web 实测结果保存在 `docs/evidence/transport-web.json`，结论与未验边界见架构决策 ADR-002。

导航：[设计规范](./DESIGN.md) · [术语](./GLOSSARY.md) · [架构与决策](./docs/architecture.md) · [开发记录](./docs/dev/)。
