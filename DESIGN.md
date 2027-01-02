# 视觉规范

> 活文档。只记跨版本稳定的界面方向、语义配色与来源纪律（慢变量）；禁写内部函数名、行号与实现细节。工作台视觉方向以 #15 原型与真实亮/暗截图为准。本文令牌表由宿主脚本导出、禁手改；`docs/dev/*` 是只读历史快照，不随实现滚动维护。

## 视觉方向

深海蓝深色画布配蓝色主强调，界面像一间安静的写作与校对台。背景用低对比渐变与留白，正文用高对比中性色；装饰只在边缘出现，不挤占阅读区。全部颜色经由宿主语义令牌跟随亮暗主题。

## 结构约定

- 侧栏条：短名与单色线条/实心混合图标；选中状态继承宿主底色，不画独立侧栏。
- 工作台：容器自适应满宽（对齐 #15 冻结原型）。标题紧字距，说明低一级文字色。
- 第一屏：品牌标记 → 工作台标题 → 控制栏（提示词类型/模板/模型）→ 双列工作台（左输入、右结果）→ 底部隐私说明；顶栏接入桌面安全区变量（`--dsh-frame-leading-clearance`、`--dsh-frame-top-clearance`）。容器宽度 957px 以下收为单列，760px 以下控件换行并显示底部导航。
- 视觉隐喻：纸张、注意力星芒与输入光标。预览与窗口内壳不替代实际业务组件。
- 共享原语：`src/client/primitives/` 收口按钮、面板、分段控件、状态标签、提示条、错误卡、页签、非受控折叠区、开关（`Switch`）与轻提示，统一引用语义令牌；后续业务在同一原语上组合，不另起散落样式。
- 版本链节点条、微调编辑区与 Diff 面板在共享原语（`Button`、`Badge`、`SegmentedControl` 等）之外补充专用结构样式：当前节点高亮、每个节点的来源徽标（模型生成/迭代/复制/补丁 `patch`/评估重写 `rewrite`）与中断徽标（复用 `Badge` 警示态，不使用圆点）；微调编辑区非聚焦时按声明式文本重建、聚焦时退化为纯文本输入；Diff 按逻辑行并精确到行内词/字级高亮增删，增删色只引用宿主 diff 语义令牌，首版无上一节点时只保留「原文」基准；定向迭代输入框上方提供迭代模板下拉，复用模板下拉原语；评估报告在共享原语上补充总分环、维度分条、评估对象与过期/降级提示等专用结构，硬约束差分丢失预警使用 `Banner` 错误态；对比实测在共享原语上组合控制条（测试模型、右列覆写模型、对比档位）、同输入文本框、双栏输出卡片、胜负结论、缺陷清单与对比报告区，局部降级态沿用评估报告的空总分环、`partial` 警示标签、降级横幅与失败项重试入口；模板库页在共享原语上组合页眉、搜索框、新建/导入按钮、两行筛选、三列模板卡（归属徽标与当前槽位高亮）、克隆/编辑/删除/导出操作行，以及复用设置弹窗样式的编辑、删除确认与导入模态（Escape 关闭、焦点陷阱与焦点归还）；评估面板的模板下拉沿用同一原生选择器与令牌样式。
- 自动化与验收选择器：页签、输入区、评估区与对比实测区交互控件带稳定 `data-testid`（`tab-optimize`/`tab-evaluate`/`tab-compare`、`input-textarea`/`input-precheck`/`input-start`/`input-stop`/`input-evaluate`、`model-trigger`/`model-menu`/`model-item`/`model-row-models`、`eval-*`/`eval-template`、`compare-pane`/`cmp-*`、`templates-page`/`templates-new`/`templates-import`/`template-card-*`/`template-editor-*`/`templates-import-dialog`/`templates-delete-dialog`），作为截图脚本与验收断言的选择器契约；新增或重命名时同步 `scripts/capture-eval.mjs` 等脚本。
- 对原型 15 的正式覆写登记：顶栏右侧提供「⚙ 设置」按钮与模态对话框（用于就地读写 4 项热更新配置，支持焦点陷阱与差量提交）；控制条主模型入口仅显示独立滑块图标，点开为「模型 / 推理等级」两级菜单；历史页采用主从双栏（容器宽 ≤ 957px 收起列表全宽展示详情），从历史「使用」恢复工作台进入只读快照态（正文灰底不可编辑，须复制为新链后继续改写）；对比实测页「测试模型」解除原型禁用占位，支持在「继承主模型」与目录全部模型间独立选择，并与右列覆写、对比档位一同仅做会话级记忆（sessionStorage），不进全局设置页；评估报告提供精确补丁与评估驱动重写入口（版本来源徽标 `patch`/`rewrite`），对比实测报告不提供评估重写，改为缺陷一键带入定向迭代；模板库页在原型已拍的克隆/编辑/删除之外补充真实编辑表单、删除确认、导入应用与模板导出入口，并在评估面板增加评估模板下拉（内置模板按当前模式显示，自定义评估模板跨三模式可选）。

