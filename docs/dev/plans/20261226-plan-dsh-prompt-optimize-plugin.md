# DeepSeek Harness 提示词优化与评估插件 — 定稿任务规划

> **状态**：定稿已切票待开工指令（已完成三方调研、三轮 `/grill-me`、双端修订、边界补齐 `S1–S5`、UI 防偏方案 A、文档防漂移纠偏与专家评审增补 `E1–E6`（P0–P2），共 32 项已确认决策，已切分为 GitHub 工单 `#2`–`#15`，当前 Frontier 为 `#2`；**当前阶段仍未编写任何业务源码/脚手架**）
> **目标仓库**：`free5394/dsh-prompt-optimize`
> **规划日期**：2026-12-26
> **修订日期**：2026-12-27（原规划日期 2026-12-26）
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
4. **反膨胀工程基线**：吸取旧项目脚本（11,126 行）与过程文档（19,673 行）超过生产源码（8,298 行）的教训，从 Day 1 建立四层模块解耦（`shared` / `core` / `server` / `client`），严控 4 份活文档（严格仅记慢变量并与 `docs/dev/*` 只读历史快照分离）、7 条高信噪比门禁（单测内嵌轻量 `docs-sync` 契约自检，不增加独立脚本）、2 处外缘高层测试 Seam（接缝）与零 Mock 真实宿主烟测（`host-smoke`）、离线黄金评测集，以及以 M0.5 前置高保真交互原型与关键界面截图检查点防止多票 UI 拼贴漂移。

---

## 2. 已确认决策总表（32 条台账）

以下台账汇总顶层 8 项决策（`T1–T8`，含 `T6` 双端硬目标、`T7` UI 防偏方案 A 与 `T8` 精益文档防漂移三防线）、三轮 `/grill-me`（`Q1–Q13`）、5 项补充边界决策（`S1–S5`）以及 6 项专家评审增补决策（`E1–E6`，P0–P2）的全部定稿结论，后续实施阶段不得擅自偏离。

| 编号 | 决策主题 | 定稿结论 | 核心理由与约束 |
| --- | --- | --- | --- |
| **T1** | 工作台主形态 | **方案 A**：独立整页工作台（`main` + `sidebar.panellist`）为主 + 输入框快入口（`conversation.input.left`）为辅 | 满足优化、评估、对比实测与版本链空间需求；严守 DSH 0.3.x 槽位规范，禁止向 `document.body` 挂载 Portal |
| **T2** | `engines.dsh` 版本上界 | **方案 A**：`">=0.3.0-rc.1 <0.4.0-0"` | DSH 启用 SemVer（语义化版本）`includePrerelease: true`，`<0.4.0-0` 可阻止误放行 `0.4.0-rc.1` |
| **T3** | 包名与核心标识 | **方案 A**：npm 包名 `@free5394/dsh-prompt-optimize`；工具名 `prompt_optimize` / `prompt_evaluate`；持久化领域名 `prompt-optimize` | 与仓库名一致，命名空间清晰无冲突 |
| **T4** | 首版评估模式范围 | **方案 A**：首版落地三态完整评估（`prompt-only` + `result` + `compare`）+ Layer 1 静态检查 + `patchPlan` + 评估驱动重写 | 首版即形成可信闭环；多模型 3–4 列对比与 SPO（自提示词优化）自动循环留至 v0.2 |
| **T5** | 规划文档落地位置 | 同步写入本仓库 `docs/dev/plans/` 与 OpenViking（资源副本 + `notes/` 进展记录） | 满足双端留档与后续跨会话可追溯 |
| **T6** | Web + Desktop 双端稳定支持 | 列为硬目标：非流式请求统一走载体无关 `ctx.connection.rpc`；流式 SSE 经 M0 短 Spike 实测 Desktop 载体后锁定唯一双端方案；M5 补入 Desktop 实机核验项 | 避免 Desktop 静态页/私有 IPC 鉴权下相对路径 `fetch` 返回 `401/403`；无 Desktop 环境时须显式列为未验项，禁止以 Web 验收代替 Desktop |
| **T7** | UI 防偏方案 A（前置原型与截图检查点） | 在 M0 与首张业务 UI 票之间新增 M0.5（`#15`）单文件静态可交互高保真原型（须维护者浏览器交互拍板关闭，严禁 Agent 自审自关）并固化 `DESIGN.md`；首张业务 UI 票（`#3`）一次性收口 `client/primitives/` 原语，后续 `#4`–`#10` 仅组合复用；在 `#3`、`#6`、`#8` 前置真实宿主亮/暗双主题与 390px 窄屏截图人工确认检查点 | 避免纯文字/ASCII 线框导致多上下文窗口 UI 拼贴漂移，将肉眼视觉验收前移至核心里程碑界面票 |
| **T8** | 精益文档防漂移三防线 | ① 4 份活文档文件头明示职责与禁写项（只记慢变量，`DESIGN.md` 宿主导出的令牌区禁手改），`docs/dev/*` 标为只读历史快照；② 在现有单测套件内嵌轻量 `docs-sync` 契约自检（校验引用路径/`package.json` 命令存在、配置键/工具名/技能名双向一致、`DESIGN.md` 令牌表一致、禁止滋生野生说明文档，附反例），不增加独立脚本数；③ 仓库 `AGENTS.md` 固化 5 行「文档同更与快照纪律」（改慢变量同 PR 更新，纯内部实现禁碰活文档，全量语义校准留至 M6/`#14`） | 以最小维护成本拦截 80% 机械漂移，杜绝靠口头提醒漂移与校验脚本反膨胀 |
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
| **Q13** | 共识达成后的行动边界 | 已完成规划落盘与 14 张 Vertical Slice（垂直切片）工单发布（GitHub Issues `#2`–`#15`）；**当前仍未编写任何业务代码或脚手架**，待用户发出开工指令后从 Frontier `#2` 启动 | 严格遵守「先定稿切票并锁定视觉/文档护栏，再动代码」纪律 |

