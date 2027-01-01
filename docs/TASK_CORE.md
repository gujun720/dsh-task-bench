# Task Core

Task Core is the Host-side ledger and memory layer behind **Task Board** and the session
links shown by **Task Bench**. It is not a second session store: DSH remains the authority
for session events, while Task Core stores projects, tasks, links, durable memory, and
bounded evidence pointers. Session transcripts and attachments are not copied into this
database.

## Local database

```text
$DSH_HOME/task-core/task-core.sqlite
```

The database uses Node's built-in `node:sqlite`, WAL mode, and `PRAGMA user_version` for
schema generation (currently version 3). It contains:

| Table | Purpose |
| --- | --- |
| `projects` | Logical project, objective/background, default workspace, settings JSON, source |
| `project_workspaces` | Project → DSH workspace mapping |
| `sessions` | Session metadata mirror: title, cwd, workspace, project, origin, parent, revision |
| `tasks` | Task title, goal, acceptance, lifecycle, review state, source, workspace |
| `task_sessions` | Session → task link and role (`primary` / `subagent`) |
| `task_events` | Audit records for imports, starts, links, lifecycle changes, project moves |
| `meta` | Bootstrap/import flags and scan timestamps |
| `memory_items` | Active, superseded, or archived durable memory |
| `memory_candidates` | Pending, promoted, or rejected memory proposals |
| `memory_events` | Audit records for memory creation, promotion, rejection, archive, and brief injection |
| `memory_sessions` | Per-session last extracted event sequence and last error |
| `memory_jobs` | Durable extraction queue (`pending` / `running` / `done` / `error`) |
| `session_briefs` | Last brief revision injected into each session |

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
do not create tasks automatically by default. Initial import does **not** call an LLM and
does **not** extract memory; memory backfill is started explicitly with `requestExtraction`
or the Task Board **Memory → Scan history** button.

## Sessions and tasks

`snapshot` returns tasks, projects, root session options (`sessions`), lifecycle counts,
memory counts, and a `memory` summary. A session option carries its project, workspace,
current linked task, and role.

- A root session can be linked to at most one primary task. `linkSession` rejects
  subagent sessions and sessions already linked to another task.
- `unlinkSession` removes the primary link and the task links of its child subagent
  sessions. Unlinking the last session of an `active` task returns the task to `planned`.
- Linking an unassigned session to a `planned` task moves the task to `active`.
- `startTask` creates a new DSH session through `sessionController.create()`, links it as
  the primary session, and moves the task to `active`. It never fabricates a session.
- `createTaskFromSession` creates a task from a root session and links its subagents.
- Moving a task to another project updates `tasks.project_id`, linked
  `sessions.project_id` rows, and task-scoped memory rows, and records a `moved` event.
- The Task Board session dialog lists linked sessions and unassigned root sessions, can
  create a new linked session, and can link or unlink existing sessions. The session chip
  in a session header can also unlink its current task.

### Lifecycle and review

`taskAction` is the lifecycle path used by the Task Board and agent tools:

| Action | From | To | Notes |
| --- | --- | --- | --- |
| `submit_review` | planned, active | review | Requires a primary session. Sets `reviewState = unreviewed`. |
| `accept` | review | done | User-only. Sets `reviewState = accepted`, `completedBy = user`. |
| `reject` | review | active | User-only. Sets `reviewState = rejected`. |
| `complete` | planned, active, review | done | User completion is accepted; an agent completion keeps `unreviewed`. |
| `reopen` | done, cancelled | active | Resets review state and completion fields. |
| `cancel` | planned, active, review | cancelled | Cancelled tasks disappear from the four-column board. |

`review` means "delivered and waiting for the user to accept". It is entered by the
`Submit for review` action or by an agent calling `task_update` with
`action: submit_review`. `Accept` and `Send back` are deliberate user confirmations and
are not exposed as agent tools. Imported completed tasks remain `done` with
`reviewState = unreviewed` and `completedBy = system`.

`updateTask` edits metadata (`title`, `goal`, `acceptance`, `projectId`, and the optional
phase/priority/due fields) and still accepts a lifecycle for older clients; the UI uses
`taskAction` for review transitions.