## 令牌纪律

- 颜色、表面、文字、描边、状态与按钮只引用宿主实际导出的 `--dsw-alias-*` 令牌。
- 先选语义角色（base、card、label、border、brand、state），不靠明暗各自补色。
- `DESIGN.md` 令牌区由 `pnpm run export:tokens` 从实际宿主版本导出，不手改；docs-sync 将声明集合与真实宿主导出的 `docs/evidence/host-tokens.json` 基线逐项比对。
- 字体、字号与圆角刻度以 #15 原型与真实亮/暗截图为准，不冻结像素刻度。

## 宿主 0.3.0-rc.5 令牌基线

<!-- tokens:start -->
<!-- 以下内容由 pnpm run export:tokens 从实际 DSH 安装导出；禁止手改令牌表。 -->
<!-- @deepseek-ai/dsh 0.3.0-rc.5 · @deepseek-ai/dsh-client-ui-theme 0.3.0-rc.5 -->

| 令牌                                                   | 源声明值                                                                                       | 源表                  |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | --------------------- |
| `--dsw-alias-settings-card-fill`                       | `var(--dsw-alias-bg-layer-2)`                                                                  | `base.css`            |
| `--dsw-alias-settings-card-stroke`                     | `var(--dsw-alias-border-l4)`                                                                   | `base.css`            |
| `--dsw-alias-bg-base`                                  | `var(--dsw-static-neutral-bluish-950)`                                                         | `design-platform.css` |
| `--dsw-alias-bg-document-preview`                      | `var(--dsw-static-neutral-bluish-950)`                                                         | `design-platform.css` |
| `--dsw-alias-bg-document-selection`                    | `color-mix(in srgb, var(--dsw-static-blue-500) 40%, transparent)`                              | `design-platform.css` |
| `--dsw-alias-bg-presentation-stage`                    | `var(--dsw-static-neutral-1000)`                                                               | `design-platform.css` |
| `--dsw-alias-label-document-preview`                   | `var(--dsw-static-neutral-bluish-300)`                                                         | `design-platform.css` |
| `--dsw-alias-bg-layer-1`                               | `var(--dsw-static-neutral-bluish-875)`                                                         | `design-platform.css` |
| `--dsw-alias-bg-layer-2`                               | `var(--dsw-static-neutral-bluish-850)`                                                         | `design-platform.css` |
| `--dsw-alias-bg-layer-3`                               | `var(--dsw-static-neutral-bluish-800)`                                                         | `design-platform.css` |
| `--dsw-alias-bg-mask-1`                                | `rgba(0, 0, 0, 0.5)`                                                                           | `design-platform.css` |
| `--dsw-alias-bg-mask-2`                                | `rgba(0, 0, 0, 0.2)`                                                                           | `design-platform.css` |
| `--dsw-alias-bg-mask-3`                                | `rgba(0, 0, 0, 0.48)`                                                                          | `design-platform.css` |
| `--dsw-alias-bg-mask-photo`                            | `rgba(0, 0, 0, 0.88)`                                                                          | `design-platform.css` |
| `--dsw-alias-bg-mask-drop`                             | `rgba(39, 39, 48, 0.7)`                                                                        | `design-platform.css` |
| `--dsw-alias-bg-module-platform`                       | `var(--dsw-static-neutral-bluish-800)`                                                         | `design-platform.css` |
| `--dsw-alias-appearance-selected-fill`                 | `var(--dsw-alias-button-ghost-active-fill)`                                                    | `design-platform.css` |
| `--dsw-alias-appearance-selected-border`               | `var(--dsw-static-neutral-bluish-500)`                                                         | `design-platform.css` |
| `--dsw-alias-bg-multi-select`                          | `var(--dsw-static-neutral-850)`                                                                | `design-platform.css` |
| `--dsw-alias-bg-overlay`                               | `var(--dsw-static-neutral-bluish-700)`                                                         | `design-platform.css` |
| `--dsw-alias-bg-skeleton`                              | `rgba(255, 255, 255, 0.08)`                                                                    | `design-platform.css` |
| `--dsw-alias-border-inverted2`                         | `rgba(255, 255, 255, 0.08)`                                                                    | `design-platform.css` |
| `--dsw-alias-border-inverted`                          | `rgba(255, 255, 255, 0.06)`                                                                    | `design-platform.css` |
| `--dsw-alias-border-l1`                                | `rgba(255, 255, 255, 0.06)`                                                                    | `design-platform.css` |
| `--dsw-alias-border-l2-darkmode-thin`                  | `rgba(255, 255, 255, 0.06)`                                                                    | `design-platform.css` |
| `--dsw-alias-border-l2`                                | `rgba(255, 255, 255, 0.12)`                                                                    | `design-platform.css` |
| `--dsw-alias-border-l3`                                | `rgba(255, 255, 255, 0.16)`                                                                    | `design-platform.css` |
| `--dsw-alias-border-l4`                                | `rgba(255, 255, 255, 0.2)`                                                                     | `design-platform.css` |
| `--dsw-alias-border-selected`                          | `var(--dsw-static-neutral-bluish-400)`                                                         | `design-platform.css` |
| `--dsw-alias-brand-primary-invert`                     | `var(--dsw-static-neutral-bluish-50)`                                                          | `design-platform.css` |
| `--dsw-alias-brand-primary-new-colorprimary-new-color` | `var(--dsw-static-deepseek-450)`                                                               | `design-platform.css` |
| `--dsw-alias-brand-primary`                            | `var(--dsw-static-neutral-bluish-50)`                                                          | `design-platform.css` |
| `--dsw-alias-brand-text`                               | `var(--dsw-static-neutral-bluish-50)`                                                          | `design-platform.css` |
| `--dsw-alias-button-contrast-fill`                     | `var(--dsw-static-neutral-bluish-50)`                                                          | `design-platform.css` |
| `--dsw-alias-button-elevated-fill`                     | `var(--dsw-static-neutral-bluish-750)`                                                         | `design-platform.css` |
| `--dsw-alias-button-floating-fill`                     | `var(--dsw-static-neutral-bluish-850)`                                                         | `design-platform.css` |
| `--dsw-alias-button-floating-hover`                    | `var(--dsw-static-neutral-bluish-800)`                                                         | `design-platform.css` |
| `--dsw-alias-button-ghost-active-border`               | `var(--dsw-static-neutral-bluish-600)`                                                         | `design-platform.css` |
| `--dsw-alias-button-ghost-active-fill`                 | `var(--dsw-static-neutral-bluish-750)`                                                         | `design-platform.css` |
| `--dsw-alias-button-ghost-active-hover`                | `var(--dsw-static-neutral-bluish-700)`                                                         | `design-platform.css` |
| `--dsw-alias-button-info-fill`                         | `var(--dsw-static-deepseek-400)`                                                               | `design-platform.css` |
| `--dsw-alias-button-info-hover`                        | `var(--dsw-static-deepseek-500)`                                                               | `design-platform.css` |
| `--dsw-alias-button-primary-dimmed`                    | `var(--dsw-static-neutral-bluish-750)`                                                         | `design-platform.css` |
| `--dsw-alias-button-primary-fill`                      | `var(--dsw-alias-brand-primary)`                                                               | `design-platform.css` |
| `--dsw-alias-button-primary-hover`                     | `var(--dsw-static-neutral-bluish-100)`                                                         | `design-platform.css` |
| `--dsw-alias-button-tool-bar-fill-invisible`           | `rgba(31, 31, 31, 0.36)`                                                                       | `design-platform.css` |
| `--dsw-alias-button-tool-bar-fill`                     | `rgba(84, 85, 87, 0.5)`                                                                        | `design-platform.css` |
| `--dsw-alias-button-tool-bar-hover`                    | `rgba(84, 85, 87, 0.6)`                                                                        | `design-platform.css` |
| `--dsw-alias-card-fill`                                | `var(--dsw-static-neutral-850)`                                                                | `design-platform.css` |
| `--dsw-alias-card-fill-hover`                          | `var(--dsw-static-neutral-800)`                                                                | `design-platform.css` |
| `--dsw-alias-card-tile-fill`                           | `color-mix(in srgb, var(--dsw-static-neutral-00) 5%, transparent)`                             | `design-platform.css` |
| `--dsw-alias-chart-messages`                           | `var(--dsw-static-blue-450)`                                                                   | `design-platform.css` |
| `--dsw-alias-chart-system`                             | `var(--dsw-static-neutral-bluish-400)`                                                         | `design-platform.css` |
| `--dsw-alias-chart-tools`                              | `var(--dsw-static-violet-400)`                                                                 | `design-platform.css` |
| `--dsw-alias-hovercard-bg`                             | `var(--dsw-static-neutral-bluish-850)`                                                         | `design-platform.css` |
| `--dsw-alias-hovercard-label-primary`                  | `var(--dsw-static-neutral-bluish-00)`                                                          | `design-platform.css` |
| `--dsw-alias-hovercard-label-secondary`                | `var(--dsw-static-neutral-bluish-300)`                                                         | `design-platform.css` |
| `--dsw-alias-hovercard-label-tertiary`                 | `var(--dsw-static-neutral-bluish-400)`                                                         | `design-platform.css` |
| `--dsw-alias-hovercard-state-done`                     | `var(--dsw-static-violet-400)`                                                                 | `design-platform.css` |
| `--dsw-alias-hovercard-state-error`                    | `var(--dsw-static-red-400)`                                                                    | `design-platform.css` |
| `--dsw-alias-illustration-background`                  | `var(--dsw-static-neutral-bluish-850)`                                                         | `design-platform.css` |
| `--dsw-alias-illustration-backing`                     | `var(--dsw-static-neutral-bluish-750)`                                                         | `design-platform.css` |
| `--dsw-alias-illustration-detail`                      | `var(--dsw-static-neutral-bluish-600)`                                                         | `design-platform.css` |
| `--dsw-alias-illustration-inset`                       | `var(--dsw-alias-illustration-backing)`                                                        | `design-platform.css` |
| `--dsw-alias-illustration-shadow`                      | `var(--dsw-alias-illustration-backing)`                                                        | `design-platform.css` |
| `--dsw-alias-illustration-surface`                     | `var(--dsw-static-neutral-bluish-700)`                                                         | `design-platform.css` |
| `--dsw-alias-interactive-bg-active`                    | `rgba(255, 255, 255, 0.14)`                                                                    | `design-platform.css` |
| `--dsw-alias-interactive-bg-hover-accent`              | `rgba(255, 255, 255, 0.24)`                                                                    | `design-platform.css` |
| `--dsw-alias-interactive-bg-hover-danger`              | `rgba(242, 90, 90, 0.15)`                                                                      | `design-platform.css` |
| `--dsw-alias-interactive-bg-hover-solid`               | `var(--dsw-static-neutral-bluish-800)`                                                         | `design-platform.css` |
| `--dsw-alias-interactive-bg-hover`                     | `rgba(255, 255, 255, 0.08)`                                                                    | `design-platform.css` |
| `--dsw-alias-json-tree-hover`                          | `rgb(232 234 237 / 5%)`                                                                        | `design-platform.css` |
| `--dsw-alias-json-tree-icon`                           | `#9aa0a6`                                                                                      | `design-platform.css` |
| `--dsw-alias-json-tree-keyword`                        | `#99c8ff`                                                                                      | `design-platform.css` |
| `--dsw-alias-json-tree-number`                         | `#99c8ff`                                                                                      | `design-platform.css` |
| `--dsw-alias-json-tree-property`                       | `#5db0d7`                                                                                      | `design-platform.css` |
| `--dsw-alias-json-tree-punctuation`                    | `#e8eaed`                                                                                      | `design-platform.css` |
| `--dsw-alias-json-tree-string`                         | `#f28b82`                                                                                      | `design-platform.css` |
| `--dsw-alias-label-caption`                            | `var(--dsw-static-neutral-bluish-600)`                                                         | `design-platform.css` |
| `--dsw-alias-label-deep-diving`                        | `color-mix(in srgb, var(--dsw-static-deepseek-450) 55%, var(--dsw-static-neutral-bluish-400))` | `design-platform.css` |
| `--dsw-alias-label-deep-diving-shimmer`                | `color-mix(in srgb, var(--dsw-static-blue-300) 65%, var(--dsw-static-deepseek-400))`           | `design-platform.css` |
| `--dsw-alias-label-dimmed`                             | `var(--dsw-static-neutral-bluish-750)`                                                         | `design-platform.css` |
| `--dsw-alias-label-on-color`                           | `var(--dsw-static-neutral-bluish-00)`                                                          | `design-platform.css` |
| `--dsw-alias-label-primary-bluish`                     | `var(--dsw-static-neutral-bluish-50)`                                                          | `design-platform.css` |
| `--dsw-alias-label-primary-dimmed`                     | `var(--dsw-static-neutral-bluish-100)`                                                         | `design-platform.css` |
| `--dsw-alias-label-primary-foreground`                 | `var(--dsw-static-neutral-bluish-1000)`                                                        | `design-platform.css` |
| `--dsw-alias-label-primary-inverted`                   | `var(--dsw-static-neutral-bluish-800)`                                                         | `design-platform.css` |
| `--dsw-alias-label-primary`                            | `var(--dsw-static-neutral-bluish-50)`                                                          | `design-platform.css` |
| `--dsw-alias-label-secondary`                          | `var(--dsw-static-neutral-bluish-300)`                                                         | `design-platform.css` |
| `--dsw-alias-label-shimmer`                            | `color-mix(in srgb, var(--dsw-static-neutral-00) 45%, transparent)`                            | `design-platform.css` |
| `--dsw-alias-label-tertiary`                           | `var(--dsw-static-neutral-bluish-400)`                                                         | `design-platform.css` |
| `--dsw-alias-menu-icon`                                | `var(--dsw-alias-label-primary-dimmed)`                                                        | `design-platform.css` |
| `--dsw-alias-link`                                     | `var(--dsw-static-deepseek-400)`                                                               | `design-platform.css` |
| `--dsw-alias-markdown-citation`                        | `var(--dsw-static-neutral-bluish-800)`                                                         | `design-platform.css` |
| `--dsw-alias-markdown-code-block-banner`               | `var(--dsw-static-neutral-bluish-850)`                                                         | `design-platform.css` |
| `--dsw-alias-markdown-code-block`                      | `var(--dsw-static-neutral-bluish-900)`                                                         | `design-platform.css` |
| `--dsw-alias-markdown-code-segment-selected`           | `var(--dsw-static-neutral-bluish-800)`                                                         | `design-platform.css` |
| `--dsw-alias-markdown-code-segment-unselected`         | `var(--dsw-static-neutral-bluish-900)`                                                         | `design-platform.css` |
| `--dsw-alias-markdown-inline-code`                     | `var(--dsw-static-neutral-800)`                                                                | `design-platform.css` |
| `--dsw-alias-markdown-placeholder`                     | `var(--dsw-static-neutral-bluish-850)`                                                         | `design-platform.css` |
| `--dsw-alias-markdown-tag`                             | `var(--dsw-static-neutral-bluish-850)`                                                         | `design-platform.css` |
| `--dsw-alias-scrollbar-bg-l1`                          | `var(--dsw-static-neutral-700)`                                                                | `design-platform.css` |
| `--dsw-alias-scrollbar-bg-l2`                          | `var(--dsw-static-neutral-600)`                                                                | `design-platform.css` |
| `--dsw-alias-scrollbar-hover-l1`                       | `var(--dsw-static-neutral-600)`                                                                | `design-platform.css` |
| `--dsw-alias-scrollbar-hover-l2`                       | `var(--dsw-static-neutral-550)`                                                                | `design-platform.css` |
| `--dsw-alias-state-business-primary`                   | `var(--dsw-static-deepseek-400)`                                                               | `design-platform.css` |
| `--dsw-alias-state-business-tertiary`                  | `var(--dsw-static-deepseek-800)`                                                               | `design-platform.css` |
| `--dsw-alias-code-diff-added`                          | `var(--dsw-static-green-500-a12)`                                                              | `design-platform.css` |
| `--dsw-alias-code-diff-deleted`                        | `var(--dsw-static-red-400-a12)`                                                                | `design-platform.css` |
| `--dsw-alias-file-diff-added-bg`                       | `rgb(31, 49, 36)`                                                                              | `design-platform.css` |
| `--dsw-alias-file-diff-added-gutter`                   | `rgb(19, 32, 22)`                                                                              | `design-platform.css` |
| `--dsw-alias-file-diff-added-marker`                   | `rgb(65, 201, 119)`                                                                            | `design-platform.css` |
| `--dsw-alias-file-diff-deleted-bg`                     | `rgb(60, 31, 27)`                                                                              | `design-platform.css` |
| `--dsw-alias-file-diff-deleted-gutter`                 | `rgb(40, 19, 14)`                                                                              | `design-platform.css` |
| `--dsw-alias-file-diff-deleted-marker`                 | `rgb(250, 66, 62)`                                                                             | `design-platform.css` |
| `--dsw-alias-state-done-primary`                       | `var(--dsw-static-violet-400)`                                                                 | `design-platform.css` |
| `--dsw-alias-state-error-primary`                      | `var(--dsw-static-red-400)`                                                                    | `design-platform.css` |
| `--dsw-alias-state-error-secondary`                    | `var(--dsw-static-red-400)`                                                                    | `design-platform.css` |
| `--dsw-alias-state-idle-primary`                       | `var(--dsw-static-neutral-600)`                                                                | `design-platform.css` |
| `--dsw-alias-state-success-primary`                    | `var(--dsw-static-green-500)`                                                                  | `design-platform.css` |
| `--dsw-alias-state-success-secondary`                  | `var(--dsw-static-green-400)`                                                                  | `design-platform.css` |
| `--dsw-alias-state-success-tertiary`                   | `var(--dsw-static-green-900)`                                                                  | `design-platform.css` |
| `--dsw-alias-state-warn-label`                         | `var(--dsw-static-amber-600)`                                                                  | `design-platform.css` |
| `--dsw-alias-state-warn-primary`                       | `var(--dsw-static-amber-500)`                                                                  | `design-platform.css` |
| `--dsw-alias-state-warn-secondary`                     | `var(--dsw-static-amber-400)`                                                                  | `design-platform.css` |
| `--dsw-alias-state-warn-tertiary`                      | `var(--dsw-static-amber-900)`                                                                  | `design-platform.css` |
| `--dsw-alias-switch-thumb`                             | `var(--dsw-static-neutral-bluish-400)`                                                         | `design-platform.css` |
| `--dsw-alias-toast-action`                             | `var(--dsw-static-deepseek-400)`                                                               | `design-platform.css` |
| `--dsw-alias-toast-bg`                                 | `var(--dsw-static-neutral-bluish-750)`                                                         | `design-platform.css` |
| `--dsw-alias-toast-label`                              | `var(--dsw-static-neutral-bluish-00)`                                                          | `design-platform.css` |
| `--dsw-alias-tooltip-bg`                               | `var(--dsw-static-neutral-bluish-750)`                                                         | `design-platform.css` |
| `--dsw-alias-tooltip-key-bg`                           | `color-mix(in srgb, var(--dsw-alias-tooltip-bg), white 18%)`                                   | `design-platform.css` |
| `--dsw-alias-tooltip-label`                            | `var(--dsw-static-neutral-bluish-00)`                                                          | `design-platform.css` |
| `--dsw-alias-trajectory-accent`                        | `var(--dsw-static-blue-500)`                                                                   | `design-platform.css` |
| `--dsw-alias-turn-trigger-bg`                          | `var(--dsw-alias-interactive-bg-hover)`                                                        | `design-platform.css` |
| `--dsw-alias-turn-trigger-bg-hover`                    | `var(--dsw-alias-interactive-bg-active)`                                                       | `design-platform.css` |
| `--dsw-alias-menu-group-header-fill`                   | `rgba(48, 49, 54, 0.94)`                                                                       | `design-platform.css` |
| `--dsw-alias-onboarding-accent`                        | `rgb(57, 100, 254)`                                                                            | `onboarding.css`      |
| `--dsw-alias-onboarding-card-fill`                     | `color-mix(in srgb, var(--dsw-static-neutral-bluish-850) 80%, transparent)`                    | `onboarding.css`      |
| `--dsw-alias-onboarding-secondary-fill`                | `rgb(72, 73, 76)`                                                                              | `onboarding.css`      |
| `--dsw-alias-onboarding-checkbox-border`               | `var(--dsw-alias-border-l2)`                                                                   | `onboarding.css`      |

<!-- tokens:end -->

## 展示资源

包图标是 36×36 透明底、蓝色渐变星芒与蓝色加号的纯矢量；在亮暗背景上保持可读。预览为 640×360 16:9 暗色场景，无文本节点，仅表达工作台方向。

历史设计与交付快照位于 `docs/dev/`，不维护、不覆盖本规范。
