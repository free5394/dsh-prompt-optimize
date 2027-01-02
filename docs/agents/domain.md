# Domain Docs

工程类技能在探索代码库时应如何消费本仓库的领域文档。

## 探索前先读这些

- 仓库根目录的 **`GLOSSARY.md`**，或
- 仓库根目录的 **`GLOSSARY-MAP.md`**（若存在）：它指向每个上下文各自的 `GLOSSARY.md`，读取与主题相关的那些。
- **`docs/adr/`**：读取与即将工作的领域相关的 ADR。多上下文仓库还要检查 `src/<context>/docs/adr/` 下按上下文划分的决策。

若这些文件不存在，**静默继续**。不要指出缺失，也不要主动建议创建。`/domain-modeling` 技能（经 `/grill-with-docs` 与 `/improve-codebase-architecture` 进入）会在术语或决策真正确定时按需创建它们。

## 文件结构

单上下文仓库（绝大多数仓库）：

```
/
├── GLOSSARY.md
├── docs/adr/
│   ├── 0001-event-sourced-orders.md
│   └── 0002-postgres-for-write-model.md
└── src/
```

多上下文仓库（根目录存在 `GLOSSARY-MAP.md`）：

```
/
├── GLOSSARY-MAP.md
├── docs/adr/                          ← 系统级决策
└── src/
    ├── ordering/
    │   ├── GLOSSARY.md
    │   └── docs/adr/                  ← 上下文级决策
    └── billing/
        ├── GLOSSARY.md
        └── docs/adr/
```

## 使用术语表中的词汇

输出中提及领域概念（issue 标题、重构提案、假设、测试名）时，使用 `GLOSSARY.md` 中定义的术语，不要漂移到术语表明确回避的同义词。

若所需概念尚未进入术语表，这是一个信号：要么你在发明项目不用的语言（重新考虑），要么存在真实缺口（记下来交给 `/domain-modeling`）。

## 标出 ADR 冲突

若你的输出与现有 ADR 矛盾，明确标出，而不是悄悄覆盖：

> _与 ADR-0007（event-sourced orders）矛盾，但值得重开，因为……_

## 文案与原型 i18n

改动界面文案时，同时检查两处来源：

- `src/client/messages.json`：运行时中文与英文文案。
- `docs/dev/prototype-15/src/i18n.json`：冻结原型的文案对照。

改完运行 `pnpm verify:prototype`。

## 关键入口

- **共享契约**：`src/shared/contract.ts`、`src/shared/template-meta.ts`、`src/shared/custom-templates.ts`、`src/shared/evaluation.ts`、`src/shared/history.ts`。
- **核心模板逻辑**：`src/core/template/render.ts`（变量替换与证据隔离）、`src/core/template/custom.ts`（自定义模板校验与元数据适配）。
- **服务端**：`src/server/index.ts`（插件入口与 RPC 分发）、`routes.ts`（流请求解析）、`gateway.ts`（模型调用与 SSE）、`evaluation.ts` / `evaluation-templates.ts`（评估引擎与协议锁定）、`template-library.ts` / `template-validation.ts`（模板仓库与白名单校验）、`history.ts`（`storageDomain` 持久化）。
- **客户端**：`src/client/workbench/Workbench.ts`（页面装配与导航）、`TemplatesPage.ts`（模板库与编辑/导入模态）、`TemplateDropdown.ts`、`EvaluationPane.ts` / `useEvaluation.ts`、`usePromptStream.ts`、`src/client/api.ts`（RPC 客户端）；样式改 `src/client/workbench/extra-styles.css`，文案改 `src/client/messages.json`。
- **测试与证据**：`tests/*.test.ts`、`tests/evidence/evidence.test.ts`；`scripts/verify-host.mjs`、`scripts/verify-templates.mjs`（隔离宿主端到端）、`scripts/capture-*.mjs`、`scripts/evidence-refresh.mjs`、`scripts/lib/host-session.mjs`；产物证据在 `docs/evidence/`。
- **冻结原型与活文档**：`docs/dev/prototype-15/src/`（只读设计源）、`README.md`、`DESIGN.md`、`GLOSSARY.md`、`docs/architecture.md`、`docs/DETAIL.md`、`docs/DETAIL.zh.md`。