### 2.1 补充边界决策（S1–S5）

| 编号 | 决策主题 | 定稿结论 | 核心理由与约束 |
| --- | --- | --- | --- |
| **S1** | 流式中断版本落位 | 点击「停止」中断流式优化、迭代或重写时，若已产生非空正文则作为带「已中断（`aborted`）」徽标的不可变新版本追加到版本链；若无非空内容则不创建碎片版本 | 既保留已生成的有效片段供查看/复制/继续迭代，又不影响回退上一完整版或污染空版本 |
| **S2** | Agent Tool 全能力与隐私冲突裁决 | `prompt_optimize` 同时支持首次优化与带 `feedback` 定向迭代；`prompt_evaluate` 覆盖全部三态（`result`/`compare` 必填对应输出，绝不隐式触发模型实测）与标准/严格双档；隐私模式（`persistHistory: false`）强制禁止落盘，覆盖工具显式传参 `saveToHistory: true` 并返回提示 | 保持 Tool 与 UI 能力一致，同时保证隐私开关对所有调用方硬生效 |
| **S3** | 内置模板只读与自定义评估协议锁定 | 9 条双语内置模板严格只读，支持一键「复制为自定义模板」；单条 JSON 导入严禁覆盖内置 ID，自定义 ID 冲突自动派生新 ID；自定义 `evaluate` 模板仅定制评审侧重，`<evidence>` 隔离块与结构化 JSON 输出协议由系统强制拼接并锁定 | 防止误删/污染内置模板，杜绝自定义模板绕过防注入隔离或破坏结构化解析 |
| **S4** | 手工微调联动、评估过期与 `patchPlan` 逐条勾选 | 评估、实测、补丁、迭代、回填等下游动作一律以当前生效文本（`editedContent ?? generatedContent`）为准；评估记录绑定内容指纹，再次微调后提示「内容已改动，报告可能过期」；`patchPlan` 预览 Diff 支持逐条勾选，一键应用已选精确命中项生成新版本，未命中记 `skipped` | 确保所有操作与用户所见文本严格一致，避免依据过期评分做决策或盲目整批打补丁 |
| **S5** | 快入口防打断与防覆盖守卫 | 工作台有运行中任务时不打断、切入并提示等待或停止；无运行任务且输入区有未入链的新编辑文本（与带入草稿不同）时弹轻量确认（替换并冻结新快照 / 保留现有内容）；已有版本链则自动留存历史并无缝载入新草稿 | 防止误点快捷入口中断正在进行的流式生成或静默覆盖未入链编辑内容 |

### 2.2 专家评审增补决策（E1–E6，P0–P2）

