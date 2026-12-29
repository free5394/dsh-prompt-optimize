export const SKILL_CONTENT = `# 提示词工坊（prompt-studio）

在需要打磨或评审一段提示词时使用本技能提供的两个工具。

## 何时使用

- 用户给的提示词含糊、约束不全、结构混乱，希望得到更清晰、更可执行的版本 → 用 \`prompt_optimize\`。
- 用户想先知道一段提示词哪里不好、有什么风险，而不想立刻重写 → 用 \`prompt_evaluate\`。
- 用户提示词面向助手本身（user），系统提示词面向 Agent 人设与规则（system），分别用 \`mode: "user"\` / \`mode: "system"\`。

## 工具

### prompt_optimize

参数：
- \`input\`（必填）：待优化的原始提示词正文。
- \`mode\`：\`"user"\` 或 \`"system"\`；省略时用插件配置的默认方向。
- \`templateId\`：优化模板；省略时用该方向默认模板。可选值：
  - \`builtin-optimize-user\`（user，通用优化）
  - \`builtin-optimize-user-structured\`（user，结构化任务规格）
  - \`builtin-optimize-system\`（system，通用系统提示词优化）
  - \`builtin-optimize-system-agent\`（system，Agent 系统提示词优化）
- \`focusBrief\`：本轮最想改善的点，可省略。
- \`variables\`：模板变量值（字符串键值），可省略；未知变量会被拒绝。
- \`provider\` / \`model\` / \`reasoningEffort\`：可选模型选择；省略时跟随宿主当前默认模型。

返回：优化后的提示词正文（不含解释与推演）。缺失事实只会留下 \`[待补充：…]\` 占位符，不会编造。

### prompt_evaluate

参数：\`input\`（必填）、\`focusBrief\`、\`provider\` / \`model\` / \`reasoningEffort\`。

返回：按清晰度、完整性、可执行性、一致性与风险给出的评分、问题定位与改进建议；不会重写提示词。

## 使用约定

- 只把用户提供的提示词与 \`focusBrief\` 发给模型；不要夹带密钥、凭据或无关隐私内容。
- 工具失败时返回稳定错误码（如 \`MODEL_UNAVAILABLE\`、\`PROVIDER_TIMEOUT\`、\`PROVIDER_ERROR\`、\`TEMPLATE_NOT_FOUND\`），按错误信息调整后重试或改用工作台界面。
- 界面工作台（侧栏「提示词工坊」）提供流式对照视图与历史；需要可视化对照时建议用户打开该面板。`
