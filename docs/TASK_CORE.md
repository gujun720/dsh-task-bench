# Task Core

Task Core is the Host-side ledger and memory layer behind **Projects & tasks** and the session
links shown by **Execution Center**. It is not a second session store: DSH remains the authority
for session events, while Task Core stores projects, tasks, links, durable memory, and
bounded evidence pointers. Session transcripts and attachments are not copied into this
database.

## Local database

```text
$DSH_HOME/task-core/task-core.sqlite
```

The database uses Node's built-in `node:sqlite`, WAL mode, and `PRAGMA user_version` for
schema generation (currently version 4). It contains:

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
| `task_relations` | Logical links between tasks in one project (`depends_on` / `parent_of` / `relates_to`) |
| `automations` | Durable mapping from a DSH schedule to a Task Core task |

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
or the Projects & tasks **Memory → Scan history** button.

## Sessions and tasks

`snapshot` returns tasks, projects, root session options (`sessions`), lifecycle counts,
memory counts, a `memory` summary, `relations`, and `automations`. A session option carries
its project, workspace, current linked task, and role. A task view carries
`primarySessionCount` and `subagentSessionCount` in addition to `sessionCount`; each session
entry includes `parentSessionId`.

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
- The Projects & tasks session dialog lists linked sessions and unassigned root sessions, can
  create a new linked session, and can link or unlink existing sessions. Primary sessions and
  subagent sessions are separated; the subagent section is collapsed by default and its rows
  show the role and parent session title. The session chip in a session header can also
  unlink its current task.

### Lifecycle and review

`taskAction` is the lifecycle path used by the Projects & tasks and agent tools:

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

### Task relations

`task_relations` stores directed logical links between two tasks in the same project:

| `type` | Meaning | Constraints |
| --- | --- | --- |
| `depends_on` | `from` depends on `to` | Directed; cycles rejected (`relation_cycle`) |
| `parent_of` | `from` is the parent of `to` | Directed; one parent per task; cycles rejected |
| `relates_to` | Undirected association | IDs are normalized by sorting; duplicates collapse to one row |

- `addTaskRelation({ fromTaskId, toTaskId, type })` rejects unknown types, self-relations,
  tasks from different projects, duplicate rows, a second parent, and cycles for directed
  types. It records a task event and triggers a memory/brief refresh for both tasks.
- `removeTaskRelation({ relationId })` deletes the row, records an event, and refreshes the
  affected task briefs.
- Projects & tasks shows relations in the project view and lets the user add or remove
  them. The relation editor is a list, not a graph renderer.
- `buildTaskBrief` adds relation lines (`Depends on`, `Blocks`, `Child task`, `Parent task`,
  `Related`) and includes the relation signature in the brief revision.
- Moving a task to another project deletes its relations to tasks that stay in the old
  project and re-homes the remaining relations in the new project.

### Automation mapping

`automation-service.js` maps DSH schedules onto Task Core so scheduled sessions belong to a
project and task. DSH remains the authority for schedule definitions, delivery, and history;
the `automations` row stores only a compact display copy.

- `schedule.catalog()` supplies the current schedules. Targets can be an existing `session`
  (one session receives every occurrence), `new_once` (the first delivery creates a session
  that later deliveries reuse), or `new` (each delivery creates a fresh session).
- For a target session, the service reuses the task already linked to that session. If no
  task is linked, it creates one with `source = 'automation'`. The project comes from the
  target's `create.workspaceId` when present, otherwise from the target session's project,
  otherwise `Inbox`.
- Sessions created by schedules are indexed and linked as primary sessions of that task.
  For `new` schedules, `schedule.history()` is read (bounded) to find delivered sessions.
- `automations` records `scheduleId`, `taskId`, `title`, `kind`, `rule`, `scheduled_at`,
  `status`, `target_kind`, `target_session_id`, `last_session_id`, `last_delivery_at`, and
  `last_sync_at`. `snapshot.automations` joins the task and project titles and counts the
  task's primary sessions.
- Sync runs on startup, on `schedule/changed` and `session/created` events, on a
  `refresh: true` snapshot, and through `syncAutomations`. Schedules absent from the catalog
  are marked `missing`; the plugin never creates or edits DSH schedules.
- The project view lists a project's automations with their status, rule, next/last run,
  linked task, and primary session count, and can open the latest session.