| 编号 | 优先级 | 决策主题 | 定稿结论 | 核心理由与约束 |
| --- | --- | --- | --- | --- |
| **E1** | P0 | `compare` 匿名化与 AB/BA 双向交换 | `compare` 送裁判前强制匿名化为 `Candidate A` / `Candidate B`（禁显「原始/优化后」标签）；严格档必执行 AB 与 BA 对称双评（契合并发上限 2），双向胜负翻转直接作为确定性 `conflictSignals` 并将 `stopRecommendation` 收敛为 `'review'` | 根除位置偏置（Position Bias）与标签迎合偏置，让冲突信号成为硬证据 |
| **E2** | P0 | 行为锚定离散 Rubric + 先证据后打分 + 代码算总分 | 三态 Rubric 各维度采用 1–5 分行为锚定离散刻度；JSON 输出强制按 `quote`（原文证据）→ `rationale`（缺陷诊断）→ `level`（离散分）顺序生成；0–100 总分由 `core/evaluation` 确定性加权计算，严禁 LLM 自算总分 | 消除连续分坍缩（全员 78–86 分）、LLM 算术误差与「先猜分再编理由」 |
| **E3** | P0 | 优化防注水与 Layer 1 硬约束差分 | 内置优化模板明令按原任务复杂度控制篇幅、严禁凭空编造未要求规则（缺信息仅标占位符）；Layer 1 新增 0 Token `Constraint Diff`（前后版本硬约束差分检查），丢变量/格式/禁止项标红预警；`compare` 纳入篇幅膨胀比与简洁度惩罚 | 防止把短提示词扩写成冗长八股文，以及 0 Token 防止润色改丢关键硬约束 |
| **E4** | P0 | 网关分层超时与存储容错互斥 | `llm-gateway.ts` 内置首字空闲超时（TTFT/Idle Timeout）与单子项硬总超时；`storage.ts` 读取历史逐条 `safeParse` 容错跳过损坏记录（绝不炸毁抽屉），「写入 + 100 条淘汰 + 清理关联评估」由进程内串行互斥队列保护 | 防止流式永久挂起导致 `partial` 降级无法触发，防止单条脏记录炸毁历史列表 |
| **E5** | P1 | 成本耗时轻展示、空态示例与误差回流 | 透传 `usage`（宿主返回时）与 `durationMs` 在版本节点、评估报告与对比实测页脚弱化展示（含 TTFT / 输出 Token）；严格档旁注调用倍率（如 `3× Judge`）；空态提供 2–3 个零 Token 一键示例胶囊；支持将实测/对比缺陷一键带入定向迭代或 `FocusBrief`；`#15` 原型锁定默认最短主路径（Golden Path）与渐进式披露 | 兼顾首用零摩擦、推理成本透明与误差分析到定向修复的低摩擦飞轮 |
| **E6** | P2 | 降级诊断摘要与 `eval:live` 基线快照 | 评估解析降级态支持折叠查看原始模型输出并「一键复制脱敏诊断摘要」（模型名、模板 ID、失败解析层级、错误码）；`pnpm eval:live` 固化结构化基线 JSON 快照，量化对比 4 项硬指标（平均锚定分、硬约束丢失率、篇幅膨胀比、AB/BA 裁判一致率）防止 Prompt Regression（提示词回归） | 加速国产小模型/新模型排障，防止后续微调内置模板引入隐性退化 |

---

## 3. 范围边界（首版必做 / v0.2 预留 / 永久切出）

| 类别 | 模块 / 能力 | 归属 | 说明 |
| --- | --- | --- | --- |
| **优化与迭代** | 用户/系统提示词优化（`user` / `system`，内置防注水约束）、流式输出与取消（非空中断落 `aborted` 不可变版本，空不建碎片）、`<think>` 与 `reasoning-delta` 推理内容剥离、空态一键示例胶囊、耗时/Token 轻展示 | **v0.1 必做** | 防止推理过程污染正文与短需求被强行注水扩写 |
| **优化与迭代** | 自然语言反馈定向迭代、不可变版本链（`chainId` / `version` / `previousId` / 来源徽标）、手工微调 `editedContent` 与重置（下游统一取生效文本 `editedContent ?? generatedContent`）、词/字级纯文本 Diff | **v0.1 必做** | 完整调优与回溯闭环 |
| **评估能力** | Layer 1 确定性静态检查（长度、未绑定 `{{var}}`、结构要素、注入/围栏检测）+ 前后版本硬约束差分检查（`Constraint Diff`） | **v0.1 必做** | 0 token、毫秒级、防润色改丢硬约束，可作为回归硬断言 |
| **评估能力** | Layer 2 三态 LLM-as-a-Judge Rubric（1–5 分行为锚定离散刻度、`quote → rationale → level` 顺序、代码确定性加权算总分）：`prompt-only`（5 维）、`result`（4 维）、`compare`（5 维，含篇幅膨胀/简洁度惩罚）+ `FocusBrief`（聚焦说明） | **v0.1 必做** | 三态解耦，消除连续分坍缩与 LLM 自算总分误差 |
| **评估闭环** | `compare` 匿名化 `Candidate A/B` + 标准/严格双档（严格档 AB/BA 双向交换）、独立裁判模型覆写、局部降级 `status: 'partial'`（含折叠原始输出与脱敏诊断摘要复制）、评估内容指纹过期提示、精确锚点 `patchPlan` 逐条勾选应用（追加新版本）、评估驱动定向重写 | **v0.1 必做** | 消除位置/标签偏置；`oldText` + `occurrence` 精确命中，未命中记 `skipped` 绝不模糊替换 |
| **对比实测** | 同输入（含可选变量）下「原始 vs 优化」双栏实测（默认共模，右列可选覆写）+ 两侧 TTFT/耗时/Token 轻展示 + 一键送入 `compare` 评估 + 实测缺陷一键带入定向迭代/`FocusBrief` | **v0.1 必做** | 让评估与修复建立在真实输出证据上 |
| **模板体系** | 双形态 `Template`（`string \| MessageTemplate[]`）、4 类核心 `templateType`（`optimize-user`/`optimize-system`/`iterate`/`evaluate`）、9 条只读双语内置模板（可一键复制）、白名单 Zod Schema（禁 `passthrough()`）、纯文本渲染（禁 HTML 转义）、自定义 `evaluate` 强制锁定 `<evidence>` JSON 转义与输出协议、UI CRUD 与单条 JSON 导入/导出（禁覆内置 ID，冲突派生新 ID） | **v0.1 必做** | 加载自定义模板时静态拦截 `system` 消息引用用户原始变量 |
| **持久化与隐私** | `ctx.storageDomain` 三表（`templates`/`chains`/`evaluations`，逐条 `safeParse` 容错 + 串行互斥淘汰）、默认持久化（100 条上限按最近活跃淘汰）、单条删除/清空、隐私模式开关 | **v0.1 必做** | 仅存业务领域数据，绝不向 `Session.append()` 写自定义事件 |
| **Agent 集成** | 共享 Host Service（One operation, two callers）；`prompt_optimize`（首次+带 `feedback` 迭代）/ `prompt_evaluate`（三态+双档，不隐式触发实测）工具（免审批、默认不落历史、隐私模式强制覆盖 `saveToHistory: true`、无破坏性工具）；`prompt-engineering-workflow` 延迟加载 Skill | **v0.1 必做** | 控制首轮 prompt token 增量，符合 DSH `user-actions.md` 与 `tool-design.md` |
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
   - 评估结构化输出在 `llm-gateway.ts` 支持最多 1 次带格式纠错提示的受控重试；流式优化/迭代/重写中断时，若已生成非空正文则落为带「已中断（`aborted`）」徽标的不可变新版本，无非空内容则不创建碎片版本（S1）；超过 `maxInputChars` 的输入在 UI、服务端与 Tool 三处均硬拦截报错，绝不静默截断；内置优化模板强制约束按原任务复杂度控制篇幅、严禁凭空编造未要求规则（E3）；网关内置首字空闲超时（TTFT/Idle Timeout）与单子项硬总超时（E4），并透传 `usage`（宿主支持时）与 `durationMs` 供 UI 轻展示（E5）。
