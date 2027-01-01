/**
 * Agent-facing tools backed by Task Core. These definitions use only the
 * documented ToolDefinition shape and call the same Host methods as the UI.
 */
import { TaskCoreError } from './task-core.js';

const MEMORY_KINDS = [
  'decision', 'constraint', 'convention', 'fact',
  'failed_approach', 'open_question', 'artifact', 'summary',
];

function fail(error) {
  const wrapped = new Error(String(error?.message ?? error));
  if (error?.code) wrapped.code = error.code;
  throw wrapped;
}

function requireSession(exec) {
  const session = exec?.agent?.session;
  if (!session?.id) throw new Error('This tool requires a session');
  return session;
}

function isSubagent(session) {
  return session?.header?.origin === 'subagent';
}

function jsonOutput(renderValue) {
  return {
    schema: { type: 'object', additionalProperties: true },
    render(_args, value) {
      return [{ type: 'text', text: JSON.stringify(renderValue ? renderValue(value) : value) }];
    },
  };
}

function taskUpdateTool(core) {
  return {
    name: 'task_update',
    description: 'Inspect or update the current Task Core task. Use context to read the linked task and project; create to add a task (optionally linking this session); link_session or unlink_session to manage the session link; update to change task metadata or project; submit_review to move delivered work into the review column for user acceptance; complete to finish directly; reopen or cancel as needed. Prefer submit_review when the user should verify the result. User-only actions such as accepting a reviewed task are not available here.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['context', 'create', 'link_session', 'unlink_session', 'update', 'submit_review', 'complete', 'reopen', 'cancel'],
          description: 'Operation to perform.',
        },
        taskId: { type: 'string', description: 'Target task id. Defaults to the task linked to this session when the action needs one.' },
        sessionId: { type: 'string', description: 'Session id for link_session or unlink_session. Defaults to this session.' },
        title: { type: 'string', description: 'Task title for create or update.' },
        goal: { type: 'string', description: 'Task goal for create or update.' },
        acceptance: { type: 'string', description: 'Acceptance criteria for create or update.' },
        projectId: { type: 'string', description: 'Project id for create or update. Defaults to this session project for create.' },
        linkCurrentSession: { type: 'boolean', description: 'For create: also link this session to the new task. Defaults to false.' },
      },
      required: ['action'],
    },
    output: jsonOutput(),
    async execute(args, exec) {
      try {
        const session = requireSession(exec);
        const sessionId = session.id;
        const action = typeof args.action === 'string' ? args.action : '';
        await core.start();
        const info = await core.sessionInfo(sessionId);
        const currentTaskId = info.task?.id ?? null;
        const currentProjectId = info.project?.id ?? info.session?.projectId ?? null;
        const subagent = isSubagent(session);
        if (action === 'context') {
          return {
            action,
            sessionId,
            session: info.session,
            project: info.project,
            task: info.task,
            role: info.role,
          };
        }
        if (subagent) {
          throw new TaskCoreError('forbidden', 'Subagent sessions cannot update tasks');
        }
        switch (action) {
          case 'create': {
            if (typeof args.title !== 'string' || args.title.trim() === '') {
              throw new TaskCoreError('invalid_request', 'title is required for create');
            }
            if (args.linkCurrentSession === true && core.getTaskLinkForSession(sessionId)) {
              throw new TaskCoreError('session_already_linked', 'This session is already linked to a task');
            }
            const created = await core.createTask({
              title: args.title,
              goal: args.goal,
              acceptance: args.acceptance,
              projectId: args.projectId || currentProjectId || undefined,
              workspaceId: info.session?.workspaceId || undefined,
            });
            let linked = null;
            if (args.linkCurrentSession === true) {
              linked = await core.linkSession({ sessionId, taskId: created.task.id });
            }
            return { action, task: linked?.task ?? created.task, sessionId: linked ? sessionId : null };
          }
          case 'link_session': {
            const taskId = args.taskId || currentTaskId;
            if (!taskId) throw new TaskCoreError('invalid_request', 'taskId is required when this session has no task');
            const targetSession = args.sessionId || sessionId;
            const result = await core.linkSession({ sessionId: targetSession, taskId });
            return { action, task: result.task, sessionId: targetSession };
          }
          case 'unlink_session': {
            const targetSession = args.sessionId || sessionId;
            const result = await core.unlinkSession({ sessionId: targetSession });
            return { action, ...result };
          }
          case 'update': {
            const taskId = args.taskId || currentTaskId;
            if (!taskId) throw new TaskCoreError('invalid_request', 'taskId is required when this session has no task');
            const payload = { taskId };
            if (args.title !== undefined) payload.title = args.title;
            if (args.goal !== undefined) payload.goal = args.goal;
            if (args.acceptance !== undefined) payload.acceptance = args.acceptance;
            if (args.projectId !== undefined) payload.projectId = args.projectId;
            const result = await core.updateTask(payload);
            return { action, task: result.task };
          }
          case 'submit_review':
          case 'complete':
          case 'reopen':
          case 'cancel': {
            const taskId = args.taskId || currentTaskId;
            if (!taskId) throw new TaskCoreError('invalid_request', 'taskId is required when this session has no task');
            const result = await core.taskAction({ taskId, action, actor: 'agent' });
            return { action, task: result.task };
          }
          default:
            throw new TaskCoreError('invalid_request', 'Unknown task_update action');
        }
      } catch (error) {
        fail(error);
      }
    },
  };
}