## Memory model

Memory has two scopes:

- **task** — knowledge specific to one task, stored immediately as active memory;
- **project** — durable knowledge that should guide other tasks in the same project.

Kinds: `decision`, `constraint`, `convention`, `fact`, `failed_approach`,
`open_question`, `artifact`, and `summary`. Each item stores a short title, a
self-contained body, optional rationale and alternatives, authority, confidence, evidence,
and an optional `supersedesId` link. Evidence is a bounded pointer such as
`{ sessionId, seqStart, seqEnd }`; it does not copy raw messages.

Items are never silently overwritten. A new item can supersede one existing active item
(`supersedesId`); the old item becomes `superseded` and the new item points to it.
Exact-title duplicates within the same scope, project, task, and kind are skipped while an
item is active or a candidate is pending.

Project memory follows `settings_json.memoryPolicy`:

| Policy | Behavior |
| --- | --- |
| `hybrid` (default) | Task memory is automatic. Project candidates from extraction and agent tools stay pending; explicit user-authored decision/constraint/convention/fact candidates with confidence ≥ 0.5 can auto-promote. |
| `auto` | Project candidates auto-promote as well. |
| `manual` | All project candidates stay pending until reviewed. |

The Task Board **Memory** dialog shows pending candidates and active items, offers
Approve/Dismiss on candidates and Archive on active items, and sets the policy for the
selected project. There is no FTS or vector index yet; search and dedupe use normalized
text and SQL matching.

## Extraction pipeline

Memory extraction is asynchronous and survives restarts through `memory_jobs`:

1. `session/event` with `turn/end` schedules extraction for that session with a 1.5 s
   debounce. Link/start/task-field changes also notify `MemoryService.scheduleSession`.
   `requestExtraction` (HTTP) and **Scan history** enqueue jobs directly. Pending/running
   jobs are deduplicated per session.
2. `MemoryService.start()` resets any `running` jobs left by a previous process to
   `pending` and drains the queue one job at a time. `memory_jobs` records attempts,
   errors, and finish times.
3. For a linked primary session, the service reads the session through
   `sessionQuery.readSession()`, keeps events after the last saved sequence, and builds a
   bounded digest: task title/goal/acceptance, project name/objective/background, current
   todo list, the first two and last six human messages, the last four assistant messages,
   and a bounded tool-call summary. Non-human user events (runtime context, injected
   Task Core snapshots) are excluded.
4. The digest goes to the profile's default model with low reasoning effort, purpose
   `task-memory`, and a JSON-only system prompt. The prompt limits the run to four items
   and asks for short titles/bodies, supported claims, and existing memory IDs for
   `supersedesId`. Malformed or truncated JSON is salvaged item-by-item when possible.
5. Candidates are stored through `createMemoryCandidate` with authority `agent`; task
   candidates promote immediately, project candidates follow the project memory policy.
   On success the session's `memory_sessions.last_seq` advances; on failure the job records
   the error and the sequence is not advanced, so a later retry can process the same range.
6. Successful extraction refreshes the session brief if necessary. History extraction is
   explicit: `requestExtraction` with no session ID (optionally filtered by project/task)
   enqueues up to 200 linked primary sessions. This can make many model calls.

Subagent sessions are skipped; they inherit their parent task.

## Brief injection

`buildTaskBrief` renders a compact snapshot for a linked task: project name/objective/
background, task title/goal/acceptance, up to 10 active project memory items and up to 6
active task memory items, plus guidance to use `task_memory` and `task_update`.
`buildProjectBrief` provides a project-only variant for unlinked sessions with project
objective, background, or memory. Long fields are clipped and the output is bounded.

The service injects a brief when:

- an agent is created for a linked root session (`agent/created`);
- a session is linked/updated (`core.onSessionChanged` → `MemoryService.handleSessionChanged`);
- an extraction job finishes for that session;
- active memory changes for a project or task and a linked agent is live
  (`MemoryService.handleMemoryChanged`).

