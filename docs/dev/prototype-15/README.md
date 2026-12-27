# Prompt Studio 工作台 · 高保真交互原型（#15）

> 可丢弃的静态审阅快照，不属于生产代码、不进入 `dist/`、不随实现滚动维护。  
> 本目录用于维护者在浏览器中亲自点击审阅并拍板；**当前状态：待人工确认**，确认前不改动 `DESIGN.md` 的定稿规范。

## 打开方式

直接用现代桌面浏览器打开 [`index.html`](./index.html)。单文件、零依赖、无外部字体与网络请求。

原型顶部深色条是**审阅控制条，不属于产品界面**：

| 控件 | 作用 |
| --- | --- |
| Scene | 切换 19 个场景（空态、运行态、评估、Diff、补丁预览、模型覆写等） |
| Viewport | `桌面 1440` / `窄屏 960` / `手机 390`；桌面容器 ≥ 960px 双栏，< 960px 单列，≤ 760px 出现底部导航 |
| Light / Dark | 切换宿主亮/暗主题令牌 |
| 中 / EN | 切换产品界面中英双语（含属性、Toast、示例、动态提示；审阅控制条本身保持固定中文） |

也可以用 URL 参数与 hash 直接定位场景，便于分享某一画面：

```text
index.html?theme=dark&lang=en&vp=phone#evaluate-partial
```

- `theme`：`light` | `dark`
- `lang`：`zh` | `en`
- `vp`：`desktop` | `narrow` | `phone`
- hash：下方场景表的 `value`

## 可交互部分

- 产品顶栏「工作台 / 历史 / 模板库」、右侧 Tab、历史抽屉、模板管理弹窗、防覆盖与回填冲突对话框、手机底部三项导航：点击进入对应场景；顶栏不再有「设置」入口。
- 左上文本域可输入，字数实时更新；超过 20,000 字进入超限态（红色计数与红色描边、`aria-invalid="true"`），20,000 字时恢复正常。
- 空态示例胶囊：点击后填入对应内置示例并更新字数（不跳转）；切语言时内置示例与对比测试样本同步翻译，用户已编辑的输入保持原样。
- 提示词模式（用户 / 系统）、模板选择、模板变量与 `FocusBrief` 默认折叠；模板变量已带默认值，预检徽标显示「2 个变量 · 已用默认值」，不出现「未填」文案。
- 强度分段（标准 / 严格）：点击更新选中态、说明与 Judge 次数/耗时/Token 文案；严格档带 `3× Judge` 倍率提示，局部降级时标准档禁用。
- `Ctrl/⌘ + Enter` 或「开始优化」→ 流式运行态；运行中可停止进入中断态；错误态「重试」回到运行态；局部降级可重试失败项；过期评估可重新评估。
- 结果页：版本链切换原文 / v1 / v2、来源徽标、折叠思考区、正文内联微调与改动高亮、重置为生成原文、`Ctrl/⌘ + Z` 撤销微调、Diff 开关、复制 Toast。
- 评估页：补丁逐条勾选与计数、仅勾选补丁的内联 Diff 预览（`Esc` 收起）、一键应用补丁生成 v2、基于评估定向重写生成 v2。
- 对比页：双栏实测刷新两份输出与页脚；勾选覆写后启用右列模型下拉并更新页脚；缺陷可单条或全部带入迭代输入框。
- 回填冲突确认：取消返回结果页；仅复制文本把 v1 写入系统剪贴板后返回结果页；仍然回填只返回结果页并弹 Toast（原型不访问宿主草稿）。
- 快捷键 `?` 打开快捷键页，`Esc` 或 `?` 返回；`Esc` 同时关闭历史抽屉、模板弹窗、防覆盖确认、回填冲突确认与补丁内联预览；`1 / 2 / 3` 在结果类视图切换三个 Tab。
- 顶栏主题图标、语言按钮与控制条同步；复制类动作（复制结果、仅复制文本）会写入系统剪贴板（不可用时静默忽略），其余次级动作只改本地演示状态或弹 Toast，不调用模型、不持久化、不发起网络请求。

