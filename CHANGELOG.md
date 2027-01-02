# Changelog

## 0.12.1

- Add a **Memory** entry in the project header and Project details dialog. It opens the Memory dialog for that project directly (project selected automatically); the All projects cards are left unchanged.
- Update README and detail docs to mention the project-level memory entry.

## 0.12.0

- Add **memory curation** to the Memory dialog: free-text search, kind filter, scope filter, show-archived, pin/unpin, editable importance (0-5), inline content editing (kind, title, body, rationale, alternatives), and archive/restore.
- Add `updateMemoryItem` and `restoreMemoryItem`; edits and restores record memory events and refresh related session briefs.
- Extend `memorySnapshot` with `includeTaskScope` and `includeArchived`, and show both project and task memory plus archived items for the selected project.
- Add **Brief preview**: `buildTaskBrief` and `buildProjectBrief` now return selection metadata (rank, limits, totals, pinned/importance), and the Memory dialog can preview the project brief or any task in the project. Memory rows show whether they enter the Brief and their rank.
- Document the new memory APIs, Brief selection shape, and importance semantics.
- Add tests for snapshot filters, memory edit/pin/importance/content, archive/restore, and Brief selection totals/ranks/limits.

## 0.11.0

- Change the default **project memory policy** to `auto` (auto-accept) in `DEFAULT_PROJECT_SETTINGS`, the new-project form, and memory dialog fallbacks. Existing projects can still switch to `hybrid` or `manual`.
- Migrate all existing projects to `auto` and add `promotePendingMemoryCandidates` to bulk-promote the accumulated pending candidates in one transaction with one memory notification per affected project/task. The current profile's 25 pending project candidates were promoted.
- Strengthen the extraction prompt with explicit **category and priority guidance**: decision/constraint > convention/fact/failed_approach > open_question/artifact/summary, project scope for shared background/settings/conventions/decisions/facts, and a reminder that project memory has a limited injection budget.
- Document the auto-adoption default, the bulk promotion API, and the importance ordering.
- Add tests for default auto policy, auto-promotion, bulk promotion, manual/hybrid behavior, and kind-based importance.

## 0.10.0

- Add **project status editing** (`active` / `paused` / `completed` / `archived`) to the project edit form, and show project status in the project header, Project details, and All projects cards. The Inbox project cannot be archived.
- Add **archive / unarchive** actions in the project header and Project details. Archived projects and their tasks are hidden from the project list, All projects overview, and the Status board by default; a toolbar `Show archived` toggle reveals them, and an archived project can be unarchived.
- Add **project deletion** (`deleteProject`) with a confirmation dialog. Tasks and sessions move to Inbox, task-level memory/events/jobs/session briefs follow their tasks, while project-level memory, task relations, workspace mappings, and project settings are removed. Inbox is protected from deletion.
- Add `status` validation to `updateProject` and list project statuses in the docs.
- Update README, architecture, detail pages, and `docs/TASK_CORE.md` for Phase 3.3.

## 0.9.0

- Add **project editing** (`updateProject`): change name, objective, background, default workspace, and memory policy from the project header, Project details, or All projects cards. Project edits refresh related session briefs; workspace changes update `project_workspaces` and reject a workspace already mapped to another project.
- Keep the **project list visible** in the All projects overview and add a `Back to project` button that returns to the previous project; clicking a project in the list works as before.
- Add **review actions to Task details**: Submit for review, Complete, Accept, Send back, and Reopen appear for the current lifecycle, together with a hint that agents can call `task_update` `submit_review` from a session.
- Allow `createProject` to accept a memory policy, and expose the policy in the project form.
- Update README, architecture, detail pages, and `docs/TASK_CORE.md` for Phase 3.2.

## 0.8.0

- Add a **search box** to Projects & tasks. It filters tasks by title, goal, acceptance, and session titles, and projects by name, objective, and background; it applies in both Status and Projects views and reports match counts.
- Add **Task details** with a clickable timeline row, Status task title, and `Details` button. The dialog shows project, lifecycle/review state, dates, goal, acceptance, primary sessions, subagent count, task relations, and automations, with Edit, Manage sessions, and Open session actions.
- Add **Project details** with a `Project details` button in the project header and in the new `All projects` overview. It shows objective/background, lifecycle counts, memory policy, default workspace, task list, relations, and automations.
- Add the **All projects** overview entry to the project list, showing every project's objective, background, counts, memory policy, automation count, and task previews.
- Make project chips on Status task cards, project names in relation rows, and automation linked tasks clickable. Relation names and automation tasks open Task details.
- Keep search, details, and overview client-side over the existing `snapshot`; no Host API changes are required.
- Update README, architecture, detail pages, and `docs/TASK_CORE.md` for Phase 3.1.

## 0.7.0

- Rename the sidebar panel **任务中心 / Task Bench** to **执行中心 / Execution Center**, and **任务板 / Task Board** to **任务和项目 / Projects & tasks**. Internal panel keys stay `workbench` / `task-board`, and the package name stays `dsh-task-bench`.
- Separate subagent sessions in the **Task sessions** dialog: the task card counts only primary sessions, and subagents collapse under `Subagents (N)` with their role and parent session.
- Add a **Status / Projects** view toggle to Projects & tasks. The new project view shows a project list, project objective/background, task timeline, task relations, and automations; the view choice persists in `localStorage`.
- Add **task relations** (`depends_on`, `parent_of`, `relates_to`) stored in the new `task_relations` table (SQLite schema v4). Relations are same-project only, reject cycles for directed types, allow one parent per task, normalize `relates_to`, and are included in task briefs. Moving a task to another project drops cross-project relations.
- Add optional **due dates** to new/edit task dialogs and sort the project timeline by due date, falling back to created/completed time.
- Add **automation mapping** (`automation-service.js`): read the optional DSH `schedule` service, map each schedule to an existing linked task or create an `automation` task, link delivered sessions to that task and project, and record metadata in the new `automations` table. Schedules missing from the catalog are marked `missing`.
- Show automations in the project view with rule, status, next/last run, linked task, and primary session count, plus a shortcut to the latest session.
- Treat scheduled prompts (source `schedule`) as human input in memory extraction.
- Update README, architecture, detail pages, `docs/TASK_CORE.md`, locales, and the verification workflow for Phase 3.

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