`session_briefs` stores the last injected revision. A revision is a hash of the relevant
project, task, and memory item fields; the same revision is not injected twice. Injection
uses `agent.inject()` with a user-role message whose source is
`{ kind: 'task-core', form: 'snapshot', summary: 'Task Core memory' }`, so it is context,
not a user request. Subagents are skipped. Linked sessions and project-scoped briefs never
copy the transcript.

## Agent tools

Two tools are registered from `agent-tools.js` and call the same Host methods as the UI:

- **`task_update`** — actions `context`, `create`, `link_session`, `unlink_session`,
  `update`, `submit_review`, `complete`, `reopen`, and `cancel`. `create` can optionally
  link the current session; `link_session`/`unlink_session` manage session links; `update`
  edits title/goal/acceptance/project. `accept` and `reject` are intentionally absent.
- **`task_memory`** — actions `list`, `search`, and `add`. `add` records task memory
  immediately or a project candidate pending according to policy. Subagents can read
  context/memory but cannot modify tasks or add memory.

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
| `snapshot` | `{ refresh?: boolean }` | Projects, tasks, session options, lifecycle counts, memory counts, bootstrap state |
| `sessionInfo` | `{ sessionId }` | Session, project, linked task, role |
| `createProject` | `{ name, objective?, background?, workspaceId? }` | Project |
| `createTask` | `{ projectId?, workspaceId?, title, goal?, acceptance?, startNow? }` | Task and optional session |
| `updateTask` | `{ taskId, title?, goal?, acceptance?, projectId?, ... }` | Task |
| `taskAction` | `{ taskId, action }` | Task after a lifecycle/review action; HTTP forces the user actor |
| `startTask` | `{ taskId, workspaceId? }` | Task and session ID |
| `createTaskFromSession` | `{ sessionId, projectId?, title?, goal? }` | Task and link |
| `linkSession` | `{ sessionId, taskId }` | Task link |
| `unlinkSession` | `{ sessionId }` | Task and removed links |
| `memorySnapshot` | `{ projectId?, taskId? }` | Active items, pending candidates, counts, extractor status |
| `searchMemory` | `{ query, projectId?, taskId?, limit? }` | Active memory matches |
| `listMemoryJobs` | `{ projectId?, sessionId?, limit? }` | Durable extraction jobs and status counts |
| `setProjectMemoryPolicy` | `{ projectId, memoryPolicy }` | Project with `memoryPolicy` |
| `requestExtraction` | `{ sessionId?, projectId?, taskId? }` | Enqueued/existing job counts; no session ID scans linked sessions |
| `promoteMemoryCandidate` | `{ candidateId }` | Candidate and created active item |
| `rejectMemoryCandidate` | `{ candidateId }` | Rejected candidate |
| `archiveMemoryItem` | `{ memoryId }` | Archived item |
| `memoryStatus` | `{ projectId? }` | Extractor job status and global memory counts |

`requestExtraction` is also reachable through the aliases `extractMemory`,
`backfillMemory`, and `startBackfill` for older clients.

## Session rules

- A session has at most one task link; its role is `primary` for a normal session and
  `subagent` when attached to a parent task.
- A task can have multiple sessions; a primary session can be removed and relinked.
- New root sessions are automatically assigned to the project inferred from their
  workspace, but a task is not created automatically.
- A task with no workspace starts in the DSH default directory when no project workspace or
  task workspace exists; normal Task Board tasks choose the project default workspace or
  the first available workspace.
- Subagents inherit their parent session's task and do not receive separate briefs or
  independent memory extraction.

## Phase boundary

Phase 2 owns the project/task/session ledger, task and project memory, extraction queue,
brief injection, review UI, and agent tools. It does **not** yet include:

- FTS/vector memory search;
- a richer project curator beyond exact-title dedupe and explicit `supersedesId`;
- memory editing, pinning, or restoring archived/superseded items from the UI;
- cancelled and archived Task Board views;
- automatic initial history scanning (it is started from **Scan history**);
- a per-project model override (extraction uses the profile default model with low
  reasoning effort);
- cleanup/retention for old memory jobs and audit rows.

The schema uses append-only memory items and evidence pointers so later phases can add
curation and retrieval without rewriting existing data.