function taskMemoryTool(core) {
  return {
    name: 'task_memory',
    description: 'Read or add durable task and project memory in Task Core. list returns active memory and pending project proposals for the current project/task; search finds active memory by text; add records a durable decision, constraint, convention, fact, failed approach, open question, artifact, or summary. Task-scope memory is stored immediately. Project-scope additions from an agent become pending candidates unless the project permits automatic promotion. Never store secrets or raw transcripts.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['list', 'search', 'add'], description: 'Operation to perform.' },
        projectId: { type: 'string', description: 'Project to inspect or write. Defaults to this session project.' },
        taskId: { type: 'string', description: 'Task to inspect or write. Defaults to the task linked to this session.' },
        scope: { type: 'string', enum: ['project', 'task'], description: 'Memory scope for list filtering or add.' },
        kind: { type: 'string', enum: MEMORY_KINDS, description: 'Memory kind for add.' },
        topic: { type: 'string', description: 'Short stable topic label for add.' },
        title: { type: 'string', description: 'Short self-contained title for add.' },
        body: { type: 'string', description: 'Self-contained knowledge statement for add.' },
        rationale: { type: 'string', description: 'Why the knowledge matters, for add.' },
        alternatives: { type: 'string', description: 'Other options considered or rejected, for add.' },
        confidence: { type: 'number', description: 'Confidence from 0 to 1, for add.' },
        supersedesId: { type: 'string', description: 'Existing memory id this item replaces, for add.' },
        query: { type: 'string', description: 'Text to search for with action search.' },
        limit: { type: 'integer', description: 'Maximum items to return for search.' },
      },
      required: ['action'],
    },
    output: jsonOutput(),
    async execute(args, exec) {
      try {
        const session = requireSession(exec);
        const sessionId = session.id;
        const action = typeof args.action === 'string' ? args.action : '';
        const subagent = isSubagent(session);
        await core.start();
        const info = await core.sessionInfo(sessionId);
        const currentProjectId = info.project?.id ?? info.session?.projectId ?? null;
        const currentTaskId = info.task?.id ?? null;
        const taskId = args.taskId || currentTaskId || null;
        const projectId = args.projectId || currentProjectId || null;
        if (action === 'list') {
          const snapshot = await core.memorySnapshot({
            projectId: projectId || undefined,
            taskId: taskId || undefined,
          });
          let items = snapshot.items;
          let candidates = snapshot.candidates;
          if (args.scope === 'task') {
            items = items.filter(item => item.scope === 'task');
            candidates = candidates.filter(item => item.scope === 'task');
          } else if (args.scope === 'project') {
            items = items.filter(item => item.scope === 'project');
            candidates = candidates.filter(item => item.scope === 'project');
          }
          return { action, projectId, taskId, items, candidates, counts: { items: items.length, pendingCandidates: candidates.length } };
        }
        if (action === 'search') {
          if (typeof args.query !== 'string' || args.query.trim() === '') {
            throw new TaskCoreError('invalid_request', 'query is required for search');
          }
          const result = await core.searchMemory({
            query: args.query,
            projectId: projectId || undefined,
            taskId: taskId || undefined,
            limit: args.limit,
          });
          return { action, ...result };
        }
        if (action === 'add') {
          if (subagent) throw new TaskCoreError('forbidden', 'Subagent sessions cannot add memory');
          const scope = args.scope === 'task' ? 'task' : 'project';
          if (!projectId && scope === 'project') throw new TaskCoreError('invalid_request', 'projectId is required');
          if (scope === 'task' && !taskId) throw new TaskCoreError('invalid_request', 'taskId is required for task memory');
          if (!MEMORY_KINDS.includes(args.kind)) throw new TaskCoreError('invalid_request', 'kind is required for add');
          if (typeof args.title !== 'string' || args.title.trim() === '') throw new TaskCoreError('invalid_request', 'title is required for add');
          if (typeof args.body !== 'string' || args.body.trim() === '') throw new TaskCoreError('invalid_request', 'body is required for add');
          const result = await core.createMemoryCandidate({
            scope,
            projectId: scope === 'project' ? projectId : undefined,
            taskId: scope === 'task' ? taskId : null,
            kind: args.kind,
            topic: args.topic,
            title: args.title,
            body: args.body,
            rationale: args.rationale,
            alternatives: args.alternatives,
            confidence: args.confidence,
            supersedesId: args.supersedesId,
            sourceSessionId: sessionId,
            evidence: [{ kind: 'agent-tool', sessionId }],
            authority: 'agent',
            createdBy: 'agent',
          });
          return {
            action,
            scope,
            candidate: result.candidate,
            item: result.item,
            autoPromoted: result.autoPromoted === true,
            duplicate: result.duplicate === true,
            note: result.autoPromoted ? 'stored in active memory' : 'pending user approval',
          };
        }
        throw new TaskCoreError('invalid_request', 'Unknown task_memory action');
      } catch (error) {
        fail(error);
      }
    },
  };
}

export function createTaskTools(core) {
  return [taskUpdateTool(core), taskMemoryTool(core)];
}
