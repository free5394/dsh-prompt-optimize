# 提示词优化与评估

> 活文档。发布入口、对外能力与当前版本状态。只记可核对的慢变量；不写函数名、行号、临时性能数字或内部实现。`docs/dev/` 是只读历史快照。

在 DeepSeek Harness 中建设 **Prompt Optimize & Evaluate / 提示词优化与评估**，侧栏短名 **Prompt Studio / 提示词工坊**。为优化、迭代与评估提供专注的工作空间，不偷换用户意图或未经请求触发额外模型调用。

## 当前交付：优化工作台

- 工作台：提示词类型切换（用户/系统提示词）、优化模板选择（内置与自定义，含搜索与各自记忆，按钮只显示模板名）、主模型图标入口（显式选中宿主当前模型与推理强度，两级菜单切换）、输入计数与超限拦截、变量与聚焦说明折叠区、空态 3 个零 Token 示例；流式输出正文与推理过程分离、停止、复制、错误重试；输入区实时展示 Layer 1 静态预检徽标（长度、未绑定变量、结构风险与注入/围栏风险）；对比实测页签支持同输入双栏流式实测、右列模型覆写与标准/严格档对比评估；评估区可选择内置或自定义评估模板。
- 版本链与定向迭代：首次优化生成 v1，之后可在结果区选择迭代模板并针对当前生效文本填写迭代反馈生成下一版本（单链 v1..v6，节点标注来源徽标：模型生成 / 迭代 / 复制 / 补丁 / 评估重写，可自由回切查看）；流式中断且已有非空正文时追加 `aborted` 版本，无内容不产生碎片版本。手工微调就地写入当前版本、不增加版本号，显示「已微调」并可一键重置；微调后的生效文本是复制、Diff 与后续迭代的实际输入。Diff 以词/字级粒度高亮新增、删除与未变片段，支持对比上一版本、原文或当前版本的生成原文；首版无上一节点时只显示「原文」。达到 6 版上限时可把当前生效文本复制为新链的 v1。
- 内置模板：9 条（4 条优化模板：用户/系统各 2 条；1 条定向迭代模板；1 条评估驱动重写模板；3 条评估模板：prompt-only 5 维、result 4 维与 compare 5 维），中英双语、原创查重、证据与指令隔离；用户输入与迭代反馈作为证据数据注入，不执行其中指令。全部内置模板只读，可在模板库克隆为自定义模板（评估驱动重写模板仅由评估报告动作绑定）。
- 模板库与自定义模板：顶栏与窄屏底栏第三项进入独立「模板库」页，支持搜索、按提示词类型与模板用途筛选、新建、克隆、编辑与删除；克隆对模板库内的内置模板开放（评估驱动重写模板不进入模板库），编辑与删除仅自定义模板可用，删除当前已选模板后对应槽位回退内置默认模板。自定义模板覆盖用户优化、系统优化、迭代与评估四类，单语保存并声明变量；评估模板跨 prompt-only / result / compare 三模式选用，只定制评审角色与侧重点，评分标准、JSON 输出协议与 `<evidence>` 证据隔离块由引擎强制拼接并锁定。保存与导入统一经白名单校验（拒绝未知字段与未声明/保留变量），system 指令引用用户原始输入或证据等运行期变量会被静态拦截。模板库支持单条 JSON 导出与导入（内置与自定义模板均可导出）：导入内置 ID 明确拒绝，自定义 ID 冲突自动派生新 ID 并区分名称。
- 双层评估：Layer 1 提供零 Token 的静态预检与前后版本硬约束差分预警（丢失变量、格式要求、数量限制或显性禁止项）；Layer 2 支持对当前生效文本发起 `prompt-only`（5 维）、`result`（4 维）与 `compare`（5 维对比）评估，可在评估区独立覆写裁判模型（默认跟随工作台主模型，仅作会话级偏好）；1–5 分行为锚定维度由领域层确定性加权为 0–100 总分；五级结构化 JSON 解析与最多 1 次格式纠错重试，失败时降级保留原始输出并支持一键复制脱敏诊断摘要；评估记录绑定内容指纹，微调生效文本后提示过期、重置后消失。对比实测（Tab 3）在同一测试输入下并排流式运行原始提示词与当前版本输出，默认共用测试模型、可为右列单独覆写模型；标准档 1 次综合裁判，严格档 AB/BA 两次成对评判（并发上限 2）加 1 次汇总共 3 次裁判并旁注 `3× Judge`；匿名候选 `Candidate A`/`Candidate B` 不透出原始/优化身份；严格档 AB/BA 翻转、汇总与成对不一致、硬约束丢失或篇幅膨胀（含简洁度惩罚）以确定性冲突/停止信号收敛为 `review`；单子项失败或硬超时以 `status: partial` 保留可用结果与失败原因，支持一键重试恢复完整；对比缺陷可一键带入定向迭代。
- 精确补丁与评估驱动重写：评估报告可勾选补丁计划逐条预览并应用为精确补丁版本（来源徽标 `patch`），或按评估结果定向重写生成新版本（来源徽标 `rewrite`）；两者都追加到版本链并保留手工微调与生效文本语义；对比实测报告不提供重写入口，改为将缺陷一键带入定向迭代。
- 对话输入框快捷入口与安全回填：在对话输入框左侧注册「带入工作台」快入口，非空草稿连同来源会话与冻结快照带入工作台（零模型调用，空草稿直接打开空白工作台）；有流式任务运行时不打断并提示，工作台输入区存在未入链编辑且与带入草稿不同时二次确认（替换并冻结新快照 / 保留现有内容）；回填前校验源会话仍存在、当前会话未切换且源会话实时草稿严格等于冻结快照，一致才直接回填，否则弹出二次确认并提供「覆盖原会话草稿」与「仅复制文本」两分支；确认弹窗支持 Escape 关闭与焦点管理，回填后通过宿主通知提示不支持撤销、引用标签需重新添加。
- 服务端：宿主 LLM 流式网关（首 token/空闲/总超时、中止传播、稳定错误码与用量归一化）、受保护 SSE 路由（`/api/prompt-studio/stream` 与对比实测双栏路由 `/api/prompt-studio/compare`，含 413 限额与流式字节计数；迭代请求强制校验反馈，缺失/空白/超长返回 `ITERATION_FEEDBACK_INVALID`）、评估 RPC 与目录 RPC（仅 owner 可读）。
- 历史与设置：历史页按最近活跃时间倒序平铺已存版本链，支持搜索、时间范围筛选、详情、以只读快照恢复到工作台、复制为新链、删除与清空；顶栏设置弹窗可改默认提示词类型、默认模板、最大输入字符数与「保留历史」，仅提交差量补丁，保存失败保留草稿并提示；关闭「保留历史」（隐私模式）时切换至隔离会话内存，不展示也不修改已有持久化记录。
- 对外配置键（四个）：`defaultMode`、`defaultTemplateId`、`maxInputChars`、`persistHistory`；默认值依次为 `user`、`builtin-optimize-user`、`20000`、`true`。四项均已接入工作台、请求校验或历史开关。
- 包图标与 16:9 预览、双语详情页、四份活文档；接口与资源通过契约校验。
- 打包产物已装入隔离的临时 profile 并在真实宿主 0.3.0-rc.5 中实测：侧栏「提示词工坊」入口与主面板挂载成功，宿主控制台无槽位崩溃或版本不兼容记录；客户端只从宿主加载 `react`。Desktop 未安装，其载体与 `streamBaseUrl` 行为列为未验项。
- 开启「保留历史」时版本链与所属评估记录经宿主 storageDomain 持久化（全局最多 100 条版本链）；自定义模板经同一 storageDomain 的 templates 表持久化并在重载后恢复，清空历史不删除模板。
- 预留 Agent 工具：`prompt_optimize`、`prompt_evaluate`（待 #11 交付）。
- 预留 Skill：`prompt-engineering-workflow`（待 #11 交付）。

