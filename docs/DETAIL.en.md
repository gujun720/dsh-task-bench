# Task Bench and Task Board

A single DSH panel with three views:

- **Running** — root sessions with `running === true`, newest activity first. Sessions waiting for an approval or answer stay here and are marked as blocked.
- **Pending** — sessions whose `session/state.pendingInput` contains `approval`, `question`, or `other`, oldest wait first. Question cards show the `ask_user_question` text/options when available; approval cards show the waiting session. `Answer →` opens the session, it does not approve in place.
- **Unread / All** — completed root sessions. Unread shows sessions that finished in the background and have not been opened; All shows every recent completion. Six cards per page, load more on scroll. Opening a session marks it read.

Every card shows the workspace name (from the workspace registry, falling back to the directory name) and the source channel parsed from the session title. The sidebar badge counts pending items.

## Task Board

**Task Board** is the Task Core view grouped by task lifecycle:

`Planned / In progress / In review / Done`.

- `Planned` — a task exists but has no primary session.
- `In progress` — a primary session is working on the task, or the task was reopened.
- `In review` — delivery has been submitted and is waiting for your confirmation. Submit it with `Submit for review` on an in-progress card, or let an agent call `task_update` with `submit_review`; on a review card, `Accept` closes it and `Send back` returns it to progress. Accept and Send back are user-only.
- `Done` — accepted, completed directly by the user, or imported as complete. Agent completion keeps `unreviewed`; user completion and acceptance record `accepted`.
- New tasks can be saved as planned, or created and started in one step.
- The `Edit` action on a task card changes its title, goal, acceptance, and project; moving a task also updates the project of its linked sessions (including subagents) and task-scoped memory.
- Task cards show the primary session title; the adjacent button opens Task sessions, where you can link an existing session, create and link a new one, or unlink a session. Removing the last session from an in-progress task returns it to Planned. A session belongs to at most one primary task; a task can have multiple sessions.
- A task can link multiple sessions; sessions are attached to the task, not the other way
  around.
- The session header (or the new-session area for a blank session) shows a `Project · Task`
  chip for creating or linking a task, opening the board, or unlinking from the task.
- New sessions are assigned to the project inferred from their workspace, but do not create
  a task automatically.
- The `Memory` toolbar button opens the project/task memory dialog. Pending project candidates can be approved or dismissed, active items can be archived, and a selected project can switch policy (hybrid / auto / manual). Each turn end triggers memory extraction: task memory becomes active immediately, and project memory waits for review by default. `Scan history` queues linked sessions for historical extraction.
- When a session is linked, starts, or its task/memory changes, a compact Task Core snapshot is injected into root sessions. The same revision is injected once; subagents are skipped.
- Agents can use `task_update` to inspect context, create tasks, link/unlink sessions, update tasks, submit review, complete, reopen, or cancel, and `task_memory` to list, search, or add task/project memory.
- The first start imports historical sessions from metadata only: one task per root
  session, subagents attached to the parent, empty sessions skipped. It does not call an
  LLM.
- Task Bench's button is now `+ New session`; task creation lives in Task Board.

Phase 2 adds memory extraction, project memory review, brief injection, and agent tools.
Memory search is still lightweight text matching; a richer project curator, memory
editing/pinning, and cancelled/archived views are not implemented.

## Behaviour

- Pending state polls `session/state` every 2 seconds; completion output is read once per session and cached by last activity.
- Unread state lives in browser localStorage: a `running → idle` transition marks the session unread; opening it from the panel or sidebar clears it.
- Six cards by default; scrolling to the bottom loads six more. The All view uses the same pagination.
- `Stop` cancels the current turn; `Open` / `Answer` navigates to the session.
- Desktop: Pending on the left, Running on the right, both columns equal height. Narrow screens: Pending first, then Running; an empty pending section collapses to one compact line.
- `+ New session` opens a blank session in the current/recent workspace.
- Memory extraction is triggered by session `turn/end` and runs through the `memory_jobs` queue; linking/starting sessions and task-field changes can also enqueue extraction. It uses the profile default model with low reasoning effort.
- Task memory is immediate; project memory waits for review under `hybrid`, auto-adopts under `auto`, and requires review under `manual`.

## Boundaries

- Approvals and questions are answered in the session, not in the panel.
- Completion time is last activity, not the exact `turn/end` time.
- Completion output is the last assistant text, stripped of common Markdown markers; no tool output or attachments.
- Failed and stopped sessions currently look like completed ones.
- Unread is only recorded from transitions observed while the page is open, and it is not synced across devices.
- Subagents are folded under their parent session, not listed separately.
- Memory evidence stores only session IDs and event sequence ranges, not raw transcripts, tool output, or attachments; search is text matching, without FTS or vectors.
- Automatic extraction and `Scan history` call a model and consume tokens; subagents do not get independent extraction or briefs.
- Cancelling a task removes it from the four-column board; cancelled/archived views and memory editing/pinning are not implemented.
