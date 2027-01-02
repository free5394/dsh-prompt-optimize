## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues (via the `gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

修改前先按 `docs/agents/domain.md`「关键入口」定位共享契约、核心逻辑、服务端、客户端与测试/证据脚本。

### 修改计划

实施前把计划写成条目：目标、位置、预期行为、验证命令或断言。见 `docs/agents/plan-template.md`。

## Git 与分支纪律

1. 一次提交只表达一个 `type`：`fix` 不混入 `refactor`、`perf`、`style` 或 `docs`；混合改动必须拆成可独立编译、测试通过的提交。type 定义见 `~/.agents/docs/git-commit-guidelines.md`。
2. 推送（push）只在用户明确指示后执行；未获指示只做本地提交。

## 文档同更与快照纪律

1. 改对外配置、Agent 工具、Skill、共享术语、视觉规范或架构决策时，在同一个 PR 更新相应的四份活文档。
2. 只改内部实现或尚未成为对外语义的细节，不改四份活文档；临时阶段记录留在交付证据或 PR，不生成野生设计文档。
3. `docs/dev/` 是只读历史快照，不随实现滚动维护；其中 `docs/dev/prototype-15/` 是已冻结的设计源，可作实现与验收依据（同样只读），实现依据取 `docs/dev/prototype-15/src/`（`body.html`、`script.js`、`i18n.json`、`styles.css`），`index.html` 是生成物。完整语义校准放在 M6/#14。所有说明资源的路径、命令和契约必须可核验。
4. 改活文档后跑 `pnpm test`；不通过时修实现或真实语义，不能把失效引用伪装为通过。
5. 宿主令牌由 `pnpm export:tokens` 刷新；不手改自动生成区，新增/删除配置与能力名同步可验证契约。
6. 新增或移动任意 `.md` 前先对 `tests/docs-sync.test.ts` 的文档白名单：只放行 `AGENTS.md`、活文档（`README.md`、`DESIGN.md`、`GLOSSARY.md`、`docs/architecture.md`、`docs/DETAIL.md`、`docs/DETAIL.zh.md`）、`docs/adr/0001-config-privacy-version.md`、`docs/adr/0002-dual-transport-streaming.md`、`docs/agents/domain.md`、`docs/agents/issue-tracker.md`、`docs/agents/plan-template.md`、`docs/agents/review-checklist.md`、`docs/agents/triage-labels.md`，以及 `docs/dev/**`；其余会被判为野生说明文档；临时稿放 `.tmp/`（已忽略）。
7. `src/client/styles.ts` 是 `pnpm build:styles` 的生成物：评审与验收看 `src/client/workbench/extra-styles.css` 与 `docs/dev/prototype-15/src/styles.css` 的 diff，一致性交给 `pnpm check:styles`。

## 验证与证据习惯

1. 改代码后先跑 `pnpm check:fast` 做快速反馈（格式化、静态检查、类型检查与不含证据门禁的单元测试）；提交前跑完整 `pnpm check`。完整 `check` 首段会批量执行这四项快速检查并汇总全部失败项，快速阶段不通过时不会进入构建与证据门禁。产物体积接近上限时 `pnpm build` 会在剩余预算不足 2 KiB 时打印警告，并用 `pnpm size:report`（默认对比 HEAD）定位模块增量。
2. 改工作台或评估界面后，先提交代码，再跑 `pnpm evidence:refresh`（全量；`--only=host|chain|eval|patch|quick` 只重拍指定套件，`--changed` 按 git diff 自动选套件，`--list` 列套件，`--dry-run` 只看步骤；步骤含 `export:tokens`、构建、AGPL 查重、全部 `capture:*`、`verify:host`、`probe:transport` 与 `verify:evidence`，`capture:*` 步骤瞬时失败自动重试一次，任一步失败会打印可复制的重跑命令，`export:tokens` 更新 DESIGN.md 时中止并提示先提交）重拍 `docs/evidence/` 全部截图与证据 JSON，并单独提交证据；证据必须来自已提交代码树（`worktreeDirty: false`），且证据记录的产品树须与当前 HEAD 在 `src/`、`locale/`、`cordis.patch.yml`、`icon.svg` 上一致（只改文档、脚本或 `package.json` 不会使旧证据失效）。合并目标分支时若 `docs/evidence/` 冲突，不要手工合并或使用会被安全拦截的 `git checkout --theirs`/`git restore`，直接取目标分支版本再刷新：`for f in $(git diff --name-only --diff-filter=U -- docs/evidence); do git show "origin/main:$f" > "$f"; git add "$f"; done`，然后重跑 `pnpm evidence:refresh`。快捷入口与安全回填验收由 `pnpm capture:quick-entry` 产出 `docs/evidence/quick-entry.json` 与 `quick-entry-*.png`。
3. 新增或重命名交互控件时保留稳定 `data-testid`（`tab-*`、`input-*`、`model-*`、`eval-*`、`compare-pane`/`cmp-*`），同步截图脚本与验收断言；模板库端到端验证用 `pnpm verify:templates`（需 `DSH_PACKAGE_PATH`）；证据工作流与未验边界见 `README.md`「证据与复核」；交付说明按其中的「四要素交付证明」撰写（可复现命令、绑定 commit 的原始证据、反例验证、未验项声明）。
4. 改到可能涉及上游代码的实现时，按 `README.md`「证据与复核」运行 `pnpm run check:agpl -- --archive <tar.gz>`（或默认缓存 `~/.cache/po-agpl/prompt-optimizer-2.19.4.tar.gz`）离线查重并更新 `docs/evidence/agpl-dedup.json`；`pnpm check` 已包含只读门禁 `verify:agpl`，证据摘要过期会失败。
