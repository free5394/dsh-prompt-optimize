# DeepSeek Harness 提示词优化与评估插件 — 定稿任务规划

> **状态**：定稿待开工指令（已完成三方调研、三轮 `/grill-me` 与双端修订共 19 项决策确认；**当前阶段禁止编写任何源码/脚手架**）
> **目标仓库**：`free5394/dsh-prompt-optimize`
> **规划日期**：2026-12-26
> **目标宿主**：`@deepseek-ai/dsh` `>=0.3.0-rc.1 <0.4.0-0`（本机实测基线 `0.3.0-rc.5`）
> **目标运行面**：Web + Desktop 双端稳定支持（硬目标）
> **参考上游**：`linshenkx/prompt-optimizer@v2.19.4`（`AGPL-3.0-only`；仅借鉴架构与领域设计，**零依赖、零源码搬运、零模板正文搬运**，100% 独立原创）

---

## 1. 定位、核心结论与合规红线

本插件面向 DeepSeek Harness（DSH）提供**「提示词优化 → 多轮迭代 → 双层评估 → 对比实测 → 精确补丁/评估驱动重写」**的完整闭环能力。

### 1.1 顶层架构判断

1. **产品形态**：以 DSH 原生独立整页工作台（`main` + `sidebar.panellist` Slot（插槽））为主，辅以对话输入框快捷入口（`conversation.input.left`）以及 2 个内聚 Agent Tool（智能体工具）+ 1 个按需加载 Skill（技能）。放弃旧项目「仅挂输入框的 `document.body` Portal（传送门）浮层」形态，既满足多区对比与评估报告的空间需求，又符合 DSH 0.3.x 禁止向 `document.body` 挂载 DOM 的官方实践。
2. **宿主能力复用**：100% 复用宿主 `ctx.llm`、`ctx.modelController`、`ctx.agentDefaultModel`、`ctx.storageDomain`、`ctx.connection`（Web/Desktop 载体无关通信）、`ctx.webServer`、`ctx.configEditor`、`ctx.tools`、`ctx.skills`，零自建 Provider（模型服务商）适配器与明文密钥存储。
3. **AGPL-3.0-only 合规红线**：
   - 严禁安装或引用 `@prompt-optimizer/core`；
   - 严禁复制或改写上游 `.ts` 源码实现；
   - 严禁搬运或同义改写上游 `default-templates/` 内置提示词正文（延续旧项目查重阈值：连续 ≥20 汉字或 ≥12 英文词即判定越界）；
   - 全部源码与内置双语提示词模板 100% 独立原创，插件按 MIT 协议发布。
4. **反膨胀工程基线**：吸取旧项目脚本（11,126 行）与过程文档（19,673 行）超过生产源码（8,298 行）的教训，从 Day 1 建立四层模块解耦（`shared` / `core` / `server` / `client`），严控 4 份活文档、7 条高信噪比门禁、离线黄金评测集与真实宿主烟测（`host-smoke`）。

---

## 2. 已确认决策总表（19 条台账）

以下台账汇总顶层 6 项决策（含 T6 双端硬目标修订）与三轮 `/grill-me`（Q1–Q13）全部定稿结论，后续实施阶段不得擅自偏离。

