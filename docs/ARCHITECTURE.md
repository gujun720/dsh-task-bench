# Architecture

`dsh-task-bench` is a DSH **bundle** with one Host plugin (Task Core) and one browser module.

```text
package.json          dsh.bundle.patch + dsh.client (platform: web, immediately)
cordis.patch.yml      inserts the `workbench` row
index.js              Host half: Task Core routes, event hooks, memory wiring
task-core.js          Task Core store, metadata import, session links, and memory tables
memory-service.js     Extraction job queue, model calls, brief injection
agent-tools.js        Agent-facing task_update and task_memory tools
client.js             Browser module: Task Bench + Task Board + Memory dialog
locale/*.json         Plugin Manager title/description/detail metadata
icon.svg              Plugin icon
```

## Client module

`client.js` is not a Node module and has no build step. It registers a lazy factory under the package id:

```js
window.__ModuleLoader__.load({
  id: 'dsh-task-bench',
  factory(require) {
    const React = require('react');
    // components + monitor
    return { inject: [...], apply(ctx) { ... } };
  },
});
```

`inject` waits for the services the panel needs:

| Service | Use |
| --- | --- |
| `ctx.sessions` | Session list (`SessionSummary`: title, cwd, running, updatedAt, retainedBy) |
| `ctx.workspaces` | Workspace titles and paths, session → workspace membership |
| `ctx.uiSession` | `sessionStatus` (running / pendingInteraction / completionUnread) |
| `ctx.remote.session` | `state`, `wait`, `events`, `cancel` |
| `ctx.uiWorkspace` | `openSession`, `startSession` |
| `ctx.layout` | `selectPanel`, `panelInfo` |
| `ctx.slots` / `ctx.locale` | Panel registration and localized copy |

In the `inject` list the Cordis service keys use the `:` separator (`remote:session`, `uiSession:sessionStatus`); the panel still reads them as `ctx.remote.session` and `ctx.uiSession.sessionStatus`.

## UI registration

Task Bench occupies two slots:

- `main` with `key: 'workbench'` — the full page.
- `sidebar.panellist` with `id: 'workbench'` — the sidebar entry and pending-count badge.

Selecting the sidebar entry is handled by the layout because the ids match. The plugin also selects the panel once after its `main` registration, so a fresh page lands on Task Bench.

Task Board occupies:

- `main` with `key: 'task-board'` — the project/task board.
- `sidebar.panellist` with `id: 'task-board'`.
- `conversation.session.header.actions` and `conversation.hero.options` — the `Project · Task` chip for a linked or blank session.

## Data flow

1. `ctx.sessions.list` provides root sessions and running state.
2. `poll()` every 2 s calls `session/state` for running sessions and reads `pendingInput` (`approval`, `question`, `other`). It also reads `ask_user_question` tool calls from the tail of the session log to show the question text.
3. `rebuild()` joins sessions with workspaces, computes running/pending/recent rows, and publishes one immutable snapshot to a small observable store.
4. The page slices the completion list to 6 rows and increases the limit on scroll (`loadMore`).
5. `session/wait` is used lazily to read the last assistant message for visible completion cards.

The Task Bench client appends no session events. The Host memory service only injects
Task Core snapshot context through `agent.inject()`; it never rewrites transcripts.

## Task Core

The Host half is a SQLite ledger under `$DSH_HOME/task-core/task-core.sqlite`:

- `projects`, `project_workspaces`, `tasks`, `task_sessions`, `sessions`, `task_events`, and `meta`.
- `memory_items`, `memory_candidates`, `memory_events`, `memory_sessions`, `memory_jobs`, and `session_briefs`.
- Projects are logical; `project_workspaces` maps them to DSH workspaces. `sessions.project_id` is the session's current project.
- `task_sessions` gives each session at most one primary task; a task can have many sessions.
- The database holds task metadata, not session transcripts.

`task-core.js` opens the database, migrates the schema by `user_version`, and performs a
metadata-only import on first activation:

1. Read session headers and revisions from `sessionPersistence.list()`.
2. Read titles through `sessionQuery.readTitleSnapshots()`.
3. Read each root session's events once to find its first human message, last turn,
   assistant presence, and open todo list. Subagent sessions are not scanned for tasks.
4. Seed one project per workspace with sessions; sessions outside a workspace go to `Inbox`.
5. Create one imported task per root session with human content; attach subagents to their
   parent's task. Empty sessions are skipped.
6. Mark historical tasks `done` when the last turn completed, an assistant message follows
   the last human message, and no todo item remains open; otherwise `active`. Imported
   tasks carry `review_state = unreviewed`.

The import records `initial_import_done`, so later sessions are indexed but do not
automatically create tasks. The metadata import itself does not call an LLM; memory
extraction after import is handled separately by the Memory service.

The Host registers authenticated `POST` routes at `/task-core/<method>` and
`/app/task-core/<method>`. The browser calls `snapshot`, `sessionInfo`, `createProject`,
`createTask`, `updateTask`, `taskAction`, `startTask`, `createTaskFromSession`,
`linkSession`, `unlinkSession`, the memory review methods, and `requestExtraction`.
`startTask` uses `sessionController.create()` and links the resulting session before the
client opens it.

Task Board actions use `taskAction`: `submit_review`, `accept`, `reject`, `complete`,
`reopen`, and `cancel`. `accept` and `reject` are user-only; the HTTP route forces the
user actor. Linking an existing session to a planned task activates it; removing the last
session from an active task returns it to planned. Moving a task updates linked sessions
and task-scoped memory.

## Memory service

`memory-service.js` reads new session events through `sessionQuery.readSession()` and
records bounded memory evidence (session ID plus sequence range) without copying the
transcript. The extraction queue is durable in `memory_jobs`:

- `turn/end` and session-link/task-field changes schedule extraction after a 1.5 s
  debounce; `requestExtraction` or Task Board **Scan history** enqueues jobs directly.
- The service drains jobs sequentially, builds a bounded digest from new human/assistant
  messages and a tool-call summary, and calls the profile's default model with low
  reasoning effort.
- Task candidates promote immediately. Project candidates follow the project memory
  policy (`hybrid`/`auto`/`manual`). Exact-title duplicates are skipped and explicit
  `supersedesId` links mark old items superseded.
- `buildTaskBrief` and `buildProjectBrief` produce bounded snapshots. The service injects
  one into a root agent when it is created, when its session is linked/changed, after an
  extraction job, or when active memory changes. `session_briefs` stores the last
  injected revision so the same snapshot is not injected twice.

The initial metadata import does not call an LLM; historical memory extraction starts
only from **Scan history** or `requestExtraction`. Agent tools are registered from
`agent-tools.js` and call the same `TaskCore` methods as the UI. See
[TASK_CORE.md](TASK_CORE.md) for the full API, policies, and limits.

## Unread state

Unread is intentionally client-side:

```json
// localStorage["dsh-task-bench.unread.v1"]
// legacy fallback: dsh-workbench.unread.v1
{ "session-id": 1795939909363 }
```

- Presence = unread; absence = read. The value is the detection time.
- `ctx.uiSession.sessionStatus` is subscribed; a `running: true → false` transition marks the session unread unless its Conversation is the active view.
- `ctx.uiSession` also exposes `completionUnread` for background completions; it is used as an extra signal.
- Opening a session from the panel (`open`) or via the sidebar (`retainedBy.mainView` selection change) deletes the key.
- A `storage` listener keeps multiple tabs in sync.

Limitations: the state is per browser profile, not cross-device; completions that happen while the page is closed are not recorded; the timestamp is detection time, not `turn/end` time.

## Why unread is still client-side

Task Core is a Host service, but unread state remains client-side. Moving unread to the Host
would add a per-user read model and merge/conflict rules; it is a deliberate next step, not
part of this phase.
