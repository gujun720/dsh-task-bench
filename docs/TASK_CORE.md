# Task Core

Task Core is the Host-side ledger behind **Task Board** and the session links shown by
**Task Bench**. It is not a second session store: DSH remains the authority for session
events, while Task Core stores projects, tasks, links, and import metadata.

## Local database

```text
$DSH_HOME/task-core/task-core.sqlite
```

The database uses Node's built-in `node:sqlite`, WAL mode, and `PRAGMA user_version` for
schema generation. It contains:

| Table | Purpose |
| --- | --- |
| `projects` | Logical project, objective/background, default workspace, settings JSON, source |
| `project_workspaces` | Project → DSH workspace mapping |
| `sessions` | Session metadata mirror: title, cwd, workspace, project, origin, parent, revision |
| `tasks` | Task title, goal, acceptance, lifecycle, review state, source, workspace |
| `task_sessions` | Session → task link and role (`primary` / `subagent`) |
| `task_events` | Audit records for imports, starts, links, lifecycle changes, and project moves |
| `meta` | Bootstrap/import flags and scan timestamps |

Session transcripts, tool output, and attachments are not copied into this database.

## Initial import

The first Host activation runs a metadata-only scan:

1. `sessionPersistence.list()` supplies headers and persistence revisions.
2. `sessionQuery.readTitleSnapshots()` supplies titles.
3. Each root session is read once for human messages, the last `turn/end`, assistant
   presence, and the latest `todo/write` list. Subagent sessions are not scanned for tasks.
4. One project is created for each DSH workspace that has sessions. Sessions without a
   workspace go to the built-in `Inbox` project.
5. One imported task is created for each root session with human messages. Subagent
   sessions are attached to the parent task with role `subagent`. Empty sessions are
   skipped.
6. A historical task is `done` when its last turn completed, an assistant message follows
   the last human message, and no todo remains open. That task is `unreviewed` and
   `completedBy = system`. Otherwise it is `active`.

The scan sets `initial_import_done`. Later sessions are indexed and mapped to a project, but
do not create tasks automatically by default. The metadata import and Task Board Phase 1 do
not call an LLM.

## HTTP API

The Host registers authenticated routes:

```text
POST /task-core/<method>
POST /app/task-core/<method>    # Desktop shell
```

Each method accepts a JSON object and returns `{ ok: true, value }` or
`{ ok: false, error: { code, message } }`.

| Method | Input | Result |
| --- | --- | --- |
| `snapshot` | `{ refresh?: boolean }` | Projects, tasks, lifecycle counts, bootstrap state |
| `sessionInfo` | `{ sessionId }` | Session, project, linked task, role |
| `createProject` | `{ name, objective?, background?, workspaceId? }` | Project |
| `createTask` | `{ projectId?, workspaceId?, title, goal?, acceptance?, startNow? }` | Task and optional session |
| `updateTask` | `{ taskId, title?, goal?, acceptance?, projectId?, lifecycle?, ... }` | Task |
| `startTask` | `{ taskId, workspaceId? }` | Task and session ID |
| `createTaskFromSession` | `{ sessionId, projectId?, title?, goal? }` | Task and link |
| `linkSession` | `{ sessionId, taskId }` | Task link |

Client creation connects to DSH's `sessionController.create()`; it never fabricates a
session. `updateTask` supports Task Board field edits, project moves, and the
complete/reopen actions. Moving a task updates `tasks.project_id`, updates the
`sessions.project_id` of every session linked to that task, and records a `moved` event
with the previous and new project IDs.

## Session rules

- A session has at most one task link; its role is `primary` for a normal session and
  `subagent` when attached to a parent task.
- A task can have multiple sessions.
- New root sessions are automatically assigned to the project inferred from their
  workspace, but a task is not created automatically.
- A task with no workspace starts in the DSH default directory when no project workspace or
  task workspace exists; normal Task Board tasks choose the project default workspace or
  the first available workspace.
- Subagents inherit their parent session's task.

## Phase boundary

Task Core Phase 1 owns the project/task/session ledger. It does **not** yet include:

- automatic decision/work-log extraction;
- project knowledge or `Project Brief` injection;
- a memory review UI;
- cancelled and archived Task Board views;
- agent task tools.

The data model is intentionally compatible with a later `memory_items` / `memory_candidates`
layer that will reference task and project IDs and session evidence pointers.