## 场景清单与归档截图

截图由本机 Chromium 对最终原型全页截取，位于 [`shots/`](./shots)。桌面截图为 1440px 宽，`narrow-*` 为 960px 宽，`m-*` 为 390px 宽。

| # | 场景（value） | 覆盖内容 | 归档截图 |
| --- | --- | --- | --- |
| 01 | `workbench-empty` | 空态工作台、Hero、三枚零 Token 示例、渐进式披露、Layer 1 预检、页脚 Token/耗时 | `01-empty-light.png`、`m-workbench-empty.png`、`narrow-empty.png` |
| 02 | `workbench-result` | Tab 1 优化结果、版本链与来源徽标、折叠思考区、回填主按钮、页脚 Token/耗时 | `02-result-dark.png`、`m-workbench-result.png`、`narrow-result.png` |
| 03 | `workbench-running` | 流式运行态：进度条、光标、停止按钮、耗时与已用 Token | `03-running-light.png`（EN） |
| 04 | `workbench-interrupted` | 中断态：保留 62% 内容、继续生成、Token 不退提示 | `04-interrupted.png` |
| 05 | `workbench-micro` | 手工微调态：蓝色提示条、改动高亮、重置为生成原文、仅更新当前版本（不产生 v1.1） | `05-micro.png` |
| 06 | `evaluate` | Tab 2 评估报告：总分环、四维条、改进建议/冲突信号、patchPlan 逐条勾选、一键应用补丁、定向重写 | `06-eval.png`、`m-evaluate.png` |
| 07 | `evaluate-stale` | 评估过期提示：警告横幅 + 重新评估 | `07-eval-stale.png` |
| 08 | `evaluate-partial` | `partial` 局部降级：可用结果保留、明确标注、重试失败项 | `08-eval-partial.png`（EN 暗）、`m-eval-dark-en.png`（EN 暗 390） |
| 09 | `compare` | Tab 3 同输入双栏对比实测、右列模型覆写、胜出高亮、缺陷一键带入迭代 | `09-compare.png`、`m-compare.png` |
| 10 | `history` | 右侧历史抽屉：搜索/筛选、记录列表、Delta、恢复/删除 | `10-history.png`、`m-history.png` |
| 11 | `templates` | 模板管理弹窗：搜索、分类、卡片、内置只读/我的、导入导出 | `11-templates.png` |
| 12 | `confirm-overwrite` | 快入口防覆盖确认：对比当前草稿与带入内容；确认后替换当前草稿并把带入内容冻结为新快照 | `12-confirm-overwrite.png` |
| 13 | `confirm-refill` | 回填冲突二次确认：当时快照 vs 当前输入框；明确不可撤销且会清空现有引用 chip（标签），取消 / 仅复制文本 / 仍然回填（覆盖） | `13-confirm-refill.png` |
| 14 | `diff` | Tab 1 的 Diff 视图：原文 → v1 行级差异、v1/v2 版本链、展开的思考过程 | `14-diff.png` |
| 15 | `shortcuts` | 快捷键清单、返回工作台按钮与焦点态演示 | `15-shortcuts.png` |
| 16 | `boundary` | 边界与异常态一览：partial、超限、错误、空态等约束说明 | `16-boundary.png` |
| 17 | `error` | 错误态：错误卡、等宽错误码、保留输入、重试/查看详情 | `17-error.png` |
| 18 | `patch-preview` | 评估页内联补丁 Diff 预览：仅勾选 1 条补丁、`v1 → v2（仅已勾选补丁）`、主操作显示将新建 v2 | `18-patch-preview.png` |
| 19 | `compare-override` | 对比页右列模型覆写：启用备用模型 B、右列独立实测输出、页脚 TTFT 双值 | `19-compare-override.png` |

