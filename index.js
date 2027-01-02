/**
 * Host half of dsh-task-bench.
 *
 * Task Core owns the project/task/session-link ledger used by both the
 * Execution Center session panel and Projects & tasks. The browser talks to it through the
 * authenticated `/task-core` route; the same route is also mounted under
 * `/app/task-core` for the Desktop shell.
 */
import { TaskCore, TaskCoreError, resolveTaskCorePath } from './task-core.js';
import { MemoryService } from './memory-service.js';
import { createTaskTools } from './agent-tools.js';
import { AutomationService } from './automation-service.js';

export const name = 'task-core';
export const inject = [
  'webServer',
  'sessionPersistence',
  'sessionQuery',
  'workspaceRegistry',
  'sessionController',
  'sessions',
  'workingDirectory',
];

const MAX_BODY_BYTES = 1024 * 1024;
const ENDPOINT_PATTERN = /^[A-Za-z0-9_$.-]+$/;

function sendJson(res, status, body) {
  if (res.writableEnded || res.destroyed) return;
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
  });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    req.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.pause();
        finish(reject, new TaskCoreError('payload_too_large', 'Request body is too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => finish(resolve, Buffer.concat(chunks).toString('utf8')));
    req.on('error', error => finish(reject, error));
    req.on('aborted', () => finish(reject, new TaskCoreError('request_aborted', 'Request was aborted')));
  });
}

async function dispatch(core, memory, automations, method, payload) {
  switch (method) {
    case 'snapshot':
      if (payload.refresh === true && automations) await automations.sync();
      return await core.snapshot({ refresh: payload.refresh === true });
    case 'sessionInfo':
      return await core.sessionInfo(payload.sessionId);
    case 'createProject':
      return await core.createProject(payload);
    case 'updateProject':
      return await core.updateProject(payload);
    case 'deleteProject':
      return await core.deleteProject(payload);
    case 'createTask':
      return await core.createTask(payload);
    case 'updateTask':
      return await core.updateTask(payload);
    case 'taskAction':
      return await core.taskAction({ ...payload, actor: 'user' });
    case 'startTask':
      return await core.startTask(payload);
    case 'createTaskFromSession':
      return await core.createTaskFromSession(payload);
    case 'linkSession':
      return await core.linkSession(payload);
    case 'unlinkSession':
      return await core.unlinkSession(payload);
    case 'addTaskRelation':
      return await core.addTaskRelation(payload);
    case 'removeTaskRelation':
      return await core.removeTaskRelation(payload);
    case 'syncAutomations':
      return await automations.sync();
    case 'memorySnapshot':
      return { ...(await core.memorySnapshot(payload)), extractor: memory.status(payload.projectId) };
    case 'searchMemory':
      return await core.searchMemory(payload);
    case 'promoteMemoryCandidate':
      return await core.promoteMemoryCandidate(payload);
    case 'promotePendingMemoryCandidates':
      return await core.promotePendingMemoryCandidates(payload);
    case 'rejectMemoryCandidate':
      return await core.rejectMemoryCandidate(payload);
    case 'archiveMemoryItem':
      return await core.archiveMemoryItem(payload);
    case 'updateMemoryItem':
      return await core.updateMemoryItem(payload);
    case 'restoreMemoryItem':
      return await core.restoreMemoryItem(payload);
    case 'buildTaskBrief':
      return await core.buildTaskBrief(payload);
    case 'buildProjectBrief':
      return await core.buildProjectBrief(payload);
    case 'listMemoryJobs':
      return core.listMemoryJobs(payload);
    case 'setProjectMemoryPolicy':
      return await core.setProjectMemoryPolicy(payload);
    case 'requestExtraction':
      return await memory.requestExtraction(payload);
    case 'extractMemory':
      return await memory.requestExtraction({ sessionId: payload.sessionId });
    case 'backfillMemory':
      return await memory.requestExtraction(payload);
    case 'startBackfill':
      return await memory.requestExtraction(payload);
    case 'memoryStatus':
      return {
        extractor: memory.status(payload.projectId),
        memory: (await core.snapshot({ refresh: false })).memory,
      };
    default:
      throw new TaskCoreError('unknown_method', `Unknown Task Core method: ${method}`);
  }
}