- Memory extraction treats user messages with source `schedule` as human input, so scheduled
  prompts contribute to task/project memory.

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
| `auto` (default) | Task memory is automatic and all project candidates auto-promote. |
| `hybrid` | Task memory is automatic. Project candidates from extraction and agent tools stay pending; candidates with authority `user`/`system` still auto-promote. |
| `manual` | Project candidates from extraction and agent tools stay pending; candidates with authority `user`/`system` still auto-promote. |

The Projects & tasks **Memory** dialog shows pending candidates and active items, offers
Approve/Dismiss on candidates, pin/unpin, importance adjustment, content editing, and
Archive/Restore on items, and sets the policy for the selected project. It requests
`memorySnapshot` with `includeTaskScope` for the selected project and `includeArchived` when
Show archived is enabled. `updateMemoryItem` edits kind, title, body, rationale,
alternatives, topic, pinned, and importance (0-5), records a `updated` memory event, and
refreshes related briefs; changing kind without an explicit importance re-derives the
kind's default importance. `restoreMemoryItem` moves an archived item back to active and
records a `restored` event.

Importance defaults from kind (`decision`/`constraint` 3, `convention`/`fact`/
`failed_approach` 2, others 1) and can be manually raised or lowered. Pinned items sort
first, then importance, then update time. There is no FTS or vector index yet; search and
dedupe use normalized text and SQL matching. Merging/splitting duplicate items is manual
through editing and archive/restore; there is no automatic merge.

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
   Task Core snapshots) are excluded. "Human" includes source kinds `user`,
   `answer_to_pending_question`, and `schedule`, so scheduled prompts are extracted.
4. The digest goes to the profile's default model with low reasoning effort, purpose
   `task-memory`, and a JSON-only system prompt. The prompt limits the run to four items
   and asks for short titles/bodies, supported claims, and existing memory IDs for
   `supersedesId`. It also ranks categories (decision/constraint first, then
   convention/fact/failed_approach, then open_question/artifact/summary) and prefers project
   scope for shared background, settings, conventions, decisions, and facts. Malformed or
   truncated JSON is salvaged item-by-item when possible.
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
background, task title/goal/acceptance, task relation lines, up to 10 active project memory
items and up to 6 active task memory items, plus guidance to use `task_memory` and
`task_update`.
`buildProjectBrief` provides a project-only variant for unlinked sessions with project
objective, background, or memory. Long fields are clipped and the output is bounded.
Both builders return `selection`: selected items with id/scope/rank/kind/title/pinned/
importance, the limits (10 project, 6 task), and active totals. The Memory dialog uses this
metadata to preview a project or task Brief and to mark each memory as entering or not
entering the Brief. The preview uses the same ordering and limits as injection.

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
| `snapshot` | `{ refresh?: boolean }` | Projects, tasks, relations, automations, session options, lifecycle counts, memory counts, bootstrap state |
| `sessionInfo` | `{ sessionId }` | Session, project, linked task, role |
| `createProject` | `{ name, objective?, background?, workspaceId?, memoryPolicy? }` | Project |
| `updateProject` | `{ projectId, name?, objective?, background?, workspaceId?, memoryPolicy?, status? }` | Project after update |
| `deleteProject` | `{ projectId }` | Migration counts and Inbox target |
| `createTask` | `{ projectId?, workspaceId?, title, goal?, acceptance?, startNow? }` | Task and optional session |
| `updateTask` | `{ taskId, title?, goal?, acceptance?, projectId?, ... }` | Task |
| `taskAction` | `{ taskId, action }` | Task after a lifecycle/review action; HTTP forces the user actor |
| `startTask` | `{ taskId, workspaceId? }` | Task and session ID |
| `createTaskFromSession` | `{ sessionId, projectId?, title?, goal? }` | Task and link |
| `linkSession` | `{ sessionId, taskId }` | Task link |
| `unlinkSession` | `{ sessionId }` | Task and removed links |
| `addTaskRelation` | `{ fromTaskId, toTaskId, type }` | Created relation |
| `removeTaskRelation` | `{ relationId }` | Removed relation |
| `syncAutomations` | `{}` | Automation sync result |
| `memorySnapshot` | `{ projectId?, taskId?, includeTaskScope?, includeArchived? }` | Active (or active+archived) items, pending candidates, counts, extractor status |
| `searchMemory` | `{ query, projectId?, taskId?, limit? }` | Active memory matches |
| `listMemoryJobs` | `{ projectId?, sessionId?, limit? }` | Durable extraction jobs and status counts |
| `setProjectMemoryPolicy` | `{ projectId, memoryPolicy }` | Project with `memoryPolicy` |
| `requestExtraction` | `{ sessionId?, projectId?, taskId? }` | Enqueued/existing job counts; no session ID scans linked sessions |
| `promoteMemoryCandidate` | `{ candidateId }` | Candidate and created active item |
| `promotePendingMemoryCandidates` | `{ projectId? }` | Promoted candidates, created item IDs, and affected projects/tasks |
| `rejectMemoryCandidate` | `{ candidateId }` | Rejected candidate |
| `archiveMemoryItem` | `{ memoryId }` | Archived item |
| `updateMemoryItem` | `{ memoryId, pinned?, importance?, kind?, title?, body?, rationale?, alternatives?, topic? }` | Updated item |
| `restoreMemoryItem` | `{ memoryId }` | Restored active item |
| `buildTaskBrief` | `{ taskId }` | Brief text, revision, counts, and selection (ranks, limits, totals) |
| `buildProjectBrief` | `{ projectId }` | Brief text, revision, counts, and selection (ranks, limits, totals) |
| `memoryStatus` | `{ projectId? }` | Extractor job status and global memory counts |