补充：`20-overlimit.png`（暗色桌面）为在输入框填入 20,001 字后的真实超限态——计数与输入框描边转错误色、`aria-invalid="true"`、优化与仅评估按钮禁用；填到 20,000 字时恢复正常。`narrow-empty.png`、`narrow-result.png` 展示 960px 视口下的双栏布局（`960px` 外框内容宽 `958px`，高于 `957px` 断点）。场景表编号与 Scene 下拉一致；`20-overlimit` 是截图补充，不单列一个 Scene。

## 候选视觉规范（待维护者拍板，尚未写入 DESIGN.md）

以下数值来自本原型实际样式，供审阅时逐项调整；**只有维护者明确确认后**才固化到 `DESIGN.md`。

### 1. 布局与响应式

- 画布：原型最大宽 1440px；实际宿主内由布局容器约束，不自行画外层窗口壳。顶部保留宿主标题栏安全区（原型用 48px 虚线安全条示意，正式实现读取宿主 clearance，不硬编码）。
- 顶栏 54px 高：品牌标记 + 名称 + 副标题；主导航 3 项（工作台/历史/模板库）；右侧快捷键、语言、主题图标。第二行工作台控制条：用户提示词/系统提示词切换、模板选择、管理入口、主模型跟随、历史计数。
- 版心：左右内边距 20px，上 20px 下 28px。Hero 区：eyebrow 11px 大写字距 + 32px 主标题（后半句降为三级色、字重 500）+ 14px 说明；右上单色星芒装饰；底部留白 18px。
- 主工作区：`42fr / 58fr` 双栏，间距 20px，顶部对齐。左栏为输入面板；右栏为三个页签（1 优化与迭代 / 2 评估报告 / 3 对比实测）+ 当前页内容面板。
- 容器宽 `≤ 959px`：双栏收为单列（左栏在上、右栏在下）；版心 14px 12px 22px；主标题 27px。
- 容器宽 `≤ 760px`：隐藏顶部主导航，改为底部三项导航（工作台/历史/模板库；图标 15px + 标签 10px，激活项加粗主文字色）；顶栏 44px；隐藏副标题与安全条；卡片/对比/边界网格收为单列；主标题 25px；面板内边距 12px；结果正文内边距 11px 12px；评分环缩至 74px（内圈 58px、分数 18px）；抽屉满宽；弹窗最大高 92%。390px 下所有场景水平零溢出。
- 全页允许纵向滚动；主操作始终可见或在拇指可达区域；不出现横向滚动条。

### 2. 间距、圆角与字号

- 间距刻度：4 / 8 / 12 / 16 / 20 / 24 / 32 / 40 / 48 px。常用：面板内边距 16px（窄屏 12px）、栅格间距 20px、卡片内边距 10–14px、行内控件间距 8px、按钮组间距 8px、区块之间 12–18px。
- 圆角：`--dsw-radius-sm` 8px（按钮、输入、分段、标签、提示条）；`--dsw-radius-md` 12px（结果正文、patchPlan、对比卡、模板卡、对话框内小卡）；`--dsw-radius-lg` 16px（面板、页内容器、弹窗、对话框）；`--dsw-radius-xl` 20px（原型外框/手机外框）；胶囊 99px；极小标记（来源徽标、快捷键帽）4–7px。
- 字体：系统无衬线栈 `-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`；代码、错误码、等宽数字用等宽栈。
- 字号层级：微标记/徽标 10px → 辅助说明 11px → 次级正文/按钮/标签 12px → 正文/页签/输入 14px → 面板标题 16px → 空态/对话框标题 20px → 评分 22px → 页标题 26px → 工作台 Hero 32px（窄屏 27px / 手机 25px）。
- 行高：正文 1.55；Hero 1.16；输入框 1.7；结果正文 1.75；按钮与标签紧凑。Hero 字距 -0.035em、面板标题 -0.01em；eyebrow 大写 0.16em。
- 控件高度：默认 32px，大号主按钮 40px，行内 xs 24px，输入/下拉 28–30px，分段内项约 24px。按钮水平内边距 11px（大号 16px、xs 7px）。

