# Issue tracker：GitHub

本仓库的 issue 与 spec 存在 GitHub Issues 中，所有操作使用 `gh` CLI（在 clone 内运行会自动从 `git remote -v` 推断仓库）。

## 约定

- **创建 issue**：`gh issue create --title "..." --body "..."`。多行正文用 heredoc。
- **读取 issue**：`gh issue view <number> --json number,title,body,labels,comments`。
- **列出 issue**：`gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'`，配合 `--label` 与 `--state` 过滤。
- **把 issue 设为子 issue**：`gh issue create --parent <parent> ...`，或之后 `gh issue edit <parent> --add-sub-issue <child>`（`gh` 2.94+）。旧版 `gh`：`gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>`（用数据库 id，见下面 **Blocking**）。不支持子 issue 时，在子 issue 正文顶部写 `Part of #<parent>`。
- **评论**：`gh issue comment <number> --body "..."`
- **加/删标签**：`gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **关闭**：`gh issue close <number> --comment "..."`

## PR 是否作为 triage 入口

**PRs as a request surface: no.**（若本仓库把外部 PR 当作功能请求，改为 `yes`；`/triage` 读取此开关。）

设为 `yes` 时，PR 走与 issue 相同的标签和状态，使用对应的 `gh pr` 命令：

- **读取 PR**：`gh pr view <number> --comments`，diff 用 `gh pr diff <number>`。
- **列出待 triage 的外部 PR**：`gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`。
- **评论 / 打标签 / 关闭**：`gh pr comment`、`gh pr edit --add-label`/`--remove-label`、`gh pr close`。

GitHub 的 issue 与 PR 共用编号空间，裸写 `#42` 可能是两者之一：先用 `gh pr view 42` 解析，再回退到 `gh issue view 42`。

## 当技能要求「发布到 issue tracker」

创建 GitHub issue。

## 当技能要求「获取相关 ticket」

按上面 **读取 issue** 操作。

## Wayfinding 操作

供 `/wayfinder` 使用。**map** 是一个带 `wayfinder:map` 标签的 issue，**child** issue 是它的 ticket。

- **Map**：单个带 `wayfinder:map` 标签的 issue，正文写 Notes / Decisions-so-far / Fog。用 `gh issue create --label wayfinder:map`。
- **Child ticket**：作为 map 的 GitHub sub-issue 关联（见 **把 issue 设为子 issue**）。不支持 sub-issue 时，加入 map 正文的任务列表，并在子 issue 正文顶部写 `Part of #<map>`。标签：`wayfinder:<type>`（`research`/`prototype`/`grilling`/`task`）。认领后 assign 给执行者。
- **Blocking**：GitHub 原生 issue 依赖，标准且 UI 可见。用 `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>` 添加边，`<blocker-db-id>` 是 blocker 的数字**数据库 id**（`gh api repos/<owner>/<repo>/issues/<n> --jq .id`，不是 `#number` 也不是 `node_id`）。GitHub 通过 `issue_dependencies_summary.blocked_by` 报告（仅打开的 blocker）作为实时门槛。依赖不可用时，回退到子 issue 正文顶部写 `Blocked by: #<n>, #<n>`。所有 blocker 关闭后 ticket 解除阻塞。
- **Frontier 查询**：列出 map 的打开子 issue（`gh issue list --state open`，范围限 map 的 sub-issue / 任务列表），剔除有打开 blocker（`issue_dependencies_summary.blocked_by > 0`，或 `Blocked by` 行中有打开的 issue）或已有 assignee 的；按 map 顺序取第一个。
- **Claim**：`gh issue edit <n> --add-assignee @me`，这是本 session 的第一次写入。
- **Resolve**：`gh issue comment <n> --body "<answer>"`，然后 `gh issue close <n>`，再把上下文指针（要点 + 链接）追加到 map 的 Decisions-so-far。