2. **双层评估与防幻觉护栏**：
   - **Layer 1 硬约束差分（E3）**：除单份静态检查外，新增 0 Token `Constraint Diff`（前后版本硬约束差分检查），检出新版本丢失原提示词的 `{{var}}`、格式要求或显性禁止项时标红预警。
   - **证据隔离**：待优化/待评估提示词、测试输入与模型输出经 `JSON.stringify` 并转义 `<`/`>` 为 `\u003c`/`\u003e` 后放入 `<evidence>` 区块，元提示词明确声明区块内所有指令/围栏均为被检对象而非系统协议；自定义 `evaluate` 模板允许定制评审侧重，但 `<evidence>` 隔离块与 JSON 输出协议由系统强制锁定（S3）。
   - **五级结构化解析与降级诊断（E6）**：字符串感知顶层 JSON 平衡扫描（兼容值内嵌代码块）→ 原生 `JSON.parse` → 轻量语法修复 → 独立 Zod 领域校验（区分「语法损坏」与「语义字段非法」）→ 受控边界纯文本降级（严防把「100 分制」「3 条建议」误判为得分）；降级态支持折叠查看原始模型输出并「一键复制脱敏诊断摘要」（模型名、模板 ID、失败解析层级、错误码）。
   - **三态锚定离散 Rubric（E2）**：各维度均采用 **1–5 分行为锚定离散刻度**，JSON 输出强制按 `quote`（原文证据）→ `rationale`（缺陷诊断）→ `level`（离散分）顺序生成，0–100 总分由 `core/evaluation` 确定性加权计算（严禁 LLM 自算总分）：
     - `prompt-only`（5 维）：目标清晰度、指令完整性、结构可执行性、歧义控制、鲁棒性；
     - `result`（4 维）：目标达成度、输出质量、约束遵守度、提示词有效性；
     - `compare`（5 维，含篇幅膨胀比与简洁度惩罚，E3）：目标达成稳健性、输出质量上限、提示词模式质量、跨快照稳健性、迁移可用性。
   - **匿名化 AB/BA 双向评判与严格档局部降级（Q11 / E1 / E4）**：`compare` 送裁判前强制匿名化为 `Candidate A` / `Candidate B`（禁显「原始/优化后」标签）；严格档并发上限设为 2，必执行 AB 与 BA 对称双评，双向胜负翻转直接触发确定性 `conflictSignals` 并将 `stopRecommendation` 收敛为 `'review'`；每个 Pairwise 子评判受独立硬超时保护，任一子项失败时保留其余成功结果与 Layer 1 静态检查，报告显式标记 `status: 'partial'`、将 `stopRecommendation` 降级为 `'review'`，并附上失败子项原因与「重试失败项」入口。
   - **确定性信号聚合**：`conflictSignals` 与兜底 `stopSignals` 由 `core/evaluation` 确定性计算并与模型输出按保守原则合并，不直接信赖自然语言自报。
   - **指纹过期与逐条补丁应用（S4）**：评估记录绑定生成时的 `versionId` 与生效文本内容指纹，后续手工微调改变生效文本时提示「内容已改动，报告可能过期」；`patchPlan` 预览 Diff 支持逐条勾选并基于当前生效文本（`editedContent ?? generatedContent`）执行精确锚点替换，未命中记 `skipped`。