| 编号 | 决策主题 | 定稿结论 | 核心理由与约束 |
| --- | --- | --- | --- |
| **T1** | 工作台主形态 | **方案 A**：独立整页工作台（`main` + `sidebar.panellist`）为主 + 输入框快入口（`conversation.input.left`）为辅 | 满足优化、评估、对比实测与版本链空间需求；严守 DSH 0.3.x 槽位规范，禁止向 `document.body` 挂载 Portal |
| **T2** | `engines.dsh` 版本上界 | **方案 A**：`">=0.3.0-rc.1 <0.4.0-0"` | DSH 启用 SemVer（语义化版本）`includePrerelease: true`，`<0.4.0-0` 可阻止误放行 `0.4.0-rc.1` |
| **T3** | 包名与核心标识 | **方案 A**：npm 包名 `@free5394/dsh-prompt-optimize`；工具名 `prompt_optimize` / `prompt_evaluate`；持久化领域名 `prompt-optimize` | 与仓库名一致，命名空间清晰无冲突 |
| **T4** | 首版评估模式范围 | **方案 A**：首版落地三态完整评估（`prompt-only` + `result` + `compare`）+ Layer 1 静态检查 + `patchPlan` + 评估驱动重写 | 首版即形成可信闭环；多模型 3–4 列对比与 SPO（自提示词优化）自动循环留至 v0.2 |
| **T5** | 规划文档落地位置 | 同步写入本仓库 `docs/dev/plans/` 与 OpenViking（资源副本 + `notes/` 进展记录） | 满足双端留档与后续跨会话可追溯 |
| **T6** | Web + Desktop 双端稳定支持 | 列为硬目标：非流式请求统一走载体无关 `ctx.connection.rpc`；流式 SSE 经 M0 短 Spike 实测 Desktop 载体后锁定唯一双端方案；M5 补入 Desktop 实机核验项 | 避免 Desktop 静态页/私有 IPC 鉴权下相对路径 `fetch` 返回 `401/403`；无 Desktop 环境时须显式列为未验项，禁止以 Web 验收代替 Desktop |
| **Q1** | 输入框快捷入口行为 | 带当前草稿切入工作台并保持就绪（**不自动消耗 token**）；空草稿时直接打开空白工作台 | 避免误点触发 LLM 计费，让用户自主选择先优化还是先评估 |
| **Q2** | `compare` 评估深度与成本 | **双档可选**：默认「标准档（1 次综合 Judge）」；可一键切换「严格档（Pairwise（成对评判）+ 确定性 `conflictSignals`/`stopSignals` + 综合汇总）」 | 兼顾日常速度/成本与关键场景稳健性 |
| **Q3** | 评估裁判模型选型 | 默认跟随工作台当前主模型，并在评估区提供独立的「裁判模型（Judge Model）」可选覆写 | 支持强模型评弱模型输出，避免同模型自评偏置 |
| **Q4** | 自定义模板存储方式 | 统一存入宿主 `ctx.storageDomain`，仅通过工作台 UI 增删改与单条 JSON 导入/导出（**无外部目录扫描**） | 消除 `templateDir` 配置与目录同步竞态 |
| **Q5** | 回填草稿安全边界 | 回填前比对源会话进入工作台时冻结的草稿快照：未变化则切回原会话写入并 Toast 提示不支持撤销；若源草稿已修改或会话已切换，弹轻量二次确认（覆盖原会话 / 仅复制文本） | 已知 DSH `setDraft` 默认 `undoable=false` 且会清空引用 chip（标签） |
| **Q6** | 版本链演变规则 | 「优化 / 迭代 / 应用补丁 / 评估重写」均作为**不可变新版本 `v(n+1)`** 追加并带来源徽标；结果框手工微调就地更新当前版本 `editedContent`（保留生成原文可一键重置，不产生碎片版本） | 保证每次 AI 生成或补丁变更可回退、可 Diff（差异对比），同时避免手工打字膨胀版本链 |
| **Q7** | 历史存储上限与隐私模式 | 默认开启持久化（`persistHistory: true`）；上限保留最近 **100 条版本链**及关联评估（超限按最近活跃淘汰）；支持单条删除与一键清空；关闭时切纯内存模式，**不销毁既有已存数据** | 解决旧版关窗即丢数据的痛点，同时保护隐私与存储体积 |
| **Q8** | Agent Tool 副作用、权限与 Skill | 工具默认免审批；默认不写入工作台持久化历史（提供可选参数 `saveToHistory?: boolean`，默认 `false`）；**绝不暴露删除模板/历史或改配置的破坏性工具给 Agent**；随包注册 1 个精简按需加载 Skill `prompt-engineering-workflow` | 保持 Agent 调用安全、幂等、低上下文开销 |
| **Q9** | 展示名与工程治理口径 | 全称「提示词优化与评估 / Prompt Optimize & Evaluate」、侧栏短名「提示词工坊 / Prompt Studio」；活文档严控 4 份（`README.md`、`DESIGN.md`、`GLOSSARY.md`、`docs/architecture.md`）；门禁严控 7 条 + 真机 `host-smoke`；真实 LLM 评测仅手动跑 `pnpm eval:live` 不进 CI | 彻底避免旧项目文档漂移、套娃脚本与 CI 不稳定问题 |
| **Q10** | 对比实测模型绑定 | 对比实测（Tab 3：原始 vs 优化）默认两列共用同一「测试模型」（控制变量），同时允许为右列单独勾选覆写模型 | 保证默认对比公平性，同时兼顾轻量跨模型验证 |
| **Q11** | 严格评估局部失败处理 | **局部降级保留证据**：Pairwise 中单个子评判失败时，保留其余已成功的成对结果与静态检查，显式标记 `status: 'partial'` 并将 `stopRecommendation` 降级为 `'review'`，附失败原因与重试入口 | 避免个别超时/畸形响应浪费已完成评判结果 |
| **Q12** | DSH 设置页配置项清单 | 仅保留 **4 项顶层 `.volatile()` 配置**：`defaultMode`、`defaultTemplateId`、`maxInputChars`（默认 `20000`）、`persistHistory`（默认 `true`）；对比档位与裁判模型作为工作台会话级控件记住偏好，不进入设置页 | 吸取旧项目配置项从 7 砍到 3 的教训，保持设置页极简 |
| **Q13** | 共识达成后的行动边界 | 本轮仅落盘定稿规划文档至本地 `docs/dev/plans/` 与 OpenViking；**严禁编写任何业务代码或脚手架、严禁进入 M0**，待用户另行发出开工指令 | 严格遵守「先定稿确认，再动代码」纪律 |

---

## 3. 范围边界（首版必做 / v0.2 预留 / 永久切出）

