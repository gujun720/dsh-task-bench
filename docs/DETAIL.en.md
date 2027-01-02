# Execution Center and Projects & tasks

A single DSH panel with three views:

- **Running** — root sessions with `running === true`, newest activity first. Sessions waiting for an approval or answer stay here and are marked as blocked.
- **Pending** — sessions whose `session/state.pendingInput` contains `approval`, `question`, or `other`, oldest wait first. Question cards show the `ask_user_question` text/options when available; approval cards show the waiting session. `Answer →` opens the session, it does not approve in place.
- **Unread / All** — completed root sessions. Unread shows sessions that finished in the background and have not been opened; All shows every recent completion. Six cards per page, load more on scroll. Opening a session marks it read.

Every card shows the workspace name (from the workspace registry, falling back to the directory name) and the source channel parsed from the session title. The sidebar badge counts pending items.

## Projects & tasks

**Projects & tasks** is the Task Core view grouped by task lifecycle:

`Planned / In progress / In review / Done`.

The toolbar switches between **Status** (the four columns above) and **Projects**, which
shows each project's task timeline and logical relations. The adjacent search box filters
tasks and projects in both views.

- `Planned` — a task exists but has no primary session.
- `In progress` — a primary session is working on the task, or the task was reopened.
- `In review` — delivery has been submitted and is waiting for your confirmation. Submit it with `Submit for review` on an in-progress card, or let an agent call `task_update` with `submit_review`; on a review card, `Accept` closes it and `Send back` returns it to progress. Accept and Send back are user-only.
- `Done` — accepted, completed directly by the user, or imported as complete. Agent completion keeps `unreviewed`; user completion and acceptance record `accepted`.
- New tasks can be saved as planned, or created and started in one step.
- The `Edit` action on a task card changes its title, goal, acceptance, due date, and project; moving a task also updates the project of its linked sessions (including subagents) and task-scoped memory.
- Task cards show the primary session title; the adjacent button opens Task sessions, where you can link an existing session, create and link a new one, or unlink a session. Removing the last session from an in-progress task returns it to Planned. A session belongs to at most one primary task; a task can have multiple sessions. The card's session count counts only primary sessions; the dialog separates primary sessions from a collapsed `Subagents (N)` section, whose rows show the role and parent session and can be opened.
- **Projects view** — project list on the left (including an `All projects` entry); project objective/background, task timeline, task relations, and automations on the right. The timeline sorts by due date (falling back to created/completed time) and shows created, due, completed, and primary session counts; a task card can set or clear its due date. The project list stays visible in the All projects overview and a `Back to project` button returns to the previous project.
- **Project editing** — the project header, Project details, and All projects cards have an edit action for name, objective, background, default workspace, memory policy, and status (`active` / `paused` / `completed` / `archived`). Saving updates the project view/task cards and refreshes related session briefs.
- **Project archive** — the project header and Project details have Archive / Unarchive actions. Archived projects are hidden by default from the project list, All projects overview, and Status board, and their tasks are hidden from default task views and counts; a toolbar `Show archived` checkbox reveals them for viewing or restoring. Archiving does not stop existing sessions or DSH schedules.
- **Delete project** — Project details can delete a project after a confirmation dialog. Tasks and sessions move to Inbox, while task-level memory, events, jobs, and briefs move with their tasks; project-level memory, task relations, workspace mappings, and project settings are deleted and cannot be recovered. Inbox cannot be archived or deleted, and DSH schedules themselves are not deleted.
- **Search** — matches task title, goal, acceptance, primary/subagent session titles, and project name, objective, and background. Status filters task cards; Projects filters the project list and timeline; the match count appears in the toolbar.
- **Details and click-through** — a timeline row opens Task details; the project header has a `Project details` button. Task details show the project, lifecycle/review state, created/due/completed/updated dates, goal, acceptance, primary sessions, subagent count, task relations, and automations, with Edit, Manage sessions, and Open session actions. Task details also expose Submit for review, Complete, Accept, Send back, or Reopen for the current lifecycle. Status task titles, the `Details` button, and project chips also open details/project.
- **All projects** — the `All projects` entry shows every project's objective, background, lifecycle counts, memory policy, automation count, and up to five task previews; each project can open Project details or Edit.
- **Task relations** — within a project, tasks can have `depends_on`, `parent_of`, and `relates_to` links. Dependency and parent links reject cycles and a task has at most one parent; `relates_to` is normalized and deduplicated. Adding or removing a relation records a task event and refreshes the task brief; moving a task to another project drops relations to tasks left behind.
- **Automations** — DSH schedules map automatically onto Task Core tasks and projects; the project view lists each automation's rule, status, next/last run, linked task, and primary session count, and can open the latest session.
- A task can link multiple sessions; sessions are attached to the task, not the other way
  around.
- The session header (or the new-session area for a blank session) shows a `Project · Task`
  chip for creating or linking a task, opening the board, or unlinking from the task.
- New sessions are assigned to the project inferred from their workspace, but do not create
  a task automatically.