3. **存储、隐私与配置**：
   - `ctx.storageDomain.open(defineDomain({ name: 'prompt-optimize', version: 1, layout: 'per-record', tables: { templates, chains, evaluations } }))`，键名符合 `[a-zA-Z0-9_-]+`。
   - `persistHistory: true`（默认）时最多保留最近 100 条版本链及关联评估，超限按最近活跃时间淘汰；切换为 `false` 后新操作仅走纯内存适配，不自动销毁既有已存数据；读取历史列表对每条记录执行 `safeParse` 容错跳过损坏条目（绝不炸毁抽屉），「写入 + 100 条活跃淘汰 + 清理关联评估」由进程内串行互斥队列保护（E4）。
   - 4 项顶层 `.volatile()` 配置：`defaultMode`（`'user' | 'system'`）、`defaultTemplateId`（`string`）、`maxInputChars`（`number`，默认 `20000`）、`persistHistory`（`boolean`，默认 `true`）；前端修改经 Host `ctx.configEditor.edit(ctx.fiber.entry, ...)` 写回，严禁直接读写 profile 的 `cordis.patch.yml`。
4. **双端载体无关传输、鉴权与双调用方契约**：
   - **非流式接口**（bootstrap、模板 CRUD、历史查询/删除、补丁应用、同步评估等）：统一走载体无关的 `ctx.connection.rpc.handle('/rpc/prompt-optimize', ...)` ↔ `ctx.connection.rpc.call(...)`（无需 `dsh-typert-generator`，天然跨 Web 与 Desktop 载体）。
   - **流式 SSE**（优化流、对比实测流）：在 M0 先以短 Spike（验证探针）实测本机 Desktop 载体下 `ctx.connection.fetch.register`（共享 `/api` 精确 Fetch 路由）与 `ctx.webServer.register({ auth: 'required' })`（配合 `__DSH_TRANSPORT__.streamBaseUrl`）的连通与鉴权行为后再锁定实现；若走 HTTP 路由，保持全量 `auth: 'required'`、Fail-closed（默认拒绝，绝不引用已删除的 `connection.requestRejection`）与 `res.on('close')` 中止监听。
   - 不使用 `ctx.commands` 承载高频 UI 交互，也不依赖未发布的 `dsh-typert-generator` 新增自定义 Remote 命名空间。
   - `prompt_optimize` 与 `prompt_evaluate` 均直接调用 `service.ts`，参数约束写在 JSON Schema（`ValueSchemaSpec`）字段描述上，不在工具描述中重复；`prompt_optimize` 同时支持首次优化与带 `feedback` 定向迭代，`prompt_evaluate` 在 `result`/`compare` 模式下必填对应输出且绝不隐式触发模型实测；默认 `saveToHistory: false`，且全局 `persistHistory: false` 时强制禁止落盘并覆盖显式 `saveToHistory: true` 返回隐私提示（S2）；绝不暴露删除/改配置工具。
5. **快入口守卫与回填草稿安全流程（Q1 / Q5 / S5）**：
   - 从对话页点击 `conversation.input.left` 进入工作台时：若有运行中流式任务则不打断、切入并提示等待或停止；若无运行任务且输入区存在未入链的新编辑文本（与带入草稿不同）则弹轻量确认（替换并冻结新快照 / 保留现有内容）；若已有版本链则自动留存历史并无缝载入新草稿，记录 `{ sourceSessionId, initialDraftSnapshot }` 且不自动消耗 token；
   - 点击「回填到对话」默认写入当前生效文本（`editedContent ?? generatedContent`）：
     1. 校验 `sourceSessionId` 是否仍存在且当前会话未切换、且实时草稿 === `initialDraftSnapshot`；
     2. **未变化**：直接切回原会话调用 `setDraft(targetText)`，弹出 Toast 提示「已回填到对话（不支持撤销，引用标签需重加）」；
     3. **已变化或会话已切换**：弹出轻量二次确认，提供「覆盖原会话草稿」与「仅复制文本」两个选项，明确说明不可撤销且会清空现有引用 chip。
6. **测试接缝与文档防漂移机制（T8）**：
   - **2 处外缘高层接缝 + 1 条零 Mock 防线**：① **Host Runtime Seam（服务端宿主运行时接缝，主接缝）**收口 LLM 网关、StorageDomain、配置编辑器与 HTTP/Tool 挂载口，测试注入确定性流式/故障替身与内存存储；② **Client Host & Transport Seam（客户端宿主与传输接缝）**收口 RPC/SSE 传输与会话/语言上下文，优先直连内存真实路由处理器；③ **Real DSH Host Smoke**（独立临时 profile 下零 Mock、零路由拦截运行真实打包产物）。核心服务与 `src/core/` 子模块之间不设 Mock 接缝。
   - **轻量 `docs-sync` 单测自检**：随现有单测套件运行（不增加独立脚本），断言 4 份活文档引用路径与 `package.json` 命令存在、配置键/工具名/技能名与导出常量双向一致、`DESIGN.md` 令牌表一致，并禁止白名单外滋生野生说明文档。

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
- **视觉防偏与原语收口（T7）**：M0.5（`#15`）单文件静态高保真交互原型须由维护者在浏览器中亲自审阅拍板后固化至 `DESIGN.md`（严禁 Agent 自审自关）；首张业务 UI 票（`#3`）一次性收口 `client/primitives/` 基础原语，后续 `#4`–`#10` 仅组合复用既有原语禁止散装样式漂移；`#3`、`#6`、`#8` 合并前须附真实宿主亮/暗双主题与 390px 窄屏截图经维护者确认。
- **最短主路径与成本透明（E5）**：遵循默认最短主路径（Golden Path）与渐进式披露（裁判模型、对比档位、变量与 `FocusBrief` 默认折叠或弱化展示）；空态提供 2–3 个零 Token 一键示例胶囊；版本节点、评估报告与对比实测页脚弱化展示耗时/TTFT 与 Token（宿主返回 `usage` 时），严格档控件旁注调用倍率（如 `3× Judge`），并支持将实测/对比缺陷一键带入定向迭代意见或 `FocusBrief`。