### 3. 语义色与表面（全部走宿主 `--dsw-alias-*`）

| 角色 | 令牌 | 用法 |
| --- | --- | --- |
| 应用/输入表面 | `--dsw-alias-bg-layer-1` | 外框、文本框、结果正文、小卡内底 |
| 面板/浮层表面 | `--dsw-alias-bg-layer-2` | 输入面板、右栏内容面板、抽屉、弹窗、对话框、控制条 |
| 抬升表头 | `--dsw-alias-bg-layer-3` | patchPlan 表头、快捷键帽 |
| 主文字 | `--dsw-alias-label-primary` | 标题、正文、激活项 |
| 次文字 | `--dsw-alias-label-secondary` | 说明、未激活页签、次要按钮、标签 |
| 三级/弱文字 | `--dsw-alias-label-tertiary` / `--dsw-alias-label-caption` | 元信息、占位、eyebrow、页脚、禁用感说明 |
| 分隔描边 | `--dsw-alias-border-l1` | 面板内分隔线、页脚上边线、极弱边界 |
| 容器描边 | `--dsw-alias-border-l2` | 面板、卡片、输入、按钮、页签底线、弹窗 |
| 强输入描边 | `--dsw-alias-border-l3` | 文本域外框、加载环底 |
| 选中/焦点 | `--dsw-alias-border-selected` | 选中版本节点、聚焦描边、按钮 hover 边界、焦点环 |
| 链接/文字操作 | `--dsw-alias-link` | 恢复、清空、管理、重试等文字按钮 |
| 品牌/进行中强调 | `--dsw-alias-state-business-primary` | 激活页签下划线、进度条、加载环、评分维度条、复选框强调、星芒 |
| 信息底 | `--dsw-alias-state-business-tertiary` | 微调提示条、信息横幅、信息徽标底色 |
| 主按钮 | `--dsw-alias-button-primary-fill` / `--dsw-alias-button-primary-hover` | 高对比实心主 CTA；文字 `--dsw-alias-label-primary-foreground`，600 字重 |
| 次按钮/默认按钮 | `--dsw-alias-button-elevated-fill` + `border-l2` | 次级动作，与主按钮同高；hover 用 `--dsw-alias-interactive-bg-hover` |
| 幽灵/文字按钮 | 透明底 | 取消、弱化动作；hover 用交互底 |
| 成功 | `--dsw-alias-state-success-tertiary` 底 + `--dsw-alias-state-success-primary` 文字/描边 | 完整、通过、胜出卡描边、Delta、评分环进度 |
| 警告 | `--dsw-alias-state-warn-tertiary` 底 + `--dsw-alias-state-warn-label` 文字；描边可用 `--dsw-alias-state-warn-primary` | 过期、局部降级、模板变量已用默认值、严格档倍率、冲突差异卡 |
| 错误/危险 | `--dsw-alias-state-error-primary` 描边或实心底 + `--dsw-alias-label-on-color` 文字；`--dsw-alias-state-error-secondary` 是高饱和浅红，仅经 `color-mix(… 16%, transparent)` 叠作错误卡底，不当不透明浅底使用 | 停止/危险按钮、错误横幅、超限计数与描边、错误卡（边框 error-primary + 16% error-secondary 混合底） |
| 遮罩/浮层阴影 | `--dsw-alias-bg-mask-1`；阴影 `rgba(0,0,0,.42–.45)` | 抽屉/弹窗背景遮罩；仅浮层与外框使用阴影，卡片不用阴影堆叠 |
| Toast | `--dsw-alias-toast-bg` / `--dsw-alias-toast-label` | 底部居中短反馈，1.8s 自动消失 |

