# Changelog

## 0.6.0

- Add **task/project memory**: durable `memory_items`, reviewable `memory_candidates`, audit events, per-session extraction state, brief injection records, and a durable `memory_jobs` queue (SQLite schema v3).
- Extract memory automatically after session turns and on link/task changes using the profile's default model with low reasoning effort. Task memory promotes immediately; project memory follows the project memory policy (`hybrid` by default, plus `auto` and `manual`).
- Add a **Memory** dialog to Task Board: review project candidates (Approve/Dismiss), archive active items, change project policy, and start background history extraction (`Scan history`).
- Inject a compact Task Core snapshot (project/task context and active memory) into linked root sessions when agents start or linked state changes; skip subagents and avoid duplicate injection for an unchanged revision.
- Add agent tools `task_update` (context/create/link/unlink/update/submit_review/complete/reopen/cancel) and `task_memory` (list/search/add). User-only acceptance stays outside the tools.
- Add Task Board **session management**: show the primary session on task cards, open a Task sessions dialog to link existing sessions, create/link a new session, or unlink, and unlink from the session header chip.
- Add explicit **review flow**: `Submit for review` moves work to In review, `Accept` closes it, and `Send back` returns it to progress. Linking activates a planned task; unlinking the last active session returns it to planned.
- Expose memory summaries and session options in `snapshot`, and include extractor/job state in the memory API.
- Document Phase 2 in README, architecture, detail pages, and `docs/TASK_CORE.md`.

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