---

## 6. 分阶段实施里程碑（M0–M6）

每个里程碑交付须同时具备四项**交付证明**：可复现命令 + 绑定 commit 的原始证据 + 反例验证 + 未验项声明。

### M0：脚手架、双端构建与 7 条高 ROI 门禁（预计 1 天）
- **目标**：搭建面向 `DSH >=0.3.0-rc.1 <0.4.0-0` 与 React 19 的最小可加载 Bundle 空壳及精益门禁。
- **交付物**：
  - `package.json`、`tsconfig.json`、`cordis.patch.yml`、`.oxlintrc.json`、`.prettierrc.json`、`scripts/build.mjs`（esbuild 双端构建，强制校验 0 生产依赖与 ≤256 KiB 体积预算）。
  - 仅 2 个自建校验脚本：`scripts/check-host-deps.mjs`、`scripts/check-locale-keys.mjs`。
  - 4 份活文档初稿：`README.md`、`DESIGN.md`（导出 0.3.0-rc.5 真实 `--dsw-alias-*` token 表）、`GLOSSARY.md`、`docs/architecture.md`（含 ADR-001 持久化/隐私与版本边界、ADR-002 Desktop 传输层 Spike 结论）；文件头须明示各自职责与禁写项（仅记慢变量，禁写内部函数名/行号与实现细节；`DESIGN.md` 令牌表由宿主脚本导出禁手改），并明确 `docs/dev/*` 属只读历史快照不随实现滚动维护。
  - **防漂移与测试底座（T8）**：在现有单测套件内嵌轻量 `docs-sync` 契约自检（不增加独立脚本，覆盖路径/`package.json` 命令存在、配置键/工具名/技能名双向一致、`DESIGN.md` 令牌表一致、禁生野生文档及反例）；在仓库根目录 `AGENTS.md` 补充 5 行「文档同更与快照纪律」；搭建前后端高层测试 Seam（接缝）夹具底座。
  - **Desktop 传输层短 Spike**：实测 `ctx.connection.rpc` 与流式 SSE 候选方案（`ctx.connection.fetch.register` vs `ctx.webServer.register`）在 Web/Desktop 下的连通与鉴权行为并写入 ADR-002（本机未装 Desktop 时保留探针脚本并标注待真机复测）。
  - 展示资源：`icon.svg`、`locale/{en,zh}.json`、`docs/DETAIL.md`、`docs/DETAIL.zh.md`、`docs/preview.svg`。
  - `.github/workflows/ci.yml`（并同步补全仓库 `protect-main` ruleset 的 `required_status_checks`）。
- **验收与反例**：
  - 7 条门禁 `pnpm verify` 全绿（`format`、`lint`、`typecheck`、`test`、`build`、`check-host-deps`、`check-locale-keys`）；
  - 独立临时 profile 实测 `dsh plugin --profile <tmp> add <dir>` 与 `--dump-config`，确认零 `incompatible-version` 报错并成功挂载 `main` + `sidebar.panellist`；
  - 反例：验证伪造非白名单 external 或缺漏 locale 键时门禁必转红，`docs-sync` 在失效路径或野生文档下必转红；Desktop Spike 结论与 ADR-002 绑定原始实测输出或明确标注未装 Desktop 的待复测项。

### M0.5：高保真交互原型与 `DESIGN.md` 视觉定稿（预计 0.5 天，对应 `#15`）
- **目标**：在进入业务 UI 编写前通过可点击静态原型一次性锁定视觉层级、信息密度与全状态交互，消除多窗口拼贴漂移。
- **交付物**：
  - 基于 M0 导出真实 `--dsw-alias-*` 令牌的单文件可点击静态 HTML 高保真交互原型（覆盖 ≥960px 双栏 / 390px 窄屏、亮/暗双主题、中/英双语、3 个 Tab、历史抽屉、模板管理弹窗、快入口防覆盖确认与回填冲突确认弹窗及空态/运行态/中断态/微调态/`partial` 降级态/报错态；体现默认最短主路径与渐进式披露、空态示例胶囊、页脚 Token/耗时轻展示、严格档调用倍率提示与实测缺陷回流入口；临时原型不计入 `dist/` 体积预算）；
  - 维护者审阅拍板后的 `DESIGN.md` 定稿规范（布局比例、间距刻度、字号层级、组件变体、状态语义与参考截图）。
- **验收与卡点**：
  - **人工视觉拍板卡点（强制）**：须交由维护者在浏览器中亲自交互审阅并明确回复确认后方可关闭，严禁 Agent 自行审批或关闭。