- 浅色/深色不各自补色：宿主 `design-platform.css` 用 `body{}` 与 `body[data-ds-dark-theme]` 两套 `--dsw-alias-*` 声明；原型在自己的 `html[data-theme="light"|"dark"]` 上镜像同值（由 `tools/export-tokens.mjs` 导出，不手抄），未新增色值。
- 选中项（分段、页签、版本节点）用 `--dsw-alias-button-ghost-active-fill` 或 `--dsw-alias-interactive-bg-hover` 形成低对比底，强调只用一处蓝紫。

### 4. 组件变体与状态

- **按钮**：`primary`（每相位最多一个，实心高对比，600 字重）、`secondary`（默认 elevated 描边）、`ghost`（透明）、`danger`（错误主色实心，停止生成）、`xs`（24px 高，卡片内动作）。禁用态整体 42% 不透明且不可点；主按钮可带快捷键帽（10px、62% 透明）。
- **分段控件**：描边圆角容器，内衬 2px；选中项低对比实底 + 主文字 + 600；倍率用 10px 警告色附在文字后（如 `严格 3× Judge`）。下方用 11px 三级色解释当前档位。
- **输入**：文本域最小高 188px，12×14 内边距，14px/1.7；焦点 `border-selected` + 3px 22% 选中色光环；字数/粘贴/清空收在框内底部细栏（11px）；超限时边框与计数转错误色，计数加粗。单行输入/下拉 28–30px 高、8px 圆角、layer-1 底。
- **面板/卡片**：`border-l2 + radius-lg + bg-layer-2`；输入面板与右栏面板 16px 内边距；结果正文/小卡用 layer-1 底与 `radius-md`；抬升只靠底色层级与描边，不叠多层阴影。
- **页签**：三项等权文字页签，未激活次级色；激活主文字 700 + 底部 2px 蓝紫指示条；序号前缀 10px 三级色；底线 `border-l2`。
- **版本链**：小号描边节点（12px，2×7 内边距，8px 圆角），当前版本低对比实底 + 选中描边 + 600；箭头弱色；来源徽标 10px 描边小矩形；右侧弱化操作。
- **折叠区**：`details` 顶部 `border-l1` 分隔；摘要 12px 次级色 + 三角；右侧元信息 11px 三级色。思考过程用虚线描边容器，默认折叠；展开只显示推理文本，不与结果正文混淆。
- **徽标**：10px 胶囊，1×7 内边距；ok/warn/info/ghost/err 五类；用于预检、置信度、来源、档位。**提示横幅**：8px 圆角、7×10 内边距、12px；warn/info/error/neutral 四类，可内嵌文字操作按钮。错误卡：16px 圆角、14×16 内边距、标题 16px、说明 12px、错误码等宽 11px 次级色，主按钮「重试」+ 幽灵「查看详情」。
- **评分环**：88px 外环（74px 窄屏），内圈 70px（58px），分数 22px/18px 700；完整评估环色成功主色，partial 不画进度、显示「—」且不显示总分；总分标签 11px 大写字距；状态行 16px 600 + 徽标；维度条 6px 高胶囊，蓝紫填充，右对齐等宽数字。
- **patchPlan**：整体描边 `radius-md`；表头 layer-3 底、12px 600，右侧「预览 Diff」；条目 12px、7×10 内边距、复选 accent 蓝紫；主操作在底部左侧，右侧弱化显示已选条数与将生成版本。
- **对比实测**：双列等宽卡（窄屏单列），内底 layer-1、`radius-md`；胜出卡成功色描边 + 内阴影 1px；卡内标题 12px 600，正文 11px 次级色；下方结论条成功描边，缺陷列表可一键带入迭代。
- **抽屉/弹窗/确认框**：遮罩 `bg-mask-1`。历史抽屉右侧贴边、宽 `min(420px, 92%)`、满高、无圆角、左描边；模板弹窗宽 `min(820px,100%)`、最大高 88%、`radius-lg`、三列模板卡（窄屏单列）；确认框宽 `min(520px,100%)`、18px 内边距、标题 20px，内嵌左右对照差异卡（新值用警告色描边），动作右对齐；破坏性回填需二次确认，提供取消 / 仅复制文本 / 仍然回填（覆盖）三档。
- **Toast**：底部居中、`radius-sm`、6×12 内边距、12px；不阻塞操作。