`requestExtraction` is also reachable through the aliases `extractMemory`,
`backfillMemory`, and `startBackfill` for older clients.

`promotePendingMemoryCandidates` promotes pending candidates in one transaction and sends one
memory notification per affected project or task. The current live profile was migrated to
`auto` and its accumulated pending project candidates were promoted with this method.

The Projects & tasks search box, Task/Project details dialogs, and All projects overview are
client-side views over the same `snapshot`; they add no HTTP methods. `snapshot` already
carries tasks, projects, relations, automations, session options, counts, and memory state.

`updateProject` edits a project's name, objective, background, default workspace, memory
policy, and status (`active`, `paused`, `completed`, or `archived`). A default-workspace
change removes the old `project_workspaces` mapping for that project, adds the new mapping,
and fails with `workspace_already_mapped` if the target workspace belongs to another project.
Existing tasks and sessions are not moved. A project update notifies `MemoryService` so
linked session briefs refresh. The Inbox project cannot be archived, and unknown statuses
fail with `invalid_request`.

`deleteProject` refuses `inbox`. It moves the project's tasks and sessions to Inbox, updates
task-scoped memory, candidate, event, job, and session-brief rows to follow their tasks, and
deletes project-scoped memory items/candidates/events, task relations, workspace mappings,
and the project row. Project-scoped memory jobs are removed. It returns
`{ projectId, movedToProjectId, movedTaskCount, movedSessionCount }` and notifies memory for
each moved task. Archived projects are hidden from Projects & tasks and the Status board by
default; the client shows them again when **Show archived** is enabled. Archiving is
presentation-only and does not stop sessions or DSH schedules.

## Session rules

- A session has at most one task link; its role is `primary` for a normal session and
  `subagent` when attached to a parent task.
- A task can have multiple sessions; a primary session can be removed and relinked.
- Task cards count only primary sessions; the Task sessions dialog groups subagents under a
  collapsed section. A subagent's session header shows its parent session.
- New root sessions are automatically assigned to the project inferred from their
  workspace, but a task is not created automatically.
- A task with no workspace starts in the DSH default directory when no project workspace or
  task workspace exists; normal Projects & tasks tasks choose the project default workspace or
  the first available workspace.
- Subagents inherit their parent session's task and do not receive separate briefs or
  independent memory extraction.
- Scheduled sessions delivered to a `session` / `new_once` / `new` target are linked to the
  automation task and inherit that task's project.

## Phase boundary

Phase 3.5 owns the project/task/session ledger, task and project memory, extraction queue,
brief injection, review UI, agent tools, the project view, task relations, due dates,
subagent grouping, automation mapping, project editing/status/archive/delete, task-detail
review actions, the auto-adopt default with bulk pending promotion, and memory curation
with Brief preview. It does **not** yet include:

- FTS/vector memory search;
- a richer project curator beyond exact-title dedupe and explicit `supersedesId`;
- restoring superseded memory items from the UI, or automatic merge/split of duplicate memory;
- task-level cancelled and archived views;
- a visual task-relation graph or cross-project relations;
- editing DSH schedules from Projects & tasks (schedules are created and edited in DSH);
- automatic initial history scanning (it is started from **Scan history**);
- a per-project model override (extraction uses the profile default model with low
  reasoning effort);
- cleanup/retention for old memory jobs and audit rows.

The schema uses append-only memory items and evidence pointers so later phases can add
curation and retrieval without rewriting existing data.