function createRouteHandler(core, memory, automations, basePath, log) {
  return async function taskCoreRoute(req, res) {
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST', 'content-type': 'text/plain; charset=utf-8' });
      res.end('POST required');
      return;
    }

    let url;
    try {
      url = new URL(req.url ?? '/', 'http://task-core.invalid');
    } catch {
      res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('invalid request target');
      return;
    }
    const prefix = `${basePath}/`;
    if (!url.pathname.startsWith(prefix)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    const endpoint = url.pathname.slice(prefix.length);
    if (!ENDPOINT_PATTERN.test(endpoint)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }

    let payload;
    try {
      const raw = await readBody(req);
      payload = raw === '' ? {} : JSON.parse(raw);
    } catch (error) {
      sendJson(res, 400, {
        ok: false,
        error: {
          code: error instanceof TaskCoreError ? error.code : 'invalid_json',
          message: error instanceof TaskCoreError ? error.message : 'Request body is not valid JSON',
        },
      });
      return;
    }
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      sendJson(res, 400, { ok: false, error: { code: 'invalid_request', message: 'JSON object payload required' } });
      return;
    }

    try {
      await core.start();
      const value = await dispatch(core, memory, automations, endpoint, payload);
      sendJson(res, 200, { ok: true, value });
    } catch (error) {
      if (!(error instanceof TaskCoreError)) {
        log(`task-core: ${endpoint} failed: ${error?.stack ?? String(error)}`);
      }
      sendJson(res, 200, {
        ok: false,
        error: {
          code: error instanceof TaskCoreError ? error.code : 'internal',
          message: String(error?.message ?? error),
        },
      });
    }
  };
}

export function apply(ctx) {
  const log = message => {
    try {
      ctx.logger?.warn?.(message);
    } catch {
      // Logging must never break Task Core.
    }
  };

  const core = new TaskCore({
    sessionPersistence: ctx.sessionPersistence,
    sessionQuery: ctx.sessionQuery,
    workspaceRegistry: ctx.workspaceRegistry,
    sessionController: ctx.sessionController,
    sessions: ctx.sessions,
    workingDirectory: ctx.workingDirectory,
    statePath: resolveTaskCorePath(),
    log,
  });
  const memory = new MemoryService({
    core,
    sessionQuery: ctx.sessionQuery,
    llm: ctx.get('llm') ?? null,
    resolveRoute: async () => {
      const selection = ctx.get('agentDefaultModel')?.currentSelection?.();
      if (!selection?.provider || !selection?.model) return null;
      return {
        route: {
          provider: selection.provider,
          model: selection.model,
          reasoningEffort: 'low',
        },
      };
    },
    getAgent: sessionId => ctx.get('agents')?.get?.(sessionId) ?? null,
    log,
  });
  const automations = new AutomationService({
    core,
    getSchedule: () => ctx.get('schedule') ?? null,
    log,
  });
  core.onSessionChanged = sessionId => memory.handleSessionChanged(sessionId);
  core.onMemoryChanged = payload => memory.handleMemoryChanged(payload);
  if (ctx.get('llm')) memory.start();
  ctx.inject(['llm'], scope => {
    const llm = scope.get('llm') ?? scope.llm ?? null;
    if (llm) {
      memory.llm = llm;
      memory.start();
      memory.scheduleDrain();
    }
  });

  ctx.effect(() => {
    const disposers = [];
    try {
      for (const basePath of ['/task-core', '/app/task-core']) {
        disposers.push(ctx.webServer.register({
          kind: 'prefix',
          path: basePath,
          auth: 'required',
          handler: createRouteHandler(core, memory, automations, basePath, log),
        }));
      }
    } catch (error) {
      for (const dispose of disposers) {
        try {
          dispose();
        } catch {
          // Keep the original registration failure.
        }
      }
      throw error;
    }

    void core.start()
      .then(() => automations.start())
      .catch(error => log(`task-core: initial start failed: ${error?.stack ?? String(error)}`));

    return () => {
      for (const dispose of disposers) {
        try {
          dispose();
        } catch {
          // The route may already be gone.
        }
      }
      memory.dispose();
      automations.dispose();
      void core.close();
    };
  }, 'task-core: SQLite ledger and routes');

  ctx.effect(() => {
    const offSession = ctx.on('session/event', (session, event) => {
      if (event?.type === 'turn/end' && typeof session?.id === 'string') {
        memory.scheduleSession(session.id);
      }
    });
    const offAgent = ctx.on('agent/created', ({ agent }) => {
      if (agent?.session?.id) void memory.onAgentCreated(agent);
    });
    const offSchedule = ctx.on('schedule/changed', () => automations.scheduleSync());
    const offCreated = ctx.on('session/created', () => automations.scheduleSync());
    return () => {
      if (typeof offSession === 'function') offSession();
      if (typeof offAgent === 'function') offAgent();
      if (typeof offSchedule === 'function') offSchedule();
      if (typeof offCreated === 'function') offCreated();
    };
  }, 'task-core: memory triggers');

  ctx.inject(['schedule'], () => {
    automations.scheduleSync(100);
  });

  ctx.inject(['tools'], scope => {
    const tools = scope.get('tools') ?? scope.tools ?? null;
    if (!tools || typeof tools.register !== 'function') return;
    for (const definition of createTaskTools(core)) {
      try {
        tools.register(definition);
      } catch (error) {
        log(`task-core: could not register tool ${definition.name}: ${error?.message ?? String(error)}`);
      }
    }
  });
}
