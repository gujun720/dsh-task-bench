# Task Bench and Task Board

A single DSH panel with three views:

- **Running** — root sessions with `running === true`, newest activity first. Sessions waiting for an approval or answer stay here and are marked as blocked.
- **Pending** — sessions whose `session/state.pendingInput` contains `approval`, `question`, or `other`, oldest wait first. Question cards show the `ask_user_question` text/options when available; approval cards show the waiting session. `Answer →` opens the session, it does not approve in place.
- **Unread / All** — completed root sessions. Unread shows sessions that finished in the background and have not been opened; All shows every recent completion. Six cards per page, load more on scroll. Opening a session marks it read.

Every card shows the workspace name (from the workspace registry, falling back to the directory name) and the source channel parsed from the session title. The sidebar badge counts pending items.

## Task Board

**Task Board** is the Task Core view grouped by task lifecycle:

`Planned / In progress / In review / Done`.

- `Planned` — a task exists but has no session.
- New tasks can be saved as planned, or created and started in one step.
- The `Edit` action on a task card changes its title, goal, acceptance, and project; moving a task also updates the project of its linked sessions (including subagents).
- A task can link multiple sessions; sessions are attached to the task, not the other way
  around.
- The session header (or the new-session area for a blank session) shows a `Project · Task`
  chip for creating or linking a task and for opening the board.
- New sessions are assigned to the project inferred from their workspace, but do not create
  a task automatically.
- The first start imports historical sessions from metadata only: one task per root
  session, subagents attached to the parent, empty sessions skipped. It does not call an
  LLM.
- Task Bench's button is now `+ New session`; task creation lives in Task Board.

Automatic memory extraction, project knowledge, session brief injection, and the
cancelled/archived views are later phases.

## Behaviour

- Pending state polls `session/state` every 2 seconds; completion output is read once per session and cached by last activity.
- Unread state lives in browser localStorage: a `running → idle` transition marks the session unread; opening it from the panel or sidebar clears it.
- Six cards by default; scrolling to the bottom loads six more. The All view uses the same pagination.
- `Stop` cancels the current turn; `Open` / `Answer` navigates to the session.
- Desktop: Pending on the left, Running on the right, both columns equal height. Narrow screens: Pending first, then Running; an empty pending section collapses to one compact line.
- `+ New session` opens a blank session in the current/recent workspace.

## Boundaries

- Approvals and questions are answered in the session, not in the panel.
- Completion time is last activity, not the exact `turn/end` time.
- Completion output is the last assistant text, stripped of common Markdown markers; no tool output or attachments.
- Failed and stopped sessions currently look like completed ones.
- Unread is only recorded from transitions observed while the page is open, and it is not synced across devices.
- Subagents are folded under their parent session, not listed separately.
