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
import { randomUUID } from 'node:crypto';

const DB_VERSION = 1;

const DEFAULT_PROJECT_SETTINGS = Object.freeze({
  autoTaskFromSession: false,
  completionPolicy: 'agent',
  memoryPolicy: 'hybrid',
});

const TASK_LIFECYCLES = new Set(['planned', 'active', 'review', 'done', 'cancelled']);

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

CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_source_session
  ON tasks(source_session_id) WHERE source_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_task_sessions_task ON task_sessions(task_id);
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

export class TaskCore {
  constructor(options = {}) {
    this.sessionPersistence = options.sessionPersistence ?? null;
    this.sessionQuery = options.sessionQuery ?? null;
    this.workspaceRegistry = options.workspaceRegistry ?? null;
    this.sessionController = options.sessionController ?? null;
    this.workingDirectory = options.workingDirectory ?? null;
    this.sessions = options.sessions ?? null;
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
      SELECT ts.task_id, ts.session_id, ts.role, s.title AS session_title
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
    }));
    const primary = [...sessions].reverse().find(session => session.role === 'primary') ?? null;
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
      primarySessionId: primary?.id ?? null,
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
      SELECT ts.task_id, ts.session_id, ts.role, s.title AS session_title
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

    return {
      schemaVersion: DB_VERSION,
      tasks,
      projects,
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
          SELECT ts.task_id, ts.session_id, ts.role, s.title AS session_title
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
        projectSettings(payload.settings),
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
      reviewState: payload.reviewState !== undefined ? payload.reviewState : task.review_state,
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

    const completing = next.lifecycle === 'done' && task.lifecycle !== 'done';
    const reopening = next.lifecycle !== 'done' && task.lifecycle === 'done';
    const completedAt = completing ? now : reopening ? null : task.completed_at;
    const completedBy = completing ? 'user' : reopening ? null : task.completed_by;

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
        next.reviewState,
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
      }
      const eventType = completing ? 'completed' : reopening ? 'reopened' : projectChanged ? 'moved' : 'updated';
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
    await this.ensureSession(sessionId);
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
      // A directly linked parent should bring its subagents with it.
      this.linkChildSessions(sessionId, taskId, now);
      this.recordTaskEvent(taskId, task.project_id, 'linked', 'user', { sessionId }, now);
    });
    return { task: this.taskViewForId(taskId) };
  }
}