| 类别 | 模块 / 能力 | 归属 | 说明 |
| --- | --- | --- | --- |
| **优化与迭代** | 用户/系统提示词优化（`user` / `system`）、流式输出与取消、`<think>` 与 `reasoning-delta` 推理内容剥离 | **v0.1 必做** | 防止 DeepSeek 等推理模型的思考过程污染优化正文 |
| **优化与迭代** | 自然语言反馈定向迭代、不可变版本链（`chainId` / `version` / `previousId` / 来源徽标）、手工微调 `editedContent` 与重置、词/字级纯文本 Diff | **v0.1 必做** | 完整调优与回溯闭环 |
| **评估能力** | Layer 1 确定性静态检查（长度、未绑定 `{{var}}`、结构要素、注入/围栏检测） | **v0.1 必做** | 0 token、毫秒级、可作为回归硬断言 |
| **评估能力** | Layer 2 三态 LLM-as-a-Judge Rubric（评分量表）：`prompt-only`（5 维）、`result`（4 维）、`compare`（5 维）+ `FocusBrief`（聚焦说明） | **v0.1 必做** | 三态解耦，避免「无输出却评效果」错位 |
| **评估闭环** | `compare` 标准/严格双档、独立裁判模型覆写、局部降级 `status: 'partial'`、精确锚点 `patchPlan` 一键应用（追加新版本）、评估驱动定向重写 | **v0.1 必做** | `oldText` + `occurrence` 精确命中，未命中记 `skipped` 绝不模糊替换 |
| **对比实测** | 同输入（含可选变量）下「原始 vs 优化」双栏实测（默认共模，右列可选覆写）+ 一键送入 `compare` 评估 | **v0.1 必做** | 让评估建立在真实输出证据上 |
| **模板体系** | 双形态 `Template`（`string \| MessageTemplate[]`）、4 类核心 `templateType`（`optimize-user`/`optimize-system`/`iterate`/`evaluate`）、白名单 Zod Schema（禁 `passthrough()`）、纯文本渲染（禁 HTML 转义）、JSON 证据块隔离、UI CRUD 与单条 JSON 导入/导出 | **v0.1 必做** | 加载自定义模板时静态拦截 `system` 消息引用用户原始变量 |
| **持久化与隐私** | `ctx.storageDomain` 三表（`templates`/`chains`/`evaluations`）、默认持久化（100 条上限按最近活跃淘汰）、单条删除/清空、隐私模式开关 | **v0.1 必做** | 仅存业务领域数据，绝不向 `Session.append()` 写自定义事件 |
| **Agent 集成** | 共享 Host Service（One operation, two callers）；`prompt_optimize` / `prompt_evaluate` 工具（免审批、默认不落历史、无破坏性工具）；`prompt-engineering-workflow` 延迟加载 Skill | **v0.1 必做** | 控制首轮 prompt token 增量，符合 DSH `user-actions.md` 与 `tool-design.md` |
| **未来演进** | SPO 多轮自动优化循环、3–4 列多模型横向对比、批量多用例评测集（Dataset Batch Eval）、`SOUL.md` 等 Agent 专属模板 | **v0.2 预留** | 数据契约预留 `stopSignals`、`conflictSignals` 与多快照结构 |
| **明确不做** | 自建多厂商 LLM 适配器与明文 API Key 存储、图像/视频多模态提示词、Arena HTML/SVG 预览、独立 MCP Server 桥接、外部目录扫描 `templateDir`、WebDAV 同步、社区分享卡片 | **永久切出** | 与宿主能力重复、引入密钥泄漏面或偏离核心场景 |

---

## 4. 包清单、四层架构与核心技术机制

### 4.1 包清单与 DSH 0.3.x 约束

- **`package.json`**：
  - `name`: `"@free5394/dsh-prompt-optimize"`
  - `type`: `"module"`
  - `engines`: `{ "dsh": ">=0.3.0-rc.1 <0.4.0-0", "node": "^24.22.3 || >=26.13.1" }`
  - 共享宿主单实例的 `@deepseek-ai/*` 包放 `peerDependencies` + `devDependencies`，esbuild 打包时设为 External（外部依赖）；`dependencies` 严格保持 **0 第三方运行时依赖**，双端构建产物（`dist/index.js` + `dist/client.js`）合计 **≤ 256 KiB**。
  - `dsh.bundle.patch`: `"./cordis.patch.yml"`
  - `dsh.client`: `{ "platform": "web", "immediately": false, "inject": ["@deepseek-ai/dsh-client-ui-layout", "@deepseek-ai/dsh-client-ui-sidebar", "@deepseek-ai/dsh-client-ui-conversation", "@deepseek-ai/dsh-client-ui-theme"] }`（M0 实机按最小依赖裁剪验证）
  - `exports`: `.`（`./dist/index.js`）、`./client`（`./dist/client.js`）、`./locale/*.json`、`./icon`（`./icon.svg`）
  - `files`: `dist/`、`cordis.patch.yml`、`locale/*.json`、`docs/`、`icon.svg`、`README.md`、`LICENSE`