### 5. 折叠/常驻与渐进式披露（E5 / Golden Path）

- 默认最短主路径：输入或点零 Token 示例 → `开始优化`（大号主按钮，附 Ctrl/⌘+Enter）→ 流式结果 → 按需进入评估/对比 → 回填到对话（必要时二次确认）。
- 强度默认「标准」（1 次 Judge，速度与质量平衡）；裁判模型、对比档位默认折叠或弱化；严格档旁注 `3× Judge`。
- 模板变量、可选 `FocusBrief` 默认折叠；内置模板变量已提供默认值（`{{audience}}`=团队负责人、`{{deadline}}`=下周一），预检徽标提示「2 个变量 · 已用默认值」；用户展开后才显示输入。
- 推理/思考过程默认折叠，不占结果主阅读区；流式运行中提示可展开。
- 空态同时提供左栏胶囊与右栏引导示例（3 个，零 Token），并明确「先看示例」；右栏空态有纸张 + 星芒插画与两行说明。
- Token 与耗时只做页脚/行内弱化展示：左栏底部「上次耗时与 Tokens」；结果与评估页脚「本轮耗时 · Token · TTFT」「评估耗时 · Token（3× Judge）· 过期时间」。
- 评估页缺陷与对比页缺陷提供「定向重写 / 带入迭代」入口；评估过期显示警告横幅与重新评估；partial 保留可用维度、显式 `status: partial` 与重试失败项，不伪装完整。
- 运行中仅保留一个高对比动作「■ 停止」；错误态主按钮「重试」；空态/结果态主按钮分别为「开始优化」「回填到对话」；评估态主按钮为「一键应用补丁 → 生成新版本」；对比态主按钮为「运行双栏实测」。

### 6. 待拍板项

1. 视觉气质：深色审阅控制条之外的正式界面采用近白/深灰宿主底、黑主按钮 + 蓝紫单点强调；是否保留 Hero 的拟人标题（「把提示词放上桌面，慢慢校对。」）与星芒。
2. 桌面信息密度：42/58 双栏 + 16px 面板内边距 + 14px 正文是否合适；是否需要更紧凑或更宽松。
3. 评估页：评分环 + 四维条 + 建议 + patchPlan 单列纵向排列；是否接受 patchPlan 不折叠、仅逐条勾选。
4. 窄屏：≤760px 改为底部三项导航、顶部导航隐藏；390px 下主按钮与底部导航是否易达。
5. 确认弹窗：防覆盖默认主按钮「替换并冻结新快照」；回填冲突提供取消 / 仅复制文本 / 仍然回填（覆盖），主按钮「仍然回填（覆盖）」并以警告色标出新值；文案与强弱顺序是否认可。

## 令牌导出（可复现）

原型里的宿主令牌由 [`tools/export-tokens.mjs`](./tools/export-tokens.mjs) 生成，不手改生成区，也不写 `DESIGN.md` 与 `docs/evidence/host-tokens.json`：

```powershell
node docs/dev/prototype-15/tools/export-tokens.mjs --css-dir <…>/@deepseek-ai/dsh-client-ui-theme/src/styles
node docs/dev/prototype-15/tools/export-tokens.mjs --css-dir <…>/src/styles --check
```