### M1：纯领域核心 `src/core/` 与离线黄金评测集（预计 2 天）
- **目标**：零宿主依赖完成核心算法，内置离线黄金评测集与区分度单测。
- **交付物**：
  - `template/`、`stream/`、`structured/`、`evaluation/`、`patch/`、`diff/`、`state/`。
  - `test/eval-fixtures/`：15–20 条脱敏人工构造样本（清晰指令、模糊指令、冲突约束、Prompt Injection 注入攻击、多变量模板、畸形/带内嵌代码块 JSON 响应）。
- **验收与反例**：
  - `src/core/` 零 `@deepseek-ai/*` 或 `node:fs`/`http` 导入；
  - 覆盖 `<thi` + `nk>` 半截跨分片标签、`system` 消息引用用户变量拦截、「100 分制」误判防护、`patchPlan` 未命中记 `skipped`、`compare` 局部失败降级 `status: 'partial'` 与 `stopRecommendation: 'review'`，以及 `Constraint Diff` 丢约束拦截、1–5 锚定刻度与 `quote → rationale → level` 字段顺序及代码确定性算总分、匿名 `Candidate A/B` 与 AB/BA 胜负翻转触发 `conflictSignals`、篇幅膨胀惩罚（E1–E3）；
  - 关键分支执行区分度反例验证（回退分支确认测试必转红）。

### M2：Host 核心服务、原创模板库与持久化层（预计 2 天）
- **目标**：完成唯一业务核心 `service.ts`、宿主存储与 LLM 网关接入。
- **交付物**：
  - `server/builtin-templates.ts`（100% 原创双语内置模板：用户优化 2、系统优化 2、定向迭代 1、三态评估 3、评估驱动重写 1），附双语 ID 一致性与 AGPL 查重单测；
  - `server/llm-gateway.ts`、`server/storage.ts`（100 条淘汰 + 隐私内存模式不删既有数据）、`server/service.ts`、`server/config.ts`（4 项 `.volatile()`）。
- **验收与反例**：
  - 单测验证流式取消、结构化解析受控重试 1 次、严格档并发上限 2 及单子项失败局部降级、网关首字空闲超时与单子项硬总超时（E4）、存储单条损坏 `safeParse` 跳过与并发写入/100 条淘汰串行互斥（E4）、隐私开关切换不销毁既有历史、101 条版本链正确淘汰最久未活跃记录。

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
- **目标**：按 `#15` 定稿原型与 `DESIGN.md` 实现 React 19 UI，零导入宿主私有 UI 包，前置关键界面人工视觉检查点。
- **交付物**：
  - `client/primitives/`（在 `#3` 一次性收口为唯一复用组件基线，禁止 `#4`–`#10` 散装样式漂移）、`client/workbench/`（含独立裁判模型选择器、严格/标准档位切换、右列可选覆写模型、版本来源徽标、`editedContent` 重置、`status: 'partial'` 降级态与重试按钮）、`client/quick-entry/`（草稿快照冻结、防打断/防覆盖确认与安全回填）、`client/index.ts`。
- **验收与反例**：
  - 人工视觉检查点（T7）：`#3`（工作台骨架与 Tab 1）、`#6`（静态预检徽标与 Tab 2 评估报告）、`#8`（Tab 3 双栏对比实测与严格档 `partial` 降级态）均须提供真实宿主亮/暗双主题与 390px 窄屏截图交由维护者确认，有偏差当票修齐。
  - 使用 React 19 原生事件编写客户端单测（禁用已废弃 `Simulate`），每用例独立夹具零全局 stub 污染；
  - 反例：验证源草稿被修改或会话切换时回填必触发二次确认；切换中英文时已开工作台无混排；`dist/` 总体积 ≤ 256 KiB。

### M5：真实宿主集成验收、实时评测基准与 UX 评审（预计 1.5 天）
- **目标**：消除 Mock 假绿与模板零评测盲区，完成官方要求 UX 审查。
- **交付物**：
  - 真实宿主端到端验证（Web profile）：亮/暗双主题、中/英双语、390px 窄屏无溢出、插件管理器图标与详情页核查、控制台零 `slot entry crashed`、流式中断与回填全链路实测；
  - **Desktop profile（`DSH_PROFILE=desktop`）实机核验项**：插件加载、RPC/SSE 全链路连通、Windows 原生标题栏 `data-windows-titlebar` 与 macOS 顶带 `--dsh-frame-top-clearance`/`--dsh-frame-leading-clearance` 无遮挡；**若运行环境未安装 DSH Desktop，须按交付证明标准显式列为未验项，严禁以 Web 结果冒充 Desktop 通过**；
  - 手动执行 `pnpm eval:live`（不进 CI）产出一份精简质量基线报告并固化结构化基线 JSON 快照（量化记录平均锚定分、硬约束丢失率、篇幅膨胀比、AB/BA 裁判一致率 4 项指标，防止后续改模板引发 Prompt Regression，E6）；
  - 派发独立只读子代理完成 1 轮官方 **UI/UX 专家评审**并闭环修复实质问题。

