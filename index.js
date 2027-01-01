/**
 * Host half of dsh-task-bench.
 *
 * Task Core owns the project/task/session-link ledger used by both the Task
 * Bench session panel and the Task Board. The browser talks to it through the
 * authenticated `/task-core` route; the same route is also mounted under
 * `/app/task-core` for the Desktop shell.
 */
import { TaskCore, TaskCoreError, resolveTaskCorePath } from './task-core.js';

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

async function dispatch(core, method, payload) {
  switch (method) {
    case 'snapshot':
      return await core.snapshot({ refresh: payload.refresh === true });
    case 'sessionInfo':
      return await core.sessionInfo(payload.sessionId);
    case 'createProject':
      return await core.createProject(payload);
    case 'createTask':
      return await core.createTask(payload);
    case 'updateTask':
      return await core.updateTask(payload);
    case 'startTask':
      return await core.startTask(payload);
    case 'createTaskFromSession':
      return await core.createTaskFromSession(payload);
    case 'linkSession':
      return await core.linkSession(payload);
    default:
      throw new TaskCoreError('unknown_method', `Unknown Task Core method: ${method}`);
  }
}

function createRouteHandler(core, basePath, log) {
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
      const value = await dispatch(core, endpoint, payload);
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

  ctx.effect(() => {
    const disposers = [];
    try {
      for (const basePath of ['/task-core', '/app/task-core']) {
        disposers.push(ctx.webServer.register({
          kind: 'prefix',
          path: basePath,
          auth: 'required',
          handler: createRouteHandler(core, basePath, log),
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

    void core.start();

    return () => {
      for (const dispose of disposers) {
        try {
          dispose();
        } catch {
          // The route may already be gone.
        }
      }
      void core.close();
    };
  }, 'task-core: SQLite ledger and routes');
}