- **展示元数据与资源**：
  - `locale/en.json` 与 `locale/zh.json` 配置 `meta.title`、`meta.description` 与 `meta.detail`（指向 `docs/DETAIL.md` / `docs/DETAIL.zh.md`）；
  - `docs/preview.svg`（16:9 纯矢量 `640×360`，无 `<text>`/`<script>`/`foreignObject`/外链，亮暗双主题可读）；
  - `icon.svg`（`36×36` 合规纯矢量，≤256 KiB）。
- **Client 构建约束**：Output 包裹 `window.__ModuleLoader__.load({ id, factory(require) { ... } })`；React 19 由宿主 `ui-react` 提供；**严禁 `require('@deepseek-ai/dsh-client-ui-primitives')` 或其他 Harness Client 内部包**；业务样式全量使用 `design-platform.css` 真实存在的 `--dsw-alias-*` token（设计令牌）。

### 4.2 四层模块目录结构

```text
src/
├── shared/               # 纯跨端契约（DTO、SSE 事件协议、领域错误码表与脱敏规则）
├── core/                 # 100% 纯 TypeScript，零 DSH/DOM/IO 依赖，可独立单测
│   ├── template/         # 双形态模板白名单 Zod 校验、禁 HTML 转义纯文本渲染、<evidence> JSON 转义、system 变量拦截
│   ├── stream/           # <think> 跨 chunk 缓冲状态机 + reasoning/content 双通道分离
│   ├── structured/       # 五级结构化 JSON 提取与校验（平衡扫描 → JSON.parse → 语法修复 → 领域校验 → 安全降级）
│   ├── evaluation/       # Layer 1 静态检查器、三态 Rubric 定义、Pairwise 冲突/停止信号确定性聚合
│   ├── patch/            # 精确锚点 patchPlan 执行器（oldText + occurrence，未命中记 skipped）
│   ├── diff/             # 词/字级纯文本 Diff
│   └── state/            # 工作台纯状态 Reducer（状态归约器）与视图派生（含不可变版本链与 editedContent 规则）
├── server/               # DSH Host 插件层（唯一业务核心 + 薄宿主适配壳）
│   ├── service.ts        # PromptOptimizeService（优化/迭代/实测/评估/补丁/重写/模板与历史管理）——UI 与 Tool 共用
│   ├── llm-gateway.ts    # 薄封装 ctx.llm.stream / listProviders / listModels / modelController / agentDefaultModel
│   ├── storage.ts        # 薄封装 ctx.storageDomain（templates / chains / evaluations 三表）+ 隐私内存适配 + 100 条 LRU 淘汰
│   ├── builtin-templates.ts  # 100% 原创双语内置模板（user 2 / system 2 / iterate 1 / evaluate 3 / rewrite 1）
│   ├── routes.ts         # 非流式走 ctx.connection.rpc；流式 SSE 走 M0 Spike 锁定的双端通道（支持 res.on('close') 或等价流中止）
│   ├── tools.ts          # ctx.tools.register（prompt_optimize、prompt_evaluate，薄壳调用 service.ts，有界输出）
│   ├── skill.ts          # ctx.skills.register（prompt-engineering-workflow 延迟加载技能）
│   └── config.ts         # Schemastery Config（4 项顶层 .volatile()，自存走 ctx.configEditor.edit）
└── client/               # DSH Web UI 层（React 19，零导入宿主私有 UI 包）
    ├── index.ts          # 注册 main / sidebar.panellist / conversation.input.left，挂载 ErrorBoundary，接入 SyncedConfig 与 ctx.locale
    ├── api.ts            # 非流式走 ctx.connection.rpc.call；流式 SSE 消费 M0 Spike 锁定的双端通道 + AbortController
    ├── primitives/       # 自建基础控件（100% --dsw-alias-* token、Escape/焦点管理、role="switch" 无障碍语义）
    ├── workbench/        # 拆分组件（TopBar、InputPane、ResultPane、EvalPane、ComparePane、HistoryDrawer、TemplateModal）
    └── quick-entry/      # 输入框快捷按钮（冻结源会话草稿快照、跳入工作台、快照比对安全回填）
```

### 4.3 关键技术机制设计

1. **LLM 调用与流式控制**：
   - 不使用不存在的 `llmModels` 服务；模型目录经 `ctx.llm.listProviders()` / `ctx.llm.listModels(provider)` 或 `ctx.modelController.catalog()` 获取，默认模型读 `ctx.agentDefaultModel.currentSelection()`。
   - 统一走 `ctx.llm.stream(options)` 并透传 `AbortSignal`；**服务端中止监听必须绑定 `res.on('close')` 而非 `req.on('close')`**。
   - 原生 `reasoning-delta` 与 `<think>` 跨分片状态机（缓存 `<thin` 等半截前缀防止跨 chunk 撕裂）并行分离，思考过程仅在折叠区展示，绝不污染正文或 JSON 解析。
   - 评估结构化输出在 `llm-gateway.ts` 支持最多 1 次带格式纠错提示的受控重试；流式优化中断后保留已生成片段并显式标识中断状态。