## 本地命令

在仓库根目录执行；`pnpm install --frozen-lockfile` 安装开发工具。在 Git worktree 中无需重复安装：`pnpm check` 会自动把祖先目录（通常是主检出）的 `node_modules/.bin` 前置进 PATH；找不到 `prettier` 时直接报出补救命令。

| 命令                                        | 用途                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                                | 十一项门禁全跑（含 `verify:agpl` 与 `verify:evidence`）：首段批量执行快速检查（`format`、`lint`、`typecheck`、`test:fast`），任一失败会汇总全部失败项并退出，不进入构建与证据门禁；全部通过后按顺序跑其余七项。入口会先清掉宿主注入的 `GIT_DIR`/`GIT_WORK_TREE`。                                                 |
| `pnpm check:fast`                           | 快速反馈：只跑格式化、静态检查、类型检查与不含证据门禁的单元测试（`test:fast`），四项批量执行、失败时汇总全部失败项，未提交改动也能通过；不含构建、样式/原型/宿主依赖/语言包/证据校验。                                                                                                                           |
| `pnpm format`                               | 格式检查；`pnpm format:fix` 修复。                                                                                                                                                                                                                                                                                |
| `pnpm lint`                                 | 静态检查。                                                                                                                                                                                                                                                                                                        |
| `pnpm typecheck`                            | TypeScript 类型检查。                                                                                                                                                                                                                                                                                             |
| `pnpm test`                                 | 全量单元测试（含证据门禁测试）。                                                                                                                                                                                                                                                                                  |
| `pnpm test:fast`                            | 快速单元测试（不含证据门禁），供 `pnpm check:fast` 使用。                                                                                                                                                                                                                                                         |
| `pnpm verify:evidence`                      | 证据门禁：校验 `docs/evidence/` 的截图、脚本、命令、提交树与 AGPL 溯源。                                                                                                                                                                                                                                          |
| `pnpm build`                                | 双端构建、零生产依赖与体积门禁；剩余预算不足 2 KiB 时打印警告。                                                                                                                                                                                                                                                   |
| `pnpm check:styles`                         | 校验工作台样式与原型锁定样式及扩展样式一致；`pnpm build:styles` 重新生成 `src/client/styles.ts`（生成物，评审看 `src/client/workbench/extra-styles.css` 与 `scripts/build-styles.mjs` 的 diff）。                                                                                                                 |
| `pnpm check:host-deps`                      | 宿主依赖白名单检查。                                                                                                                                                                                                                                                                                              |
| `pnpm check:locale`                         | 双语键与展示元数据检查。                                                                                                                                                                                                                                                                                          |
| `pnpm build:prototype`                      | 从原型源目录重新生成单文件原型 `index.html`。                                                                                                                                                                                                                                                                     |
| `pnpm verify:prototype`                     | 原型浏览器门禁：校验生成物与源一致，并跑 252 组合矩阵与交互断言；需本机 Chromium/Chrome。                                                                                                                                                                                                                         |
| `pnpm export:tokens`                        | 从实际 DSH 安装刷新令牌表。                                                                                                                                                                                                                                                                                       |
| `pnpm verify:host`                          | 隔离 profile 打包安装与浏览器挂载实测；需 `DSH_PACKAGE_PATH`，自动发现 Playwright Chromium 与 root 无沙箱。                                                                                                                                                                                                       |
| `pnpm verify:host -- --out -`               | 同 `verify:host`，但把完整证据 JSON 写到标准输出，供提交后再落盘重签，避免证据里的 commit 因后续提交或变基悬空；证据 file 自身改动不计入 `worktreeDirty`。                                                                                                                                                        |
| `pnpm verify:templates`                     | 模板库端到端验证：在隔离真实宿主与 Chromium 中覆盖新建/重载恢复/工作台选择/评估模板选择/导入拒绝/删除回退，输出 PASS/FAIL 与 JSON 摘要；需 `DSH_PACKAGE_PATH`。                                                                                                                                                   |
| `pnpm capture:host`                         | 重拍工作台空态 `docs/evidence/workbench-*.png`、模板库 `docs/evidence/template-library-*.png`（亮/暗 × 1280/390）与新建模板模态 `docs/evidence/template-editor-light-1280.png`；需 `DSH_PACKAGE_PATH`。                                                                                                           |
| `pnpm capture:eval`                         | 重拍评估报告与对比实测 Tab 的亮/暗 × 1280/390 截图（空态、异常预检徽标、预检、完成、评估过期、结果评估、降级态、双栏实测、右列覆写选中第二模型、严格档 partial 与恢复、结论条；清单以 `scripts/lib/screenshot-manifest.mjs` 为准）并写 `docs/evidence/eval-full.json`；需 `DSH_PACKAGE_PATH`。                    |
| `pnpm run capture:host:chain`               | 真实宿主全链路截图与证据：结果、运行态、中断、微调、Diff、6 版上限、复制新链，亮暗 × 1280/390 截图（清单以 `scripts/lib/screenshot-manifest.mjs` 为准）与 `docs/evidence/host-full-chain.json`；需 `DSH_PACKAGE_PATH`。                                                                                           |
| `pnpm capture:patch-rewrite`                | 补丁与重写验收：补丁计划、Diff 预览、重写结果、补丁应用与跳过提示截图（清单以 `scripts/lib/screenshot-manifest.mjs` 为准）与 `docs/evidence/patch-rewrite-full.json`；需 `DSH_PACKAGE_PATH`。                                                                                                                     |
| `pnpm capture:quick-entry`                  | 快捷入口与安全回填验收：空草稿/冻结快照/恢复、运行中防打断、未入链防覆盖、旧链留存历史、回填一致直写、草稿已变与会话已切冲突分支截图（清单以 `scripts/lib/screenshot-manifest.mjs` 为准）与 `docs/evidence/quick-entry.json`；需 `DSH_PACKAGE_PATH`。                                                             |
| `pnpm evidence:refresh`                     | 统一刷新证据：先确认工作树干净（`docs/evidence` 除外），依次执行 `build`、`check:agpl`、`capture:host`、`capture:host:chain`、`capture:eval`、`capture:patch-rewrite`、`capture:quick-entry`、`verify:evidence`（`capture:*` 瞬时失败自动重试一次），通过后提示提交证据再跑 `pnpm check`；需 `DSH_PACKAGE_PATH`。 |
| `pnpm run check:agpl -- --archive <tar.gz>` | 离线 AGPL 查重：`--archive` 先核对上游归档 SHA-256 再解压扫描，也可 `--upstream <已解压目录>`；不传参数时取 `PO_AGPL_ARCHIVE`/`PO_AGPL_UPSTREAM` 或默认缓存 `~/.cache/po-agpl/prompt-optimizer-2.19.4.tar.gz`；写 `docs/evidence/agpl-dedup.json`（`--out` 可改路径）。全程不联网。                               |
| `pnpm verify:agpl`                          | AGPL 门禁模式（`check:agpl --check`）：只扫描不写证据，`proseHits` 非空或已提交证据摘要过期即退出 1；`pnpm check` 与 CI 均运行此步。                                                                                                                                                                              |
| `pnpm run manual-host`                      | 常驻隔离人工验收宿主：`-- start [--mock]` 启动（`--mock` 用内置 mock LLM）、`-- status` / `-- stop` / `-- smoke` 查看与冒烟；需 `DSH_PACKAGE_PATH`。                                                                                                                                                              |
| `pnpm probe:transport`                      | 复测 Web 宿主上的 RPC 与两套 SSE 候选；需 `DSH_PACKAGE_PATH`。                                                                                                                                                                                                                                                    |

