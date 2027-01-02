# 评审必查清单

代码评审（`/code-review` 的 Standards 轴）在本仓库至少要逐条核对：

1. **提交类型**：一次提交只表达一个 `type`（`fix`/`feat`/`refactor`/`style`/`docs`/`test`/`chore`），混合改动必须拆分；消息格式见 `~/.agents/docs/git-commit-guidelines.md`。
2. **复用**：已有同类实现（构建配置、包装模板、脚本工具）优先抽取共用，不在新脚本里复制。
3. **文档同更**：改对外语义时按 `AGENTS.md`「文档同更与快照纪律」更新活文档；新增 `.md` 先过 `tests/docs-sync.test.ts` 白名单。
4. **验证**：提交前 `pnpm check:fast`；交付前 `node scripts/ci.mjs`。
5. **证据**：改工作台或评估界面后按 `AGENTS.md`「验证与证据习惯」重拍并单独提交 `docs/evidence/`。