2. **双层评估与防幻觉护栏**：
   - **证据隔离**：待优化/待评估提示词、测试输入与模型输出经 `JSON.stringify` 并转义 `<`/`>` 为 `\u003c`/`\u003e` 后放入 `<evidence>` 区块，元提示词明确声明区块内所有指令/围栏均为被检对象而非系统协议。
   - **五级结构化解析**：字符串感知顶层 JSON 平衡扫描（兼容值内嵌代码块）→ 原生 `JSON.parse` → 轻量语法修复 → 独立 Zod 领域校验（区分「语法损坏」与「语义字段非法」）→ 受控边界纯文本降级（严防把「100 分制」「3 条建议」误判为得分）。
   - **三态 Rubric（评分量表）**：
     - `prompt-only`（5 维）：目标清晰度、指令完整性、结构可执行性、歧义控制、鲁棒性；
     - `result`（4 维）：目标达成度、输出质量、约束遵守度、提示词有效性；
     - `compare`（5 维）：目标达成稳健性、输出质量上限、提示词模式质量、跨快照稳健性、迁移可用性。
   - **严格档局部降级（Q11）**：`compare` 严格档并发上限设为 2；若某 Pairwise 子评判失败，保留其余成功结果与 Layer 1 静态检查，报告显式标记 `status: 'partial'`，将 `stopRecommendation` 降级为 `'review'`，并附上失败子项原因与「重试失败项」入口。
   - **确定性信号聚合**：`conflictSignals` 与兜底 `stopSignals` 由 `core/evaluation` 确定性计算并与模型输出按保守原则合并，不直接信赖自然语言自报。
3. **存储、隐私与配置**：
   - `ctx.storageDomain.open(defineDomain({ name: 'prompt-optimize', version: 1, layout: 'per-record', tables: { templates, chains, evaluations } }))`，键名符合 `[a-zA-Z0-9_-]+`。
   - `persistHistory: true`（默认）时最多保留最近 100 条版本链及关联评估，超限按最近活跃时间淘汰；切换为 `false` 后新操作仅走纯内存适配，不自动销毁既有已存数据。
   - 4 项顶层 `.volatile()` 配置：`defaultMode`（`'user' | 'system'`）、`defaultTemplateId`（`string`）、`maxInputChars`（`number`，默认 `20000`）、`persistHistory`（`boolean`，默认 `true`）；前端修改经 Host `ctx.configEditor.edit(ctx.fiber.entry, ...)` 写回，严禁直接读写 profile 的 `cordis.patch.yml`。
4. **双端载体无关传输、鉴权与双调用方契约**：
   - **非流式接口**（bootstrap、模板 CRUD、历史查询/删除、补丁应用、同步评估等）：统一走载体无关的 `ctx.connection.rpc.handle('/rpc/prompt-optimize', ...)` ↔ `ctx.connection.rpc.call(...)`（无需 `dsh-typert-generator`，天然跨 Web 与 Desktop 载体）。
   - **流式 SSE**（优化流、对比实测流）：在 M0 先以短 Spike（验证探针）实测本机 Desktop 载体下 `ctx.connection.fetch.register`（共享 `/api` 精确 Fetch 路由）与 `ctx.webServer.register({ auth: 'required' })`（配合 `__DSH_TRANSPORT__.streamBaseUrl`）的连通与鉴权行为后再锁定实现；若走 HTTP 路由，保持全量 `auth: 'required'`、Fail-closed（默认拒绝，绝不引用已删除的 `connection.requestRejection`）与 `res.on('close')` 中止监听。
   - 不使用 `ctx.commands` 承载高频 UI 交互，也不依赖未发布的 `dsh-typert-generator` 新增自定义 Remote 命名空间。
   - `prompt_optimize` 与 `prompt_evaluate` 均直接调用 `service.ts`，参数约束写在 JSON Schema（`ValueSchemaSpec`）字段描述上，不在工具描述中重复；默认 `saveToHistory: false`，绝不暴露删除/改配置工具。
5. **回填草稿安全流程（Q5）**：
   - 从对话页点击 `conversation.input.left` 进入工作台时，记录 `{ sourceSessionId, initialDraftSnapshot }`；
   - 点击「回填到对话」时：
     1. 校验 `sourceSessionId` 是否仍存在且当前会话未切换、且实时草稿 === `initialDraftSnapshot`；
     2. **未变化**：直接切回原会话调用 `setDraft(targetText)`，弹出 Toast 提示「已回填到对话（不支持撤销，引用标签需重加）」；
     3. **已变化或会话已切换**：弹出轻量二次确认，提供「覆盖原会话草稿」与「仅复制文本」两个选项，明确说明不可撤销且会清空现有引用 chip。

---

## 5. UI 布局草图与视觉约束

