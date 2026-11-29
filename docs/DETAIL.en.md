# Task Bench

A single DSH panel with three views:

- **Running** — root sessions with `running === true`, newest activity first. Sessions waiting for an approval or answer stay here and are marked as blocked.
- **Pending** — sessions whose `session/state.pendingInput` contains `approval`, `question`, or `other`, oldest wait first. Question cards show the `ask_user_question` text/options when available; approval cards show the waiting session. `Answer →` opens the session, it does not approve in place.
- **Unread / All** — completed root sessions. Unread shows sessions that finished in the background and have not been opened; All shows every recent completion. Six cards per page, load more on scroll. Opening a session marks it read.

Every card shows the workspace name (from the workspace registry, falling back to the directory name) and the source channel parsed from the session title. The sidebar badge counts pending items.

## Behaviour

- Pending state polls `session/state` every 2 seconds; completion output is read once per session and cached by last activity.
- Unread state lives in browser localStorage: a `running → idle` transition marks the session unread; opening it from the panel or sidebar clears it.
- Six cards by default; scrolling to the bottom loads six more. The All view uses the same pagination.
- `Stop` cancels the current turn; `Open` / `Answer` navigates to the session.
- Desktop: Pending on the left, Running on the right, both columns equal height. Narrow screens: Pending first, then Running; an empty pending section collapses to one compact line.
- `+ New task` opens a blank session in the current/recent workspace.

## Boundaries

- Approvals and questions are answered in the session, not in the panel.
- Completion time is last activity, not the exact `turn/end` time.
- Completion output is the last assistant text, stripped of common Markdown markers; no tool output or attachments.
- Failed and stopped sessions currently look like completed ones.
- Unread is only recorded from transitions observed while the page is open, and it is not synced across devices.
- Subagents are folded under their parent session, not listed separately.
