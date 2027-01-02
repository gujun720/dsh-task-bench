/**
 * Automation mapping for Task Core.
 *
 * DSH schedule tasks are not Task Core tasks by themselves. This service
 * keeps a durable mapping from each schedule task to a Task Core task, links
 * the sessions it delivers to that task, and records a compact display copy of
 * the schedule rule. DSH remains the authority for schedule definitions and
 * delivery history.
 */

function describeRule(entry) {
  switch (entry?.kind) {
    case 'rrule':
      return entry.rrule ?? 'rrule';
    case 'cron':
      return `cron ${entry.expression} (${entry.timeZone})`;
    case 'daily':
      return `daily ${entry.time} (${entry.timeZone})`;
    case 'weekly':
      return `weekly ${(entry.weekdays ?? []).join(',')} ${entry.time} (${entry.timeZone})`;
    case 'every':
      return `every ${entry.everySeconds}s`;
    case 'at':
      return `at ${entry.scheduledAt}`;
    case 'after':
      return `after ${entry.afterSeconds}s`;
    default:
      return entry?.kind ?? '';
  }
}

export class AutomationService {
  constructor(options = {}) {
    this.core = options.core;
    this.getSchedule = typeof options.getSchedule === 'function' ? options.getSchedule : () => null;
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.timer = null;
    this.syncing = false;
    this.pending = false;
    this.disposed = false;
    this.lastError = null;
  }

  start() {
    this.scheduleSync(100);
  }

  dispose() {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  scheduleSync(delayMs = 600) {
    if (this.disposed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.sync();
    }, delayMs);
    if (typeof this.timer?.unref === 'function') this.timer.unref();
  }

  async sync() {
    if (this.disposed) return { skipped: 'disposed' };
    if (this.syncing) {
      this.pending = true;
      return { skipped: 'busy' };
    }
    const schedule = this.getSchedule();
    if (!schedule || typeof schedule.catalog !== 'function') {
      return { skipped: 'schedule-unavailable' };
    }
    this.syncing = true;
    let entries = [];
    try {
      entries = await schedule.catalog();
      if (!Array.isArray(entries)) entries = [];
      const known = new Set();
      let failed = 0;
      for (const entry of entries) {
        if (!entry || typeof entry.id !== 'string') continue;
        known.add(entry.id);
        try {
          await this.syncEntry(entry, schedule);
        } catch (error) {
          failed += 1;
          this.lastError = error;
          this.log(`task-core: automation sync failed for ${entry.id}: ${error?.message ?? String(error)}`);
        }
      }
      this.core.markAutomationsMissing(known);
      return { total: entries.length, failed };
    } catch (error) {
      this.lastError = error;
      this.log(`task-core: automation catalog sync failed: ${error?.stack ?? String(error)}`);
      return { error: String(error?.message ?? error) };
    } finally {
      this.syncing = false;
      if (this.pending && !this.disposed) {
        this.pending = false;
        this.scheduleSync(300);
      }
    }
  }

  async readHistory(schedule, scheduleId) {
    if (!schedule || typeof schedule.history !== 'function') return [];
    const records = [];
    let before;
    for (let page = 0; page < 5; page += 1) {
      let result;
      try {
        result = await schedule.history({
          id: scheduleId,
          limit: 100,
          ...(before === undefined ? {} : { before }),
        });
      } catch {
        break;
      }
      if (!result || !Array.isArray(result.records)) break;
      records.push(...result.records);
      if (!result.nextBefore) break;
      before = result.nextBefore;
    }
    return records;
  }

  async syncEntry(entry, schedule) {
    const target = entry.target ?? null;
    const sessionIds = new Set();
    if (target && (target.kind === 'session' || target.kind === 'new_once') && typeof target.sessionId === 'string') {
      sessionIds.add(target.sessionId);
    }
    if (typeof entry.lastDelivery?.targetSessionId === 'string') {
      sessionIds.add(entry.lastDelivery.targetSessionId);
    }
    if (target?.kind === 'new') {
      const records = await this.readHistory(schedule, entry.id);
      for (const record of records) {
        if (typeof record?.targetSessionId === 'string') sessionIds.add(record.targetSessionId);
      }
    }

    const sessions = [];
    for (const sessionId of sessionIds) {
      try {
        const row = await this.core.ensureSession(sessionId);
        if (row) sessions.push(row);
      } catch {
        // A reserved new_once target may not have delivered yet.
      }
    }

    let mapping = this.core.getAutomation(entry.id);
    let taskId = mapping?.task_id ?? null;
    let task = taskId ? this.core.getTaskRow(taskId) : null;
    if (!task) taskId = null;
    if (!taskId) {
      for (const session of sessions) {
        const link = this.core.getTaskLinkForSession(session.id);
        if (link?.task_id) {
          const linked = this.core.getTaskRow(link.task_id);
          if (linked) {
            taskId = linked.id;
            task = linked;
            break;
          }
        }
      }
    }
    if (!taskId) {
      const workspaceId = typeof target?.create?.workspaceId === 'string' ? target.create.workspaceId : null;
      let projectId = workspaceId ? this.core.ensureProjectForWorkspace(workspaceId) : null;
      if (!projectId) projectId = sessions.find(session => session.project_id)?.project_id ?? null;
      if (!projectId) projectId = this.core.ensureInbox();
      const created = await this.core.createAutomationTask({
        title: entry.title,
        projectId,
        workspaceId: workspaceId ?? undefined,
      });
      taskId = created.id;
      task = this.core.getTaskRow(taskId);
    }

    for (const session of sessions) {
      if (session.origin === 'subagent') continue;
      if (this.core.getTaskLinkForSession(session.id)) continue;
      try {
        await this.core.linkSession({ sessionId: session.id, taskId });
      } catch (error) {
        this.log(`task-core: could not link automation session ${session.id}: ${error?.message ?? String(error)}`);
      }
    }

    const lastSessionId = typeof entry.lastDelivery?.targetSessionId === 'string'
      ? entry.lastDelivery.targetSessionId
      : target?.kind === 'session'
        ? target.sessionId ?? null
        : null;

    this.core.upsertAutomation({
      scheduleId: entry.id,
      taskId,
      title: entry.title,
      kind: entry.kind ?? null,
      rule: describeRule(entry),
      scheduledAt: entry.scheduledAt ?? null,
      status: entry.status ?? 'active',
      targetKind: target?.kind ?? null,
      targetSessionId: typeof target?.sessionId === 'string' ? target.sessionId : null,
      lastSessionId,
      lastDeliveryAt: entry.lastDelivery?.deliveredAt ?? null,
    });
  }
}