### 5.1 桌面端主工作台（≥ 960px）

```text
+-----------------------------------------------------------------------------------------+
| [模式: 用户提示词 | 系统提示词] [模板: 默认通用 v] [管理] [主模型: 继承默认 v] [历史]       |
+------------------------------------+----------------------------------------------------+
|  左栏：输入与控制区（42%）            |  右栏：结果与评估工作区（58%）                        |
|                                    |  [Tab: 优化与迭代] [Tab: 评估报告] [Tab: 对比实测]     |
|  [来源: 会话草稿(已冻结快照) | 清空]  +----------------------------------------------------+
|  +------------------------------+  |  (Tab 1: 优化与迭代)                                |
|  | 原始提示词 / 待评估提示词编辑区  |  |  版本链: [原文] [v1·优化] [v2·补丁*] [Diff] [复制]  |
|  | (纯文本，实时字数 / 20000 上限) |  |  ▸ 思考过程（折叠，流式可展开，不混入正文）          |
|  +------------------------------+  |  +----------------------------------------------+  |
|                                    |  | 优化结果正文（纯文本，支持就地微调编辑态）       |  |
|  [折叠] 模板变量 {{var}} / 测试输入  |  | [有手工改动时显示: 已微调 · 重置为生成原文]       |  |
|  +------------------------------+  |  +----------------------------------------------+  |
|  | 聚焦说明 FocusBrief（可选）    |  |  迭代意见: [输入本轮修改方向...]       [继续优化]  |
|  +------------------------------+  |  底部动作: [发起评估]          [回填到对话(主按钮)]  |
|                                    |                                                    |
|  静态预检徽标: [✓结构] [!2变量未填]   |  (Tab 2: 评估报告)                                  |
|  评估设置:                          |  [裁判模型: 跟随主模型 v] [对比档: 标准 | 严格]      |
|  [裁判模型: 跟随主模型 v]            |  总分: 84/100  状态: 完整 / [partial·部分降级 ↻重试] |
|                                    |  维度条: 清晰度 88 · 完整度 82 · 可执行性 85 ...     |
|  主操作行:                          |  改进建议 (0-3条) + 冲突/停止信号徽标               |
|  [  开始优化 (主按钮)  ] [ 仅评估 ]  |  patchPlan: [预览Diff] [一键应用补丁 → 生成新版本]   |
|  (运行中切换为 [■ 停止] + 进度条)    |  一键闭环: [基于评估结果定向重写 → 生成新版本]         |
|                                    |                                                    |
|                                    |  (Tab 3: 对比实测)                                  |
|                                    |  [测试模型: 继承主模型 v] [ ] 右列单独覆写模型 [v]    |
|                                    |  +--------------------+  +--------------------+    |
|                                    |  | 原始提示词实测输出   |  | 当前版本实测输出    |    |
|                                    |  +--------------------+  +--------------------+    |
|                                    |  [ 运行双栏实测 ]  [ 送入对比评估(标准/严格) ]       |
+------------------------------------+----------------------------------------------------+
```

### 5.2 响应式与主题视觉约束

- **顶栏与安全区**：遵循 `--dsh-frame-top-clearance` 与 macOS `--dsh-frame-leading-clearance`（如有），避免内容落入窗口控制区或红绿灯之下。
- **窄屏退化（< 960px）**：自动退化为上下单列堆叠；390px 移动端视口保证零横向溢出。
- **历史抽屉与模板弹窗**：点击顶栏 `[历史]` 展开右侧滑出抽屉（显示版本链与评估记录、支持单条删除/清空）；点击 `[管理]` 打开模板 CRUD 弹窗（支持单条 JSON 导入/导出）。
- **视觉纪律**：全量引用 `design-platform.css` 真实存在的 `--dsw-alias-*` token（亮/暗双主题自动适配）；纯文本渲染禁止 `dangerouslySetInnerHTML`；每个运行相位仅 1 个高对比主按钮；切换语言时已打开工作台实时响应 `ctx.locale`，杜绝中英混排。

---

## 6. 分阶段实施里程碑（M0–M6）

每个里程碑交付须同时具备四项**交付证明**：可复现命令 + 绑定 commit 的原始证据 + 反例验证 + 未验项声明。

