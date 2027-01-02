/**
 * Task Core — Host-side projects, tasks, session links, and the metadata-only
 * import of existing DeepSeek Harness sessions.
 *
 * The store lives in `$DSH_HOME/task-core/task-core.sqlite`. It deliberately
 * does not copy session transcripts: DSH remains the authority for session
 * events, and this database keeps only the links and task-level metadata.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';

const DB_VERSION = 4;

const MEMORY_KINDS = new Set([
  'decision', 'constraint', 'convention', 'fact',
  'failed_approach', 'open_question', 'artifact', 'summary',
]);

const MEMORY_SCOPES = new Set(['task', 'project']);

const DEFAULT_PROJECT_SETTINGS = Object.freeze({
  autoTaskFromSession: false,
  completionPolicy: 'agent',
  memoryPolicy: 'auto',
});

const TASK_LIFECYCLES = new Set(['planned', 'active', 'review', 'done', 'cancelled']);

const TASK_RELATION_TYPES = new Set(['depends_on', 'relates_to', 'parent_of']);

const PROJECT_STATUSES = new Set(['active', 'paused', 'completed', 'archived']);

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  objective TEXT NOT NULL DEFAULT '',
  background TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  default_workspace_id TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}',
  source TEXT NOT NULL DEFAULT 'manual',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS project_workspaces (
  workspace_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  title TEXT,
  title_source TEXT,
  cwd TEXT,
  workspace_id TEXT,
  project_id TEXT NOT NULL,
  origin TEXT,
  parent_session_id TEXT,
  created_at INTEGER,
  last_event_at INTEGER,
  revision TEXT,
  indexed_at INTEGER,
  state TEXT NOT NULL DEFAULT 'indexed',
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  workspace_id TEXT,
  title TEXT NOT NULL,
  goal TEXT NOT NULL DEFAULT '',
  acceptance TEXT NOT NULL DEFAULT '',
  phase TEXT,
  priority TEXT,
  due_at INTEGER,
  lifecycle TEXT NOT NULL DEFAULT 'planned',
  review_state TEXT NOT NULL DEFAULT 'unreviewed',
  completed_by TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  source_session_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER,
  archived_at INTEGER,
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE TABLE IF NOT EXISTS task_sessions (
  session_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'primary',
  linked_at INTEGER NOT NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id),
  FOREIGN KEY (session_id) REFERENCES sessions(id)
);

CREATE TABLE IF NOT EXISTS task_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id TEXT NOT NULL,
  project_id TEXT,
  type TEXT NOT NULL,
  actor TEXT,
  payload_json TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_items (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  project_id TEXT NOT NULL,
  task_id TEXT,
  kind TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  rationale TEXT NOT NULL DEFAULT '',
  alternatives TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  authority TEXT NOT NULL DEFAULT 'agent',
  confidence REAL,
  evidence_json TEXT NOT NULL DEFAULT '[]',
  supersedes_id TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  importance INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL DEFAULT 'agent',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_used_at INTEGER,
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (task_id) REFERENCES tasks(id)
);

CREATE TABLE IF NOT EXISTS memory_candidates (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL,
  project_id TEXT NOT NULL,
  task_id TEXT,
  kind TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  rationale TEXT NOT NULL DEFAULT '',
  alternatives TEXT NOT NULL DEFAULT '',
  authority TEXT NOT NULL DEFAULT 'agent',
  confidence REAL,
  evidence_json TEXT NOT NULL DEFAULT '[]',
  supersedes_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_by TEXT NOT NULL DEFAULT 'agent',
  source_session_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  decided_by TEXT,
  decided_at INTEGER,
  promoted_item_id TEXT,
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (task_id) REFERENCES tasks(id)
);

CREATE TABLE IF NOT EXISTS memory_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  memory_id TEXT,
  candidate_id TEXT,
  project_id TEXT,
  task_id TEXT,
  type TEXT NOT NULL,
  actor TEXT,
  payload_json TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_sessions (
  session_id TEXT PRIMARY KEY,
  last_seq INTEGER NOT NULL DEFAULT -1,
  last_extracted_at INTEGER,
  last_error TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS session_briefs (
  session_id TEXT PRIMARY KEY,
  task_id TEXT,
  project_id TEXT,
  revision TEXT NOT NULL,
  injected_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'extract',
  session_id TEXT,
  project_id TEXT,
  task_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER
);

CREATE TABLE IF NOT EXISTS task_relations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  from_task_id TEXT NOT NULL,
  to_task_id TEXT NOT NULL,
  type TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (from_task_id, to_task_id, type),
  FOREIGN KEY (from_task_id) REFERENCES tasks(id),
  FOREIGN KEY (to_task_id) REFERENCES tasks(id),
  FOREIGN KEY (project_id) REFERENCES projects(id)
);

CREATE TABLE IF NOT EXISTS automations (
  schedule_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT,
  rule TEXT,
  scheduled_at TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  target_kind TEXT,
  target_session_id TEXT,
  last_session_id TEXT,
  last_delivery_at TEXT,
  last_sync_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (task_id) REFERENCES tasks(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_source_session
  ON tasks(source_session_id) WHERE source_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_task_sessions_task ON task_sessions(task_id);
CREATE INDEX IF NOT EXISTS idx_memory_items_project ON memory_items(project_id, scope, status);
CREATE INDEX IF NOT EXISTS idx_memory_items_task ON memory_items(task_id, status);
CREATE INDEX IF NOT EXISTS idx_memory_candidates_status ON memory_candidates(project_id, status);
CREATE INDEX IF NOT EXISTS idx_memory_events_project ON memory_events(project_id, created_at);
CREATE INDEX IF NOT EXISTS idx_memory_jobs_status ON memory_jobs(status, created_at);
CREATE INDEX IF NOT EXISTS idx_memory_jobs_session ON memory_jobs(session_id, status);
CREATE INDEX IF NOT EXISTS idx_task_relations_project ON task_relations(project_id);
CREATE INDEX IF NOT EXISTS idx_task_relations_from ON task_relations(from_task_id);
CREATE INDEX IF NOT EXISTS idx_task_relations_to ON task_relations(to_task_id);
CREATE INDEX IF NOT EXISTS idx_automations_task ON automations(task_id);
`;

export class TaskCoreError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'TaskCoreError';
    this.code = code;
  }
}

export function resolveTaskCorePath(env = process.env, home = homedir()) {
  const root = typeof env?.DSH_HOME === 'string' && env.DSH_HOME.trim() !== ''
    ? env.DSH_HOME.trim()
    : join(home, '.dsh');
  return join(root, 'task-core', 'task-core.sqlite');
}

function nowMs() {
  return Date.now();
}

function uid(prefix) {
  return `${prefix}_${randomUUID()}`;
}

function clampText(value, max) {
  const text = typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
  const trimmed = text.trim();
  return trimmed.length > max ? `${trimmed.slice(0, Math.max(0, max - 1))}…` : trimmed;
}

function contentText(content) {
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const block of content) {
    if (block && block.type === 'text' && typeof block.text === 'string') parts.push(block.text);
  }
  return parts.join('\n').trim();
}

function analyzeEvents(events) {
  let humanCount = 0;
  let firstHumanText = '';
  let lastHumanSeq = -1;
  let lastAssistantSeq = -1;
  let lastTurnKind = null;
  let lastTodo = null;
  let goalObjective = '';
  let lastEventAt = 0;

  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    if (typeof event.time === 'number' && event.time > lastEventAt) lastEventAt = event.time;

    if (event.type === 'user/message' && event.data?.source?.kind === 'user') {
      humanCount += 1;
      lastHumanSeq = event.seq;
      if (!firstHumanText) firstHumanText = contentText(event.data.content);
    } else if (event.type === 'assistant/message') {
      lastAssistantSeq = event.seq;
    } else if (event.type === 'turn/end') {
      lastTurnKind = event.data?.reason?.kind ?? null;
    } else if (event.type === 'todo/write') {
      lastTodo = Array.isArray(event.data?.todos) ? event.data.todos : null;
    } else if (event.type === 'goal/change' && event.data?.goal?.objective) {
      goalObjective = String(event.data.goal.objective);
    }
  }

  const hasHuman = humanCount > 0;
  const hasAssistantAfter = lastAssistantSeq > lastHumanSeq;
  const hasOpenTodo = Array.isArray(lastTodo) && lastTodo.some(item => item?.status !== 'completed');
  const done = hasHuman
    && lastTurnKind === 'completed'
    && hasAssistantAfter
    && !hasOpenTodo;

  return {
    humanCount,
    hasHuman,
    firstHumanText,
    goalObjective,
    lastEventAt,
    lastTurnKind,
    lastAssistantSeq,
    lastHumanSeq,
    hasOpenTodo,
    done,
  };
}

function projectSettings(value) {
  return JSON.stringify({ ...DEFAULT_PROJECT_SETTINGS, ...(value && typeof value === 'object' ? value : {}) });
}

function parseProjectSettings(value) {
  if (typeof value !== 'string' || value.trim() === '') return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || value.trim() === '') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeMemoryTitle(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function memoryImportance(kind) {
  switch (kind) {
    case 'decision': return 3;
    case 'constraint': return 3;
    case 'convention': return 2;
    case 'fact': return 2;
    case 'failed_approach': return 2;
    case 'open_question': return 1;
    case 'artifact': return 1;
    default: return 1;
  }
}

export class TaskCore {
  constructor(options = {}) {
    this.sessionPersistence = options.sessionPersistence ?? null;
    this.sessionQuery = options.sessionQuery ?? null;
    this.workspaceRegistry = options.workspaceRegistry ?? null;
    this.sessionController = options.sessionController ?? null;
    this.workingDirectory = options.workingDirectory ?? null;
    this.sessions = options.sessions ?? null;
    this.onSessionChanged = typeof options.onSessionChanged === 'function' ? options.onSessionChanged : null;
    this.onMemoryChanged = typeof options.onMemoryChanged === 'function' ? options.onMemoryChanged : null;
    this.statePath = options.statePath ?? resolveTaskCorePath();
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.db = null;
    this.readyPromise = null;
    this.scanPromise = null;
    this.scanError = null;
    this.open();
  }

  open() {
    mkdirSync(dirname(this.statePath), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(this.statePath);
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA busy_timeout = 5000');
    this.db.exec('PRAGMA foreign_keys = ON');

    const current = Number(this.db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
    if (current > DB_VERSION) {
      throw new TaskCoreError('schema_too_new', `Task Core database ${this.statePath} is newer than this plugin`);
    }
    this.db.exec(SCHEMA_SQL);
    this.db.exec(`PRAGMA user_version = ${DB_VERSION}`);
  }

  async close() {
    if (this.db === null) return;
    const db = this.db;
    this.db = null;
    try {
      db.close();
    } catch (error) {
      this.log(`task-core: closing the database failed: ${error?.message ?? String(error)}`);
    }
  }

  tx(fn) {
    if (this.db === null) throw new TaskCoreError('store_closed', 'Task Core store is closed');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const value = fn();
      this.db.exec('COMMIT');
      return value;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // The original failure is the useful one.
      }
      throw error;
    }
  }

  notifySessionChanged(sessionId) {
    if (!this.onSessionChanged || typeof sessionId !== 'string' || sessionId === '') return;
    try {
      const result = this.onSessionChanged(sessionId);
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {
      // Session notifications must never break the ledger.
    }
  }

  notifyMemoryChanged(payload) {
    if (!this.onMemoryChanged) return;
    try {
      const result = this.onMemoryChanged(payload);
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {
      // Memory notifications must never break the ledger.
    }
  }

  getMeta(key) {
    return this.db?.prepare('SELECT value FROM meta WHERE key = ?').get(key)?.value ?? null;
  }

  setMeta(key, value) {
    this.db?.prepare(`
      INSERT INTO meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, String(value));
  }

  async start() {
    if (this.readyPromise === null) {
      this.readyPromise = this.scanAll().catch(error => {
        this.scanError = error;
        this.log(`task-core: initial scan failed: ${error?.message ?? String(error)}`);
      });
    }
    return this.readyPromise;
  }

  scanAll() {
    if (this.scanPromise !== null) return this.scanPromise;
    this.scanPromise = this.performScan().finally(() => {
      this.scanPromise = null;
    });
    return this.scanPromise;
  }

  async performScan() {
    if (!this.sessionPersistence || typeof this.sessionPersistence.list !== 'function') {
      throw new TaskCoreError('unavailable', 'Session persistence is not available');
    }

    const snapshots = await this.sessionPersistence.list();
    let workspaces = [];
    try {
      workspaces = typeof this.workspaceRegistry?.list === 'function'
        ? await this.workspaceRegistry.list()
        : [];
    } catch (error) {
      this.log(`task-core: cannot list workspaces: ${error?.message ?? String(error)}`);
    }

    const workspaceBySession = new Map();
    for (const workspace of workspaces) {
      for (const sessionId of workspace.sessionIds ?? []) workspaceBySession.set(sessionId, workspace);
    }

    let liveIds = new Set();
    try {
      const live = typeof this.sessions?.list === 'function' ? this.sessions.list() : [];
      liveIds = new Set(live.map(session => session?.id).filter(Boolean));
    } catch (error) {
      this.log(`task-core: cannot list live sessions: ${error?.message ?? String(error)}`);
    }

    const ids = [];
    const seen = new Set();
    for (const snapshot of snapshots) {
      const id = snapshot?.header?.id;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    const titles = await this.readTitles(ids);
    const initialImportDone = this.getMeta('initial_import_done') === '1';
    const observations = [];

    for (const snapshot of snapshots) {
      const header = snapshot?.header;
      if (!header?.id) continue;
      const isSubagent = header.origin === 'subagent';
      const titleInfo = titles.get(header.id) ?? null;
      let analysis = null;

      if (!initialImportDone && !isSubagent) {
        try {
          analysis = await this.readSessionAnalysis(header.id);
        } catch (error) {
          this.log(`task-core: cannot read session ${header.id}: ${error?.message ?? String(error)}`);
        }
      }

      observations.push({
        snapshot,
        header,
        workspace: workspaceBySession.get(header.id) ?? null,
        title: titleInfo?.title ?? null,
        titleSource: titleInfo?.source ?? null,
        isSubagent,
        analysis,
      });
    }

    return this.writeScan(observations, workspaces, liveIds, initialImportDone);
  }

  async readTitles(ids) {
    const result = new Map();
    if (ids.length === 0 || typeof this.sessionQuery?.readTitleSnapshots !== 'function') return result;
    try {
      const snapshots = await this.sessionQuery.readTitleSnapshots(ids);
      for (const item of snapshots ?? []) {
        if (item?.status !== 'fulfilled' || !item.value) continue;
        const value = item.value;
        const sessionId = item.sessionId ?? value.session?.id;
        if (!sessionId) continue;
        result.set(sessionId, {
          title: value.title?.title ?? null,
          source: value.title?.source?.kind ?? null,
        });
      }
    } catch (error) {
      this.log(`task-core: cannot read session titles: ${error?.message ?? String(error)}`);
    }
    return result;
  }

  async readSessionAnalysis(sessionId) {
    if (!this.sessionQuery || typeof this.sessionQuery.readSession !== 'function') {
      throw new TaskCoreError('unavailable', 'Session query is not available');
    }
    const snapshot = await this.sessionQuery.readSession(sessionId);
    return analyzeEvents(snapshot?.events ?? []);
  }

  writeScan(observations, workspaces, liveIds, initialImportDone) {
    const now = nowMs();
    const stats = {
      sessions: observations.length,
      projectsCreated: 0,
      tasksCreated: 0,
      subagentsLinked: 0,
      initialImportDone: initialImportDone,
    };

    this.tx(() => {
      const usedWorkspaceIds = new Set();
      let needsInbox = false;
      for (const observation of observations) {
        if (observation.workspace?.id) usedWorkspaceIds.add(observation.workspace.id);
        else needsInbox = true;
      }

      const projectByWorkspace = new Map();
      for (const workspace of workspaces) {
        if (!usedWorkspaceIds.has(workspace.id)) continue;
        const before = this.db.prepare('SELECT COUNT(*) AS count FROM projects').get().count;
        const projectId = this.ensureWorkspaceProject(workspace, now);
        const after = this.db.prepare('SELECT COUNT(*) AS count FROM projects').get().count;
        if (after > before) stats.projectsCreated += 1;
        projectByWorkspace.set(workspace.id, projectId);
      }

      let inboxId = null;
      if (needsInbox || observations.length === 0) {
        const before = this.db.prepare('SELECT COUNT(*) AS count FROM projects').get().count;
        inboxId = this.ensureInbox(now);
        const after = this.db.prepare('SELECT COUNT(*) AS count FROM projects').get().count;
        if (after > before) stats.projectsCreated += 1;
      }

      // First pass: session rows, root tasks on the first import, and direct links.
      for (const observation of observations) {
        const { header, snapshot, workspace, isSubagent, analysis } = observation;
        const existingLink = this.getTaskLinkForSession(header.id);
        let taskId = existingLink?.task_id ?? null;
        let task = taskId === null ? null : this.getTaskRow(taskId);

        if (taskId === null) {
          const sourceTask = this.db.prepare('SELECT id FROM tasks WHERE source_session_id = ?').get(header.id);
          if (sourceTask) {
            taskId = sourceTask.id;
            task = this.getTaskRow(taskId);
          }
        }

        let projectId = task?.project_id
          ?? (workspace ? projectByWorkspace.get(workspace.id) : inboxId)
          ?? null;
        if (!projectId) projectId = this.ensureInbox(now);

        const title = observation.title
          || analysis?.firstHumanText
          || null;
        const titleSource = observation.title
          ? observation.titleSource
          : title
            ? 'first-message'
            : null;

        this.upsertSession({
          header,
          snapshot,
          workspaceId: workspace?.id ?? null,
          projectId,
          title,
          titleSource,
          lastEventAt: analysis?.lastEventAt ?? null,
          revision: snapshot?.revision ?? null,
          now,
        });

        if (taskId === null && !initialImportDone && !isSubagent && analysis?.hasHuman) {
          taskId = this.createImportedTask(observation, projectId, liveIds, now);
          task = this.getTaskRow(taskId);
          stats.tasksCreated += 1;
        }

        if (taskId !== null) {
          if (existingLink?.task_id !== taskId) {
            this.linkSessionRow(header.id, taskId, isSubagent ? 'subagent' : 'primary', now);
          }
          const effectiveProjectId = task?.project_id ?? projectId;
          if (effectiveProjectId !== projectId) {
            this.db.prepare('UPDATE sessions SET project_id = ? WHERE id = ?').run(effectiveProjectId, header.id);
          }
        }
      }

      // Second pass: attach subagents to their parent's task when one exists.
      for (const observation of observations) {
        if (!observation.isSubagent) continue;
        if (this.getTaskLinkForSession(observation.header.id)) continue;
        const parentId = observation.header.parentSession;
        if (!parentId) continue;
        const parentLink = this.getTaskLinkForSession(parentId);
        if (!parentLink) continue;
        this.linkSessionRow(observation.header.id, parentLink.task_id, 'subagent', now);
        this.db.prepare('UPDATE sessions SET project_id = ? WHERE id = ?').run(parentLink.project_id, observation.header.id);
        stats.subagentsLinked += 1;
      }

      if (!initialImportDone) {
        this.setMeta('initial_import_done', '1');
        this.setMeta('initial_import_at', String(now));
        stats.initialImportDone = true;
      }
      this.setMeta('last_scan_at', String(now));
    });

    return stats;
  }

  ensureWorkspaceProject(workspace, now) {
    const existing = this.db.prepare('SELECT project_id FROM project_workspaces WHERE workspace_id = ?').get(workspace.id);
    if (existing) return existing.project_id;

    const id = uid('proj');
    this.db.prepare(`
      INSERT INTO projects
        (id, name, objective, background, status, default_workspace_id, settings_json, source, created_at, updated_at)
      VALUES (?, ?, '', '', 'active', ?, ?, 'workspace', ?, ?)
    `).run(id, clampText(workspace.title || workspace.id, 200), workspace.id, projectSettings(), now, now);
    this.db.prepare(`
      INSERT OR IGNORE INTO project_workspaces (workspace_id, project_id, created_at)
      VALUES (?, ?, ?)
    `).run(workspace.id, id, now);
    const mapping = this.db.prepare('SELECT project_id FROM project_workspaces WHERE workspace_id = ?').get(workspace.id);
    if (mapping && mapping.project_id !== id) {
      this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
      return mapping.project_id;
    }
    return id;
  }

  ensureInbox(now) {
    const existing = this.db.prepare('SELECT id FROM projects WHERE id = ?').get('inbox');
    if (existing) return existing.id;
    this.db.prepare(`
      INSERT INTO projects
        (id, name, objective, background, status, default_workspace_id, settings_json, source, created_at, updated_at)
      VALUES ('inbox', 'Inbox', '', '', 'active', NULL, ?, 'system', ?, ?)
    `).run(projectSettings(), now, now);
    return 'inbox';
  }

  upsertSession({ header, snapshot, workspaceId, projectId, title, titleSource, lastEventAt, revision, now }) {
    const createdAt = Number.isFinite(header.createdAt) ? header.createdAt : now;
    this.db.prepare(`
      INSERT INTO sessions
        (id, title, title_source, cwd, workspace_id, project_id, origin,
         parent_session_id, created_at, last_event_at, revision, indexed_at, state)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'indexed')
      ON CONFLICT(id) DO UPDATE SET
        title = COALESCE(excluded.title, sessions.title),
        title_source = COALESCE(excluded.title_source, sessions.title_source),
        cwd = COALESCE(excluded.cwd, sessions.cwd),
        workspace_id = COALESCE(excluded.workspace_id, sessions.workspace_id),
        project_id = excluded.project_id,
        origin = COALESCE(excluded.origin, sessions.origin),
        parent_session_id = COALESCE(excluded.parent_session_id, sessions.parent_session_id),
        created_at = COALESCE(sessions.created_at, excluded.created_at),
        last_event_at = COALESCE(excluded.last_event_at, sessions.last_event_at),
        revision = COALESCE(excluded.revision, sessions.revision),
        indexed_at = excluded.indexed_at,
        state = excluded.state
    `).run(
      header.id,
      title,
      titleSource,
      header.cwd ?? null,
      workspaceId,
      projectId,
      header.origin ?? null,
      header.parentSession ?? null,
      createdAt,
      lastEventAt,
      revision,
      now,
    );
  }

  createImportedTask(observation, projectId, liveIds, now) {
    const { header, analysis, workspace } = observation;
    const title = clampText(observation.title || analysis.firstHumanText || 'Untitled task', 200) || 'Untitled task';
    const goal = clampText(analysis.goalObjective || analysis.firstHumanText || title, 4000);
    const live = liveIds.has(header.id);
    const lifecycle = !live && analysis.done ? 'done' : 'active';
    const createdAt = Number.isFinite(header.createdAt) ? header.createdAt : now;
    const updatedAt = Number.isFinite(analysis.lastEventAt) && analysis.lastEventAt > 0 ? analysis.lastEventAt : createdAt;
    const id = uid('task');

    this.db.prepare(`
      INSERT INTO tasks
        (id, project_id, workspace_id, title, goal, acceptance, phase, priority, due_at,
         lifecycle, review_state, completed_by, source, source_session_id,
         created_at, updated_at, completed_at, archived_at)
      VALUES (?, ?, ?, ?, ?, '', NULL, NULL, NULL, ?, 'unreviewed', ?, 'import', ?, ?, ?, ?, NULL)
    `).run(
      id,
      projectId,
      workspace?.id ?? null,
      title,
      goal,
      lifecycle,
      lifecycle === 'done' ? 'system' : null,
      header.id,
      createdAt,
      updatedAt,
      lifecycle === 'done' ? updatedAt : null,
    );
    this.recordTaskEvent(id, projectId, 'imported', 'system', { sessionId: header.id }, now);
    this.linkSessionRow(header.id, id, 'primary', now);
    return id;
  }

  getTaskLinkForSession(sessionId) {
    return this.db.prepare(`
      SELECT ts.task_id, ts.role, t.project_id
      FROM task_sessions ts
      JOIN tasks t ON t.id = ts.task_id
      WHERE ts.session_id = ?
    `).get(sessionId) ?? null;
  }

  getTaskRow(taskId) {
    return this.db.prepare(`
      SELECT t.*, p.name AS project_name
      FROM tasks t
      LEFT JOIN projects p ON p.id = t.project_id
      WHERE t.id = ?
    `).get(taskId) ?? null;
  }

  taskViewForId(taskId) {
    const row = this.getTaskRow(taskId);
    if (!row) return null;
    const sessionRows = this.db.prepare(`
      SELECT ts.task_id, ts.session_id, ts.role, s.title AS session_title, s.origin AS session_origin, s.parent_session_id AS session_parent_id
      FROM task_sessions ts
      LEFT JOIN sessions s ON s.id = ts.session_id
      WHERE ts.task_id = ?
      ORDER BY ts.linked_at ASC, ts.session_id ASC
    `).all(taskId);
    return this.taskView(row, sessionRows);
  }

  getProjectRow(projectId) {
    return this.db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) ?? null;
  }

  linkSessionRow(sessionId, taskId, role, now) {
    this.db.prepare(`
      INSERT OR IGNORE INTO task_sessions (session_id, task_id, role, linked_at)
      VALUES (?, ?, ?, ?)
    `).run(sessionId, taskId, role, now);
  }

  unlinkSessionRow(sessionId) {
    this.db.prepare('DELETE FROM task_sessions WHERE session_id = ?').run(sessionId);
  }

  recordTaskEvent(taskId, projectId, type, actor, payload, now) {
    this.db.prepare(`
      INSERT INTO task_events (task_id, project_id, type, actor, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(taskId, projectId, type, actor, JSON.stringify(payload ?? {}), now);
  }

  async ensureSession(sessionId) {
    const existing = this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
    if (existing) return existing;

    if (this.scanPromise !== null) {
      try {
        await this.scanPromise;
      } catch {
        // Fall through to the direct read below.
      }
      const afterScan = this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
      if (afterScan) return afterScan;
    }

    if (!this.sessionQuery || typeof this.sessionQuery.readSession !== 'function') {
      throw new TaskCoreError('unavailable', 'Session query is not available');
    }

    let snapshot;
    try {
      snapshot = await this.sessionQuery.readSession(sessionId);
    } catch (error) {
      throw new TaskCoreError('session_not_found', `Session ${sessionId} was not found: ${error?.message ?? String(error)}`);
    }
    const header = snapshot?.session;
    if (!header?.id) throw new TaskCoreError('session_not_found', `Session ${sessionId} was not found`);

    let titleInfo = null;
    try {
      titleInfo = (await this.sessionQuery.readTitleSnapshots([sessionId]))?.[0];
    } catch {
      titleInfo = null;
    }
    const titleSnapshot = titleInfo?.status === 'fulfilled' ? titleInfo.value?.title : undefined;
    const analysis = analyzeEvents(snapshot?.events ?? []);
    const title = titleSnapshot?.title ?? (analysis.firstHumanText || null);
    const titleSource = titleSnapshot?.source?.kind ?? (analysis.firstHumanText ? 'first-message' : null);

    let workspace = null;
    try {
      workspace = typeof this.workspaceRegistry?.resolveBySession === 'function'
        ? this.workspaceRegistry.resolveBySession(sessionId)
        : null;
    } catch {
      workspace = null;
    }

    const now = nowMs();
    let projectId = null;
    let parentLink = null;
    if (header.origin === 'subagent' && header.parentSession) {
      parentLink = this.getTaskLinkForSession(header.parentSession);
    }

    this.tx(() => {
      if (parentLink?.project_id) projectId = parentLink.project_id;
      else if (workspace?.id) projectId = this.ensureWorkspaceProject(workspace, now);
      else projectId = this.ensureInbox(now);

      if (this.getProjectRow(projectId) === null) projectId = this.ensureInbox(now);
      this.upsertSession({
        header,
        snapshot: null,
        workspaceId: workspace?.id ?? null,
        projectId,
        title,
        titleSource,
        lastEventAt: analysis.lastEventAt || null,
        revision: null,
        now,
      });

      if (parentLink && !this.getTaskLinkForSession(sessionId)) {
        this.linkSessionRow(sessionId, parentLink.task_id, 'subagent', now);
        this.db.prepare('UPDATE sessions SET project_id = ? WHERE id = ?').run(parentLink.project_id, sessionId);
      }
    });

    return this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
  }

  taskView(row, sessionRows = []) {
    if (!row) return null;
    const sessions = sessionRows.map(session => ({
      id: session.session_id,
      title: session.session_title ?? null,
      role: session.role,
      origin: session.session_origin ?? null,
      parentSessionId: session.session_parent_id ?? null,
    }));
    const primary = [...sessions].reverse().find(session => session.role === 'primary') ?? null;
    const primarySessionCount = sessions.filter(session => session.role === 'primary').length;
    const subagentSessionCount = sessions.filter(session => session.role === 'subagent').length;
    return {
      id: row.id,
      projectId: row.project_id,
      projectName: row.project_name ?? null,
      workspaceId: row.workspace_id ?? null,
      title: row.title,
      goal: row.goal ?? '',
      acceptance: row.acceptance ?? '',
      phase: row.phase ?? null,
      priority: row.priority ?? null,
      dueAt: row.due_at ?? null,
      lifecycle: row.lifecycle,
      reviewState: row.review_state,
      completedBy: row.completed_by ?? null,
      source: row.source,
      sourceSessionId: row.source_session_id ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      completedAt: row.completed_at ?? null,
      archivedAt: row.archived_at ?? null,
      sessions,
      sessionCount: sessions.length,
      primarySessionCount,
      subagentSessionCount,
      primarySessionId: primary?.id ?? null,
      primarySessionTitle: primary?.title ?? null,
    };
  }

  projectView(row, taskCounts = {}) {
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      objective: row.objective ?? '',
      background: row.background ?? '',
      status: row.status,
      defaultWorkspaceId: row.default_workspace_id ?? null,
      memoryPolicy: { ...DEFAULT_PROJECT_SETTINGS, ...parseProjectSettings(row.settings_json) }.memoryPolicy,
      source: row.source,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      taskCounts,
    };
  }

  async snapshot({ refresh = false } = {}) {
    if (refresh) await this.scanAll();
    else if (this.getMeta('initial_import_done') !== '1') await this.scanAll();

    const taskRows = this.db.prepare(`
      SELECT t.*, p.name AS project_name
      FROM tasks t
      LEFT JOIN projects p ON p.id = t.project_id
      ORDER BY t.updated_at DESC, t.created_at DESC
    `).all();
    const sessionRows = this.db.prepare(`
      SELECT ts.task_id, ts.session_id, ts.role, s.title AS session_title, s.origin AS session_origin, s.parent_session_id AS session_parent_id
      FROM task_sessions ts
      LEFT JOIN sessions s ON s.id = ts.session_id
      ORDER BY ts.linked_at ASC, ts.session_id ASC
    `).all();
    const byTask = new Map();
    for (const row of sessionRows) {
      if (!byTask.has(row.task_id)) byTask.set(row.task_id, []);
      byTask.get(row.task_id).push(row);
    }
    const tasks = taskRows.map(row => this.taskView(row, byTask.get(row.id) ?? []));
    const projectRows = this.db.prepare(`
      SELECT * FROM projects
      ORDER BY CASE WHEN id = 'inbox' THEN 1 ELSE 0 END, name COLLATE NOCASE
    `).all();
    const sessionOptionRows = this.db.prepare(`
      SELECT s.id, s.title, s.project_id, p.name AS project_name, s.workspace_id, s.cwd, s.origin,
             s.last_event_at, s.indexed_at, ts.task_id, ts.role, t.title AS task_title
      FROM sessions s
      LEFT JOIN projects p ON p.id = s.project_id
      LEFT JOIN task_sessions ts ON ts.session_id = s.id
      LEFT JOIN tasks t ON t.id = ts.task_id
      WHERE s.origin IS NULL OR s.origin != 'subagent'
      ORDER BY COALESCE(s.last_event_at, s.indexed_at, 0) DESC, s.id DESC
    `).all();
    const sessions = sessionOptionRows.map(row => ({
      id: row.id,
      title: row.title ?? null,
      projectId: row.project_id,
      projectName: row.project_name ?? null,
      workspaceId: row.workspace_id ?? null,
      cwd: row.cwd ?? null,
      origin: row.origin ?? null,
      lastEventAt: row.last_event_at ?? null,
      taskId: row.task_id ?? null,
      taskTitle: row.task_title ?? null,
      role: row.role ?? null,
    }));
    const memoryCounts = this.db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM memory_candidates WHERE status = 'pending') AS pending_candidates,
        (SELECT COUNT(*) FROM memory_items WHERE status = 'active') AS active_items
    `).get();

    const countsByProject = new Map();
    const lifecycleCounts = { planned: 0, active: 0, review: 0, done: 0, cancelled: 0 };
    for (const task of tasks) {
      if (task.lifecycle in lifecycleCounts) lifecycleCounts[task.lifecycle] += 1;
      if (!countsByProject.has(task.projectId)) {
        countsByProject.set(task.projectId, { total: 0, planned: 0, active: 0, review: 0, done: 0, cancelled: 0 });
      }
      const counts = countsByProject.get(task.projectId);
      counts.total += 1;
      if (task.lifecycle in counts) counts[task.lifecycle] += 1;
    }

    const projects = projectRows.map(row => this.projectView(row, countsByProject.get(row.id) ?? {
      total: 0, planned: 0, active: 0, review: 0, done: 0, cancelled: 0,
    }));
    const relationRows = this.db.prepare(`
      SELECT * FROM task_relations ORDER BY created_at ASC, id ASC
    `).all();
    const relations = relationRows.map(row => ({
      id: row.id,
      projectId: row.project_id,
      fromTaskId: row.from_task_id,
      toTaskId: row.to_task_id,
      type: row.type,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
    const automationRows = this.db.prepare(`
      SELECT a.*, t.project_id, t.title AS task_title, t.lifecycle AS task_lifecycle,
             p.name AS project_name,
             (SELECT COUNT(*) FROM task_sessions ts WHERE ts.task_id = a.task_id AND ts.role = 'primary') AS session_count
      FROM automations a
      LEFT JOIN tasks t ON t.id = a.task_id
      LEFT JOIN projects p ON p.id = t.project_id
      ORDER BY CASE a.status
        WHEN 'active' THEN 0
        WHEN 'paused' THEN 1
        WHEN 'ended' THEN 2
        ELSE 3
      END, a.scheduled_at ASC, a.title COLLATE NOCASE
    `).all();
    const automations = automationRows.map(row => ({
      scheduleId: row.schedule_id,
      taskId: row.task_id,
      projectId: row.project_id ?? null,
      projectName: row.project_name ?? null,
      taskTitle: row.task_title ?? null,
      taskLifecycle: row.task_lifecycle ?? null,
      title: row.title,
      kind: row.kind ?? null,
      rule: row.rule ?? null,
      scheduledAt: row.scheduled_at ?? null,
      status: row.status,
      targetKind: row.target_kind ?? null,
      targetSessionId: row.target_session_id ?? null,
      lastSessionId: row.last_session_id ?? null,
      lastDeliveryAt: row.last_delivery_at ?? null,
      lastSyncAt: row.last_sync_at,
      sessionCount: row.session_count ?? 0,
    }));

    return {
      schemaVersion: DB_VERSION,
      tasks,
      projects,
      sessions,
      relations,
      automations,
      memory: {
        pendingCandidates: memoryCounts?.pending_candidates ?? 0,
        activeItems: memoryCounts?.active_items ?? 0,
      },
      counts: {
        total: tasks.length,
        byLifecycle: lifecycleCounts,
      },
      bootstrap: {
        initialImportDone: this.getMeta('initial_import_done') === '1',
        initialImportAt: Number(this.getMeta('initial_import_at') ?? 0) || null,
        lastScanAt: Number(this.getMeta('last_scan_at') ?? 0) || null,
        scanning: this.scanPromise !== null,
        error: this.scanError ? String(this.scanError.message ?? this.scanError) : null,
      },
    };
  }

  async sessionInfo(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') {
      throw new TaskCoreError('invalid_request', 'sessionId is required');
    }
    const session = await this.ensureSession(sessionId);
    const link = this.getTaskLinkForSession(sessionId);
    const task = link ? this.getTaskRow(link.task_id) : null;
    const projectId = task?.project_id ?? session.project_id;
    const project = projectId ? this.getProjectRow(projectId) : null;
    const taskSessions = task
      ? this.db.prepare(`
          SELECT ts.task_id, ts.session_id, ts.role, s.title AS session_title, s.origin AS session_origin, s.parent_session_id AS session_parent_id
          FROM task_sessions ts
          LEFT JOIN sessions s ON s.id = ts.session_id
          WHERE ts.task_id = ?
          ORDER BY ts.linked_at ASC, ts.session_id ASC
        `).all(task.id)
      : [];

    return {
      session: {
        id: session.id,
        title: session.title,
        origin: session.origin,
        isSubagent: session.origin === 'subagent',
        parentSessionId: session.parent_session_id,
        workspaceId: session.workspace_id,
        projectId,
      },
      project: this.projectView(project),
      task: task ? this.taskView(task, taskSessions) : null,
      role: link?.role ?? null,
    };
  }

  async createProject(payload = {}) {
    const name = clampText(payload.name, 200);
    if (!name) throw new TaskCoreError('invalid_request', 'Project name is required');
    const workspaceId = typeof payload.workspaceId === 'string' && payload.workspaceId.trim() !== ''
      ? payload.workspaceId.trim()
      : null;
    const settings = {
      ...(payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)
        ? payload.settings
        : {}),
    };
    if (payload.memoryPolicy !== undefined) {
      const policy = clampText(payload.memoryPolicy, 20);
      if (!['hybrid', 'manual', 'auto'].includes(policy)) {
        throw new TaskCoreError('invalid_request', 'Unknown memory policy');
      }
      settings.memoryPolicy = policy;
    }

    if (workspaceId !== null) {
      let workspace = null;
      try {
        const list = typeof this.workspaceRegistry?.list === 'function' ? await this.workspaceRegistry.list() : [];
        workspace = list.find(item => item.id === workspaceId) ?? null;
      } catch {
        workspace = null;
      }
      if (workspace === null) throw new TaskCoreError('workspace_not_found', 'Workspace was not found');
    }

    const now = nowMs();
    const id = uid('proj');
    this.tx(() => {
      if (workspaceId !== null) {
        const mapped = this.db.prepare('SELECT project_id FROM project_workspaces WHERE workspace_id = ?').get(workspaceId);
        if (mapped) throw new TaskCoreError('workspace_already_mapped', 'This workspace already belongs to another project');
      }
      this.db.prepare(`
        INSERT INTO projects
          (id, name, objective, background, status, default_workspace_id, settings_json, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'active', ?, ?, 'manual', ?, ?)
      `).run(
        id,
        name,
        clampText(payload.objective, 4000),
        clampText(payload.background, 16000),
        workspaceId,
        projectSettings(settings),
        now,
        now,
      );
      if (workspaceId !== null) {
        this.db.prepare(`
          INSERT INTO project_workspaces (workspace_id, project_id, created_at)
          VALUES (?, ?, ?)
        `).run(workspaceId, id, now);
      }
    });
    return this.projectView(this.getProjectRow(id));
  }

  async updateProject(payload = {}) {
    const projectId = typeof payload.projectId === 'string' ? payload.projectId.trim() : '';
    if (!projectId) throw new TaskCoreError('invalid_request', 'projectId is required');
    const project = this.getProjectRow(projectId);
    if (!project) throw new TaskCoreError('project_not_found', 'Project was not found');

    const name = payload.name !== undefined ? clampText(payload.name, 200) : project.name;
    if (!name) throw new TaskCoreError('invalid_request', 'Project name is required');
    const objective = payload.objective !== undefined ? clampText(payload.objective, 4000) : project.objective;
    const background = payload.background !== undefined ? clampText(payload.background, 16000) : project.background;
    const status = payload.status !== undefined ? clampText(payload.status, 20) : project.status;
    if (!PROJECT_STATUSES.has(status)) {
      throw new TaskCoreError('invalid_request', 'Unknown project status');
    }
    if (projectId === 'inbox' && status === 'archived') {
      throw new TaskCoreError('invalid_request', 'The Inbox project cannot be archived');
    }

    let workspaceId = project.default_workspace_id ?? null;
    const workspaceChanged = payload.workspaceId !== undefined;
    if (workspaceChanged) {
      workspaceId = typeof payload.workspaceId === 'string' && payload.workspaceId.trim() !== ''
        ? payload.workspaceId.trim()
        : null;
      if (workspaceId !== null) {
        let workspace = null;
        try {
          const list = typeof this.workspaceRegistry?.list === 'function' ? await this.workspaceRegistry.list() : [];
          workspace = list.find(item => item.id === workspaceId) ?? null;
        } catch {
          workspace = null;
        }
        if (workspace === null) throw new TaskCoreError('workspace_not_found', 'Workspace was not found');
      }
    }

    const settings = { ...parseProjectSettings(project.settings_json) };
    if (payload.memoryPolicy !== undefined) {
      const policy = clampText(payload.memoryPolicy, 20);
      if (!['hybrid', 'manual', 'auto'].includes(policy)) {
        throw new TaskCoreError('invalid_request', 'Unknown memory policy');
      }
      settings.memoryPolicy = policy;
    }

    const now = nowMs();
    this.tx(() => {
      if (workspaceChanged) {
        if (project.default_workspace_id && project.default_workspace_id !== workspaceId) {
          this.db.prepare(`
            DELETE FROM project_workspaces WHERE workspace_id = ? AND project_id = ?
          `).run(project.default_workspace_id, projectId);
        }
        if (workspaceId !== null) {
          const mapped = this.db.prepare('SELECT project_id FROM project_workspaces WHERE workspace_id = ?').get(workspaceId);
          if (mapped && mapped.project_id !== projectId) {
            throw new TaskCoreError('workspace_already_mapped', 'This workspace already belongs to another project');
          }
          if (!mapped) {
            this.db.prepare(`
              INSERT INTO project_workspaces (workspace_id, project_id, created_at)
              VALUES (?, ?, ?)
            `).run(workspaceId, projectId, now);
          }
        }
      }
      this.db.prepare(`
        UPDATE projects
        SET name = ?, objective = ?, background = ?, status = ?, default_workspace_id = ?, settings_json = ?, updated_at = ?
        WHERE id = ?
      `).run(
        name,
        objective,
        background,
        status,
        workspaceId,
        JSON.stringify(settings),
        now,
        projectId,
      );
    });

    this.notifyMemoryChanged({ projectId });
    return this.projectView(this.getProjectRow(projectId));
  }

  async deleteProject(payload = {}) {
    const projectId = typeof payload.projectId === 'string' ? payload.projectId.trim() : '';
    if (!projectId) throw new TaskCoreError('invalid_request', 'projectId is required');
    const project = this.getProjectRow(projectId);
    if (!project) throw new TaskCoreError('project_not_found', 'Project was not found');
    if (projectId === 'inbox') {
      throw new TaskCoreError('invalid_request', 'The Inbox project cannot be deleted');
    }

    const now = nowMs();
    const inboxId = this.ensureInbox(now);
    const taskRows = this.db.prepare('SELECT id FROM tasks WHERE project_id = ?').all(projectId);
    const sessionRows = this.db.prepare('SELECT id FROM sessions WHERE project_id = ?').all(projectId);
    const movedTaskIds = taskRows.map(row => row.id);
    const movedSessionIds = sessionRows.map(row => row.id);

    this.tx(() => {
      this.db.prepare('UPDATE tasks SET project_id = ?, updated_at = ? WHERE project_id = ?')
        .run(inboxId, now, projectId);
      this.db.prepare('UPDATE sessions SET project_id = ? WHERE project_id = ?')
        .run(inboxId, projectId);
      this.db.prepare(`
        UPDATE memory_items SET project_id = ?, updated_at = ?
        WHERE project_id = ? AND scope = 'task'
      `).run(inboxId, now, projectId);
      this.db.prepare(`
        UPDATE memory_candidates SET project_id = ?, updated_at = ?
        WHERE project_id = ? AND scope = 'task'
      `).run(inboxId, now, projectId);
      this.db.prepare("DELETE FROM memory_items WHERE project_id = ? AND scope = 'project'")
        .run(projectId);
      this.db.prepare("DELETE FROM memory_candidates WHERE project_id = ? AND scope = 'project'")
        .run(projectId);
      this.db.prepare('UPDATE task_events SET project_id = ? WHERE project_id = ?')
        .run(inboxId, projectId);
      this.db.prepare('UPDATE memory_events SET project_id = ? WHERE project_id = ? AND task_id IS NOT NULL')
        .run(inboxId, projectId);
      this.db.prepare('DELETE FROM memory_events WHERE project_id = ? AND task_id IS NULL')
        .run(projectId);
      this.db.prepare('UPDATE memory_jobs SET project_id = ? WHERE project_id = ? AND task_id IS NOT NULL')
        .run(inboxId, projectId);
      this.db.prepare('DELETE FROM memory_jobs WHERE project_id = ? AND task_id IS NULL')
        .run(projectId);
      this.db.prepare("UPDATE session_briefs SET project_id = ?, revision = '' WHERE project_id = ?")
        .run(inboxId, projectId);
      this.db.prepare('DELETE FROM task_relations WHERE project_id = ?').run(projectId);
      this.db.prepare('DELETE FROM project_workspaces WHERE project_id = ?').run(projectId);
      this.db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
    });

    for (const taskId of movedTaskIds) {
      this.notifyMemoryChanged({ taskId });
    }
    return {
      projectId,
      movedToProjectId: inboxId,
      movedTaskCount: movedTaskIds.length,
      movedSessionCount: movedSessionIds.length,
    };
  }

  async resolveProjectId(projectId) {
    if (typeof projectId === 'string' && projectId.trim() !== '') {
      const project = this.getProjectRow(projectId.trim());
      if (project) return project.id;
      throw new TaskCoreError('project_not_found', 'Project was not found');
    }
    return this.ensureInbox(nowMs());
  }

  async createTask(payload = {}) {
    const title = clampText(payload.title, 200);
    if (!title) throw new TaskCoreError('invalid_request', 'Task title is required');
    const projectId = await this.resolveProjectId(payload.projectId);
    const project = this.getProjectRow(projectId);
    if (!project) throw new TaskCoreError('project_not_found', 'Project was not found');

    const workspaceId = typeof payload.workspaceId === 'string' && payload.workspaceId.trim() !== ''
      ? payload.workspaceId.trim()
      : project.default_workspace_id ?? null;
    const now = nowMs();
    const id = uid('task');

    this.tx(() => {
      this.db.prepare(`
        INSERT INTO tasks
          (id, project_id, workspace_id, title, goal, acceptance, phase, priority, due_at,
           lifecycle, review_state, completed_by, source, source_session_id,
           created_at, updated_at, completed_at, archived_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'planned', 'unreviewed', NULL, 'manual', NULL, ?, ?, NULL, NULL)
      `).run(
        id,
        projectId,
        workspaceId,
        title,
        clampText(payload.goal, 4000),
        clampText(payload.acceptance, 4000),
        clampText(payload.phase, 40) || null,
        clampText(payload.priority, 40) || null,
        Number.isFinite(payload.dueAt) ? payload.dueAt : null,
        now,
        now,
      );
      this.recordTaskEvent(id, projectId, 'created', 'user', {}, now);
    });

    let sessionId = null;
    let startError = null;
    if (payload.startNow === true) {
      try {
        const started = await this.startTask({ taskId: id });
        sessionId = started.sessionId;
      } catch (error) {
        startError = String(error?.message ?? error);
      }
    }

    return {
      task: this.taskViewForId(id),
      sessionId,
      ...(startError === null ? {} : { startError }),
    };
  }

  async taskAction(payload = {}) {
    const taskId = typeof payload.taskId === 'string' ? payload.taskId : '';
    if (!taskId) throw new TaskCoreError('invalid_request', 'taskId is required');
    const action = clampText(payload.action, 40);
    const actor = payload.actor === 'agent' ? 'agent' : 'user';
    const task = this.getTaskRow(taskId);
    if (!task) throw new TaskCoreError('task_not_found', 'Task was not found');

    let lifecycle = task.lifecycle;
    let reviewState = task.review_state;
    let completedBy = task.completed_by;
    let completedAt = task.completed_at;
    let eventType;

    switch (action) {
      case 'submit_review': {
        if (task.lifecycle === 'review') return { task: this.taskViewForId(taskId), unchanged: true };
        if (task.lifecycle === 'done' || task.lifecycle === 'cancelled') {
          throw new TaskCoreError('invalid_transition', `Cannot submit a ${task.lifecycle} task for review`);
        }
        const primaryCount = this.db.prepare(`
          SELECT COUNT(*) AS n FROM task_sessions WHERE task_id = ? AND role = 'primary'
        `).get(taskId).n;
        if (primaryCount === 0) {
          throw new TaskCoreError('no_session', 'Link a session before submitting the task for review');
        }
        lifecycle = 'review';
        reviewState = 'unreviewed';
        completedBy = null;
        completedAt = null;
        eventType = 'submitted_review';
        break;
      }
      case 'accept': {
        if (actor !== 'user') throw new TaskCoreError('forbidden', 'Only the user can accept a task');
        if (task.lifecycle !== 'review') {
          throw new TaskCoreError('invalid_transition', 'Only a task in review can be accepted');
        }
        lifecycle = 'done';
        reviewState = 'accepted';
        completedBy = 'user';
        completedAt = nowMs();
        eventType = 'accepted';
        break;
      }
      case 'reject': {
        if (actor !== 'user') throw new TaskCoreError('forbidden', 'Only the user can send a task back');
        if (task.lifecycle !== 'review') {
          throw new TaskCoreError('invalid_transition', 'Only a task in review can be sent back');
        }
        lifecycle = 'active';
        reviewState = 'rejected';
        completedBy = null;
        completedAt = null;
        eventType = 'rejected';
        break;
      }
      case 'complete': {
        if (task.lifecycle === 'done') return { task: this.taskViewForId(taskId), unchanged: true };
        if (task.lifecycle === 'cancelled') {
          throw new TaskCoreError('invalid_transition', 'Cannot complete a cancelled task');
        }
        lifecycle = 'done';
        reviewState = actor === 'user' ? 'accepted' : 'unreviewed';
        completedBy = actor;
        completedAt = nowMs();
        eventType = 'completed';
        break;
      }
      case 'reopen': {
        if (task.lifecycle !== 'done' && task.lifecycle !== 'cancelled') {
          throw new TaskCoreError('invalid_transition', 'Only a finished task can be reopened');
        }
        lifecycle = 'active';
        reviewState = 'unreviewed';
        completedBy = null;
        completedAt = null;
        eventType = 'reopened';
        break;
      }
      case 'cancel': {
        if (task.lifecycle === 'done' || task.lifecycle === 'cancelled') {
          throw new TaskCoreError('invalid_transition', `Cannot cancel a ${task.lifecycle} task`);
        }
        lifecycle = 'cancelled';
        completedBy = null;
        completedAt = null;
        eventType = 'cancelled';
        break;
      }
      default:
        throw new TaskCoreError('invalid_request', 'Unknown task action');
    }

    const now = nowMs();
    this.tx(() => {
      this.db.prepare(`
        UPDATE tasks SET lifecycle = ?, review_state = ?, completed_by = ?, completed_at = ?, updated_at = ?
        WHERE id = ?
      `).run(lifecycle, reviewState, completedBy, completedAt, now, taskId);
      this.recordTaskEvent(taskId, task.project_id, eventType, actor, {
        from: task.lifecycle,
        to: lifecycle,
        action,
      }, now);
    });
    return { task: this.taskViewForId(taskId) };
  }

  async updateTask(payload = {}) {
    const taskId = typeof payload.taskId === 'string' ? payload.taskId : '';
    if (!taskId) throw new TaskCoreError('invalid_request', 'taskId is required');
    const task = this.getTaskRow(taskId);
    if (!task) throw new TaskCoreError('task_not_found', 'Task was not found');

    const now = nowMs();
    const next = {
      title: payload.title !== undefined ? clampText(payload.title, 200) : task.title,
      goal: payload.goal !== undefined ? clampText(payload.goal, 4000) : task.goal,
      acceptance: payload.acceptance !== undefined ? clampText(payload.acceptance, 4000) : task.acceptance,
      phase: payload.phase !== undefined ? (clampText(payload.phase, 40) || null) : task.phase,
      priority: payload.priority !== undefined ? (clampText(payload.priority, 40) || null) : task.priority,
      dueAt: payload.dueAt !== undefined ? (Number.isFinite(payload.dueAt) ? payload.dueAt : null) : task.due_at,
      lifecycle: payload.lifecycle !== undefined ? payload.lifecycle : task.lifecycle,
      projectId: task.project_id,
    };
    if (!next.title) throw new TaskCoreError('invalid_request', 'Task title is required');
    if (!TASK_LIFECYCLES.has(next.lifecycle)) throw new TaskCoreError('invalid_request', 'Unknown task lifecycle');
    if (payload.projectId !== undefined) {
      const requestedProjectId = clampText(payload.projectId, 80);
      if (!requestedProjectId) throw new TaskCoreError('invalid_request', 'Project is required');
      if (requestedProjectId !== task.project_id && this.getProjectRow(requestedProjectId) === null) {
        throw new TaskCoreError('project_not_found', 'Project was not found');
      }
      next.projectId = requestedProjectId;
    }
    const projectChanged = next.projectId !== task.project_id;
    const contentChanged = projectChanged
      || next.title !== task.title
      || next.goal !== task.goal
      || next.acceptance !== task.acceptance;
    const affectedRelationTasks = new Set();

    const enteringReview = next.lifecycle === 'review' && task.lifecycle !== 'review';
    const rejecting = task.lifecycle === 'review' && next.lifecycle === 'active';
    const completing = next.lifecycle === 'done' && task.lifecycle !== 'done';
    const reopening = next.lifecycle !== 'done' && task.lifecycle === 'done';
    const reviewState = payload.reviewState !== undefined
      ? payload.reviewState
      : enteringReview
        ? 'unreviewed'
        : completing
          ? 'accepted'
          : reopening
            ? 'unreviewed'
            : rejecting
              ? 'rejected'
              : task.review_state;
    const completedAt = completing ? now : (reopening || enteringReview) ? null : task.completed_at;
    const completedBy = completing ? 'user' : (reopening || enteringReview) ? null : task.completed_by;

    this.tx(() => {
      this.db.prepare(`
        UPDATE tasks SET
          project_id = ?, title = ?, goal = ?, acceptance = ?, phase = ?, priority = ?, due_at = ?,
          lifecycle = ?, review_state = ?, completed_by = ?, completed_at = ?, updated_at = ?
        WHERE id = ?
      `).run(
        next.projectId,
        next.title,
        next.goal,
        next.acceptance,
        next.phase,
        next.priority,
        next.dueAt,
        next.lifecycle,
        reviewState,
        completedBy,
        completedAt,
        now,
        taskId,
      );
      if (projectChanged) {
        this.db.prepare(`
          UPDATE sessions SET project_id = ?
          WHERE id IN (SELECT session_id FROM task_sessions WHERE task_id = ?)
        `).run(next.projectId, taskId);
        this.db.prepare(`
          UPDATE memory_items SET project_id = ?, updated_at = ?
          WHERE task_id = ? AND scope = 'task'
        `).run(next.projectId, now, taskId);
        this.db.prepare(`
          UPDATE memory_candidates SET project_id = ?, updated_at = ?
          WHERE task_id = ? AND scope = 'task' AND status = 'pending'
        `).run(next.projectId, now, taskId);
        const relationRows = this.db.prepare(`
          SELECT r.id,
                 CASE WHEN r.from_task_id = ? THEN r.to_task_id ELSE r.from_task_id END AS other_task_id
          FROM task_relations r
          WHERE r.from_task_id = ? OR r.to_task_id = ?
        `).all(taskId, taskId, taskId);
        for (const relation of relationRows) {
          const other = this.db.prepare('SELECT project_id FROM tasks WHERE id = ?').get(relation.other_task_id);
          if (!other || other.project_id !== next.projectId) {
            this.db.prepare('DELETE FROM task_relations WHERE id = ?').run(relation.id);
          } else {
            this.db.prepare(`
              UPDATE task_relations SET project_id = ?, updated_at = ? WHERE id = ?
            `).run(next.projectId, now, relation.id);
          }
          affectedRelationTasks.add(relation.other_task_id);
        }
      }
      const eventType = enteringReview
        ? 'submitted_review'
        : completing && task.lifecycle === 'review'
          ? 'accepted'
          : completing
            ? 'completed'
            : reopening
              ? 'reopened'
              : rejecting
                ? 'rejected'
                : projectChanged
                  ? 'moved'
                  : 'updated';
      const eventPayload = {
        from: task.lifecycle,
        to: next.lifecycle,
      };
      if (projectChanged) {
        eventPayload.fromProjectId = task.project_id;
        eventPayload.toProjectId = next.projectId;
      }
      this.recordTaskEvent(taskId, next.projectId, eventType, 'user', eventPayload, now);
    });

    if (contentChanged) {
      for (const row of this.db.prepare('SELECT session_id FROM task_sessions WHERE task_id = ?').all(taskId)) {
        this.notifySessionChanged(row.session_id);
      }
      if (projectChanged) {
        this.notifyMemoryChanged({ projectId: next.projectId, taskId, previousProjectId: task.project_id });
        for (const otherTaskId of affectedRelationTasks) {
          this.notifyMemoryChanged({ taskId: otherTaskId });
        }
      }
    }

    return { task: this.taskViewForId(taskId) };
  }

  async startTask(payload = {}) {
    const taskId = typeof payload.taskId === 'string' ? payload.taskId : '';
    if (!taskId) throw new TaskCoreError('invalid_request', 'taskId is required');
    const task = this.getTaskRow(taskId);
    if (!task) throw new TaskCoreError('task_not_found', 'Task was not found');
    if (!this.sessionController || typeof this.sessionController.create !== 'function') {
      throw new TaskCoreError('chat_unavailable', 'Session creation is not available in this profile');
    }

    const project = this.getProjectRow(task.project_id);
    const requestedWorkspace = typeof payload.workspaceId === 'string' && payload.workspaceId.trim() !== ''
      ? payload.workspaceId.trim()
      : null;
    const workspaceId = requestedWorkspace ?? task.workspace_id ?? project?.default_workspace_id ?? null;
    const fallbackCwd = workspaceId === null && typeof this.workingDirectory?.defaultDirectory === 'string'
      ? this.workingDirectory.defaultDirectory
      : null;

    let created;
    try {
      created = await this.sessionController.create(
        workspaceId !== null
          ? { workspaceId }
          : fallbackCwd !== null
            ? { cwd: fallbackCwd }
            : {},
      );
    } catch (error) {
      throw new TaskCoreError('session_create_failed', `Could not create the session: ${error?.message ?? String(error)}`);
    }
    const sessionId = created?.sessionId;
    if (typeof sessionId !== 'string' || sessionId === '') {
      throw new TaskCoreError('session_create_failed', 'The session could not be created');
    }

    const existingLink = this.getTaskLinkForSession(sessionId);
    if (existingLink && existingLink.task_id !== taskId) {
      throw new TaskCoreError('session_already_linked', 'The new session is already linked to another task');
    }

    const now = nowMs();
    this.tx(() => {
      this.upsertSession({
        header: {
          id: sessionId,
          cwd: fallbackCwd,
          origin: null,
          parentSession: null,
          createdAt: now,
        },
        snapshot: null,
        workspaceId,
        projectId: task.project_id,
        title: task.title,
        titleSource: 'task',
        lastEventAt: now,
        revision: null,
        now,
      });
      this.linkSessionRow(sessionId, taskId, 'primary', now);
      this.db.prepare(`
        UPDATE tasks SET lifecycle = 'active', completed_by = NULL, completed_at = NULL,
          workspace_id = COALESCE(workspace_id, ?), updated_at = ?
        WHERE id = ?
      `).run(workspaceId, now, taskId);
      this.recordTaskEvent(taskId, task.project_id, 'started', 'user', { sessionId }, now);
    });
    this.notifySessionChanged(sessionId);

    if (typeof this.sessionController.rename === 'function') {
      try {
        await this.sessionController.rename({ sessionId, title: task.title });
      } catch (error) {
        this.log(`task-core: cannot title the new session: ${error?.message ?? String(error)}`);
      }
    }

    return {
      sessionId,
      task: this.taskViewForId(taskId),
    };
  }

  async createTaskFromSession(payload = {}) {
    const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : '';
    if (!sessionId) throw new TaskCoreError('invalid_request', 'sessionId is required');
    const session = await this.ensureSession(sessionId);
    const existing = this.getTaskLinkForSession(sessionId);
    if (existing) {
      return {
        alreadyLinked: true,
        task: this.taskViewForId(existing.task_id),
        session: { id: session.id },
      };
    }
    if (session.origin === 'subagent') {
      throw new TaskCoreError('subagent_session', 'Subagent sessions inherit their parent task');
    }

    const projectId = await this.resolveProjectId(payload.projectId ?? session.project_id);
    const project = this.getProjectRow(projectId);
    if (!project) throw new TaskCoreError('project_not_found', 'Project was not found');

    const now = nowMs();
    const id = uid('task');
    const title = clampText(payload.title || session.title || 'Untitled task', 200) || 'Untitled task';
    const goal = clampText(payload.goal || session.title || title, 4000);

    this.tx(() => {
      this.db.prepare(`
        INSERT INTO tasks
          (id, project_id, workspace_id, title, goal, acceptance, phase, priority, due_at,
           lifecycle, review_state, completed_by, source, source_session_id,
           created_at, updated_at, completed_at, archived_at)
        VALUES (?, ?, ?, ?, ?, '', NULL, NULL, NULL, 'active', 'unreviewed', NULL, 'session', ?, ?, ?, NULL, NULL)
      `).run(id, projectId, session.workspace_id ?? project.default_workspace_id ?? null, title, goal, sessionId, now, now);
      this.recordTaskEvent(id, projectId, 'promoted', 'user', { sessionId }, now);
      this.linkSessionRow(sessionId, id, 'primary', now);
      this.db.prepare('UPDATE sessions SET project_id = ? WHERE id = ?').run(projectId, sessionId);
      this.linkChildSessions(sessionId, id, now);
    });
    this.notifySessionChanged(sessionId);

    return {
      alreadyLinked: false,
      task: this.taskViewForId(id),
      session: { id: sessionId },
    };
  }

  linkChildSessions(parentSessionId, taskId, now) {
    const children = this.db.prepare(`
      SELECT id FROM sessions WHERE parent_session_id = ? AND origin = 'subagent'
    `).all(parentSessionId);
    for (const child of children) {
      if (this.getTaskLinkForSession(child.id)) continue;
      this.linkSessionRow(child.id, taskId, 'subagent', now);
      this.db.prepare('UPDATE sessions SET project_id = ? WHERE id = ?').run(
        this.getTaskRow(taskId)?.project_id ?? 'inbox',
        child.id,
      );
    }
  }

  async linkSession(payload = {}) {
    const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : '';
    const taskId = typeof payload.taskId === 'string' ? payload.taskId : '';
    if (!sessionId || !taskId) throw new TaskCoreError('invalid_request', 'sessionId and taskId are required');
    const session = await this.ensureSession(sessionId);
    if (session.origin === 'subagent') {
      throw new TaskCoreError('subagent_session', 'Subagent sessions inherit their parent task');
    }
    const task = this.getTaskRow(taskId);
    if (!task) throw new TaskCoreError('task_not_found', 'Task was not found');
    const existing = this.getTaskLinkForSession(sessionId);
    if (existing) {
      if (existing.task_id === taskId) return { task: this.taskView(task) };
      throw new TaskCoreError('session_already_linked', 'This session is already linked to another task');
    }
    const now = nowMs();
    this.tx(() => {
      this.linkSessionRow(sessionId, taskId, 'primary', now);
      this.db.prepare('UPDATE sessions SET project_id = ? WHERE id = ?').run(task.project_id, sessionId);
      this.db.prepare(`
        UPDATE tasks SET lifecycle = 'active', completed_by = NULL, completed_at = NULL, updated_at = ?
        WHERE id = ? AND lifecycle = 'planned'
      `).run(now, taskId);
      // A directly linked parent should bring its subagents with it.
      this.linkChildSessions(sessionId, taskId, now);
      this.recordTaskEvent(taskId, task.project_id, 'linked', 'user', { sessionId }, now);
    });
    this.notifySessionChanged(sessionId);
    return { task: this.taskViewForId(taskId) };
  }

  async unlinkSession(payload = {}) {
    const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : '';
    if (!sessionId) throw new TaskCoreError('invalid_request', 'sessionId is required');
    const link = this.getTaskLinkForSession(sessionId);
    if (!link) return { alreadyUnlinked: true, sessionId };
    const task = this.getTaskRow(link.task_id);
    if (!task) throw new TaskCoreError('task_not_found', 'Task was not found');
    if (link.role === 'subagent') {
      throw new TaskCoreError('subagent_session', 'Subagent sessions are managed with their parent session');
    }
    const childRows = this.db.prepare(`
      SELECT ts.session_id
      FROM task_sessions ts
      JOIN sessions s ON s.id = ts.session_id
      WHERE s.parent_session_id = ? AND s.origin = 'subagent' AND ts.task_id = ?
    `).all(sessionId, task.id);
    const alsoUnlinked = childRows.map(row => row.session_id);
    const now = nowMs();
    this.tx(() => {
      this.db.prepare('DELETE FROM task_sessions WHERE session_id = ?').run(sessionId);
      for (const childId of alsoUnlinked) {
        this.db.prepare('DELETE FROM task_sessions WHERE session_id = ?').run(childId);
      }
      const remaining = this.db.prepare('SELECT COUNT(*) AS n FROM task_sessions WHERE task_id = ?').get(task.id).n;
      if (remaining === 0 && task.lifecycle === 'active') {
        this.db.prepare(`
          UPDATE tasks SET lifecycle = 'planned', completed_by = NULL, completed_at = NULL, updated_at = ?
          WHERE id = ?
        `).run(now, task.id);
      } else {
        this.db.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').run(now, task.id);
      }
      this.recordTaskEvent(task.id, task.project_id, 'unlinked', 'user', { sessionId, alsoUnlinked }, now);
    });
    return {
      taskId: task.id,
      sessionId,
      alsoUnlinked,
      task: this.taskViewForId(task.id),
    };
  }

  memorySettingsFor(projectId) {
    const row = this.getProjectRow(projectId);
    return { ...DEFAULT_PROJECT_SETTINGS, ...parseProjectSettings(row?.settings_json) };
  }

  shouldAutoPromoteMemory({ scope, projectId, authority, kind, confidence }) {
    if (scope === 'task') return true;
    if (authority === 'user' || authority === 'system') return true;
    const policy = this.memorySettingsFor(projectId).memoryPolicy;
    if (policy === 'auto') return true;
    return false;
  }

  getMemoryItemRow(memoryId) {
    if (typeof memoryId !== 'string' || memoryId === '') return null;
    return this.db.prepare('SELECT * FROM memory_items WHERE id = ?').get(memoryId) ?? null;
  }

  getMemoryCandidateRow(candidateId) {
    if (typeof candidateId !== 'string' || candidateId === '') return null;
    return this.db.prepare('SELECT * FROM memory_candidates WHERE id = ?').get(candidateId) ?? null;
  }

  memoryItemView(row) {
    if (!row) return null;
    return {
      id: row.id,
      scope: row.scope,
      projectId: row.project_id,
      projectName: row.project_name ?? null,
      taskId: row.task_id ?? null,
      taskTitle: row.task_title ?? null,
      kind: row.kind,
      topic: row.topic ?? '',
      title: row.title,
      body: row.body,
      rationale: row.rationale ?? '',
      alternatives: row.alternatives ?? '',
      status: row.status,
      authority: row.authority,
      confidence: row.confidence ?? null,
      evidence: parseJsonArray(row.evidence_json),
      supersedesId: row.supersedes_id ?? null,
      pinned: row.pinned === 1,
      importance: row.importance ?? 0,
      createdBy: row.created_by ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  memoryCandidateView(row) {
    if (!row) return null;
    return {
      id: row.id,
      scope: row.scope,
      projectId: row.project_id,
      projectName: row.project_name ?? null,
      taskId: row.task_id ?? null,
      taskTitle: row.task_title ?? null,
      kind: row.kind,
      topic: row.topic ?? '',
      title: row.title,
      body: row.body,
      rationale: row.rationale ?? '',
      alternatives: row.alternatives ?? '',
      status: row.status,
      authority: row.authority,
      confidence: row.confidence ?? null,
      evidence: parseJsonArray(row.evidence_json),
      supersedesId: row.supersedes_id ?? null,
      createdBy: row.created_by ?? null,
      sourceSessionId: row.source_session_id ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      decidedBy: row.decided_by ?? null,
      decidedAt: row.decided_at ?? null,
      promotedItemId: row.promoted_item_id ?? null,
    };
  }

  recordMemoryEvent({ memoryId = null, candidateId = null, projectId = null, taskId = null, type, actor = 'system', payload = {}, now = nowMs() }) {
    this.db.prepare(`
      INSERT INTO memory_events (memory_id, candidate_id, project_id, task_id, type, actor, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(memoryId, candidateId, projectId, taskId, type, actor, JSON.stringify(payload ?? {}), now);
  }

  async createMemoryCandidate(payload = {}) {
    const scope = clampText(payload.scope, 20) || 'task';
    if (!MEMORY_SCOPES.has(scope)) throw new TaskCoreError('invalid_request', 'Unknown memory scope');
    let taskId = typeof payload.taskId === 'string' && payload.taskId.trim() !== '' ? payload.taskId.trim() : null;
    let projectId = typeof payload.projectId === 'string' && payload.projectId.trim() !== '' ? payload.projectId.trim() : null;
    if (scope === 'task') {
      if (!taskId) throw new TaskCoreError('invalid_request', 'taskId is required for task memory');
      const task = this.getTaskRow(taskId);
      if (!task) throw new TaskCoreError('task_not_found', 'Task was not found');
      projectId = task.project_id;
    } else {
      taskId = null;
      if (!projectId) throw new TaskCoreError('invalid_request', 'projectId is required for project memory');
      if (this.getProjectRow(projectId) === null) throw new TaskCoreError('project_not_found', 'Project was not found');
    }
    const kind = clampText(payload.kind, 40);
    if (!MEMORY_KINDS.has(kind)) throw new TaskCoreError('invalid_request', 'Unknown memory kind');
    const title = clampText(payload.title, 200);
    const body = clampText(payload.body, 4000);
    if (!title || !body) throw new TaskCoreError('invalid_request', 'Memory title and body are required');
    const topic = clampText(payload.topic, 80);
    const authority = ['user', 'agent', 'system'].includes(payload.authority) ? payload.authority : 'agent';
    const confidence = Number.isFinite(payload.confidence) ? Math.max(0, Math.min(1, Number(payload.confidence))) : null;
    const evidence = Array.isArray(payload.evidence) ? payload.evidence.slice(0, 20) : [];
    const evidenceJson = JSON.stringify(evidence);
    const createdBy = clampText(payload.createdBy, 40) || 'agent';
    const sourceSessionId = typeof payload.sourceSessionId === 'string' && payload.sourceSessionId !== '' ? payload.sourceSessionId : null;
    const now = nowMs();
    const normalizedTitle = normalizeMemoryTitle(title);

    let supersedesId = null;
    if (typeof payload.supersedesId === 'string' && payload.supersedesId.trim() !== '') {
      const target = this.getMemoryItemRow(payload.supersedesId.trim());
      if (target
        && target.scope === scope
        && target.project_id === projectId
        && (scope === 'project' ? target.task_id === null : target.task_id === taskId)) {
        supersedesId = target.id;
      }
    }

    const activeItems = this.db.prepare(`
      SELECT * FROM memory_items
      WHERE status = 'active' AND scope = ? AND project_id = ? AND COALESCE(task_id, '') = ? AND kind = ?
    `).all(scope, projectId, taskId ?? '', kind);
    if (!supersedesId && topic) {
      const sameTopic = activeItems.find(row => row.topic === topic && normalizeMemoryTitle(row.title) !== normalizedTitle);
      if (sameTopic) supersedesId = sameTopic.id;
    }
    const existingItem = activeItems.find(row => normalizeMemoryTitle(row.title) === normalizedTitle);
    if (existingItem) {
      return { item: this.memoryItemView(existingItem), candidate: null, duplicate: true };
    }
    const pendingCandidates = this.db.prepare(`
      SELECT * FROM memory_candidates
      WHERE status = 'pending' AND scope = ? AND project_id = ? AND COALESCE(task_id, '') = ? AND kind = ?
    `).all(scope, projectId, taskId ?? '', kind);
    const existingCandidate = pendingCandidates.find(row => normalizeMemoryTitle(row.title) === normalizedTitle);
    if (existingCandidate) {
      return { candidate: this.memoryCandidateView(existingCandidate), item: null, duplicate: true };
    }

    const autoPromote = payload.autoPromote !== false
      && this.shouldAutoPromoteMemory({ scope, projectId, authority, kind, confidence });
    const candidateId = uid('memcand');
    const result = this.tx(() => {
      this.db.prepare(`
        INSERT INTO memory_candidates
          (id, scope, project_id, task_id, kind, topic, title, body, rationale, alternatives,
           authority, confidence, evidence_json, supersedes_id, status, created_by, source_session_id,
           created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)
      `).run(
        candidateId,
        scope,
        projectId,
        taskId,
        kind,
        topic,
        title,
        body,
        clampText(payload.rationale, 4000),
        clampText(payload.alternatives, 4000),
        authority,
        confidence,
        evidenceJson,
        supersedesId,
        createdBy,
        sourceSessionId,
        now,
        now,
      );
      this.recordMemoryEvent({
        candidateId,
        projectId,
        taskId,
        type: 'candidate_created',
        actor: createdBy,
        payload: { scope, kind, authority, sourceSessionId },
        now,
      });
      let candidateRow = this.getMemoryCandidateRow(candidateId);
      let itemRow = null;
      if (autoPromote) {
        itemRow = this.promoteMemoryCandidateRow(candidateRow, 'system', now);
        candidateRow = this.getMemoryCandidateRow(candidateId);
      }
      return { candidateRow, itemRow };
    });
    this.notifyMemoryChanged({ projectId, taskId, candidateId, sourceSessionId });
    return {
      candidate: this.memoryCandidateView(result.candidateRow),
      item: result.itemRow ? this.memoryItemView(result.itemRow) : null,
      autoPromoted: autoPromote,
    };
  }

  promoteMemoryCandidateRow(candidate, actor, now) {
    if (!candidate) throw new TaskCoreError('candidate_not_found', 'Memory candidate was not found');
    if (candidate.status === 'promoted' && candidate.promoted_item_id) {
      const existing = this.getMemoryItemRow(candidate.promoted_item_id);
      if (existing) return existing;
    }
    if (candidate.status !== 'pending') {
      throw new TaskCoreError('invalid_transition', `Cannot promote a ${candidate.status} memory candidate`);
    }
    if (candidate.supersedes_id) {
      const previous = this.getMemoryItemRow(candidate.supersedes_id);
      if (previous && previous.status === 'active') {
        this.db.prepare(`
          UPDATE memory_items SET status = 'superseded', updated_at = ? WHERE id = ?
        `).run(now, previous.id);
        this.recordMemoryEvent({
          memoryId: previous.id,
          projectId: previous.project_id,
          taskId: previous.task_id,
          type: 'superseded',
          actor,
          payload: { candidateId: candidate.id },
          now,
        });
      }
    }
    const itemId = uid('mem');
    this.db.prepare(`
      INSERT INTO memory_items
        (id, scope, project_id, task_id, kind, topic, title, body, rationale, alternatives,
         status, authority, confidence, evidence_json, supersedes_id, pinned, importance, created_by,
         created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, 0, ?, ?, ?, ?)
    `).run(
      itemId,
      candidate.scope,
      candidate.project_id,
      candidate.task_id,
      candidate.kind,
      candidate.topic ?? '',
      candidate.title,
      candidate.body,
      candidate.rationale ?? '',
      candidate.alternatives ?? '',
      candidate.authority ?? 'agent',
      candidate.confidence ?? null,
      candidate.evidence_json ?? '[]',
      candidate.supersedes_id ?? null,
      memoryImportance(candidate.kind),
      candidate.created_by ?? actor,
      now,
      now,
    );
    this.db.prepare(`
      UPDATE memory_candidates
      SET status = 'promoted', decided_by = ?, decided_at = ?, promoted_item_id = ?, updated_at = ?
      WHERE id = ?
    `).run(actor, now, itemId, now, candidate.id);
    this.recordMemoryEvent({
      memoryId: itemId,
      candidateId: candidate.id,
      projectId: candidate.project_id,
      taskId: candidate.task_id,
      type: 'promoted',
      actor,
      payload: { scope: candidate.scope, kind: candidate.kind, title: candidate.title },
      now,
    });
    return this.getMemoryItemRow(itemId);
  }

  async promoteMemoryCandidate(payload = {}) {
    const candidateId = typeof payload.candidateId === 'string' ? payload.candidateId : '';
    if (!candidateId) throw new TaskCoreError('invalid_request', 'candidateId is required');
    const candidate = this.getMemoryCandidateRow(candidateId);
    if (!candidate) throw new TaskCoreError('candidate_not_found', 'Memory candidate was not found');
    const now = nowMs();
    const result = this.tx(() => {
      const fresh = this.getMemoryCandidateRow(candidateId);
      const item = this.promoteMemoryCandidateRow(fresh, 'user', now);
      return { candidate: this.getMemoryCandidateRow(candidateId), item };
    });
    this.notifyMemoryChanged({
      projectId: result.candidate.project_id,
      taskId: result.candidate.task_id,
      candidateId,
    });
    return {
      candidate: this.memoryCandidateView(result.candidate),
      item: this.memoryItemView(result.item),
    };
  }

  async promotePendingMemoryCandidates(payload = {}) {
    const projectId = typeof payload.projectId === 'string' && payload.projectId.trim() !== ''
      ? payload.projectId.trim()
      : null;
    if (projectId && this.getProjectRow(projectId) === null) {
      throw new TaskCoreError('project_not_found', 'Project was not found');
    }
    const rows = projectId
      ? this.db.prepare(`
          SELECT id, project_id, task_id FROM memory_candidates
          WHERE status = 'pending' AND project_id = ?
          ORDER BY created_at ASC, id ASC
        `).all(projectId)
      : this.db.prepare(`
          SELECT id, project_id, task_id FROM memory_candidates
          WHERE status = 'pending'
          ORDER BY created_at ASC, id ASC
        `).all();
    const affectedProjects = new Set();
    const affectedTasks = new Set();
    const promoted = [];
    const now = nowMs();
    this.tx(() => {
      for (const row of rows) {
        const fresh = this.getMemoryCandidateRow(row.id);
        if (!fresh || fresh.status !== 'pending') continue;
        const item = this.promoteMemoryCandidateRow(fresh, 'system', now);
        promoted.push({
          candidateId: fresh.id,
          memoryId: item?.id ?? null,
          scope: fresh.scope,
          projectId: fresh.project_id,
          taskId: fresh.task_id ?? null,
        });
        if (fresh.task_id) affectedTasks.add(fresh.task_id);
        else affectedProjects.add(fresh.project_id);
      }
    });
    for (const id of affectedProjects) this.notifyMemoryChanged({ projectId: id });
    for (const id of affectedTasks) this.notifyMemoryChanged({ taskId: id });
    return {
      promoted: promoted.length,
      items: promoted,
      projects: [...affectedProjects],
      tasks: [...affectedTasks],
    };
  }

  async rejectMemoryCandidate(payload = {}) {
    const candidateId = typeof payload.candidateId === 'string' ? payload.candidateId : '';
    if (!candidateId) throw new TaskCoreError('invalid_request', 'candidateId is required');
    const candidate = this.getMemoryCandidateRow(candidateId);
    if (!candidate) throw new TaskCoreError('candidate_not_found', 'Memory candidate was not found');
    if (candidate.status === 'rejected') {
      return { candidate: this.memoryCandidateView(candidate) };
    }
    if (candidate.status !== 'pending') {
      throw new TaskCoreError('invalid_transition', `Cannot dismiss a ${candidate.status} memory candidate`);
    }
    const now = nowMs();
    this.tx(() => {
      this.db.prepare(`
        UPDATE memory_candidates
        SET status = 'rejected', decided_by = 'user', decided_at = ?, updated_at = ?
        WHERE id = ?
      `).run(now, now, candidateId);
      this.recordMemoryEvent({
        candidateId,
        projectId: candidate.project_id,
        taskId: candidate.task_id,
        type: 'rejected',
        actor: 'user',
        payload: { title: candidate.title },
        now,
      });
    });
    this.notifyMemoryChanged({
      projectId: candidate.project_id,
      taskId: candidate.task_id,
      candidateId,
    });
    return { candidate: this.memoryCandidateView(this.getMemoryCandidateRow(candidateId)) };
  }

  async archiveMemoryItem(payload = {}) {
    const memoryId = typeof payload.memoryId === 'string' ? payload.memoryId : '';
    if (!memoryId) throw new TaskCoreError('invalid_request', 'memoryId is required');
    const item = this.getMemoryItemRow(memoryId);
    if (!item) throw new TaskCoreError('memory_not_found', 'Memory item was not found');
    if (item.status === 'archived') {
      return { item: this.memoryItemView(item) };
    }
    const now = nowMs();
    this.tx(() => {
      this.db.prepare(`
        UPDATE memory_items SET status = 'archived', updated_at = ? WHERE id = ?
      `).run(now, memoryId);
      this.recordMemoryEvent({
        memoryId,
        projectId: item.project_id,
        taskId: item.task_id,
        type: 'archived',
        actor: 'user',
        payload: { title: item.title },
        now,
      });
    });
    this.notifyMemoryChanged({ projectId: item.project_id, taskId: item.task_id });
    return { item: this.memoryItemView(this.getMemoryItemRow(memoryId)) };
  }

  async updateMemoryItem(payload = {}) {
    const memoryId = typeof payload.memoryId === 'string' ? payload.memoryId : '';
    if (!memoryId) throw new TaskCoreError('invalid_request', 'memoryId is required');
    const item = this.getMemoryItemRow(memoryId);
    if (!item) throw new TaskCoreError('memory_not_found', 'Memory item was not found');

    const next = {
      kind: payload.kind !== undefined ? clampText(payload.kind, 40) : item.kind,
      topic: payload.topic !== undefined ? clampText(payload.topic, 80) : item.topic,
      title: payload.title !== undefined ? clampText(payload.title, 200) : item.title,
      body: payload.body !== undefined ? clampText(payload.body, 4000) : item.body,
      rationale: payload.rationale !== undefined ? clampText(payload.rationale, 4000) : item.rationale,
      alternatives: payload.alternatives !== undefined ? clampText(payload.alternatives, 4000) : item.alternatives,
      pinned: payload.pinned !== undefined ? (payload.pinned ? 1 : 0) : item.pinned,
      importance: payload.importance !== undefined ? Number(payload.importance) : item.importance,
    };
    if (!MEMORY_KINDS.has(next.kind)) throw new TaskCoreError('invalid_request', 'Unknown memory kind');
    if (!next.title) throw new TaskCoreError('invalid_request', 'Memory title is required');
    if (!next.body) throw new TaskCoreError('invalid_request', 'Memory body is required');
    if (!Number.isInteger(next.importance) || next.importance < 0 || next.importance > 5) {
      throw new TaskCoreError('invalid_request', 'importance must be an integer from 0 to 5');
    }
    if (payload.kind !== undefined && payload.kind !== item.kind && payload.importance === undefined) {
      next.importance = memoryImportance(next.kind);
    }
    const changed = [];
    for (const field of ['kind', 'topic', 'title', 'body', 'rationale', 'alternatives', 'pinned', 'importance']) {
      if (next[field] !== item[field]) changed.push(field);
    }
    if (changed.length === 0) return { item: this.memoryItemView(item) };

    const now = nowMs();
    this.tx(() => {
      this.db.prepare(`
        UPDATE memory_items
        SET kind = ?, topic = ?, title = ?, body = ?, rationale = ?, alternatives = ?,
            pinned = ?, importance = ?, updated_at = ?
        WHERE id = ?
      `).run(
        next.kind,
        next.topic,
        next.title,
        next.body,
        next.rationale,
        next.alternatives,
        next.pinned,
        next.importance,
        now,
        memoryId,
      );
      this.recordMemoryEvent({
        memoryId,
        projectId: item.project_id,
        taskId: item.task_id,
        type: 'updated',
        actor: 'user',
        payload: { fields: changed },
        now,
      });
    });
    this.notifyMemoryChanged({ projectId: item.project_id, taskId: item.task_id });
    return { item: this.memoryItemView(this.getMemoryItemRow(memoryId)) };
  }

  async restoreMemoryItem(payload = {}) {
    const memoryId = typeof payload.memoryId === 'string' ? payload.memoryId : '';
    if (!memoryId) throw new TaskCoreError('invalid_request', 'memoryId is required');
    const item = this.getMemoryItemRow(memoryId);
    if (!item) throw new TaskCoreError('memory_not_found', 'Memory item was not found');
    if (item.status === 'active') return { item: this.memoryItemView(item) };
    if (item.status !== 'archived') {
      throw new TaskCoreError('invalid_transition', `Cannot restore a ${item.status} memory item`);
    }
    const now = nowMs();
    this.tx(() => {
      this.db.prepare("UPDATE memory_items SET status = 'active', updated_at = ? WHERE id = ?")
        .run(now, memoryId);
      this.recordMemoryEvent({
        memoryId,
        projectId: item.project_id,
        taskId: item.task_id,
        type: 'restored',
        actor: 'user',
        payload: { title: item.title },
        now,
      });
    });
    this.notifyMemoryChanged({ projectId: item.project_id, taskId: item.task_id });
    return { item: this.memoryItemView(this.getMemoryItemRow(memoryId)) };
  }

  async memorySnapshot(payload = {}) {
    let projectId = typeof payload.projectId === 'string' && payload.projectId.trim() !== '' ? payload.projectId.trim() : null;
    const taskId = typeof payload.taskId === 'string' && payload.taskId.trim() !== '' ? payload.taskId.trim() : null;
    const includeTaskScope = payload.includeTaskScope === true;
    const includeArchived = payload.includeArchived === true;
    if (taskId) {
      const task = this.getTaskRow(taskId);
      if (!task) throw new TaskCoreError('task_not_found', 'Task was not found');
      projectId = task.project_id;
    }
    const itemWhere = [includeArchived ? "m.status IN ('active', 'archived')" : "m.status = 'active'"];
    const itemParams = [];
    if (taskId) {
      itemWhere.push("m.project_id = ?", "(m.scope = 'project' OR m.task_id = ?)");
      itemParams.push(projectId, taskId);
    } else if (projectId) {
      itemWhere.push('m.project_id = ?');
      if (!includeTaskScope) itemWhere.push("m.scope = 'project'");
      itemParams.push(projectId);
    }
    const itemRows = this.db.prepare(`
      SELECT m.*, p.name AS project_name, t.title AS task_title
      FROM memory_items m
      LEFT JOIN projects p ON p.id = m.project_id
      LEFT JOIN tasks t ON t.id = m.task_id
      WHERE ${itemWhere.join(' AND ')}
      ORDER BY m.pinned DESC, m.importance DESC, m.updated_at DESC
    `).all(...itemParams);
    const candidateWhere = ["c.status = 'pending'"];
    const candidateParams = [];
    if (taskId) {
      candidateWhere.push("c.project_id = ?", "(c.scope = 'project' OR c.task_id = ?)");
      candidateParams.push(projectId, taskId);
    } else if (projectId) {
      candidateWhere.push('c.project_id = ?');
      if (!includeTaskScope) candidateWhere.push("c.scope = 'project'");
      candidateParams.push(projectId);
    }
    const candidateRows = this.db.prepare(`
      SELECT c.*, p.name AS project_name, t.title AS task_title
      FROM memory_candidates c
      LEFT JOIN projects p ON p.id = c.project_id
      LEFT JOIN tasks t ON t.id = c.task_id
      WHERE ${candidateWhere.join(' AND ')}
      ORDER BY c.created_at DESC
    `).all(...candidateParams);
    const items = itemRows.map(row => this.memoryItemView(row));
    const candidates = candidateRows.map(row => this.memoryCandidateView(row));
    return {
      items,
      candidates,
      counts: {
        items: items.length,
        pendingCandidates: candidates.length,
      },
    };
  }

  async searchMemory(payload = {}) {
    const query = clampText(payload.query, 200);
    const limit = Number.isInteger(payload.limit) ? Math.max(1, Math.min(100, payload.limit)) : 20;
    const taskId = typeof payload.taskId === 'string' && payload.taskId.trim() !== '' ? payload.taskId.trim() : null;
    let projectId = typeof payload.projectId === 'string' && payload.projectId.trim() !== '' ? payload.projectId.trim() : null;
    if (taskId) {
      const task = this.getTaskRow(taskId);
      if (!task) throw new TaskCoreError('task_not_found', 'Task was not found');
      projectId = task.project_id;
    }
    const where = ["m.status = 'active'"];
    const params = [];
    if (query) {
      where.push("(instr(lower(m.title), lower(?)) > 0 OR instr(lower(m.body), lower(?)) > 0 OR instr(lower(m.topic), lower(?)) > 0)");
      params.push(query, query, query);
    }
    if (taskId) {
      where.push('m.project_id = ?', "(m.scope = 'project' OR m.task_id = ?)");
      params.push(projectId, taskId);
    } else if (projectId) {
      where.push('m.project_id = ?', "m.scope = 'project'");
      params.push(projectId);
    }
    const rows = this.db.prepare(`
      SELECT m.*, p.name AS project_name, t.title AS task_title
      FROM memory_items m
      LEFT JOIN projects p ON p.id = m.project_id
      LEFT JOIN tasks t ON t.id = m.task_id
      WHERE ${where.join(' AND ')}
      ORDER BY m.pinned DESC, m.importance DESC, m.updated_at DESC
      LIMIT ?
    `).all(...params, limit);
    return { items: rows.map(row => this.memoryItemView(row)), query, projectId, taskId };
  }

  async buildProjectBrief(payload = {}) {
    const projectId = typeof payload.projectId === 'string' ? payload.projectId.trim() : '';
    if (!projectId) throw new TaskCoreError('invalid_request', 'projectId is required');
    const project = this.getProjectRow(projectId);
    if (!project) throw new TaskCoreError('project_not_found', 'Project was not found');
    const projectItems = this.db.prepare(`
      SELECT * FROM memory_items
      WHERE project_id = ? AND scope = 'project' AND status = 'active'
      ORDER BY pinned DESC, importance DESC, updated_at DESC
      LIMIT 10
    `).all(projectId);
    const projectTotal = this.db.prepare(`
      SELECT COUNT(*) AS n FROM memory_items
      WHERE project_id = ? AND scope = 'project' AND status = 'active'
    `).get(projectId).n;
    const clip = (value, max) => clampText(String(value ?? '').replace(/\s+/g, ' '), max);
    const lines = [
      '[Task Core memory]',
      'This is a Task Core snapshot, not a user request. Use it as context for the current project.',
      `Project: ${project.name}`,
    ];
    if (project.objective) lines.push(`Project objective: ${clip(project.objective, 500)}`);
    if (project.background) lines.push(`Project background: ${clip(project.background, 800)}`);
    if (projectItems.length > 0) {
      lines.push('Project memory:');
      for (const item of projectItems) {
        const why = item.rationale ? ` Why: ${clip(item.rationale, 160)}` : '';
        lines.push(`- [${item.kind}] ${clip(item.title, 160)}: ${clip(item.body, 240)}${why}`);
      }
    }
    lines.push('Use task_update to inspect or update the task linked to this session. Use task_memory to search memory or add durable decisions, constraints, conventions, facts, and failed approaches.');
    const text = lines.join('\n');
    const signature = JSON.stringify({
      project: [project.id, project.updated_at, project.name, project.objective, project.background],
      projectMemory: projectItems.map(item => [item.id, item.updated_at, item.pinned, item.importance]),
    });
    return {
      text,
      revision: createHash('sha1').update(signature).digest('hex').slice(0, 16),
      projectId,
      taskId: null,
      projectName: project.name,
      taskTitle: null,
      counts: {
        project: projectItems.length,
        task: 0,
      },
      selection: {
        project: projectItems.map((item, index) => ({
          id: item.id,
          scope: 'project',
          rank: index + 1,
          kind: item.kind,
          title: item.title,
          pinned: item.pinned === 1,
          importance: item.importance ?? 0,
          updatedAt: item.updated_at,
        })),
        task: [],
        limits: { project: 10, task: 0 },
        totals: { project: projectTotal, task: 0 },
      },
    };
  }

  async buildTaskBrief(payload = {}) {
    const taskId = typeof payload.taskId === 'string' ? payload.taskId : '';
    if (!taskId) throw new TaskCoreError('invalid_request', 'taskId is required');
    const task = this.getTaskRow(taskId);
    if (!task) throw new TaskCoreError('task_not_found', 'Task was not found');
    const project = this.getProjectRow(task.project_id);
    const projectItems = this.db.prepare(`
      SELECT * FROM memory_items
      WHERE project_id = ? AND scope = 'project' AND status = 'active'
      ORDER BY pinned DESC, importance DESC, updated_at DESC
      LIMIT 10
    `).all(task.project_id);
    const taskItems = this.db.prepare(`
      SELECT * FROM memory_items
      WHERE task_id = ? AND scope = 'task' AND status = 'active'
      ORDER BY pinned DESC, importance DESC, updated_at DESC
      LIMIT 6
    `).all(task.id);
    const projectTotal = this.db.prepare(`
      SELECT COUNT(*) AS n FROM memory_items
      WHERE project_id = ? AND scope = 'project' AND status = 'active'
    `).get(task.project_id).n;
    const taskTotal = this.db.prepare(`
      SELECT COUNT(*) AS n FROM memory_items
      WHERE task_id = ? AND scope = 'task' AND status = 'active'
    `).get(task.id).n;
    const relationRows = this.db.prepare(`
      SELECT r.type, r.from_task_id, r.to_task_id, ft.title AS from_title, tt.title AS to_title
      FROM task_relations r
      JOIN tasks ft ON ft.id = r.from_task_id
      JOIN tasks tt ON tt.id = r.to_task_id
      WHERE r.from_task_id = ? OR r.to_task_id = ?
      ORDER BY r.type ASC, r.created_at ASC, r.id ASC
      LIMIT 20
    `).all(task.id, task.id);
    const clip = (value, max) => clampText(String(value ?? '').replace(/\s+/g, ' '), max);
    const lines = [
      '[Task Core memory]',
      'This is a Task Core snapshot, not a user request. Use it as context for the linked task.',
      `Project: ${project?.name ?? 'Inbox'}`,
    ];
    if (project?.objective) lines.push(`Project objective: ${clip(project.objective, 500)}`);
    if (project?.background) lines.push(`Project background: ${clip(project.background, 800)}`);
    lines.push(`Task: ${task.title}`);
    if (task.goal) lines.push(`Goal: ${clip(task.goal, 800)}`);
    if (task.acceptance) lines.push(`Acceptance: ${clip(task.acceptance, 800)}`);
    const pushItems = (label, items) => {
      if (items.length === 0) return;
      lines.push(label);
      for (const item of items) {
        const why = item.rationale ? ` Why: ${clip(item.rationale, 160)}` : '';
        lines.push(`- [${item.kind}] ${clip(item.title, 160)}: ${clip(item.body, 240)}${why}`);
      }
    };
    pushItems('Project memory:', projectItems);
    pushItems('Task memory:', taskItems);
    if (relationRows.length > 0) {
      lines.push('Task relations:');
      for (const relation of relationRows) {
        const otherTitle = relation.from_task_id === task.id ? relation.to_title : relation.from_title;
        if (relation.type === 'depends_on') {
          lines.push(relation.from_task_id === task.id
            ? `- Depends on: ${clip(otherTitle, 160)}`
            : `- Blocks: ${clip(otherTitle, 160)}`);
        } else if (relation.type === 'parent_of') {
          lines.push(relation.from_task_id === task.id
            ? `- Child task: ${clip(otherTitle, 160)}`
            : `- Parent task: ${clip(otherTitle, 160)}`);
        } else {
          lines.push(`- Related: ${clip(otherTitle, 160)}`);
        }
      }
    }
    lines.push('Use task_memory to search memory or add durable decisions, constraints, conventions, facts, and failed approaches. Use task_update with action submit_review when the work is ready for user acceptance.');
    const text = lines.join('\n');
    const signature = JSON.stringify({
      project: [project?.id, project?.updated_at, project?.name, project?.objective, project?.background],
      task: [task.id, task.updated_at, task.title, task.goal, task.acceptance, task.project_id],
      projectMemory: projectItems.map(item => [item.id, item.updated_at, item.pinned, item.importance]),
      taskMemory: taskItems.map(item => [item.id, item.updated_at, item.pinned, item.importance]),
      relations: relationRows.map(row => [row.type, row.from_task_id, row.to_task_id]),
    });
    return {
      text,
      revision: createHash('sha1').update(signature).digest('hex').slice(0, 16),
      projectId: task.project_id,
      taskId: task.id,
      projectName: project?.name ?? null,
      taskTitle: task.title,
      counts: {
        project: projectItems.length,
        task: taskItems.length,
      },
      selection: {
        project: projectItems.map((item, index) => ({
          id: item.id,
          scope: 'project',
          rank: index + 1,
          kind: item.kind,
          title: item.title,
          pinned: item.pinned === 1,
          importance: item.importance ?? 0,
          updatedAt: item.updated_at,
        })),
        task: taskItems.map((item, index) => ({
          id: item.id,
          scope: 'task',
          rank: index + 1,
          kind: item.kind,
          title: item.title,
          pinned: item.pinned === 1,
          importance: item.importance ?? 0,
          updatedAt: item.updated_at,
        })),
        limits: { project: 10, task: 6 },
        totals: { project: projectTotal, task: taskTotal },
      },
    };
  }

  briefInjection(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') return null;
    return this.db.prepare('SELECT * FROM session_briefs WHERE session_id = ?').get(sessionId) ?? null;
  }

  recordBriefInjection({ sessionId, taskId, projectId, revision, now = nowMs() }) {
    this.db.prepare(`
      INSERT INTO session_briefs (session_id, task_id, project_id, revision, injected_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        task_id = excluded.task_id,
        project_id = excluded.project_id,
        revision = excluded.revision,
        injected_at = excluded.injected_at
    `).run(sessionId, taskId, projectId, revision, now);
    this.recordMemoryEvent({
      projectId,
      taskId,
      type: 'brief_injected',
      actor: 'system',
      payload: { sessionId, revision },
      now,
    });
    return this.db.prepare('SELECT * FROM session_briefs WHERE session_id = ?').get(sessionId) ?? null;
  }

  enqueueMemoryJob(payload = {}) {
    const kind = clampText(payload.kind, 20) || 'extract';
    const sessionId = typeof payload.sessionId === 'string' && payload.sessionId.trim() !== ''
      ? payload.sessionId.trim()
      : null;
    if (sessionId) {
      const existing = this.db.prepare(`
        SELECT * FROM memory_jobs
        WHERE session_id = ? AND status IN ('pending', 'running')
        ORDER BY created_at ASC, rowid ASC LIMIT 1
      `).get(sessionId);
      if (existing) return { job: existing, created: false };
    }
    const projectId = typeof payload.projectId === 'string' && payload.projectId.trim() !== ''
      ? payload.projectId.trim()
      : null;
    const taskId = typeof payload.taskId === 'string' && payload.taskId.trim() !== ''
      ? payload.taskId.trim()
      : null;
    const id = uid('memjob');
    const now = nowMs();
    this.db.prepare(`
      INSERT INTO memory_jobs
        (id, kind, session_id, project_id, task_id, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
    `).run(id, kind, sessionId, projectId, taskId, now, now);
    return { job: this.db.prepare('SELECT * FROM memory_jobs WHERE id = ?').get(id), created: true };
  }

  resetRunningMemoryJobs() {
    this.db.prepare(`
      UPDATE memory_jobs SET status = 'pending', updated_at = ? WHERE status = 'running'
    `).run(nowMs());
  }

  claimMemoryJob() {
    const now = nowMs();
    return this.tx(() => {
      const job = this.db.prepare(`
        SELECT * FROM memory_jobs WHERE status = 'pending'
        ORDER BY created_at ASC, rowid ASC LIMIT 1
      `).get();
      if (!job) return null;
      this.db.prepare(`
        UPDATE memory_jobs
        SET status = 'running', attempts = attempts + 1, started_at = ?, updated_at = ?
        WHERE id = ? AND status = 'pending'
      `).run(now, now, job.id);
      return this.db.prepare('SELECT * FROM memory_jobs WHERE id = ?').get(job.id);
    });
  }

  finishMemoryJob(jobId, { error = null, status = null } = {}) {
    if (typeof jobId !== 'string' || jobId === '') return null;
    const finalStatus = status ?? (error ? 'error' : 'done');
    const now = nowMs();
    this.db.prepare(`
      UPDATE memory_jobs SET status = ?, error = ?, finished_at = ?, updated_at = ? WHERE id = ?
    `).run(finalStatus, error ? String(error) : null, now, now, jobId);
    return this.db.prepare('SELECT * FROM memory_jobs WHERE id = ?').get(jobId) ?? null;
  }

  listMemoryJobs(payload = {}) {
    const limit = Number.isInteger(payload.limit) ? Math.max(1, Math.min(100, payload.limit)) : 20;
    const where = [];
    const params = [];
    if (typeof payload.projectId === 'string' && payload.projectId.trim() !== '') {
      where.push('project_id = ?');
      params.push(payload.projectId.trim());
    }
    if (typeof payload.sessionId === 'string' && payload.sessionId.trim() !== '') {
      where.push('session_id = ?');
      params.push(payload.sessionId.trim());
    }
    const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const jobs = this.db.prepare(`
      SELECT * FROM memory_jobs ${clause} ORDER BY created_at DESC, rowid DESC LIMIT ?
    `).all(...params, limit);
    const countRows = this.db.prepare('SELECT status, COUNT(*) AS n FROM memory_jobs GROUP BY status').all();
    const counts = { pending: 0, running: 0, done: 0, error: 0 };
    for (const row of countRows) counts[row.status] = row.n;
    return { jobs, counts };
  }

  async setProjectMemoryPolicy(payload = {}) {
    const projectId = typeof payload.projectId === 'string' ? payload.projectId.trim() : '';
    if (!projectId) throw new TaskCoreError('invalid_request', 'projectId is required');
    const policy = clampText(payload.memoryPolicy, 20);
    if (!['hybrid', 'manual', 'auto'].includes(policy)) {
      throw new TaskCoreError('invalid_request', 'Unknown memory policy');
    }
    const project = this.getProjectRow(projectId);
    if (!project) throw new TaskCoreError('project_not_found', 'Project was not found');
    const settings = { ...parseProjectSettings(project.settings_json), memoryPolicy: policy };
    this.db.prepare('UPDATE projects SET settings_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(settings),
      nowMs(),
      projectId,
    );
    return this.projectView(this.getProjectRow(projectId));
  }

  memorySessionState(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') {
      return { session_id: sessionId, last_seq: -1, last_extracted_at: null, last_error: null, updated_at: null };
    }
    return this.db.prepare('SELECT * FROM memory_sessions WHERE session_id = ?').get(sessionId) ?? {
      session_id: sessionId,
      last_seq: -1,
      last_extracted_at: null,
      last_error: null,
      updated_at: null,
    };
  }

  saveMemorySessionState({ sessionId, lastSeq, lastExtractedAt = null, lastError = null, now = nowMs() }) {
    this.db.prepare(`
      INSERT INTO memory_sessions (session_id, last_seq, last_extracted_at, last_error, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        last_seq = excluded.last_seq,
        last_extracted_at = excluded.last_extracted_at,
        last_error = excluded.last_error,
        updated_at = excluded.updated_at
    `).run(sessionId, lastSeq, lastExtractedAt, lastError, now);
    return this.memorySessionState(sessionId);
  }

  relationView(row) {
    if (!row) return null;
    return {
      id: row.id,
      projectId: row.project_id,
      fromTaskId: row.from_task_id,
      toTaskId: row.to_task_id,
      type: row.type,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  hasTaskRelationPath(fromTaskId, toTaskId, type, projectId) {
    if (fromTaskId === toTaskId) return true;
    const rows = this.db.prepare(`
      SELECT from_task_id, to_task_id FROM task_relations WHERE project_id = ? AND type = ?
    `).all(projectId, type);
    const edges = new Map();
    for (const row of rows) {
      if (!edges.has(row.from_task_id)) edges.set(row.from_task_id, []);
      edges.get(row.from_task_id).push(row.to_task_id);
    }
    const stack = [fromTaskId];
    const seen = new Set();
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === toTaskId) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      for (const next of edges.get(current) ?? []) stack.push(next);
    }
    return false;
  }

  async addTaskRelation(payload = {}) {
    let fromTaskId = typeof payload.fromTaskId === 'string' ? payload.fromTaskId.trim() : '';
    let toTaskId = typeof payload.toTaskId === 'string' ? payload.toTaskId.trim() : '';
    const type = clampText(payload.type, 40);
    if (!fromTaskId || !toTaskId) throw new TaskCoreError('invalid_request', 'fromTaskId and toTaskId are required');
    if (!TASK_RELATION_TYPES.has(type)) throw new TaskCoreError('invalid_request', 'Unknown task relation type');
    if (fromTaskId === toTaskId) throw new TaskCoreError('invalid_relation', 'A task cannot relate to itself');
    if (type === 'relates_to' && fromTaskId > toTaskId) [fromTaskId, toTaskId] = [toTaskId, fromTaskId];
    const from = this.getTaskRow(fromTaskId);
    const to = this.getTaskRow(toTaskId);
    if (!from || !to) throw new TaskCoreError('task_not_found', 'Task was not found');
    if (from.project_id !== to.project_id) {
      throw new TaskCoreError('invalid_relation', 'Tasks must belong to the same project');
    }
    const existing = this.db.prepare(`
      SELECT * FROM task_relations WHERE from_task_id = ? AND to_task_id = ? AND type = ?
    `).get(fromTaskId, toTaskId, type);
    if (existing) return { relation: this.relationView(existing), duplicate: true };
    if (type === 'parent_of') {
      const parent = this.db.prepare(`
        SELECT * FROM task_relations WHERE to_task_id = ? AND type = 'parent_of'
      `).get(toTaskId);
      if (parent) throw new TaskCoreError('task_already_has_parent', 'This task already has a parent task');
    }
    if (type !== 'relates_to' && this.hasTaskRelationPath(toTaskId, fromTaskId, type, from.project_id)) {
      throw new TaskCoreError('relation_cycle', 'This relation would create a cycle');
    }
    const id = uid('rel');
    const now = nowMs();
    this.tx(() => {
      this.db.prepare(`
        INSERT INTO task_relations (id, project_id, from_task_id, to_task_id, type, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, from.project_id, fromTaskId, toTaskId, type, now, now);
      this.recordTaskEvent(fromTaskId, from.project_id, 'relation_added', 'user', {
        relationId: id,
        type,
        fromTaskId,
        toTaskId,
      }, now);
    });
    const row = this.db.prepare('SELECT * FROM task_relations WHERE id = ?').get(id);
    this.notifyMemoryChanged({ projectId: from.project_id, taskId: fromTaskId });
    this.notifyMemoryChanged({ projectId: from.project_id, taskId: toTaskId });
    return { relation: this.relationView(row) };
  }

  async removeTaskRelation(payload = {}) {
    const relationId = typeof payload.relationId === 'string' ? payload.relationId : '';
    if (!relationId) throw new TaskCoreError('invalid_request', 'relationId is required');
    const row = this.db.prepare('SELECT * FROM task_relations WHERE id = ?').get(relationId);
    if (!row) return { removed: false };
    const now = nowMs();
    this.tx(() => {
      this.db.prepare('DELETE FROM task_relations WHERE id = ?').run(relationId);
      this.recordTaskEvent(row.from_task_id, row.project_id, 'relation_removed', 'user', {
        relationId,
        type: row.type,
        fromTaskId: row.from_task_id,
        toTaskId: row.to_task_id,
      }, now);
    });
    this.notifyMemoryChanged({ projectId: row.project_id, taskId: row.from_task_id });
    this.notifyMemoryChanged({ projectId: row.project_id, taskId: row.to_task_id });
    return { removed: true, relation: this.relationView(row) };
  }

  ensureProjectForWorkspace(workspaceId, now = nowMs()) {
    if (typeof workspaceId === 'string' && workspaceId.trim() !== '') {
      const workspace = this.workspaceRegistry?.get?.(workspaceId.trim());
      if (workspace) return this.ensureWorkspaceProject(workspace, now);
    }
    return this.ensureInbox(now);
  }

  async createAutomationTask({ title, projectId, workspaceId } = {}) {
    const name = clampText(title, 200);
    if (!name) throw new TaskCoreError('invalid_request', 'Task title is required');
    const pid = await this.resolveProjectId(projectId);
    const project = this.getProjectRow(pid);
    if (!project) throw new TaskCoreError('project_not_found', 'Project was not found');
    const now = nowMs();
    const id = uid('task');
    const workspace = typeof workspaceId === 'string' && workspaceId.trim() !== ''
      ? workspaceId.trim()
      : project.default_workspace_id ?? null;
    this.tx(() => {
      this.db.prepare(`
        INSERT INTO tasks
          (id, project_id, workspace_id, title, goal, acceptance, phase, priority, due_at,
           lifecycle, review_state, completed_by, source, source_session_id,
           created_at, updated_at, completed_at, archived_at)
        VALUES (?, ?, ?, ?, '', '', NULL, NULL, NULL, 'planned', 'unreviewed', NULL, 'automation', NULL, ?, ?, NULL, NULL)
      `).run(id, pid, workspace, name, now, now);
      this.recordTaskEvent(id, pid, 'created', 'system', { automation: true }, now);
    });
    return this.taskViewForId(id);
  }

  getAutomation(scheduleId) {
    if (typeof scheduleId !== 'string' || scheduleId === '') return null;
    return this.db.prepare('SELECT * FROM automations WHERE schedule_id = ?').get(scheduleId) ?? null;
  }

  upsertAutomation(input = {}) {
    const scheduleId = typeof input.scheduleId === 'string' ? input.scheduleId.trim() : '';
    if (!scheduleId) throw new TaskCoreError('invalid_request', 'scheduleId is required');
    const taskId = typeof input.taskId === 'string' ? input.taskId.trim() : '';
    if (!taskId) throw new TaskCoreError('invalid_request', 'taskId is required');
    const title = clampText(input.title, 200) || scheduleId;
    const kind = clampText(input.kind, 40) || null;
    const rule = typeof input.rule === 'string' && input.rule.trim() !== '' ? clampText(input.rule, 1000) : null;
    const scheduledAt = clampText(input.scheduledAt, 80) || null;
    const status = clampText(input.status, 40) || 'active';
    const targetKind = clampText(input.targetKind, 40) || null;
    const targetSessionId = clampText(input.targetSessionId, 200) || null;
    const lastSessionId = clampText(input.lastSessionId, 200) || null;
    const lastDeliveryAt = clampText(input.lastDeliveryAt, 80) || null;
    const now = nowMs();
    const existing = this.getAutomation(scheduleId);
    this.tx(() => {
      if (existing) {
        this.db.prepare(`
          UPDATE automations SET
            task_id = ?, title = ?, kind = ?, rule = ?, scheduled_at = ?, status = ?,
            target_kind = ?, target_session_id = ?, last_session_id = ?, last_delivery_at = ?,
            last_sync_at = ?, updated_at = ?
          WHERE schedule_id = ?
        `).run(taskId, title, kind, rule, scheduledAt, status, targetKind, targetSessionId, lastSessionId, lastDeliveryAt, now, now, scheduleId);
      } else {
        this.db.prepare(`
          INSERT INTO automations
            (schedule_id, task_id, title, kind, rule, scheduled_at, status, target_kind,
             target_session_id, last_session_id, last_delivery_at, last_sync_at, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(scheduleId, taskId, title, kind, rule, scheduledAt, status, targetKind, targetSessionId, lastSessionId, lastDeliveryAt, now, now, now);
      }
    });
    return this.getAutomation(scheduleId);
  }

  markAutomationsMissing(knownIds) {
    const known = new Set(knownIds ?? []);
    const now = nowMs();
    const rows = this.db.prepare('SELECT schedule_id, status FROM automations').all();
    for (const row of rows) {
      if (known.has(row.schedule_id) || row.status === 'missing') continue;
      this.db.prepare(`
        UPDATE automations SET status = 'missing', updated_at = ? WHERE schedule_id = ?
      `).run(now, row.schedule_id);
    }
  }
}
