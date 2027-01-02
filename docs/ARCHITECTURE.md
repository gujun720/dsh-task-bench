# Architecture

`dsh-task-bench` is a DSH **bundle** with one Host plugin (Task Core) and one browser module.

```text
package.json          dsh.bundle.patch + dsh.client (platform: web, immediately)
cordis.patch.yml      inserts the `workbench` row
index.js              Host half: Task Core routes, event hooks, memory wiring
task-core.js          Task Core store, metadata import, session links, and memory tables
memory-service.js     Extraction job queue, model calls, brief injection
automation-service.js DSH schedule → Task Core task/project mapping
agent-tools.js        Agent-facing task_update and task_memory tools
client.js             Browser module: Execution Center + Projects & tasks + Memory dialog (curation and Brief preview)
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

Execution Center occupies two slots:

- `main` with `key: 'workbench'` — the full page.
- `sidebar.panellist` with `id: 'workbench'` — the sidebar entry and pending-count badge.

Selecting the sidebar entry is handled by the layout because the ids match. The plugin also selects the panel once after its `main` registration, so a fresh page lands on Execution Center.

Projects & tasks occupies:

- `main` with `key: 'task-board'` — the project/task board, with a Status / Projects toggle.
- `sidebar.panellist` with `id: 'task-board'`.
- `conversation.session.header.actions` and `conversation.hero.options` — the `Project · Task` chip for a linked or blank session.

The Status view is the four lifecycle columns. The Projects view shows the project list,
project objective/background, task timeline (sorted by `dueAt ?? createdAt ?? completedAt`),
task relations, and automations. The view choice is stored in
`localStorage["dsh-task-core.view.v1"]`. Task cards count primary sessions only; the Task
sessions dialog groups subagents in a collapsed section. New and edit dialogs accept a due
date.

The toolbar search filters tasks and projects client-side: task title/goal/acceptance and
primary/subagent session titles, plus project name/objective/background. It applies to both
views and shows match counts. Timeline rows, Status task titles, the `Details` button,
project chips, relation names, and automation linked tasks open `TaskDetailDialog` or
`ProjectDetailDialog`; the project list's `All projects` entry renders an overview of every
project with objective, background, lifecycle counts, memory policy, automation count, and
task previews. The project list stays visible in the overview and a `Back to project` button
returns to the previous project. The project header, Project details, and All projects cards
open `NewProjectDialog` in edit mode (`updateProject`), covering name, objective, background,
default workspace, memory policy, and project status. The project header and Project details
also have Archive / Unarchive actions, and Project details has a Delete action backed by a
confirmation dialog. The toolbar's `Show archived` checkbox controls whether archived projects
and their tasks are visible in the project list, overview, and Status board. `TaskDetailDialog`
also exposes the lifecycle actions
appropriate to the current state (Submit for review, Complete, Accept, Send back, Reopen) and
a hint that agents can call `task_update` `submit_review` from a session. Except for
`updateProject`, these views read the existing `snapshot`; the search term is not persisted.
Only the view choice is stored in localStorage.

## Data flow

1. `ctx.sessions.list` provides root sessions and running state.
2. `poll()` every 2 s calls `session/state` for running sessions and reads `pendingInput` (`approval`, `question`, `other`). It also reads `ask_user_question` tool calls from the tail of the session log to show the question text.
3. `rebuild()` joins sessions with workspaces, computes running/pending/recent rows, and publishes one immutable snapshot to a small observable store.
4. The page slices the completion list to 6 rows and increases the limit on scroll (`loadMore`).
5. `session/wait` is used lazily to read the last assistant message for visible completion cards.

The Execution Center client appends no session events. The Host memory service only injects
Task Core snapshot context through `agent.inject()`; it never rewrites transcripts.

## Task Core

The Host half is a SQLite ledger under `$DSH_HOME/task-core/task-core.sqlite`:

- `projects`, `project_workspaces`, `tasks`, `task_sessions`, `sessions`, `task_events`, and `meta`.
- `memory_items`, `memory_candidates`, `memory_events`, `memory_sessions`, `memory_jobs`, and `session_briefs`.
- `task_relations` — directed `depends_on` / `parent_of` and normalized `relates_to` links
  inside one project. A task has at most one parent; directed cycles are rejected.
- `automations` — one row per DSH schedule, pointing at the Task Core task that owns its
  sessions.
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
`updateProject`, `deleteProject`, `createTask`, `updateTask`, `taskAction`, `startTask`, `createTaskFromSession`,
`linkSession`, `unlinkSession`, `addTaskRelation`, `removeTaskRelation`, `syncAutomations`,
`memorySnapshot`, `updateMemoryItem`, `restoreMemoryItem`, the memory review methods,
`buildTaskBrief`, `buildProjectBrief`, and `requestExtraction`.
`startTask` uses `sessionController.create()` and links the resulting session before the
client opens it.

Projects & tasks actions use `taskAction`: `submit_review`, `accept`, `reject`, `complete`,
`reopen`, and `cancel`. `accept` and `reject` are user-only; the HTTP route forces the
user actor. Linking an existing session to a planned task activates it; removing the last
session from an active task returns it to planned. Moving a task updates linked sessions,
task-scoped memory, and drops relations to tasks outside the new project. `buildTaskBrief`
includes relation lines, so the agent sees dependencies, parents, children, and related tasks.
`updateProject` edits name/objective/background/default workspace/memory policy, updates the
`project_workspaces` mapping, validates the project status, and notifies MemoryService so
linked session briefs refresh. Project statuses are `active`, `paused`, `completed`, and
`archived`; the Inbox project cannot be archived or deleted. Archived projects are hidden
client-side unless `Show archived` is enabled, and archiving does not stop sessions or
schedules. `deleteProject` moves the project's tasks and sessions to Inbox, migrates
task-scoped memory/events/jobs/briefs, deletes project-scoped memory, task relations,
workspace mappings, and settings, then removes the project row.

The Memory dialog loads `memorySnapshot` with `includeTaskScope` and `includeArchived`,
edits items through `updateMemoryItem` (pin, importance, kind, title, body, rationale,
alternatives), restores archived items through `restoreMemoryItem`, and previews a project
or task Brief through `buildTaskBrief` / `buildProjectBrief`. Those builders return
`selection` metadata: selected item IDs, scope, rank, pinned/importance, limits (10 project /
6 task), and active totals. The preview and the injected Brief use the same ordering. The
project header and `ProjectDetailDialog` expose a `Memory` entry that opens the dialog with
`initialProjectId` set to that project.

## Automation service

`automation-service.js` keeps DSH schedules and Task Core tasks in sync while DSH remains the
authority for schedule definitions and delivery. On startup, on `schedule/changed` and
`session/created`, and on a forced snapshot refresh (`refresh: true`), it reads the optional
`schedule` service's `catalog()`:

- `session` targets link to the task already linked to that session;
- `new_once` and `new` targets reuse a linked task if one exists, otherwise the service
  creates a task with `source = 'automation'` in the target workspace's project (or `Inbox`);
  delivered sessions are linked as primary sessions, and `new` schedules read
  `schedule.history()` to discover them;
- schedule metadata is upserted into `automations`, and schedules missing from the catalog
  are marked `missing`.

When the `schedule` service is unavailable or its catalog cannot be read, the route still
works and automations sync is skipped, leaving existing mappings in place. A row becomes
`missing` only after its schedule disappears from a successful catalog read. The project
view's Automations section displays the mapped rows with a shortcut to the latest session.
Memory extraction treats source kind `schedule` as human input. See
[TASK_CORE.md](TASK_CORE.md) for the record shape.

## Memory service

`memory-service.js` reads new session events through `sessionQuery.readSession()` and
records bounded memory evidence (session ID plus sequence range) without copying the
transcript. The extraction queue is durable in `memory_jobs`:

- `turn/end` and session-link/task-field changes schedule extraction after a 1.5 s
  debounce; `requestExtraction` or Projects & tasks **Scan history** enqueues jobs directly.
- The service drains jobs sequentially, builds a bounded digest from new human/assistant
  messages and a tool-call summary, and calls the profile's default model with low
  reasoning effort. The extraction prompt ranks categories (decision/constraint first, then
  convention/fact/failed_approach, then open_question/artifact/summary) and prefers project
  scope for shared background, settings, conventions, decisions, and facts.
- Task candidates promote immediately. Project candidates follow the project memory
  policy, which defaults to `auto` (`hybrid`/`manual` are still available).
  Exact-title duplicates are skipped and explicit `supersedesId` links mark old items
  superseded. `promotePendingMemoryCandidates` bulk-promotes pending candidates in one
  transaction with one memory notification per affected project or task.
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