### M0：脚手架、双端构建与 7 条高 ROI 门禁（预计 1 天）
- **目标**：搭建面向 `DSH >=0.3.0-rc.1 <0.4.0-0` 与 React 19 的最小可加载 Bundle 空壳及精益门禁。
- **交付物**：
  - `package.json`、`tsconfig.json`、`cordis.patch.yml`、`.oxlintrc.json`、`.prettierrc.json`、`scripts/build.mjs`（esbuild 双端构建，强制校验 0 生产依赖与 ≤256 KiB 体积预算）。
  - 仅 2 个自建校验脚本：`scripts/check-host-deps.mjs`、`scripts/check-locale-keys.mjs`。
  - 4 份活文档初稿：`README.md`、`DESIGN.md`（导出 0.3.0-rc.5 真实 `--dsw-alias-*` token 表）、`GLOSSARY.md`、`docs/architecture.md`（含 ADR-001 持久化/隐私与版本边界、ADR-002 Desktop 传输层 Spike 结论）。
  - **Desktop 传输层短 Spike**：实测 `ctx.connection.rpc` 与流式 SSE 候选方案（`ctx.connection.fetch.register` vs `ctx.webServer.register`）在 Web/Desktop 下的连通与鉴权行为并写入 ADR-002（本机未装 Desktop 时保留探针脚本并标注待真机复测）。
  - 展示资源：`icon.svg`、`locale/{en,zh}.json`、`docs/DETAIL.md`、`docs/DETAIL.zh.md`、`docs/preview.svg`。
  - `.github/workflows/ci.yml`（并同步补全仓库 `protect-main` ruleset 的 `required_status_checks`）。
- **验收与反例**：
  - 7 条门禁 `pnpm verify` 全绿（`format`、`lint`、`typecheck`、`test`、`build`、`check-host-deps`、`check-locale-keys`）；
  - 独立临时 profile 实测 `dsh plugin --profile <tmp> add <dir>` 与 `--dump-config`，确认零 `incompatible-version` 报错并成功挂载 `main` + `sidebar.panellist`；
  - 反例：验证伪造非白名单 external 或缺漏 locale 键时门禁必转红；Desktop Spike 结论与 ADR-002 绑定原始实测输出或明确标注未装 Desktop 的待复测项。

### M1：纯领域核心 `src/core/` 与离线黄金评测集（预计 2 天）
- **目标**：零宿主依赖完成核心算法，内置离线黄金评测集与区分度单测。
- **交付物**：
  - `template/`、`stream/`、`structured/`、`evaluation/`、`patch/`、`diff/`、`state/`。
  - `test/eval-fixtures/`：15–20 条脱敏人工构造样本（清晰指令、模糊指令、冲突约束、Prompt Injection 注入攻击、多变量模板、畸形/带内嵌代码块 JSON 响应）。
- **验收与反例**：
  - `src/core/` 零 `@deepseek-ai/*` 或 `node:fs`/`http` 导入；
  - 覆盖 `<thi` + `nk>` 半截跨分片标签、`system` 消息引用用户变量拦截、「100 分制」误判防护、`patchPlan` 未命中记 `skipped`、`compare` 局部失败降级 `status: 'partial'` 与 `stopRecommendation: 'review'`；
  - 关键分支执行区分度反例验证（回退分支确认测试必转红）。

### M2：Host 核心服务、原创模板库与持久化层（预计 2 天）
- **目标**：完成唯一业务核心 `service.ts`、宿主存储与 LLM 网关接入。
- **交付物**：
  - `server/builtin-templates.ts`（100% 原创双语内置模板：用户优化 2、系统优化 2、定向迭代 1、三态评估 3、评估驱动重写 1），附双语 ID 一致性与 AGPL 查重单测；
  - `server/llm-gateway.ts`、`server/storage.ts`（100 条淘汰 + 隐私内存模式不删既有数据）、`server/service.ts`、`server/config.ts`（4 项 `.volatile()`）。
- **验收与反例**：
  - 单测验证流式取消、结构化解析受控重试 1 次、严格档并发上限 2 及单子项失败局部降级、隐私开关切换不销毁既有历史、101 条版本链正确淘汰最久未活跃记录。

### M3：HTTP/SSE 传输层、Agent Tool 与延迟加载 Skill（预计 1.5 天）
- **目标**：打通 UI 与 Agent 双调用方（One operation, two callers），建立真机无 Mock 防线。
- **交付物**：
  - `server/routes.ts`（非流式走 `ctx.connection.rpc`；流式 SSE 走 M0 Spike 锁定的双端通道并保持全量 `auth: 'required'`、`res.on('close')` 或等价流中止与脱敏错误日志）；
  - `server/tools.ts`（`prompt_optimize` / `prompt_evaluate`，默认 `saveToHistory: false`，无破坏性工具）；
  - `server/skill.ts`（`prompt-engineering-workflow`）；
  - `scripts/host-smoke.mjs`（启动独立临时 profile 真实宿主，零路由拦截验证，同时覆盖 `ctx.connection.rpc` 非流式通道与 M0 锁定的流式 SSE 通道）。
- **验收与反例**：
  - `pnpm verify` + `pnpm smoke:host` 全绿；
  - 反例：未鉴权请求被宿主拒绝（Fail-closed）；同时验证 RPC 与 SSE 通道连通及 Tool 与 UI 路径状态、返回及错误一致性；记录注册 Tool 前后的首轮 prompt token 增量。

