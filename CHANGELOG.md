# Changelog

## 0.5.1

- Add **Edit task** on Task Board cards to change the title, goal, acceptance, and project.
- `updateTask` accepts `projectId`; moving a task also moves its linked sessions (including subagents) to the new project and records a `moved` event.
- Moving to an unknown project is rejected with `project_not_found`.

## 0.5.0

- Add **Task Core**: a Host-side SQLite ledger for projects, tasks, and session links.
- Add **Task Board** with `待开始 / 进行中 / 待验收 / 已完结` columns, project/task creation, start, complete and reopen.
- Add metadata-only history import: root sessions become imported tasks, subagents attach to their parent task, empty sessions are skipped, and projects seed from DSH workspaces. No LLM is used in this phase.
- Add a `项目 · 任务` chip to the session header and blank-session hero for creating or linking a task.
- `+ New task` in Task Bench is now `+ New session`; Task Board owns task creation.
- Attribute the task completion/reopen actions to the user; imported completion remains `system` and `unreviewed`.
- Add `docs/TASK_CORE.md` and update architecture, detail docs, and README.

This release is Phase 1: automatic memory extraction, project knowledge, and session brief injection are not included yet.

## 0.4.0

- Support DeepSeek Harness 0.4: migrate Cordis client service keys to the `:` separator (`remote:session`, `uiSession:sessionStatus`) and declare the required `uiSession:sessionStatus` injection for 0.3+. Requires DSH `>= 0.4.0-rc.2`.

## 0.3.1

- Rename the Chinese pending label to “待处理” (English: Pending).
- Desktop: Pending moves to the left of Running; both columns keep equal height.
- Mobile: Pending above Running, unchanged.

## 0.3.0

- Rename the product to **Task Bench** (中文：**任务中心**).

## 0.2.2

- Localize the ungrouped-workspace fallback (English now shows “Ungrouped”).
- Refresh plugin metadata descriptions for the unread view.

## 0.2.1

- Task Bench panel with Running / Waiting for you / Unread / All.
- Unread completion state persisted in browser localStorage.
- Default landing on Task Bench; `+ New task` in the header.
- Workspace names on every card; compact empty pending state on narrow screens.
- 6-item pages with load-more on scroll.