不传 `--css-dir` 时可用 `DSH_THEME_STYLES_DIR`，或设置 `DSH_PACKAGE_PATH` 由脚本按已安装的 DSH 包解析主题样式目录。脚本从 `design-platform.css` 读取 `--dsw-static-*`、亮/暗两组 `--dsw-alias-*`（亮色取 `--dsw-alias-*` 声明最多的 `body{}`，不假定块顺序），从 `base.css` 读取 `--dsw-radius-*`，幂等替换 `index.html` 的 `/* tokens:start … */ … /* tokens:end */` 区；`--check` 在生成区与宿主不一致时以退出码 1 失败。2026-12-27 实测：static 82 / light alias 135 / dark alias 135 / radius 6，连续运行两次文件哈希不变。

## 验证记录（2026-12-27）

- 全矩阵：19 个场景 × 3 种视口（桌面 1440 / 窄屏 960 / 手机 390）× 2 种主题（亮/暗）× 2 种语言（中/英）共 228 组组合逐一检查——`overflowCases=0`（无横向滚动、无越出外框元素）、`i18nCases=0`（英文视图 `html[lang="en-US"]` 下可见文本、placeholder、aria-label 无中文残留，仅语言按钮「中」例外）、`errors=0`（无脚本错误、无控制台错误、无外部网络请求）。
- 交互断言 193 条全部通过：除上面的全矩阵外，还显式断言窄屏断点——960px 视口 `wb-grid` 为 2 列、右栏与左栏并排（`leftRight=398`、`rightLeft=418`）；959px 视口退为 1 列、右栏叠在左栏下方；安全条实际高 48px；场景下拉编号为 18/19 且无 20/21 残留。其余覆盖：空态示例 → 运行/停止/继续；超限 20,001/20,000 字；评估标准/严格、评分 71、补丁勾选/应用/空选禁用、内联预览与 `Esc` 收起后仍留在评估页、定向重写；微调/重置/撤销/Diff；对比标准/严格、覆写模型 B 与选「同主模型」时页脚不误报备用模型、运行双栏实测、缺陷带入迭代；partial 重试与过期重评；历史/模板/两种确认弹窗的 `Esc` 关闭；回填冲突提示不可撤销并清空引用 chip，覆盖确认写明替换草稿并冻结带入内容为新快照；快捷键页 `?`/`Esc` 往返；URL 参数白名单；英文切换与聚焦样式。
- 双语：静态文案、属性、Toast、内置示例与对比样本随语言切换；切回中文恢复；用户已编辑的输入与对比样本保持原样；动态重渲染的视图（历史、模板、错误、快捷键、partial 等）同样翻译；英文 partial 用 `Partially degraded` 且不出现 `fallback`，英文运行中/中断省略号为 `...` 而非 `……`；审阅控制条固定中文，不计入产品界面。
- 超限：填入 20,001 字后计数为 `20,001 / 20,000 字`，计数与输入框外框同时带超限类，`aria-invalid=true`，优化/仅评估按钮禁用；20,000 字时全部恢复。
- 暗色：关键卡片（边界一览 `.btag`、错误卡、partial 评估卡等）已在暗色桌面与 390px 英文截图中人工审阅，令牌来自宿主、层级与对比可读。
- 原型不计入包体积：`package.json` 的 `files` 只含 `dist`、`cordis.patch.yml`、`locale` 与少量文档/图标；本目录位于 `docs/dev/`，不进入构建产物。
- 仓库门禁：本轮文档与原型改动后运行 `pnpm run ci` 退出码 0——Prettier、oxlint（0 warning / 0 error）、tsc、build、20 项测试全过、host-deps OK、locale keys OK；dist 仍为 `31,284 / 262,144 bytes`，生产依赖 0。`docs/dev/` 不参与生产构建。

## 定稿后的动作

维护者确认或提出修改后：按最终结果更新根目录 `DESIGN.md` 的视觉规范章节（布局比例、间距刻度、字号层级、组件变体、状态色语义、折叠/常驻规则、关键画面参考），保持 `tokens:start/end` 生成区不动，并运行仓库门禁；随后由维护者决定关闭 #15。