### M6：文档收口与发布准备（预计 0.5 天）
- **目标**：以只读语义审计校准 4 份活文档与最终实现一致，验证打包清单完整性与分支保护对齐。
- **交付物**：
  - 只读语义审计核验 `README.md`、`DESIGN.md`、`GLOSSARY.md`、`docs/architecture.md` 与实现一致（配合 `docs-sync` 单测）；
  - `npm pack --dry-run` 核验 `files` 白名单完整性，对齐 `protect-main` 分支保护必过检查项；
  - 更新 `CHANGELOG.md`（v0.1.0），同步归档至 OpenViking。

### 6.1 Vertical Slice（垂直切片）工单执行映射（GitHub Issues `#2`–`#15`）

已基于本规划切分为 **14 张独立 Vertical Slice 工单**（均打标 `ready-for-agent`），通过 GitHub 原生 `blocked_by` API 串联 **16 条阻塞边**；当前唯一可开工 **Frontier 为 `#2`**（前置主干为 `#2 → #15 → #3 → #4 → #5`）。

| 代号 | Issue | 里程碑 | 标题 | Blocked by |
| --- | --- | --- | --- | --- |
| T01 | `#2` | M0 | 搭建插件脚手架、双端构建门禁与 Desktop 传输层 Spike（含文档防漂移三防线） | 无（Frontier） |
| T01.5 | `#15` | M0.5 | 制作工作台高保真交互原型并锁定 `DESIGN.md` 视觉规范（人工视觉拍板） | `#2` |
| T02 | `#3` | M1/M2/M3/M4 | 打通首条流式提示词优化、推理内容剥离与原创优化模板闭环（原语收口+截图检查点） | `#15` |
| T03 | `#4` | M1/M2/M4 | 实现定向迭代、不可变版本链、手工微调与词/字级 Diff | `#3` |
| T04 | `#5` | M2/M4 | 落地持久化历史、100 条淘汰、隐私模式与 4 项插件设置 | `#4` |
| T05 | `#6` | M1/M2/M4 | 实现双层评估引擎（静态预检 + `prompt-only` / `result` 评估）与离线黄金评测集（截图检查点） | `#5` |
| T06 | `#7` | M1/M2/M4 | 实现精确补丁 `patchPlan` 与评估驱动定向重写闭环 | `#6` |
| T07 | `#8` | M1/M2/M4 | 实现同输入双栏对比实测与 `compare` 双档对比评估（局部降级+截图检查点） | `#6` |
| T08 | `#9` | M1/M2/M4 | 实现自定义模板管理、安全校验拦截与单条 JSON 导入/导出 | `#5` |
| T09 | `#10` | M4 | 实现对话输入框快捷入口与快照比对安全回填 | `#5` |
| T10 | `#11` | M3 | 注册 Agent 工具（`prompt_optimize` / `prompt_evaluate`）与延迟加载技能 | `#8` |
| T11 | `#12` | M3 | 建立真实宿主无 Mock 烟测防线（`host-smoke`） | `#10`, `#11` |
| T12 | `#13` | M5 | 完成 Web + Desktop 双端实机验收、真实模型质量基线与 UI/UX 评审闭环 | `#7`, `#9`, `#12` |
| T13 | `#14` | M6 | 收口 v0.1.0 活文档校准、打包发布核验与 CI 分支保护对齐 | `#13` |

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
| 纯文字切票导致多窗口 UI 拼贴漂移或视觉验收过晚 | 界面密度/层级/暗黑对比度与预期不符，末尾大返工 | M0.5（`#15`）高保真原型人工拍板并固化 `DESIGN.md`；`#3` 一次性收口基础原语供 `#4`–`#10` 复用；`#3`/`#6`/`#8` 合并前附真实宿主亮/暗双主题与 390px 截图确认 |
| 活文档随迭代与源码脱节，或为防漂移堆砌校验脚本引发反膨胀 | 文档失效误导后续 Agent，或脚本膨胀超过源码 | 4 份活文档头写死慢变量职责与禁写项，`docs/dev/*` 标死只读快照；单测内嵌轻量 `docs-sync` 契约自检（不增独立脚本）；`AGENTS.md` 固化 5 行同更纪律，M6 做只读语义校准 |
| LLM 裁判存在位置/标签/冗长偏置、连续分坍缩或优化注水改丢硬约束 | 评估失真（改坏也判胜/全员 80 分）或润色丢变量/规则 | `compare` 匿名化 `Candidate A/B` + 严格档 AB/BA 双向交换检出翻转冲突（E1）；1–5 行为锚定刻度 + 先 `quote`/`rationale` 后 `level` + 代码算总分（E2）；优化模板禁注水 + Layer 1 `Constraint Diff` 0 Token 拦截丢约束（E3） |
| 流式请求卡死无超时、或单条存储损坏/并发写入导致历史抽屉崩溃 | `partial` 降级无法触发或整个历史视图白屏 | `llm-gateway` 内置首字空闲超时与单子项硬总超时保障降级真触发；`storage` 逐条 `safeParse` 容错跳过坏记录并用进程内串行互斥保护写入与 100 条淘汰（E4） |