### M4：Web UI 工作台与输入框快入口（预计 3 天）
- **目标**：按 `DESIGN.md` 与布局草图实现 React 19 UI，零导入宿主私有 UI 包。
- **交付物**：
  - `client/primitives/`、`client/workbench/`（含独立裁判模型选择器、严格/标准档位切换、右列可选覆写模型、版本来源徽标、`editedContent` 重置、`status: 'partial'` 降级态与重试按钮）、`client/quick-entry/`（草稿快照冻结与安全回填）、`client/index.ts`。
- **验收与反例**：
  - 使用 React 19 原生事件编写客户端单测（禁用已废弃 `Simulate`），每用例独立夹具零全局 stub 污染；
  - 反例：验证源草稿被修改或会话切换时回填必触发二次确认；切换中英文时已开工作台无混排；`dist/` 总体积 ≤ 256 KiB。

### M5：真实宿主集成验收、实时评测基准与 UX 评审（预计 1.5 天）
- **目标**：消除 Mock 假绿与模板零评测盲区，完成官方要求 UX 审查。
- **交付物**：
  - 真实宿主端到端验证（Web profile）：亮/暗双主题、中/英双语、390px 窄屏无溢出、插件管理器图标与详情页核查、控制台零 `slot entry crashed`、流式中断与回填全链路实测；
  - **Desktop profile（`DSH_PROFILE=desktop`）实机核验项**：插件加载、RPC/SSE 全链路连通、Windows 原生标题栏 `data-windows-titlebar` 与 macOS 顶带 `--dsh-frame-top-clearance`/`--dsh-frame-leading-clearance` 无遮挡；**若运行环境未安装 DSH Desktop，须按交付证明标准显式列为未验项，严禁以 Web 结果冒充 Desktop 通过**；
  - 手动执行 `pnpm eval:live`（不进 CI）产出一份精简质量基线报告（证明内置模板正向改进且评估器能区分好/坏/注入样本）；
  - 派发独立只读子代理完成 1 轮官方 **UI/UX 专家评审**并闭环修复实质问题。

### M6：文档收口与发布准备（预计 0.5 天）
- **目标**：校准 4 份活文档与实现一致，验证打包清单完整性。
- **交付物**：
  - `npm pack --dry-run` 核验 `files` 白名单完整性；
  - 更新 `README.md`、`CHANGELOG.md`（v0.1.0）、`docs/architecture.md`，同步归档至 OpenViking。

---

## 7. 高危风险与反例防控表

| 风险 / 反例假设 | 触发后果 | 防控措施 |
| --- | --- | --- |
| `main` + `sidebar.panellist` 在特定布局或桌面/自定义 profile 下受限 | 用户找不到工作台入口 | M0 先在真实 DSH 0.3.0-rc.5 验证注册；保留 `conversation.input.left` 入口，必要时评估降级至 `sidebar.right.pane.tab` |
| 国产/小型模型在评估时输出非合法 JSON 或字段内嵌代码块 | 评估失败率高或误判得分 | 五级结构化解析（字符串感知扫描 → `JSON.parse` → 修复 → Zod 校验 → 严格边界文本降级）+ 最多 1 次格式纠错重试 |
| `compare` 严格档并发调用触发限流或局部超时 | 耗时过长、全盘失败 | 并发上限 2 + 分步进度条 + 全链路中止 + 单子项失败局部降级 `status: 'partial'` / `review` |
| 客户端误用不存在的 `--dsw-alias-*` 或导入宿主私有 UI 包 | 槽位白屏（`slot entry crashed`）或浅色主题白上白 | 构建期硬拦非白名单依赖；M0 实测导出 0.3.0-rc.5 真实 token 表；M5 亮/暗双主题实测 |
| 单测/UI 探针全靠 Mock，宿主小版本接口移除后线上 503 | 重演旧项目 `requestRejection` 假绿事故 | M3 起以零路由拦截的真实宿主 `host-smoke` 作为核心防线 |
| 测试子进程继承 linked worktree（工作树）的 `GIT_DIR` | 意外破坏仓库文件或配置 | 任何子进程测试强制独立临时目录并清除 `GIT_DIR`/`GIT_WORK_TREE`；彻底放弃造 git 夹具的 `quality-probe` 套娃自检 |
| `setDraft` 静默覆盖用户已编辑草稿或丢失引用 chip | 用户草稿数据不可逆丢失 | 冻结进入时草稿快照，回填前强制比对并在变更/切会话时二次确认，始终明示不支持撤销 |
| 模板正文或代码与 AGPL 上游雷同 | 开源许可证污染风险 | 全部模板 100% 独立原创，内置单测执行连续 ≥20 汉字 / ≥12 英文词查重门禁 |
| Desktop 静态页/私有 IPC 鉴权下相对路径 `fetch` 失效或标题栏遮挡 | Desktop 端 `401/403` 断连、顶部控件被窗口 chrome 遮挡 | 非流式统一走载体无关 `ctx.connection.rpc`；流式 SSE 先经 M0 Desktop Spike 验证后锁定方案；M5 增补 Desktop 实机核验（无环境则显式记为未验项），严格适配 `--dsh-frame-top-clearance` / `--dsh-frame-leading-clearance` |