- The `Memory` toolbar button opens the project/task memory dialog. The project header and Project details also have a `Memory` entry that opens the Memory dialog for that project. Pending project candidates can be approved or dismissed, active items can be archived, and a selected project can switch policy (auto / hybrid / manual). Each turn end triggers memory extraction: task memory becomes active immediately, and project memory auto-adopts by default; new projects also default to auto. `Scan history` queues linked sessions for historical extraction. The dialog also supports search, kind/scope filters, show archived, pin/unpin, importance adjustment (0-5), content editing, archive/restore, and project/task Brief preview.
- When a session is linked, starts, or its task/memory changes, a compact Task Core snapshot is injected into root sessions. The same revision is injected once; subagents are skipped.
- Agents can use `task_update` to inspect context, create tasks, link/unlink sessions, update tasks, submit review, complete, reopen, or cancel, and `task_memory` to list, search, or add task/project memory.
- The first start imports historical sessions from metadata only: one task per root
  session, subagents attached to the parent, empty sessions skipped. It does not call an
  LLM.
- Execution Center's button is now `+ New session`; task creation lives in Projects & tasks.

Phase 3.5 adds memory search/filtering, pinning and importance adjustment, content editing,
archive/restore, and project/task Brief preview on top of the Phase 3.4 auto-adopt and
category priorities. Memory search is still lightweight text matching; task relations are a
list editor with no visual graph and cannot cross projects; merging/splitting duplicate
memory is manual through editing and archive/restore, with no automatic merge; a richer
project curator and task-level cancelled/archived views are not implemented.

## Behaviour

- Pending state polls `session/state` every 2 seconds; completion output is read once per session and cached by last activity.
- Unread state lives in browser localStorage: a `running → idle` transition marks the session unread; opening it from the panel or sidebar clears it.
- Six cards by default; scrolling to the bottom loads six more. The All view uses the same pagination.
- `Stop` cancels the current turn; `Open` / `Answer` navigates to the session.
- Desktop: Pending on the left, Running on the right, both columns equal height. Narrow screens: Pending first, then Running; an empty pending section collapses to one compact line.
- `+ New session` opens a blank session in the current/recent workspace.
- Memory extraction is triggered by session `turn/end` and runs through the `memory_jobs` queue; linking/starting sessions and task-field changes can also enqueue extraction. It uses the profile default model with low reasoning effort.
- Task memory is immediate; project memory auto-adopts by default, and can be switched to `hybrid` (project candidates need review) or `manual` (all require review). Extraction prioritizes decision/constraint, then convention/fact/failed_approach, then open_question/artifact/summary; a task brief loads at most 10 project items and 6 task items.
- Pin, importance, content, and archive/restore changes update timestamps, record memory events, and refresh related briefs; Brief preview uses the same order (pinned > importance > update time) and 10/6 limits.
- Search, Task/Project details, and the All projects overview are computed client-side from the same `snapshot` and add no Host API; the search term is not persisted.
- Editing a project calls `updateProject` and refreshes related session briefs. In a session, telling the agent to call `task_update` `submit_review` when done moves the task to In review; accept and send-back remain user actions.
- Project status and the `Show archived` filter are computed client-side from `snapshot`; archiving only affects presentation and does not stop sessions, tasks, or DSH schedules. Deleting a project calls `deleteProject`, moves tasks/sessions to Inbox, and cleans up project-level data.

## Boundaries

- Approvals and questions are answered in the session, not in the panel.
- Completion time is last activity, not the exact `turn/end` time.
- Completion output is the last assistant text, stripped of common Markdown markers; no tool output or attachments.
- Failed and stopped sessions currently look like completed ones.
- Unread is only recorded from transitions observed while the page is open, and it is not synced across devices.
- Subagents do not get their own task card; they are grouped under the parent task's sessions in the Task sessions dialog.
- Task relations are limited to `depends_on`, `parent_of`, and `relates_to` within one project; there is no visual graph. Moving a task drops relations to tasks left behind.
- Automation mapping relies on the optional DSH `schedule` service; when it is unavailable or cannot be read, sync is skipped and existing rows are kept. A row is marked `missing` only when its schedule disappears from the catalog. The plugin never creates or edits schedules; DSH remains the authority for rules and delivery history.
- The project timeline sorts by `dueAt ?? createdAt ?? completedAt`; tasks without a due date appear at their creation time.
- A project's default workspace must not belong to another project; changing it updates the mapping and the default for new tasks/sessions without moving existing ones. Inbox cannot be archived or deleted; archiving does not stop existing sessions or DSH schedules; deleting a project cannot be undone and moves tasks/sessions to Inbox. Task/project search matches only titles, goals, acceptance, session titles, and project name/objective/background, not session transcripts or memory.
- Memory evidence stores only session IDs and event sequence ranges, not raw transcripts, tool output, or attachments; search is text matching, without FTS or vectors.
- Automatic extraction and `Scan history` call a model and consume tokens; subagents do not get independent extraction or briefs.
- Cancelling a task removes it from the four-column board; task-level cancelled/archived views are not implemented. Duplicate memory is merged/split manually through edit and archive/restore rather than an automatic merge action.