## 前置条件

运行真实宿主相关命令（`pnpm verify:host`、`pnpm verify:templates`、`pnpm capture:host`、`pnpm run capture:host:chain`、`pnpm capture:eval`、`pnpm capture:patch-rewrite`、`pnpm capture:quick-entry`、`pnpm evidence:refresh`、`pnpm run manual-host`、`pnpm probe:transport`）前：

- 将 `DSH_PACKAGE_PATH` 指向本机已安装的 `@deepseek-ai/dsh` 根目录（含 `package.json` 与 `lib/bin.js`）。
- 单独运行 `pnpm capture:*` 前需先有 `pnpm build` 产物；`pnpm evidence:refresh` 会自动先执行构建。
- 浏览器脚本优先读取 `DSH_VERIFY_BROWSER`，否则自动探测系统路径与 Playwright 缓存；未找到时会打印已探测路径列表。
- 仓库已在 `pnpm-workspace.yaml` 配置 `pmOnFail: ignore`，避免只读 store 下 pnpm 12 版本切换失败；临时命令行覆写使用 `pnpm_config_pm_on_fail=ignore`。
- 当前环境未安装 Desktop 载体，上述探针与截图只覆盖 Web，不把 Web 结果当作 Desktop 实测。

## 证据与复核

- 需要重拍或复核全部证据时，先提交代码，再运行 `pnpm evidence:refresh`：它统一执行构建、AGPL 查重与下列全部真实宿主截图脚本（`capture:*` 步骤遇到瞬时失败会自动重试一次），并在结束时提示先提交证据再跑 `pnpm check`。模板库的 CRUD、导入拒绝与评估模板选择可用 `pnpm verify:templates` 独立复验。以下逐条说明各脚本与证据文件。
- Web 挂载证据见 [host-mount-web.json](./docs/evidence/host-mount-web.json)：记录被测 `commit`、提交树 `tree` 与 `worktreeDirty`（忽略证据文件自身）；门禁校验 `tree` 是仓库中的真实树对象，并在 `commit` 对象可查时校验 `commit^{tree}` 与之一致，不再要求 `commit` 是当前分支祖先；压缩合并丢弃对象时保留记录，浅克隆会报错并要求完整历史检出。门禁还会校验证据记录的产品树与当前 HEAD 在 `src/`、`locale/`、`cordis.patch.yml`、`icon.svg` 上一致：只改文档、脚本或 `package.json` 不会使旧证据失效，改动产品路径后必须先提交代码再运行 `pnpm evidence:refresh`。传输证据见 [transport-web.json](./docs/evidence/transport-web.json)。
- 工作台亮/暗主题与 390px 窄屏的**空态**截图在 [docs/evidence/](./docs/evidence/) 下的 `workbench-*.png`，模板库（内置模板、筛选与只读操作按钮）与新建模板模态截图在 `template-library-*.png` 与 `template-editor-light-1280.png`，均由 `pnpm capture:host` 产生；模板库截图只展示空态与编辑表单，不替代自动化测试对 CRUD、导入导出与安全拒绝的断言。
- 真实宿主**全链路**交互截图（结果、运行态、中断、微调、Diff、6 版上限、复制新链，亮暗 × 1280/390；清单见 `scripts/lib/screenshot-manifest.mjs` 与 [host-full-chain.json](./docs/evidence/host-full-chain.json)）与记录见 [host-full-chain.json](./docs/evidence/host-full-chain.json)，由 `pnpm run capture:host:chain` 产生；它运行在隔离 `DSH_HOME` 的真实 Web 宿主上，用本地 mock SSE 后端驱动，不调用真实模型，只覆盖 Web、不含 Desktop。
- 双层评估与 compare 对比实测截图（空态、异常预检徽标、预检、完成、评估过期、结果评估、降级态、双栏实测、右列覆写选中第二模型、严格档 partial 与恢复、结论条；清单见 `scripts/lib/screenshot-manifest.mjs` 与 [eval-full.json](./docs/evidence/eval-full.json)）与记录见 [eval-full.json](./docs/evidence/eval-full.json)，由 `pnpm capture:eval` 产生；同样运行在隔离 `DSH_HOME` 的真实 Web 宿主上，用本地 mock OpenAI 兼容端点驱动评估 RPC，不调用真实模型，只覆盖 Web。
- 精确补丁与评估驱动重写验收（补丁计划、Diff 预览与子集勾选、重写 v1、补丁 v2、手工微调后未命中跳过提示；清单见 `scripts/lib/screenshot-manifest.mjs` 与 [patch-rewrite-full.json](./docs/evidence/patch-rewrite-full.json)）与记录见 [patch-rewrite-full.json](./docs/evidence/patch-rewrite-full.json)，由 `pnpm capture:patch-rewrite` 产生；同样运行在隔离 `DSH_HOME` 的真实 Web 宿主上，用本地 mock OpenAI 兼容端点驱动，不调用真实模型，只覆盖 Web。
- 对话输入框快捷入口与安全回填验收（空草稿、冻结快照与恢复、运行中防打断、未入链防覆盖、旧链留存历史、回填一致直写、草稿已变与会话已切冲突分支；清单见 `scripts/lib/screenshot-manifest.mjs` 与 [quick-entry.json](./docs/evidence/quick-entry.json)）与记录见 [quick-entry.json](./docs/evidence/quick-entry.json)，由 `pnpm capture:quick-entry` 产生；同样运行在隔离 `DSH_HOME` 的真实 Web 宿主上，用本地 mock SSE 后端驱动并记录模型流请求次数，不调用真实模型，只覆盖 Web。
- 离线 AGPL 查重结论、上游归档来源（仓库、tag、commit、归档 SHA-256）与扫描计数见 [agpl-dedup.json](./docs/evidence/agpl-dedup.json)，由 `pnpm run check:agpl -- --archive <tar.gz>` 产生；归档 SHA-256 不符即拒绝。解压按 tar 实现自动选择参数（bsdtar 传 `--options hdrcharset=UTF-8`，GNU tar 直接 `-xzf`）；通用 UI 短标签白名单见 `scripts/agpl-allowlist.json`（每条附理由），命中分类为 `generic-token`、`code-fragment`、`allowlisted` 与 `prose`，只有 `prose` 会阻断门禁；`verify:agpl` 还会对比已提交证据的扫描摘要，证据过期同样失败，需提交代码后运行 `pnpm run check:agpl` 刷新并单独提交证据。CI 会缓存或下载同一归档到默认路径后运行 `verify:agpl`。
- 结论与未验边界见 [架构决策 ADR-002](./docs/adr/0002-dual-transport-streaming.md)。

### 四要素交付证明

工单或评审的交付说明必须同时给出四项，缺一不可：

1. **可复现命令**：能从干净代码树重新得到结论的命令，例如 `pnpm check`、`pnpm capture:patch-rewrite`。
2. **绑定 commit 的原始证据**：`docs/evidence/*.json` 中的 `commit`、`tree` 与 `worktreeDirty: false`，以及对应截图或测试输出。
3. **反例验证**：至少一条证明错误输入会被拒绝或跳过的测试或断言，例如补丁 `oldText` 未命中时记为 `skipped` 且不建空版本。
4. **未验项声明**：明确未覆盖的平台、模型或场景，例如证据中的 `testedDesktop: false` 与 `desktopReason`。

导航：[设计规范](./DESIGN.md) · [术语](./GLOSSARY.md) · [架构与决策](./docs/architecture.md) · [开发记录](./docs/dev/)。
