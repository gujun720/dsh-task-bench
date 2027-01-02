window.__ModuleLoader__.load({
  id: 'dsh-task-bench',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    const NS = 'dsh.task-bench';
    const PANEL_ID = 'workbench';
    const CHANNEL_RE = /^(飞书|微信|钉钉|企业微信|企微|QQ|Slack|Telegram|Discord|WhatsApp|iMessage|Matrix)\s*·\s*/;
    const UNREAD_KEY = 'dsh-task-bench.unread.v1';
    const LEGACY_UNREAD_KEY = 'dsh-workbench.unread.v1';
    const TASK_BOARD_PANEL = 'task-board';
    const TASK_CORE_CHANNEL = '/task-core';
    const TASK_BOARD_LIFECYCLES = ['planned', 'active', 'review', 'done'];
    let taskBoardRuntime = null;

    async function coreCall(method, payload) {
      const origin = globalThis.location && typeof globalThis.location.origin === 'string'
        ? globalThis.location.origin
        : '';
      const response = await globalThis.fetch(`${origin}${TASK_CORE_CHANNEL}/${method}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload || {}),
      });
      let body = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      if (!response.ok) {
        const error = new Error(body?.error?.message || `Task Core HTTP ${response.status}`);
        if (body?.error?.code) error.code = body.error.code;
        throw error;
      }
      if (!body || body.ok !== true) {
        const error = new Error(body?.error?.message || 'Task Core request failed');
        if (body?.error?.code) error.code = body.error.code;
        throw error;
      }
      return body.value;
    }

    function lifecycleLabel(t, lifecycle) {
      switch (lifecycle) {
        case 'planned': return t('lifecyclePlanned');
        case 'active': return t('lifecycleActive');
        case 'review': return t('lifecycleReview');
        case 'done': return t('lifecycleDone');
        case 'cancelled': return t('lifecycleCancelled');
        default: return lifecycle || '';
      }
    }

    function sessionCountLabel(t, count) {
      return count === 1 ? t('taskSessionCountOne') : t('taskSessionCount', { n: count || 0 });
    }

    function memoryKindLabel(t, kind) {
      switch (kind) {
        case 'decision': return t('memoryKindDecision');
        case 'constraint': return t('memoryKindConstraint');
        case 'convention': return t('memoryKindConvention');
        case 'fact': return t('memoryKindFact');
        case 'failed_approach': return t('memoryKindFailedApproach');
        case 'open_question': return t('memoryKindOpenQuestion');
        case 'artifact': return t('memoryKindArtifact');
        case 'summary': return t('memoryKindSummary');
        default: return kind || '';
      }
    }

    const MEMORY_KIND_VALUES = [
      'decision', 'constraint', 'convention', 'fact',
      'failed_approach', 'open_question', 'artifact', 'summary',
    ];

    function relationTypeLabel(t, type) {
      switch (type) {
        case 'depends_on': return t('relationDependsOn');
        case 'parent_of': return t('relationParentOf');
        case 'relates_to': return t('relationRelatesTo');
        default: return type || '';
      }
    }

    function memoryPolicyLabel(t, policy) {
      switch (policy) {
        case 'auto': return t('memoryPolicyAuto');
        case 'manual': return t('memoryPolicyManual');
        default: return t('memoryPolicyHybrid');
      }
    }

    function automationStatusLabel(t, status) {
      switch (status) {
        case 'active': return t('automationStatusActive');
        case 'paused': return t('automationStatusPaused');
        case 'ended': return t('automationStatusEnded');
        case 'missing': return t('automationStatusMissing');
        default: return status || '';
      }
    }

    function automationTargetLabel(t, kind) {
      switch (kind) {
        case 'session': return t('automationTargetSession');
        case 'new_once': return t('automationTargetNewOnce');
        case 'new': return t('automationTargetNew');
        default: return t('automationTargetUnknown');
      }
    }

    function reviewStateLabel(t, state) {
      switch (state) {
        case 'accepted': return t('reviewAccepted');
        case 'rejected': return t('reviewRejected');
        case 'unreviewed': return t('reviewUnreviewed');
        default: return '';
      }
    }

    function projectTaskCountLabel(t, count) {
      return count === 1 ? t('projectTaskCountOne') : t('projectTaskCount', { n: count });
    }

    function projectAutomationCountLabel(t, count) {
      return count === 1 ? t('projectAutomationCountOne') : t('projectAutomationCount', { n: count });
    }

    function projectStatusLabel(t, status) {
      switch (status) {
        case 'paused': return t('projectStatusPaused');
        case 'completed': return t('projectStatusCompleted');
        case 'archived': return t('projectStatusArchived');
        default: return t('projectStatusActive');
      }
    }

    function taskMatchesQuery(task, query) {
      if (!query) return true;
      const haystack = [
        task.title,
        task.goal,
        task.acceptance,
        task.projectName,
        task.primarySessionTitle,
        ...(task.sessions || []).map(function (session) { return session.title; }),
      ].filter(Boolean).join('\n').toLowerCase();
      return haystack.includes(query);
    }

    function projectOwnMatchesQuery(project, query) {
      if (!query) return true;
      const own = [project.name, project.objective, project.background].filter(Boolean).join('\n').toLowerCase();
      return own.includes(query);
    }

    function projectMatchesQuery(project, query, tasks) {
      if (!query) return true;
      if (projectOwnMatchesQuery(project, query)) return true;
      return (tasks || []).some(function (task) {
        return task.projectId === project.id && taskMatchesQuery(task, query);
      });
    }

    function formatDateValue(value) {
      if (value === null || value === undefined || value === '') return '';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return String(value);
      return date.toLocaleDateString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit' });
    }

    function formatDateTimeValue(value) {
      if (value === null || value === undefined || value === '') return '';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return String(value);
      return date.toLocaleString(undefined, {
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
      });
    }

    function dateInputValue(value) {
      if (!Number.isFinite(value) || value <= 0) return '';
      const date = new Date(value);
      const pad = number => String(number).padStart(2, '0');
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    }

    function parseDateInputValue(value) {
      if (typeof value !== 'string' || value.trim() === '') return null;
      const timestamp = new Date(`${value.trim()}T00:00:00`).getTime();
      return Number.isFinite(timestamp) ? timestamp : null;
    }

    const EMPTY = Object.freeze({
      phase: 'loading',
      rows: [],
      pending: [],
      recent: [],
      unread: [],
      recentTotal: 0,
      unreadTotal: 0,
      error: null,
      notice: null,
    });

    const zh = {
      panel: '执行中心',
      title: '执行中心',
      newTask: '新会话',
      newTaskFailed: '新建会话失败',
      subtitle: '{running} 个进行中 · {pending} 个待处理 · {unread} 个未读完成',
      running: '进行中',
      pending: '待处理',
      recent: '最近完成',
      unread: '未读',
      all: '全部',
      recentHint: '按完成时间倒序',
      noUnread: '没有未读完成',
      noUnreadHint: '后台跑完、你还没打开的任务会出现在这里',
      viewAll: '查看全部',
      loadMore: '加载更多',
      refresh: '刷新',
      open: '打开',
      stop: '停止',
      handle: '处理',
      viewOutput: '查看输出',
      emptyRunning: '当前没有进行中的会话',
      emptyRunningHint: '有新任务开始后会出现在这里',
      emptyPending: '没有待处理事项',
      emptyPendingHint: '有审批或提问时会出现在这里',
      emptyRecent: '还没有完成记录',
      emptyRecentHint: '任务结束后会出现在这里',
      loading: '正在读取会话…',
      loadingFailed: '读取会话失败',
      waitingApproval: '等待你审批',
      waitingQuestion: '等待你选择',
      waitingOther: '等待你处理',
      blockedLine: '已暂停，等待你的决定',
      runningLine: '正在运行',
      updated: '更新于 {time}',
      justNow: '刚刚',
      minutesAgo: '{n} 分钟前',
      hoursAgo: '{n} 小时前',
      dateAt: '{m}月{d}日 {hh}:{mm}',
      waitJustNow: '刚刚',
      waitMinutes: '{n} 分钟',
      waitHours: '{n} 小时 {m} 分钟',
      stopped: '已停止当前任务',
      stopFailed: '停止失败',
      refreshFailed: '刷新失败',
      noOutput: '本轮没有文本输出',
      loadingOutput: '正在读取输出…',
      pendingFoot: '打开会话后作答',
      sourceWeb: 'Web',
      ungrouped: '未分组',
      taskBoard: '任务和项目',
      taskBoardSubtitle: '{total} 个任务 · {planned} 待开始 · {active} 进行中 · {review} 待验收 · {done} 已完结',
      newProject: '新建项目',
      editProject: '编辑项目',
      newBoardTask: '新建任务',
      allProjects: '全部项目',
      project: '项目',
      projectName: '项目名称',
      projectObjective: '目标',
      projectBackground: '背景信息',
      defaultWorkspace: '默认工作区',
      noWorkspace: '不绑定工作区',
      create: '创建',
      cancel: '取消',
      close: '关闭',
      createProject: '创建项目',
      createTask: '创建任务',
      createAndStart: '创建并启动',
      saveForLater: '保存为待开始',
      edit: '编辑',
      editTask: '编辑任务',
      save: '保存',
      taskTitle: '任务标题',
      taskGoal: '任务目的',
      taskAcceptance: '验收标准',
      start: '开始',
      openSession: '打开会话',
      complete: '完成',
      reopen: '重新打开',
      taskBoardError: '任务和项目加载失败',
      taskBoardImportedHint: '已导入 {n} 个历史任务',
      startFailed: '启动任务失败',
      taskMoved: '已移动到项目：{project}',
      projectUpdated: '项目已更新',
      archiveProject: '归档项目',
      unarchiveProject: '取消归档',
      deleteProject: '删除项目',
      projectStatus: '项目状态',
      projectStatusActive: '进行中',
      projectStatusPaused: '已暂停',
      projectStatusCompleted: '已完成',
      projectStatusArchived: '已归档',
      showArchived: '显示已归档',
      projectArchived: '项目已归档',
      projectUnarchived: '项目已取消归档',
      projectDeleted: '项目已删除',
      projectDeletedWithTasks: '项目已删除，{n} 个任务已移到 Inbox',
      deleteProjectWarning: '删除项目无法恢复。项目下的任务和会话会移到 Inbox；项目级记忆、任务关系、工作区映射和项目设置会被删除。',
      deleteProjectTasksNote: '这个项目有 {n} 个任务，会一并移到 Inbox。',
      deleteProjectConfirm: '确认删除',
      createFailed: '创建失败',
      linkFailed: '关联失败',
      updateFailed: '操作失败',
      openFailed: '打开会话失败',
      taskUnassigned: '未归属',
      linkExistingTask: '关联已有任务',
      openTaskBoard: '打开任务和项目',
      sessionTask: '会话归属',
      currentProject: '当前项目',
      currentTask: '当前任务',
      subagentTaskNote: '子 Agent 会话继承父会话的任务',
      noLinkableTasks: '暂无可关联的任务',
      loadingTasks: '正在读取任务…',
      noTasks: '暂无任务',
      noTasksForProject: '这个项目还没有任务',
      taskSessionCount: '{n} 个会话',
      taskSessionCountOne: '1 个会话',
      taskChip: '任务归属',
      noLinkedSession: '未关联会话',
      taskSessions: '任务会话',
      linkedSessions: '已关联会话',
      linkExistingSession: '关联已有会话',
      linkSessionAction: '关联会话',
      createSessionAndLink: '新建会话并关联',
      noLinkedSessions: '还没有关联会话',
      noLinkableSessions: '没有可关联的会话',
      sessionRolePrimary: '主会话',
      sessionRoleSubagent: '子 Agent',
      unnamedSession: '未命名会话',
      submitReview: '提交验收',
      accept: '验收通过',
      sendBack: '退回',
      unlink: '移出',
      unlinkTask: '移出当前任务',
      newTaskSessionHint: '创建后可在任务卡上关联已有会话，或直接开始一个新会话。',
      searchSessions: '搜索会话',
      memory: '记忆',
      memoryTitle: '项目与任务记忆',
      memoryPendingSection: '待确认',
      memoryActiveSection: '已沉淀',
      memoryApprove: '采纳',
      memoryReject: '忽略',
      memoryArchive: '归档',
      memoryNoPending: '没有待确认的记忆',
      memoryNoActive: '还没有已沉淀的记忆',
      memorySearchPlaceholder: '搜索记忆',
      memoryFilterKind: '类型',
      memoryFilterScope: '范围',
      memoryFilterAll: '全部',
      memoryShowArchived: '显示已归档',
      memoryArchivedSection: '已归档',
      memoryNoArchived: '没有已归档的记忆',
      memoryRestore: '恢复',
      memoryPinned: '已置顶',
      memoryPin: '置顶',
      memoryUnpin: '取消置顶',
      memoryImportance: '重要度',
      memoryImportanceHint: '重要度 0-5，越大越优先进入 Brief。',
      memoryEdit: '编辑',
      memoryEditTitle: '编辑记忆',
      memoryEditRequired: '记忆标题和内容不能为空',
      memoryFieldTitle: '标题',
      memoryFieldBody: '内容',
      memoryFieldRationale: '原因',
      memoryFieldAlternatives: '备选方案',
      memoryBriefPreview: 'Brief 预览',
      memoryBriefTarget: '预览目标',
      memoryBriefProject: '项目 Brief（未关联会话）',
      memoryBriefChooseProject: '选择单个项目后可预览 Brief',
      memoryBriefRefresh: '刷新预览',
      memoryBriefSummary: '项目记忆 {projectSelected}/{projectLimit}（共 {projectTotal} 条），任务记忆 {taskSelected}/{taskLimit}（共 {taskTotal} 条）',
      memoryBriefSummaryProject: '项目记忆 {projectSelected}/{projectLimit}（共 {projectTotal} 条）',
      memoryBriefText: '查看 Brief 文本',
      memoryBriefIncluded: '进入 Brief #{n}',
      memoryBriefExcluded: '未进入 Brief',
      memoryBriefSortHint: '排序：置顶 > 重要度 > 更新时间',
      memoryScopeProject: '项目',
      memoryScopeTask: '任务',
      memoryKindDecision: '决策',
      memoryKindConstraint: '约束',
      memoryKindConvention: '约定',
      memoryKindFact: '事实',
      memoryKindFailedApproach: '失败尝试',
      memoryKindOpenQuestion: '待解决问题',
      memoryKindArtifact: '产物',
      memoryKindSummary: '摘要',
      memoryExtract: '扫描历史会话',
      memoryExtracting: '正在扫描 {processed}/{total}',
      memoryExtractStarted: '已开始扫描 {total} 个会话',
      memoryExtractFailed: '扫描历史记忆失败',
      memoryExtractEmpty: '没有可扫描的已关联会话',
      memoryConfidence: '置信度 {n}%',
      memoryScanning: '扫描中…',
      memoryPolicyLabel: '项目记忆策略',
      memoryPolicyHybrid: '混合（项目候选需确认）',
      memoryPolicyAuto: '自动采纳',
      memoryPolicyManual: '全部人工确认',
      memoryPolicyHint: '任务记忆会自动采纳；项目记忆按此策略处理（新项目默认自动采纳）。',
      viewBoard: '状态',
      viewProjects: '项目',
      projectListTitle: '项目',
      searchPlaceholder: '搜索任务或项目',
      clearSearch: '清除搜索',
      searchNoResults: '没有匹配的任务或项目',
      searchMatchTasks: '匹配 {n} 个任务',
      searchMatchProjects: '匹配 {n} 个项目',
      projectTimeline: '时间线',
      projectTimelineHint: '按任务创建/截止日期排列',
      projectOverviewHint: '查看所有项目的目标、背景、进度和自动化',
      backToProject: '返回项目',
      projectDetail: '项目详情',
      taskDetail: '任务详情',
      details: '详情',
      openProject: '打开项目',
      projectTaskList: '任务列表',
      projectNoObjective: '未填写项目目标',
      projectNoBackground: '未填写背景信息',
      projectAutomationCount: '{n} 个自动化任务',
      projectAutomationCountOne: '1 个自动化任务',
      taskNoGoal: '未填写任务目的',
      taskNoAcceptance: '未填写验收标准',
      taskDetailNoRelations: '这个任务还没有关系',
      reviewHint: '提交验收后任务进入待验收；Agent 也可以在会话中调用 task_update 的 submit_review。验收和退回由你确认。',
      manageSessions: '管理会话',
      reviewLabel: '验收',
      reviewUnreviewed: '未验收',
      reviewAccepted: '已验收',
      reviewRejected: '已退回',
      projectRelations: '任务关系',
      projectAutomations: '自动化任务',
      projectNoTasks: '这个项目还没有任务',
      projectNoRelations: '还没有任务关系。可以添加依赖、上下级或相关关系。',
      projectNoAutomations: '这个项目没有自动化任务',
      projectTaskCount: '{n} 个任务',
      projectTaskCountOne: '1 个任务',
      timelineCreated: '创建 {date}',
      timelineDue: '截止 {date}',
      timelineCompleted: '完成 {date}',
      timelineUpdated: '更新 {date}',
      timelineNoDate: '未设置日期',
      relationType: '关系',
      relationDependsOn: '依赖',
      relationRelatesTo: '相关',
      relationParentOf: '包含',
      relationFrom: '起始任务',
      relationTo: '目标任务',
      relationAdd: '添加关系',
      relationRemove: '移除关系',
      relationSelf: '不能创建与自身的关系',
      relationNeedTwoTasks: '至少需要两个任务才能添加关系',
      automationBadge: '自动化',
      automationStatusActive: '运行中',
      automationStatusPaused: '已暂停',
      automationStatusEnded: '已结束',
      automationStatusMissing: '来源已删除',
      automationNextRun: '下次运行 {date}',
      automationLastRun: '上次运行 {date}',
      automationTargetSession: '固定会话',
      automationTargetNewOnce: '首次新建后复用',
      automationTargetNew: '每次新建会话',
      automationTargetUnknown: '未指定会话',
      automationLinkedTask: '归属任务',
      automationSessions: '{n} 个主会话',
      automationSessionOne: '1 个主会话',
      automationNoSession: '尚无运行会话',
      automationOpenLast: '打开最近会话',
      dueDate: '截止日期',
      clearDueDate: '清除日期',
      primarySessionsSection: '主会话',
      subagentSessionsSection: '子 Agent（{n}）',
      taskTitleRequired: '请填写任务标题',
      projectNameRequired: '请填写项目名称',
      lifecyclePlanned: '待开始',
      lifecycleActive: '进行中',
      lifecycleReview: '待验收',
      lifecycleDone: '已完结',
      lifecycleCancelled: '已取消',
    };

    const en = {
      panel: 'Execution Center',
      title: 'Execution Center',
      newTask: 'New session',
      newTaskFailed: 'Could not start a new session',
      subtitle: '{running} running · {pending} pending · {unread} unread',
      running: 'Running',
      pending: 'Pending',
      recent: 'Recently completed',
      unread: 'Unread',
      all: 'All',
      recentHint: 'Newest first',
      noUnread: 'No unread completions',
      noUnreadHint: 'Tasks that finish in the background appear here',
      viewAll: 'View all',
      loadMore: 'Load more',
      refresh: 'Refresh',
      open: 'Open',
      stop: 'Stop',
      handle: 'Answer',
      viewOutput: 'View output',
      emptyRunning: 'No running sessions',
      emptyRunningHint: 'New work will appear here',
      emptyPending: 'Nothing pending',
      emptyPendingHint: 'Approvals and questions will appear here',
      emptyRecent: 'No completed sessions yet',
      emptyRecentHint: 'Finished work will appear here',
      loading: 'Reading sessions…',
      loadingFailed: 'Could not read sessions',
      waitingApproval: 'Waiting for your approval',
      waitingQuestion: 'Waiting for your choice',
      waitingOther: 'Waiting for you',
      blockedLine: 'Paused until you decide',
      runningLine: 'Running',
      updated: 'Updated {time}',
      justNow: 'just now',
      minutesAgo: '{n} min ago',
      hoursAgo: '{n} h ago',
      dateAt: '{m}/{d} {hh}:{mm}',
      waitJustNow: 'just now',
      waitMinutes: '{n} min',
      waitHours: '{n} h {m} min',
      stopped: 'Stopped the current task',
      stopFailed: 'Could not stop the task',
      refreshFailed: 'Could not refresh',
      noOutput: 'No text output in this turn',
      loadingOutput: 'Reading output…',
      pendingFoot: 'Open the session to answer',
      sourceWeb: 'Web',
      ungrouped: 'Ungrouped',
      taskBoard: 'Projects & tasks',
      taskBoardSubtitle: '{total} tasks · {planned} planned · {active} in progress · {review} in review · {done} done',
      newProject: 'New project',
      editProject: 'Edit project',
      newBoardTask: 'New task',
      allProjects: 'All projects',
      project: 'Project',
      projectName: 'Project name',
      projectObjective: 'Objective',
      projectBackground: 'Background',
      defaultWorkspace: 'Default workspace',
      noWorkspace: 'No default workspace',
      create: 'Create',
      cancel: 'Cancel',
      close: 'Close',
      createProject: 'Create project',
      createTask: 'Create task',
      createAndStart: 'Create and start',
      saveForLater: 'Save as planned',
      edit: 'Edit',
      editTask: 'Edit task',
      save: 'Save',
      taskTitle: 'Task title',
      taskGoal: 'Goal',
      taskAcceptance: 'Acceptance',
      start: 'Start',
      openSession: 'Open session',
      complete: 'Complete',
      reopen: 'Reopen',
      taskBoardError: 'Could not load Projects & tasks',
      taskBoardImportedHint: '{n} historical tasks imported',
      startFailed: 'Could not start the task',
      taskMoved: 'Moved to project: {project}',
      projectUpdated: 'Project updated',
      archiveProject: 'Archive project',
      unarchiveProject: 'Unarchive project',
      deleteProject: 'Delete project',
      projectStatus: 'Project status',
      projectStatusActive: 'Active',
      projectStatusPaused: 'Paused',
      projectStatusCompleted: 'Completed',
      projectStatusArchived: 'Archived',
      showArchived: 'Show archived',
      projectArchived: 'Project archived',
      projectUnarchived: 'Project unarchived',
      projectDeleted: 'Project deleted',
      projectDeletedWithTasks: 'Project deleted; {n} tasks moved to Inbox',
      deleteProjectWarning: 'Deleting a project cannot be undone. Tasks and sessions move to Inbox; project memory, task relations, workspace mappings, and project settings are deleted.',
      deleteProjectTasksNote: '{n} tasks in this project will move to Inbox.',
      deleteProjectConfirm: 'Delete project',
      createFailed: 'Could not create',
      linkFailed: 'Could not link',
      updateFailed: 'Could not update',
      openFailed: 'Could not open the session',
      taskUnassigned: 'Unassigned',
      linkExistingTask: 'Link an existing task',
      openTaskBoard: 'Open Projects & tasks',
      sessionTask: 'Session assignment',
      currentProject: 'Current project',
      currentTask: 'Current task',
      subagentTaskNote: 'Subagent sessions inherit their parent task',
      noLinkableTasks: 'No tasks to link',
      loadingTasks: 'Reading tasks…',
      noTasks: 'No tasks',
      noTasksForProject: 'This project has no tasks yet',
      taskSessionCount: '{n} sessions',
      taskSessionCountOne: '1 session',
      taskChip: 'Task assignment',
      noLinkedSession: 'No linked session',
      taskSessions: 'Task sessions',
      linkedSessions: 'Linked sessions',
      linkExistingSession: 'Link an existing session',
      linkSessionAction: 'Link session',
      createSessionAndLink: 'New session and link',
      noLinkedSessions: 'No linked sessions yet',
      noLinkableSessions: 'No sessions available to link',
      sessionRolePrimary: 'Primary',
      sessionRoleSubagent: 'Subagent',
      unnamedSession: 'Untitled session',
      submitReview: 'Submit for review',
      accept: 'Accept',
      sendBack: 'Send back',
      unlink: 'Unlink',
      unlinkTask: 'Unlink from task',
      newTaskSessionHint: 'After creation, link an existing session from the task card or start a new one.',
      searchSessions: 'Search sessions',
      memory: 'Memory',
      memoryTitle: 'Project and task memory',
      memoryPendingSection: 'Pending review',
      memoryActiveSection: 'Active memory',
      memoryApprove: 'Approve',
      memoryReject: 'Dismiss',
      memoryArchive: 'Archive',
      memoryNoPending: 'No memory waiting for review',
      memoryNoActive: 'No active memory yet',
      memorySearchPlaceholder: 'Search memory',
      memoryFilterKind: 'Kind',
      memoryFilterScope: 'Scope',
      memoryFilterAll: 'All',
      memoryShowArchived: 'Show archived',
      memoryArchivedSection: 'Archived',
      memoryNoArchived: 'No archived memory',
      memoryRestore: 'Restore',
      memoryPinned: 'Pinned',
      memoryPin: 'Pin',
      memoryUnpin: 'Unpin',
      memoryImportance: 'Importance',
      memoryImportanceHint: 'Importance 0-5; higher values win Brief slots first.',
      memoryEdit: 'Edit',
      memoryEditTitle: 'Edit memory',
      memoryEditRequired: 'Memory title and content are required',
      memoryFieldTitle: 'Title',
      memoryFieldBody: 'Content',
      memoryFieldRationale: 'Why',
      memoryFieldAlternatives: 'Alternatives',
      memoryBriefPreview: 'Brief preview',
      memoryBriefTarget: 'Preview target',
      memoryBriefProject: 'Project brief (unlinked sessions)',
      memoryBriefChooseProject: 'Select a single project to preview the brief',
      memoryBriefRefresh: 'Refresh preview',
      memoryBriefSummary: 'Project memory {projectSelected}/{projectLimit} ({projectTotal} total), task memory {taskSelected}/{taskLimit} ({taskTotal} total)',
      memoryBriefSummaryProject: 'Project memory {projectSelected}/{projectLimit} ({projectTotal} total)',
      memoryBriefText: 'View brief text',
      memoryBriefIncluded: 'In brief #{n}',
      memoryBriefExcluded: 'Not in brief',
      memoryBriefSortHint: 'Order: pinned > importance > update time',
      memoryScopeProject: 'Project',
      memoryScopeTask: 'Task',
      memoryKindDecision: 'Decision',
      memoryKindConstraint: 'Constraint',
      memoryKindConvention: 'Convention',
      memoryKindFact: 'Fact',
      memoryKindFailedApproach: 'Failed approach',
      memoryKindOpenQuestion: 'Open question',
      memoryKindArtifact: 'Artifact',
      memoryKindSummary: 'Summary',
      memoryExtract: 'Scan history',
      memoryExtracting: 'Scanning {processed}/{total}',
      memoryExtractStarted: 'Started scanning {total} sessions',
      memoryExtractFailed: 'Could not scan historical memory',
      memoryExtractEmpty: 'No linked sessions to scan',
      memoryConfidence: 'Confidence {n}%',
      memoryScanning: 'Scanning…',
      memoryPolicyLabel: 'Project memory policy',
      memoryPolicyHybrid: 'Hybrid (review project candidates)',
      memoryPolicyAuto: 'Auto-accept',
      memoryPolicyManual: 'Review everything',
      memoryPolicyHint: 'Task memory is accepted automatically; project memory follows this policy (new projects default to auto-accept).',
      viewBoard: 'Status',
      viewProjects: 'Projects',
      projectListTitle: 'Projects',
      searchPlaceholder: 'Search tasks or projects',
      clearSearch: 'Clear search',
      searchNoResults: 'No matching tasks or projects',
      searchMatchTasks: '{n} matching tasks',
      searchMatchProjects: '{n} matching projects',
      projectTimeline: 'Timeline',
      projectTimelineHint: 'Ordered by task created or due date',
      projectOverviewHint: "Overview of every project's objective, background, progress, and automations",
      backToProject: 'Back to project',
      projectDetail: 'Project details',
      taskDetail: 'Task details',
      details: 'Details',
      openProject: 'Open project',
      projectTaskList: 'Tasks',
      projectNoObjective: 'No project objective',
      projectNoBackground: 'No background',
      projectAutomationCount: '{n} automations',
      projectAutomationCountOne: '1 automation',
      taskNoGoal: 'No task goal',
      taskNoAcceptance: 'No acceptance criteria',
      taskDetailNoRelations: 'No relations for this task yet',
      reviewHint: 'Submitting moves the task to In review. Agents can also call task_update submit_review from a session; accept and send-back are yours to confirm.',
      manageSessions: 'Manage sessions',
      reviewLabel: 'Review',
      reviewUnreviewed: 'Not reviewed',
      reviewAccepted: 'Accepted',
      reviewRejected: 'Sent back',
      projectRelations: 'Task relations',
      projectAutomations: 'Automations',
      projectNoTasks: 'This project has no tasks yet',
      projectNoRelations: 'No task relations yet. Add a dependency, parent, or related link.',
      projectNoAutomations: 'No automations in this project',
      projectTaskCount: '{n} tasks',
      projectTaskCountOne: '1 task',
      timelineCreated: 'Created {date}',
      timelineDue: 'Due {date}',
      timelineCompleted: 'Completed {date}',
      timelineUpdated: 'Updated {date}',
      timelineNoDate: 'No date',
      relationType: 'Relation',
      relationDependsOn: 'Depends on',
      relationRelatesTo: 'Related',
      relationParentOf: 'Parent of',
      relationFrom: 'From task',
      relationTo: 'To task',
      relationAdd: 'Add relation',
      relationRemove: 'Remove relation',
      relationSelf: 'A task cannot relate to itself',
      relationNeedTwoTasks: 'At least two tasks are required',
      automationBadge: 'Auto',
      automationStatusActive: 'Active',
      automationStatusPaused: 'Paused',
      automationStatusEnded: 'Ended',
      automationStatusMissing: 'Source removed',
      automationNextRun: 'Next run {date}',
      automationLastRun: 'Last run {date}',
      automationTargetSession: 'Existing session',
      automationTargetNewOnce: 'New session, reused',
      automationTargetNew: 'New session each run',
      automationTargetUnknown: 'No target session',
      automationLinkedTask: 'Linked task',
      automationSessions: '{n} primary sessions',
      automationSessionOne: '1 primary session',
      automationNoSession: 'No sessions yet',
      automationOpenLast: 'Open latest session',
      dueDate: 'Due date',
      clearDueDate: 'Clear date',
      primarySessionsSection: 'Primary sessions',
      subagentSessionsSection: 'Subagents ({n})',
      taskTitleRequired: 'Task title is required',
      projectNameRequired: 'Project name is required',
      lifecyclePlanned: 'Planned',
      lifecycleActive: 'In progress',
      lifecycleReview: 'In review',
      lifecycleDone: 'Done',
      lifecycleCancelled: 'Cancelled',
    };

    let workbenchStore = null;
    let landedOnTaskBench = false;
    let translate = function (key) { return key; };
    let workbenchActions = {
      open: function () {},
      stop: function () {},
      refresh: function () {},
      newTask: function () {},
    };

    function useStore(store) {
      const [, force] = React.useState(0);
      React.useEffect(function () {
        if (!store) return undefined;
        return store.subscribe(function () { force(function (n) { return n + 1; }); });
      }, [store]);
      return store ? store.getSnapshot() : EMPTY;
    }

    function useNow() {
      const [now, setNow] = React.useState(function () { return Date.now(); });
      React.useEffect(function () {
        const id = setInterval(function () { setNow(Date.now()); }, 1000);
        return function () { clearInterval(id); };
      }, []);
      return now;
    }

    function pad(n) {
      return n < 10 ? '0' + n : String(n);
    }

    function relTime(ms, now, t) {
      const sec = Math.max(0, Math.floor((now - ms) / 1000));
      if (sec < 45) return t('justNow');
      if (sec < 3600) return t('minutesAgo', { n: Math.max(1, Math.floor(sec / 60)) });
      if (sec < 86400) return t('hoursAgo', { n: Math.floor(sec / 3600) });
      const d = new Date(ms);
      return t('dateAt', { m: d.getMonth() + 1, d: d.getDate(), hh: pad(d.getHours()), mm: pad(d.getMinutes()) });
    }

    function waitText(since, now, t) {
      const sec = Math.max(0, Math.floor((now - since) / 1000));
      if (sec < 60) return t('waitJustNow');
      const mins = Math.floor(sec / 60);
      if (mins < 60) return t('waitMinutes', { n: mins });
      return t('waitHours', { n: Math.floor(mins / 60), m: mins % 60 });
    }

    function channelOf(title) {
      const m = CHANNEL_RE.exec(title || '');
      return m ? m[1] : null;
    }

    function baseName(path) {
      if (!path) return '';
      const parts = String(path).split(/[\\/]/).filter(Boolean);
      return parts.length ? parts[parts.length - 1] : String(path);
    }

    function pendingLabel(type, t) {
      if (type === 'approval') return t('waitingApproval');
      if (type === 'question') return t('waitingQuestion');
      return t('waitingOther');
    }

    function FolderIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 11, height: 11, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      }, h('path', { d: 'M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z' }));
    }

    function CheckIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 12, height: 12, fill: 'none',
        stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      }, h('path', { d: 'M5 12.5l4.2 4.2L19 7' }));
    }

    function LockIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 13, height: 13, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      }, h('rect', { x: 5, y: 10.5, width: 14, height: 9.5, rx: 2.2 }), h('path', { d: 'M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5' }));
    }

    function AskIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 13, height: 13, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      }, h('circle', { cx: 12, cy: 12, r: 9 }), h('path', { d: 'M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.9' }), h('path', { d: 'M12 17h.01' }));
    }

    function RefreshIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 13, height: 13, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      }, h('path', { d: 'M20 11a8 8 0 1 0-2.3 5.7' }), h('path', { d: 'M20 4v7h-7' }));
    }

    function PlusIcon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 13, height: 13, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round',
        'aria-hidden': true,
      }, h('path', { d: 'M12 5v14M5 12h14' }));
    }

    function TaskBenchIcon(props) {
      const size = (props && props.size) || 16;
      const snap = useStore(workbenchStore);
      const count = snap.pending.length;
      return h('span', {
        style: {
          position: 'relative', display: 'inline-flex', alignItems: 'center',
          justifyContent: 'center', width: size, height: size,
        },
        'aria-hidden': true,
      },
        h('svg', {
          viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
        },
          h('rect', { x: 3.5, y: 3.5, width: 7, height: 7, rx: 2 }),
          h('rect', { x: 13.5, y: 3.5, width: 7, height: 7, rx: 2 }),
          h('rect', { x: 3.5, y: 13.5, width: 7, height: 7, rx: 2 }),
          h('rect', { x: 13.5, y: 13.5, width: 7, height: 7, rx: 2 })
        ),
        count > 0 ? h('span', {
          style: {
            position: 'absolute', top: -5, right: -7, minWidth: 13, height: 13,
            padding: '0 3px', borderRadius: 999, display: 'grid', placeItems: 'center',
            background: 'var(--dsw-alias-state-warn-primary)',
            color: 'var(--dsw-alias-label-primary-foreground)',
            fontSize: 9, fontWeight: 700, lineHeight: 1,
          },
        }, count > 9 ? '9+' : String(count)) : null
      );
    }

    function Chip(props) {
      return h('span', { className: 'wb-chip' }, props.icon || null, props.children);
    }

    function WorkspaceChip(props) {
      return h('span', {
        className: 'wb-chip wb-ws',
        title: props.path || props.name,
      }, h(FolderIcon), props.name);
    }

    function Empty(props) {
      return h('div', { className: 'wb-empty' },
        h('b', null, props.title),
        h('span', null, props.hint)
      );
    }

    function RunningCard(props) {
      const row = props.row;
      const t = props.t;
      const now = props.now;
      const blocked = !!row.pendingType;
      return h('article', { className: 'wb-card' + (blocked ? ' wb-blocked' : '') },
        h('div', { className: 'wb-card-top' },
          h('span', { className: 'wb-dot' + (blocked ? ' wb-dot-warn' : ''), 'aria-hidden': true }),
          h('h3', { className: 'wb-card-title', title: row.title }, row.title),
          h('span', { className: 'wb-time' }, relTime(row.updatedAt, now, t))
        ),
        h('div', { className: 'wb-meta' },
          row.channel ? h(Chip, null, row.channel) : h(Chip, null, t('sourceWeb')),
          h(WorkspaceChip, { name: row.workspaceName, path: row.workspacePath })
        ),
        h('p', { className: 'wb-last' }, blocked ? t('blockedLine') : t('runningLine')),
        h('div', { className: 'wb-card-foot' },
          blocked
            ? h('span', { className: 'wb-pill wb-pill-warn' }, waitText(row.waitSince, now, t))
            : h('span', { className: 'wb-path', title: row.workspacePath }, row.workspacePath || ''),
          h('div', { className: 'wb-actions' },
            h('button', { type: 'button', className: 'wb-btn', onClick: function () { workbenchActions.open(row.id); } }, t('open')),
            h('button', { type: 'button', className: 'wb-btn wb-btn-danger', onClick: function () { workbenchActions.stop(row.id); } }, t('stop'))
          )
        )
      );
    }

    function PendingCard(props) {
      const row = props.row;
      const t = props.t;
      const now = props.now;
      const question = row.pendingType === 'question';
      return h('article', { className: 'wb-pending-card' + (question ? ' wb-question' : '') },
        h('div', { className: 'wb-pending-top' },
          h('span', { className: 'wb-pending-icon' + (question ? ' wb-question-icon' : '') },
            question ? h(AskIcon) : h(LockIcon)
          ),
          h('span', { className: 'wb-pending-type' }, pendingLabel(row.pendingType, t)),
          h('span', { className: 'wb-wait' }, waitText(row.waitSince, now, t))
        ),
        h('h3', { className: 'wb-pending-title' }, row.detail || row.title),
        h('div', { className: 'wb-pending-ws' },
          h(WorkspaceChip, { name: row.workspaceName, path: row.workspacePath }),
          h('span', { className: 'wb-muted' }, row.detail ? row.title : (row.channel || ''))
        ),
        h('div', { className: 'wb-pending-foot' },
          h('span', { className: 'wb-muted' }, t('pendingFoot')),
          h('button', { type: 'button', className: 'wb-btn wb-btn-primary', onClick: function () { workbenchActions.open(row.id); } }, t('handle') + ' →')
        )
      );
    }

    function RecentCard(props) {
      const row = props.row;
      const t = props.t;
      const now = props.now;
      const output = row.outputState === 'loading'
        ? t('loadingOutput')
        : row.output || t('noOutput');
      return h('article', { className: 'wb-recent-card' },
        h('div', { className: 'wb-card-top' },
          row.unread ? h('span', { className: 'wb-unread-dot', title: t('unread'), 'aria-label': t('unread') }) : null,
          h('span', { className: 'wb-done-icon' }, h(CheckIcon)),
          h('h3', { className: 'wb-card-title', title: row.title }, row.title),
          h('span', { className: 'wb-time' }, relTime(row.completedAt, now, t))
        ),
        h('p', { className: 'wb-output', title: row.output || '' }, output),
        h('div', { className: 'wb-meta' },
          row.channel ? h(Chip, null, row.channel) : h(Chip, null, t('sourceWeb')),
          h(WorkspaceChip, { name: row.workspaceName, path: row.workspacePath })
        ),
        h('div', { className: 'wb-recent-foot' },
          h('span', { className: 'wb-path', title: row.workspacePath }, row.workspacePath || ''),
          h('button', { type: 'button', className: 'wb-btn', onClick: function () { workbenchActions.open(row.id); } }, t('viewOutput') + ' →')
        )
      );
    }

    function CoreDialog(props) {
      const t = translate;
      const Portal = props.Portal;
      React.useEffect(function () {
        function onKey(event) {
          if (event.key === 'Escape' && typeof props.onClose === 'function') props.onClose();
        }
        window.addEventListener('keydown', onKey);
        return function () { window.removeEventListener('keydown', onKey); };
      }, [props.onClose]);

      const dialog = h('div', {
        className: 'tb-backdrop',
        onMouseDown: function (event) {
          if (event.target === event.currentTarget && typeof props.onClose === 'function') props.onClose();
        },
      },
        h('div', {
          className: 'tb-dialog' + (props.wide ? ' tb-dialog-wide' : ''),
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': props.title,
          tabIndex: -1,
          onMouseDown: function (event) { event.stopPropagation(); },
        },
          h('div', { className: 'tb-dialog-head' },
            h('h2', { className: 'tb-dialog-title' }, props.title),
            h('button', {
              type: 'button',
              className: 'tb-iconbtn',
              'aria-label': t('close'),
              onClick: props.onClose,
            }, '×')
          ),
          h('div', { className: 'tb-dialog-body' }, props.children),
          props.footer ? h('div', { className: 'tb-dialog-foot' }, props.footer) : null
        )
      );
      return Portal ? h(Portal, null, dialog) : dialog;
    }

    function TaskChipDialog(props) {
      const t = translate;
      const info = props.info;
      const project = info?.project ?? null;
      const task = info?.task ?? null;
      const tasks = props.snapshot?.tasks ?? [];
      const projectId = project?.id ?? null;
      const linkable = tasks.filter(function (item) {
        return item.id !== task?.id
          && (!projectId || item.projectId === projectId)
          && item.lifecycle !== 'done'
          && item.lifecycle !== 'cancelled';
      });
      const isSubagent = !!info?.session?.isSubagent;

      const children = [];
      children.push(h('div', { className: 'tb-field' },
        h('span', { className: 'tb-label' }, t('currentProject')),
        h('div', { className: 'tb-note' }, project?.name || t('taskUnassigned'))
      ));
      if (task) {
        children.push(h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('currentTask')),
          h('div', { className: 'tb-note' }, task.title)
        ));
        children.push(h('div', { className: 'tb-field' },
          h('div', { className: 'tb-row-actions' },
            h('button', { type: 'button', className: 'tb-btn', onClick: props.onOpenBoard }, t('openTaskBoard')),
            isSubagent
              ? null
              : h('button', {
                type: 'button',
                className: 'tb-btn',
                disabled: props.busy,
                onClick: props.onUnlink,
              }, t('unlinkTask'))
          )
        ));
      } else if (isSubagent) {
        children.push(h('div', { className: 'tb-note' }, t('subagentTaskNote')));
      } else {
        children.push(h('div', { className: 'tb-field' },
          h('button', {
            type: 'button',
            className: 'tb-btn tb-btn-primary',
            disabled: props.busy,
            onClick: props.onCreate,
          }, t('createTask'))
        ));
        children.push(h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('linkExistingTask'))
        ));
        if (props.loadingSnapshot) {
          children.push(h('div', { className: 'tb-note' }, t('loadingTasks')));
        } else if (linkable.length === 0) {
          children.push(h('div', { className: 'tb-note' }, t('noLinkableTasks')));
        } else {
          children.push(h('div', { className: 'tb-linklist' }, linkable.slice(0, 30).map(function (item) {
            return h('button', {
              type: 'button',
              className: 'tb-linkitem',
              key: item.id,
              disabled: props.busy,
              onClick: function () { props.onLink(item.id); },
            },
              h('span', { className: 'tb-linkitem-main' },
                h('span', { className: 'tb-linkitem-title', title: item.title }, item.title),
                h('span', { className: 'tb-linkitem-meta' },
                  h('span', null, lifecycleLabel(t, item.lifecycle)),
                  h('span', null, sessionCountLabel(t, item.sessionCount || 0))
                )
              )
            );
          })));
        }
      }
      if (props.error) children.push(h('div', { className: 'tb-error' }, String(props.error.message || props.error)));

      return h(CoreDialog, {
        title: t('sessionTask'),
        onClose: props.onClose,
        Portal: props.Portal,
        footer: h('button', { type: 'button', className: 'tb-btn', onClick: props.onClose }, t('close')),
      }, children);
    }

    function TaskChip(props) {
      const sessionId = props.sessionId;
      const [info, setInfo] = React.useState(null);
      const [open, setOpen] = React.useState(false);
      const [snapshot, setSnapshot] = React.useState(null);
      const [loadingSnapshot, setLoadingSnapshot] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(null);
      const Portal = typeof props.useDocumentPortal === 'function' ? props.useDocumentPortal() : null;

      const refreshInfo = React.useCallback(function () {
        if (!sessionId) return Promise.resolve();
        return coreCall('sessionInfo', { sessionId }).then(function (value) {
          setInfo(value);
          setError(null);
        }).catch(function (err) {
          setError(err);
        });
      }, [sessionId]);

      React.useEffect(function () {
        if (!sessionId) {
          setInfo(null);
          return undefined;
        }
        let cancelled = false;
        function load() {
          coreCall('sessionInfo', { sessionId }).then(function (value) {
            if (cancelled) return;
            setInfo(value);
            setError(null);
          }).catch(function (err) {
            if (!cancelled) setError(err);
          });
        }
        load();
        const timer = window.setInterval(load, 20000);
        return function () {
          cancelled = true;
          window.clearInterval(timer);
        };
      }, [sessionId]);

      function openDialog() {
        setOpen(true);
        setError(null);
        setLoadingSnapshot(true);
        coreCall('snapshot', { refresh: false }).then(function (value) {
          setSnapshot(value);
          setLoadingSnapshot(false);
        }).catch(function (err) {
          setError(err);
          setLoadingSnapshot(false);
        });
      }

      async function createTask() {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
          await coreCall('createTaskFromSession', { sessionId, projectId: info?.project?.id });
          await refreshInfo();
          setOpen(false);
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      async function linkTask(taskId) {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
          await coreCall('linkSession', { sessionId, taskId });
          await refreshInfo();
          setOpen(false);
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      async function unlinkTask() {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
          await coreCall('unlinkSession', { sessionId });
          await refreshInfo();
          try {
            setSnapshot(await coreCall('snapshot', { refresh: false }));
          } catch {
            // The assignment dialog still works with its previous task list.
          }
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      if (!sessionId || !info) return null;
      const project = info.project;
      const task = info.task;
      const label = task
        ? `${project?.name ? `${project.name} · ` : ''}${task.title}`
        : `${project?.name ? `${project.name} · ` : ''}${translate('taskUnassigned')}`;

      return h(React.Fragment, null,
        h('style', null, TASK_CHIP_CSS),
        h('button', {
          type: 'button',
          className: 'tb-chipbtn',
          title: label,
          onClick: openDialog,
        },
          h('span', { className: 'tb-chip-dot', 'aria-hidden': 'true' }),
          h('span', { className: 'tb-chipbtn-text' }, label)
        ),
        open ? h(TaskChipDialog, {
          info,
          snapshot,
          loadingSnapshot,
          busy,
          error,
          Portal,
          onClose: function () { setOpen(false); setError(null); },
          onCreate: createTask,
          onLink: linkTask,
          onUnlink: unlinkTask,
          onOpenBoard: function () {
            setOpen(false);
            if (taskBoardRuntime?.openTaskBoard) taskBoardRuntime.openTaskBoard();
          },
        }) : null
      );
    }

    function NewProjectDialog(props) {
      const t = translate;
      const editing = props.project || null;
      const [name, setName] = React.useState(editing?.name || '');
      const [objective, setObjective] = React.useState(editing?.objective || '');
      const [background, setBackground] = React.useState(editing?.background || '');
      const [workspaceId, setWorkspaceId] = React.useState(editing?.defaultWorkspaceId || '');
      const [memoryPolicy, setMemoryPolicy] = React.useState(editing?.memoryPolicy || 'auto');
      const [status, setStatus] = React.useState(editing?.status || 'active');
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(null);
      const workspaces = props.workspaces || [];

      async function submit() {
        if (busy) return;
        if (!name.trim()) {
          setError(new Error(t('projectNameRequired')));
          return;
        }
        setBusy(true);
        setError(null);
        try {
          const payload = {
            name: name.trim(),
            objective: objective.trim(),
            background: background.trim(),
            workspaceId: workspaceId || null,
            memoryPolicy,
            ...(editing ? { status } : {}),
          };
          const project = editing
            ? await coreCall('updateProject', { projectId: editing.id, ...payload })
            : await coreCall('createProject', payload);
          if (typeof props.onSaved === 'function') props.onSaved(project);
          else props.onCreated(project);
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      return h(CoreDialog, {
        title: editing ? t('editProject') : t('newProject'),
        onClose: props.onClose,
        Portal: props.Portal,
        footer: [
          h('button', { type: 'button', className: 'tb-btn', key: 'cancel', onClick: props.onClose }, t('cancel')),
          h('button', {
            type: 'button',
            className: 'tb-btn tb-btn-primary',
            key: 'save',
            disabled: busy,
            onClick: submit,
          }, editing ? t('save') : t('createProject')),
        ],
      },
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('projectName')),
          h('input', {
            className: 'tb-input',
            value: name,
            maxLength: 200,
            autoFocus: true,
            onChange: function (event) { setName(event.target.value); },
          })
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('projectObjective')),
          h('textarea', {
            className: 'tb-textarea',
            value: objective,
            onChange: function (event) { setObjective(event.target.value); },
          })
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('projectBackground')),
          h('textarea', {
            className: 'tb-textarea',
            value: background,
            onChange: function (event) { setBackground(event.target.value); },
          })
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('defaultWorkspace')),
          h('select', {
            className: 'tb-select',
            value: workspaceId,
            onChange: function (event) { setWorkspaceId(event.target.value); },
          },
            h('option', { value: '' }, t('noWorkspace')),
            workspaces.map(function (workspace) {
              return h('option', { value: workspace.workspaceId, key: workspace.workspaceId }, workspace.title || workspace.path || workspace.workspaceId);
            })
          )
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('memoryPolicyLabel')),
          h('select', {
            className: 'tb-select',
            value: memoryPolicy,
            onChange: function (event) { setMemoryPolicy(event.target.value); },
          },
            h('option', { value: 'hybrid' }, t('memoryPolicyHybrid')),
            h('option', { value: 'auto' }, t('memoryPolicyAuto')),
            h('option', { value: 'manual' }, t('memoryPolicyManual'))
          ),
          h('span', { className: 'tb-note' }, t('memoryPolicyHint'))
        ),
        editing ? h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('projectStatus')),
          h('select', {
            className: 'tb-select',
            value: status,
            onChange: function (event) { setStatus(event.target.value); },
          },
            h('option', { value: 'active' }, t('projectStatusActive')),
            h('option', { value: 'paused' }, t('projectStatusPaused')),
            h('option', { value: 'completed' }, t('projectStatusCompleted')),
            h('option', { value: 'archived', disabled: editing.id === 'inbox' }, t('projectStatusArchived'))
          )
        ) : null,
        error ? h('div', { className: 'tb-error' }, String(error.message || error)) : null
      );
    }

    function NewTaskDialog(props) {
      const t = translate;
      const projects = props.projects || [];
      const workspaces = props.workspaces || [];
      const [title, setTitle] = React.useState('');
      const [goal, setGoal] = React.useState('');
      const [acceptance, setAcceptance] = React.useState('');
      const [dueDate, setDueDate] = React.useState('');
      const [projectId, setProjectId] = React.useState(props.defaultProjectId || projects[0]?.id || 'inbox');
      const [workspaceId, setWorkspaceId] = React.useState(props.defaultWorkspaceId || '');
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(null);

      async function submit(startNow) {
        if (busy) return;
        if (!title.trim()) {
          setError(new Error(t('taskTitleRequired')));
          return;
        }
        setBusy(true);
        setError(null);
        try {
          const result = await coreCall('createTask', {
            title: title.trim(),
            goal: goal.trim(),
            acceptance: acceptance.trim(),
            dueAt: parseDateInputValue(dueDate),
            projectId: projectId || 'inbox',
            workspaceId: workspaceId || null,
            startNow: !!startNow,
          });
          props.onCreated(result);
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      return h(CoreDialog, {
        title: t('newBoardTask'),
        onClose: props.onClose,
        Portal: props.Portal,
        footer: [
          h('button', { type: 'button', className: 'tb-btn', key: 'cancel', onClick: props.onClose }, t('cancel')),
          h('button', { type: 'button', className: 'tb-btn', key: 'planned', disabled: busy, onClick: function () { void submit(false); } }, t('saveForLater')),
          h('button', { type: 'button', className: 'tb-btn tb-btn-primary', key: 'start', disabled: busy, onClick: function () { void submit(true); } }, t('createAndStart')),
        ],
      },
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('taskTitle')),
          h('input', {
            className: 'tb-input',
            value: title,
            maxLength: 200,
            autoFocus: true,
            onChange: function (event) { setTitle(event.target.value); },
          })
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('taskGoal')),
          h('textarea', {
            className: 'tb-textarea',
            value: goal,
            onChange: function (event) { setGoal(event.target.value); },
          })
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('taskAcceptance')),
          h('textarea', {
            className: 'tb-textarea',
            value: acceptance,
            onChange: function (event) { setAcceptance(event.target.value); },
          })
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('dueDate')),
          h('input', {
            className: 'tb-input',
            type: 'date',
            value: dueDate,
            onChange: function (event) { setDueDate(event.target.value); },
          })
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('project')),
          h('select', {
            className: 'tb-select',
            value: projectId,
            onChange: function (event) {
              const nextProjectId = event.target.value;
              setProjectId(nextProjectId);
              const project = projects.find(function (item) { return item.id === nextProjectId; });
              if (project?.defaultWorkspaceId) setWorkspaceId(project.defaultWorkspaceId);
            },
          }, projects.map(function (project) {
            return h('option', { value: project.id, key: project.id }, project.name);
          }))
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('defaultWorkspace')),
          h('select', {
            className: 'tb-select',
            value: workspaceId,
            onChange: function (event) { setWorkspaceId(event.target.value); },
          },
            workspaces.map(function (workspace) {
              return h('option', { value: workspace.workspaceId, key: workspace.workspaceId }, workspace.title || workspace.path || workspace.workspaceId);
            })
          )
        ),
        h('div', { className: 'tb-note' }, t('newTaskSessionHint')),
        error ? h('div', { className: 'tb-error' }, String(error.message || error)) : null
      );
    }

    function EditTaskDialog(props) {
      const t = translate;
      const task = props.task;
      const projects = props.projects || [];
      const [title, setTitle] = React.useState(task.title || '');
      const [goal, setGoal] = React.useState(task.goal || '');
      const [acceptance, setAcceptance] = React.useState(task.acceptance || '');
      const [dueDate, setDueDate] = React.useState(dateInputValue(task.dueAt));
      const [projectId, setProjectId] = React.useState(task.projectId || 'inbox');
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(null);

      async function submit() {
        if (busy) return;
        if (!title.trim()) {
          setError(new Error(t('taskTitleRequired')));
          return;
        }
        setBusy(true);
        setError(null);
        try {
          const result = await coreCall('updateTask', {
            taskId: task.id,
            title: title.trim(),
            goal: goal.trim(),
            acceptance: acceptance.trim(),
            dueAt: parseDateInputValue(dueDate),
            projectId: projectId || 'inbox',
          });
          props.onSaved(result);
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      return h(CoreDialog, {
        title: t('editTask'),
        onClose: props.onClose,
        Portal: props.Portal,
        footer: [
          h('button', { type: 'button', className: 'tb-btn', key: 'cancel', onClick: props.onClose }, t('cancel')),
          h('button', {
            type: 'button',
            className: 'tb-btn tb-btn-primary',
            key: 'save',
            disabled: busy,
            onClick: function () { void submit(); },
          }, t('save')),
        ],
      },
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('taskTitle')),
          h('input', {
            className: 'tb-input',
            value: title,
            maxLength: 200,
            autoFocus: true,
            onChange: function (event) { setTitle(event.target.value); },
          })
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('taskGoal')),
          h('textarea', {
            className: 'tb-textarea',
            value: goal,
            onChange: function (event) { setGoal(event.target.value); },
          })
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('taskAcceptance')),
          h('textarea', {
            className: 'tb-textarea',
            value: acceptance,
            onChange: function (event) { setAcceptance(event.target.value); },
          })
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('dueDate')),
          h('input', {
            className: 'tb-input',
            type: 'date',
            value: dueDate,
            onChange: function (event) { setDueDate(event.target.value); },
          })
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('project')),
          h('select', {
            className: 'tb-select',
            value: projectId,
            onChange: function (event) { setProjectId(event.target.value); },
          }, projects.map(function (project) {
            return h('option', { value: project.id, key: project.id }, project.name);
          }))
        ),
        error ? h('div', { className: 'tb-error' }, String(error.message || error)) : null
      );
    }

    function SessionsDialog(props) {
      const t = translate;
      const task = props.task;
      const sessions = props.sessions || [];
      const [busy, setBusy] = React.useState(null);
      const [error, setError] = React.useState(null);
      const [query, setQuery] = React.useState('');
      const [showSubagents, setShowSubagents] = React.useState(false);
      const linked = task.sessions || [];
      const primarySessions = linked.filter(function (session) {
        return session.role !== 'subagent' && session.origin !== 'subagent';
      });
      const subagentSessions = linked.filter(function (session) {
        return session.role === 'subagent' || session.origin === 'subagent';
      });
      const currentPrimary = primarySessions.find(function (session) { return session.id === task.primarySessionId; });
      const orderedPrimary = currentPrimary
        ? [currentPrimary].concat(primarySessions.filter(function (session) { return session.id !== currentPrimary.id; }))
        : primarySessions;
      const needle = query.trim().toLowerCase();
      const linkable = sessions
        .filter(function (session) {
          return !session.taskId && session.origin !== 'subagent';
        })
        .filter(function (session) {
          if (!needle) return true;
          return `${session.title || ''}\n${session.projectName || ''}`.toLowerCase().includes(needle);
        })
        .slice()
        .sort(function (left, right) {
          const leftProject = left.projectId === task.projectId ? 0 : 1;
          const rightProject = right.projectId === task.projectId ? 0 : 1;
          return leftProject - rightProject || (right.lastEventAt || 0) - (left.lastEventAt || 0);
        });

      async function run(key, operation) {
        if (busy) return;
        setBusy(key);
        setError(null);
        try {
          await operation();
        } catch (err) {
          setError(err);
        } finally {
          setBusy(null);
        }
      }

      function unlink(sessionId) {
        return run('unlink:' + sessionId, async function () {
          await coreCall('unlinkSession', { sessionId });
          await props.onChanged();
        });
      }

      function link(sessionId) {
        return run('link:' + sessionId, async function () {
          await coreCall('linkSession', { sessionId, taskId: task.id });
          await props.onChanged();
        });
      }

      function startSession() {
        return run('start', async function () {
          const result = await props.onStartSession();
          props.onClose();
          if (result?.sessionId) props.onOpenSession(result.sessionId);
        });
      }

      return h(CoreDialog, {
        title: t('taskSessions'),
        onClose: props.onClose,
        Portal: props.Portal,
        footer: h('button', { type: 'button', className: 'tb-btn', onClick: props.onClose }, t('close')),
      },
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('currentTask')),
          h('div', { className: 'tb-note' }, task.title)
        ),
        h('div', { className: 'tb-field' },
          h('div', { className: 'tb-row-actions' },
            h('button', {
              type: 'button',
              className: 'tb-btn',
              disabled: !!busy,
              onClick: function () { void startSession(); },
            }, t('createSessionAndLink'))
          )
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('primarySessionsSection'))
        ),
        orderedPrimary.length === 0
          ? h('div', { className: 'tb-note' }, t('noLinkedSessions'))
          : h('div', { className: 'tb-linklist' }, orderedPrimary.map(function (session) {
            return h('div', { className: 'tb-linkitem tb-linkitem-static', key: session.id },
              h('div', { className: 'tb-linkitem-main' },
                h('span', { className: 'tb-linkitem-title', title: session.title || t('unnamedSession') }, session.title || t('unnamedSession')),
                h('span', { className: 'tb-linkitem-meta' },
                  h('span', null, t('sessionRolePrimary'))
                )
              ),
              h('div', { className: 'tb-row-actions' },
                h('button', {
                  type: 'button',
                  className: 'tb-btn',
                  onClick: function () { props.onOpenSession(session.id); },
                }, t('openSession')),
                h('button', {
                  type: 'button',
                  className: 'tb-btn',
                  disabled: !!busy,
                  onClick: function () { void unlink(session.id); },
                }, t('unlink'))
              )
            );
          })),
        subagentSessions.length > 0
          ? h('div', { className: 'tb-field' },
            h('button', {
              type: 'button',
              className: 'tb-session-toggle',
              'aria-expanded': showSubagents,
              onClick: function () { setShowSubagents(!showSubagents); },
            }, `${showSubagents ? '▾' : '▸'} ${t('subagentSessionsSection', { n: subagentSessions.length })}`),
            showSubagents
              ? h('div', { className: 'tb-linklist' }, subagentSessions.map(function (session) {
                const parent = linked.find(function (item) { return item.id === session.parentSessionId; });
                return h('div', { className: 'tb-linkitem tb-linkitem-static', key: session.id },
                  h('div', { className: 'tb-linkitem-main' },
                    h('span', { className: 'tb-linkitem-title', title: session.title || t('unnamedSession') }, session.title || t('unnamedSession')),
                    h('span', { className: 'tb-linkitem-meta' },
                      h('span', null, t('sessionRoleSubagent')),
                      parent?.title ? h('span', null, parent.title) : null
                    )
                  ),
                  h('div', { className: 'tb-row-actions' },
                    h('button', {
                      type: 'button',
                      className: 'tb-btn',
                      onClick: function () { props.onOpenSession(session.id); },
                    }, t('openSession'))
                  )
                );
              }))
              : null
          )
          : null,
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('linkExistingSession')),
          h('input', {
            className: 'tb-input',
            value: query,
            placeholder: t('searchSessions'),
            onChange: function (event) { setQuery(event.target.value); },
          })
        ),
        linkable.length === 0
          ? h('div', { className: 'tb-note' }, t('noLinkableSessions'))
          : h('div', { className: 'tb-linklist' }, linkable.slice(0, 50).map(function (session) {
            return h('div', { className: 'tb-linkitem tb-linkitem-static', key: session.id },
              h('div', { className: 'tb-linkitem-main' },
                h('span', { className: 'tb-linkitem-title', title: session.title || t('unnamedSession') }, session.title || t('unnamedSession')),
                h('span', { className: 'tb-linkitem-meta' },
                  h('span', null, session.projectName || t('taskUnassigned'))
                )
              ),
              h('div', { className: 'tb-row-actions' },
                h('button', {
                  type: 'button',
                  className: 'tb-btn',
                  disabled: !!busy,
                  onClick: function () { void link(session.id); },
                }, t('linkSessionAction'))
              )
            );
          })),
        error ? h('div', { className: 'tb-error' }, String(error.message || error)) : null
      );
    }

    function MemoryDialog(props) {
      const t = translate;
      const projects = props.projects || [];
      const allTasks = props.tasks || [];
      const [projectId, setProjectId] = React.useState(props.initialProjectId || 'all');
      const [data, setData] = React.useState(null);
      const [loading, setLoading] = React.useState(true);
      const [error, setError] = React.useState(null);
      const [busy, setBusy] = React.useState(false);
      const [scanNotice, setScanNotice] = React.useState(null);
      const [query, setQuery] = React.useState('');
      const [kindFilter, setKindFilter] = React.useState('all');
      const [scopeFilter, setScopeFilter] = React.useState('all');
      const [showArchived, setShowArchived] = React.useState(false);
      const [previewTaskId, setPreviewTaskId] = React.useState('');
      const [preview, setPreview] = React.useState(null);
      const [previewError, setPreviewError] = React.useState(null);
      const [previewLoading, setPreviewLoading] = React.useState(false);
      const [editingId, setEditingId] = React.useState(null);
      const [editKind, setEditKind] = React.useState('fact');
      const [editTitle, setEditTitle] = React.useState('');
      const [editBody, setEditBody] = React.useState('');
      const [editRationale, setEditRationale] = React.useState('');
      const [editAlternatives, setEditAlternatives] = React.useState('');
      const currentProject = projectId === 'all'
        ? null
        : projects.find(function (project) { return project.id === projectId; }) || null;
      const [policy, setPolicy] = React.useState(currentProject?.memoryPolicy || 'auto');
      const projectTasks = projectId === 'all'
        ? []
        : allTasks
          .filter(function (task) { return task.projectId === projectId; })
          .slice()
          .sort(function (left, right) {
            return (right.updatedAt || 0) - (left.updatedAt || 0) || String(left.title).localeCompare(String(right.title));
          });
      const effectivePreviewTaskId = previewTaskId
        && projectTasks.some(function (task) { return task.id === previewTaskId; })
        ? previewTaskId
        : '';

      React.useEffect(function () {
        setPolicy(currentProject?.memoryPolicy || 'auto');
      }, [projectId, currentProject?.memoryPolicy]);

      React.useEffect(function () {
        setEditingId(null);
        setPreviewTaskId('');
      }, [projectId]);

      const load = React.useCallback(function () {
        return coreCall('memorySnapshot', {
          projectId: projectId === 'all' ? undefined : projectId,
          includeTaskScope: true,
          includeArchived: showArchived,
        })
          .then(function (value) {
            setData(value);
            setError(null);
            setLoading(false);
          })
          .catch(function (err) {
            setError(err);
            setLoading(false);
          });
      }, [projectId, showArchived]);

      const loadPreview = React.useCallback(function () {
        if (projectId === 'all') {
          setPreview(null);
          setPreviewError(null);
          setPreviewLoading(false);
          return Promise.resolve();
        }
        setPreviewLoading(true);
        setPreview(null);
        setPreviewError(null);
        const method = effectivePreviewTaskId ? 'buildTaskBrief' : 'buildProjectBrief';
        const payload = effectivePreviewTaskId ? { taskId: effectivePreviewTaskId } : { projectId };
        return coreCall(method, payload)
          .then(function (value) {
            setPreview(value);
            setPreviewLoading(false);
          })
          .catch(function (err) {
            setPreviewError(err);
            setPreviewLoading(false);
          });
      }, [projectId, effectivePreviewTaskId]);

      React.useEffect(function () {
        setLoading(true);
        void load();
        const timer = window.setInterval(function () { void load(); }, 3000);
        return function () { window.clearInterval(timer); };
      }, [load]);

      React.useEffect(function () {
        void loadPreview();
      }, [loadPreview]);

      function refreshAll() {
        return Promise.all([load(), loadPreview()]).then(function () {
          if (typeof props.onChanged === 'function') return props.onChanged();
        });
      }

      async function decide(candidateId, action) {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
          await coreCall(action === 'promote' ? 'promoteMemoryCandidate' : 'rejectMemoryCandidate', { candidateId });
          await refreshAll();
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      async function updateItem(itemId, payload) {
        if (busy) return false;
        setBusy(true);
        setError(null);
        try {
          await coreCall('updateMemoryItem', { memoryId: itemId, ...payload });
          await refreshAll();
          return true;
        } catch (err) {
          setError(err);
          return false;
        } finally {
          setBusy(false);
        }
      }

      async function archive(itemId) {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
          await coreCall('archiveMemoryItem', { memoryId: itemId });
          await refreshAll();
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      async function restore(itemId) {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
          await coreCall('restoreMemoryItem', { memoryId: itemId });
          await refreshAll();
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      async function changePolicy(next) {
        if (busy || !currentProject) return;
        setPolicy(next);
        setBusy(true);
        setError(null);
        try {
          await coreCall('setProjectMemoryPolicy', { projectId, memoryPolicy: next });
          await load();
          if (typeof props.onChanged === 'function') await props.onChanged();
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      async function scanHistory() {
        if (busy) return;
        setBusy(true);
        setError(null);
        setScanNotice(null);
        try {
          const result = await coreCall('requestExtraction', {
            projectId: projectId === 'all' ? undefined : projectId,
          });
          const sessions = result?.sessions ?? 0;
          if (sessions === 0) setScanNotice(t('memoryExtractEmpty'));
          else setScanNotice(t('memoryExtractStarted', { total: sessions }));
          await refreshAll();
        } catch (err) {
          setError(new Error(err.message || t('memoryExtractFailed')));
        } finally {
          setBusy(false);
        }
      }

      function startEdit(item) {
        setEditingId(item.id);
        setEditKind(item.kind);
        setEditTitle(item.title || '');
        setEditBody(item.body || '');
        setEditRationale(item.rationale || '');
        setEditAlternatives(item.alternatives || '');
        setError(null);
      }

      function cancelEdit() {
        setEditingId(null);
      }

      async function saveEdit(itemId) {
        if (!editTitle.trim() || !editBody.trim()) {
          setError(new Error(t('memoryEditRequired')));
          return;
        }
        const ok = await updateItem(itemId, {
          kind: editKind,
          title: editTitle.trim(),
          body: editBody.trim(),
          rationale: editRationale.trim(),
          alternatives: editAlternatives.trim(),
        });
        if (ok) setEditingId(null);
      }

      const jobCounts = data?.extractor?.counts || {};
      const activeJobs = (jobCounts.pending ?? 0) + (jobCounts.running ?? 0);
      const draining = data?.extractor?.draining === true;
      const scanning = busy || activeJobs > 0 || draining;
      const allCandidates = data?.candidates || [];
      const allItems = data?.items || [];
      const needle = query.trim().toLowerCase();
      const activeAll = allItems.filter(function (item) { return item.status === 'active'; });
      const archivedAll = allItems.filter(function (item) { return item.status === 'archived'; });

      function memoryMatches(item) {
        if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
        if (scopeFilter !== 'all' && item.scope !== scopeFilter) return false;
        if (!needle) return true;
        return [item.title, item.body, item.topic, item.projectName, item.taskTitle]
          .filter(Boolean)
          .join('\n')
          .toLowerCase()
          .includes(needle);
      }

      const candidates = allCandidates.filter(memoryMatches);
      const activeItems = activeAll.filter(memoryMatches);
      const archivedItems = archivedAll.filter(memoryMatches);
      const hasFilters = needle !== '' || kindFilter !== 'all' || scopeFilter !== 'all';
      const countLabel = function (filtered, total) {
        return hasFilters ? `${filtered}/${total}` : String(total);
      };
      const previewSelection = preview?.selection || null;
      const previewMap = new Map();
      if (previewSelection) {
        for (const entry of previewSelection.project || []) previewMap.set(entry.id, entry);
        for (const entry of previewSelection.task || []) previewMap.set(entry.id, entry);
      }
      const previewTask = preview?.taskId || null;
      const previewProjectId = preview?.projectId || null;

      function briefState(item) {
        if (!previewSelection || item.status !== 'active' || !item.projectId) return null;
        if (item.projectId !== previewProjectId) return null;
        if (previewTask) {
          if (item.scope === 'task' && item.taskId !== previewTask) return null;
        } else if (item.scope !== 'project') {
          return null;
        }
        const entry = previewMap.get(item.id);
        return entry ? { included: true, entry } : { included: false };
      }

      function memoryRow(item, pending) {
        const archived = item.status === 'archived';
        const meta = [
          h('span', { className: 'tb-chip', key: 'kind' }, memoryKindLabel(t, item.kind)),
          h('span', { className: 'tb-chip', key: 'scope' }, item.scope === 'project' ? t('memoryScopeProject') : t('memoryScopeTask')),
        ];
        if (item.projectName) meta.push(h('span', { className: 'tb-chip', key: 'project', title: item.projectName }, item.projectName));
        if (item.taskTitle) meta.push(h('span', { className: 'tb-memory-meta', key: 'task', title: item.taskTitle }, item.taskTitle));
        if (item.confidence !== null && item.confidence !== undefined) {
          meta.push(h('span', { className: 'tb-memory-meta', key: 'confidence' }, t('memoryConfidence', { n: Math.round(item.confidence * 100) })));
        }
        if (!pending && item.pinned) {
          meta.push(h('span', { className: 'tb-chip', key: 'pinned' }, t('memoryPinned')));
        }
        if (!pending && item.importance !== undefined && item.importance !== null) {
          meta.push(h('span', { className: 'tb-memory-meta', key: 'importance' }, `${t('memoryImportance')} ${item.importance}`));
        }
        if (archived) meta.push(h('span', { className: 'tb-chip', key: 'archived' }, t('memoryArchivedSection')));
        const brief = briefState(item);
        if (brief) {
          meta.push(h('span', {
            className: 'tb-chip' + (brief.included ? ' tb-chip-brief' : ''),
            key: 'brief',
            title: t('memoryBriefSortHint'),
          }, brief.included ? t('memoryBriefIncluded', { n: brief.entry.rank }) : t('memoryBriefExcluded')));
        }
        const editing = !pending && editingId === item.id;
        return h('div', { className: 'tb-memory-item', key: item.id },
          h('div', { className: 'tb-memory-head' }, meta),
          editing
            ? h('div', { className: 'tb-memory-edit' },
              h('div', { className: 'tb-field' },
                h('span', { className: 'tb-label' }, t('memoryFilterKind')),
                h('select', {
                  className: 'tb-select',
                  value: editKind,
                  disabled: busy,
                  onChange: function (event) { setEditKind(event.target.value); },
                }, MEMORY_KIND_VALUES.map(function (kind) {
                  return h('option', { value: kind, key: kind }, memoryKindLabel(t, kind));
                }))
              ),
              h('div', { className: 'tb-field' },
                h('span', { className: 'tb-label' }, t('memoryFieldTitle')),
                h('input', {
                  className: 'tb-input',
                  value: editTitle,
                  maxLength: 200,
                  onChange: function (event) { setEditTitle(event.target.value); },
                })
              ),
              h('div', { className: 'tb-field' },
                h('span', { className: 'tb-label' }, t('memoryFieldBody')),
                h('textarea', {
                  className: 'tb-textarea',
                  value: editBody,
                  onChange: function (event) { setEditBody(event.target.value); },
                })
              ),
              h('div', { className: 'tb-field' },
                h('span', { className: 'tb-label' }, t('memoryFieldRationale')),
                h('textarea', {
                  className: 'tb-textarea',
                  value: editRationale,
                  onChange: function (event) { setEditRationale(event.target.value); },
                })
              ),
              h('div', { className: 'tb-field' },
                h('span', { className: 'tb-label' }, t('memoryFieldAlternatives')),
                h('textarea', {
                  className: 'tb-textarea',
                  value: editAlternatives,
                  onChange: function (event) { setEditAlternatives(event.target.value); },
                })
              ),
              h('div', { className: 'tb-memory-actions' },
                h('button', {
                  type: 'button',
                  className: 'tb-btn tb-btn-primary',
                  disabled: busy,
                  onClick: function () { void saveEdit(item.id); },
                }, t('save')),
                h('button', {
                  type: 'button',
                  className: 'tb-btn',
                  disabled: busy,
                  onClick: cancelEdit,
                }, t('cancel'))
              )
            )
            : h(React.Fragment, null,
              h('h4', { className: 'tb-memory-title' }, item.title),
              h('p', { className: 'tb-memory-body' }, item.body),
              item.rationale ? h('div', { className: 'tb-memory-meta' }, item.rationale) : null,
              item.alternatives ? h('div', { className: 'tb-memory-meta' }, item.alternatives) : null,
              pending
                ? h('div', { className: 'tb-memory-actions' },
                  h('button', {
                    type: 'button',
                    className: 'tb-btn tb-btn-primary',
                    disabled: busy,
                    onClick: function () { void decide(item.id, 'promote'); },
                  }, t('memoryApprove')),
                  h('button', {
                    type: 'button',
                    className: 'tb-btn',
                    disabled: busy,
                    onClick: function () { void decide(item.id, 'reject'); },
                  }, t('memoryReject'))
                )
                : archived
                  ? h('div', { className: 'tb-memory-actions' },
                    h('button', {
                      type: 'button',
                      className: 'tb-btn',
                      disabled: busy,
                      onClick: function () { void restore(item.id); },
                    }, t('memoryRestore'))
                  )
                  : h('div', { className: 'tb-memory-actions' },
                    h('button', {
                      type: 'button',
                      className: 'tb-btn',
                      disabled: busy,
                      onClick: function () { void updateItem(item.id, { pinned: !item.pinned }); },
                    }, item.pinned ? t('memoryUnpin') : t('memoryPin')),
                    h('label', { className: 'tb-memory-importance', title: t('memoryImportanceHint') },
                      h('span', null, t('memoryImportance')),
                      h('select', {
                        className: 'tb-select',
                        value: String(item.importance ?? 0),
                        disabled: busy,
                        onChange: function (event) {
                          void updateItem(item.id, { importance: Number(event.target.value) });
                        },
                      }, [0, 1, 2, 3, 4, 5].map(function (value) {
                        return h('option', { value: String(value), key: value }, String(value));
                      }))
                    ),
                    h('button', {
                      type: 'button',
                      className: 'tb-btn',
                      disabled: busy,
                      onClick: function () { startEdit(item); },
                    }, t('memoryEdit')),
                    h('button', {
                      type: 'button',
                      className: 'tb-btn',
                      disabled: busy,
                      onClick: function () { void archive(item.id); },
                    }, t('memoryArchive'))
                  )
            )
        );
      }

      return h(CoreDialog, {
        title: t('memoryTitle'),
        onClose: props.onClose,
        Portal: props.Portal,
        wide: true,
        footer: h('button', { type: 'button', className: 'tb-btn', onClick: props.onClose }, t('close')),
      },
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('project')),
          h('select', {
            className: 'tb-select',
            value: projectId,
            onChange: function (event) {
              setProjectId(event.target.value);
              setScanNotice(null);
            },
          },
          h('option', { value: 'all' }, t('allProjects')),
          projects.map(function (project) {
            return h('option', { value: project.id, key: project.id }, project.name);
          }))
        ),
        currentProject
          ? h('div', { className: 'tb-field' },
            h('span', { className: 'tb-label' }, t('memoryPolicyLabel')),
            h('select', {
              className: 'tb-select',
              value: policy,
              disabled: busy,
              onChange: function (event) { void changePolicy(event.target.value); },
            },
            h('option', { value: 'hybrid' }, t('memoryPolicyHybrid')),
            h('option', { value: 'auto' }, t('memoryPolicyAuto')),
            h('option', { value: 'manual' }, t('memoryPolicyManual'))),
            h('div', { className: 'tb-note' }, t('memoryPolicyHint'))
          )
          : null,
        h('div', { className: 'tb-field' },
          h('div', { className: 'tb-row-actions' },
            h('button', {
              type: 'button',
              className: 'tb-btn',
              disabled: scanning,
              onClick: function () { void scanHistory(); },
            }, scanning ? t('memoryScanning') : t('memoryExtract'))
          ),
          scanNotice ? h('div', { className: 'tb-note' }, scanNotice) : null
        ),
        h('div', { className: 'tb-field' },
          h('div', { className: 'tb-memory-filters' },
            h('input', {
              type: 'search',
              className: 'tb-input',
              placeholder: t('memorySearchPlaceholder'),
              'aria-label': t('memorySearchPlaceholder'),
              value: query,
              onChange: function (event) { setQuery(event.target.value); },
            }),
            h('label', { className: 'tb-memory-filter' },
              h('span', null, t('memoryFilterKind')),
              h('select', {
                className: 'tb-select',
                value: kindFilter,
                'aria-label': t('memoryFilterKind'),
                title: t('memoryFilterKind'),
                onChange: function (event) { setKindFilter(event.target.value); },
              },
                h('option', { value: 'all' }, t('memoryFilterAll')),
                MEMORY_KIND_VALUES.map(function (kind) {
                  return h('option', { value: kind, key: kind }, memoryKindLabel(t, kind));
                })
              )
            ),
            h('label', { className: 'tb-memory-filter' },
              h('span', null, t('memoryFilterScope')),
              h('select', {
                className: 'tb-select',
                value: scopeFilter,
                'aria-label': t('memoryFilterScope'),
                title: t('memoryFilterScope'),
                onChange: function (event) { setScopeFilter(event.target.value); },
              },
                h('option', { value: 'all' }, t('memoryFilterAll')),
                h('option', { value: 'project' }, t('memoryScopeProject')),
                h('option', { value: 'task' }, t('memoryScopeTask'))
              )
            ),
            h('label', { className: 'tb-check' },
              h('input', {
                type: 'checkbox',
                checked: showArchived,
                onChange: function (event) { setShowArchived(event.target.checked); },
              }),
              h('span', null, t('memoryShowArchived'))
            )
          )
        ),
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('memoryBriefPreview')),
          projectId === 'all'
            ? h('div', { className: 'tb-note' }, t('memoryBriefChooseProject'))
            : h(React.Fragment, null,
              h('div', { className: 'tb-row-actions' },
                h('select', {
                  className: 'tb-select',
                  value: effectivePreviewTaskId,
                  'aria-label': t('memoryBriefTarget'),
                  title: t('memoryBriefTarget'),
                  onChange: function (event) { setPreviewTaskId(event.target.value); },
                },
                  h('option', { value: '' }, t('memoryBriefProject')),
                  projectTasks.map(function (task) {
                    return h('option', { value: task.id, key: task.id }, task.title);
                  })
                ),
                h('button', {
                  type: 'button',
                  className: 'tb-btn',
                  disabled: previewLoading,
                  onClick: function () { void loadPreview(); },
                }, t('memoryBriefRefresh'))
              ),
              previewError ? h('div', { className: 'tb-error' }, String(previewError.message || previewError)) : null,
              preview
                ? h('div', { className: 'tb-brief-preview' },
                  h('div', { className: 'tb-brief-summary' }, previewTask
                    ? t('memoryBriefSummary', {
                      projectSelected: previewSelection?.project?.length ?? 0,
                      projectLimit: previewSelection?.limits?.project ?? 0,
                      projectTotal: previewSelection?.totals?.project ?? 0,
                      taskSelected: previewSelection?.task?.length ?? 0,
                      taskLimit: previewSelection?.limits?.task ?? 0,
                      taskTotal: previewSelection?.totals?.task ?? 0,
                    })
                    : t('memoryBriefSummaryProject', {
                      projectSelected: previewSelection?.project?.length ?? 0,
                      projectLimit: previewSelection?.limits?.project ?? 0,
                      projectTotal: previewSelection?.totals?.project ?? 0,
                    })),
                  h('div', { className: 'tb-note' }, t('memoryBriefSortHint')),
                  h('div', { className: 'tb-brief-selection' },
                    ((previewSelection?.project || []).concat(previewSelection?.task || [])).map(function (entry) {
                      return h('div', { className: 'tb-brief-row', key: entry.id },
                        h('span', { className: 'tb-chip' }, entry.scope === 'project' ? t('memoryScopeProject') : t('memoryScopeTask')),
                        h('span', { className: 'tb-brief-rank' }, '#' + entry.rank),
                        h('span', { className: 'tb-brief-title', title: entry.title }, entry.title),
                        h('span', { className: 'tb-memory-meta' }, entry.pinned ? t('memoryPinned') : `${t('memoryImportance')} ${entry.importance}`)
                      );
                    })
                  ),
                  h('details', { className: 'tb-brief-details' },
                    h('summary', null, t('memoryBriefText')),
                    h('pre', { className: 'tb-brief-text' }, preview.text)
                  )
                )
                : previewLoading ? h('div', { className: 'tb-note' }, t('loading')) : null
            )
        ),
        error ? h('div', { className: 'tb-error' }, String(error.message || error)) : null,
        loading && !data ? h('div', { className: 'tb-note' }, t('loading')) : null,
        data
          ? h(React.Fragment, null,
            h('div', { className: 'tb-field' },
              h('span', { className: 'tb-label' }, `${t('memoryPendingSection')} (${countLabel(candidates.length, allCandidates.length)})`)
            ),
            candidates.length === 0
              ? h('div', { className: 'tb-note' }, t('memoryNoPending'))
              : h('div', { className: 'tb-memory-list' }, candidates.map(function (item) { return memoryRow(item, true); })),
            h('div', { className: 'tb-field' },
              h('span', { className: 'tb-label' }, `${t('memoryActiveSection')} (${countLabel(activeItems.length, activeAll.length)})`)
            ),
            activeItems.length === 0
              ? h('div', { className: 'tb-note' }, t('memoryNoActive'))
              : h('div', { className: 'tb-memory-list' }, activeItems.map(function (item) { return memoryRow(item, false); })),
            showArchived
              ? h(React.Fragment, null,
                h('div', { className: 'tb-field' },
                  h('span', { className: 'tb-label' }, `${t('memoryArchivedSection')} (${countLabel(archivedItems.length, archivedAll.length)})`)
                ),
                archivedItems.length === 0
                  ? h('div', { className: 'tb-note' }, t('memoryNoArchived'))
                  : h('div', { className: 'tb-memory-list' }, archivedItems.map(function (item) { return memoryRow(item, false); }))
              )
              : null
          )
          : null
      );
    }

    function ProjectOverview(props) {
      const t = translate;
      const projects = props.projects || [];
      const tasks = props.tasks || [];
      const automations = props.automations || [];
      if (projects.length === 0) {
        return h('div', { className: 'tb-search-empty' }, t('searchNoResults'));
      }
      return h('div', { className: 'tb-project-overview' },
        h('div', { className: 'tb-project-overview-head' },
          h('h2', { className: 'tb-project-title' }, t('allProjects')),
          h('span', { className: 'tb-project-section-hint' }, t('projectOverviewHint')),
          props.previousProjectId
            ? h('button', {
              type: 'button',
              className: 'tb-btn',
              onClick: function () { props.onSelectProject(props.previousProjectId); },
            }, t('backToProject'))
            : null
        ),
        h('div', { className: 'tb-project-overview-list' }, projects.map(function (project) {
          const projectTasks = tasks.filter(function (task) { return task.projectId === project.id; });
          const projectAutomations = automations.filter(function (automation) { return automation.projectId === project.id; });
          const counts = project.taskCounts || {
            total: projectTasks.length,
            planned: 0,
            active: 0,
            review: 0,
            done: 0,
            cancelled: 0,
          };
          const sortedTasks = projectTasks.slice().sort(function (left, right) {
            return (right.updatedAt || 0) - (left.updatedAt || 0);
          });
          const previewTasks = sortedTasks.slice(0, 5);
          return h('article', { className: 'tb-project-overview-card', key: project.id },
            h('div', { className: 'tb-project-overview-card-head' },
              h('button', {
                type: 'button',
                className: 'tb-titlebtn tb-project-overview-title',
                title: project.name,
                onClick: function () { props.onSelectProject(project.id); },
              }, project.name),
              h('span', { className: 'tb-project-total' }, projectTaskCountLabel(t, counts.total ?? projectTasks.length)),
              h('div', { className: 'tb-project-overview-actions' },
                h('button', {
                  type: 'button',
                  className: 'tb-btn',
                  onClick: function () { props.onEditProject(project.id); },
                }, t('edit')),
                h('button', {
                  type: 'button',
                  className: 'tb-btn',
                  onClick: function () { props.onOpenProjectDetail(project.id); },
                }, t('projectDetail'))
              )
            ),
            h('div', { className: 'tb-project-stats' },
              ['planned', 'active', 'review', 'done'].map(function (lifecycle) {
                return h('span', { className: 'tb-project-stat', key: lifecycle },
                  h('span', null, lifecycleLabel(t, lifecycle)),
                  h('strong', null, String(counts[lifecycle] ?? 0))
                );
              })
            ),
            project.objective
              ? h('p', { className: 'tb-project-objective' }, project.objective)
              : h('p', { className: 'tb-note' }, t('projectNoObjective')),
            project.background
              ? h('p', { className: 'tb-project-background' }, project.background)
              : h('p', { className: 'tb-note' }, t('projectNoBackground')),
            h('div', { className: 'tb-project-meta' },
              h('span', { className: 'tb-chip' }, `${t('projectStatus')} · ${projectStatusLabel(t, project.status)}`),
              h('span', { className: 'tb-chip' }, `${t('memoryPolicyLabel')} · ${memoryPolicyLabel(t, project.memoryPolicy)}`),
              h('span', { className: 'tb-chip' }, projectAutomationCountLabel(t, projectAutomations.length))
            ),
            previewTasks.length > 0
              ? h('div', { className: 'tb-project-overview-tasks' },
                previewTasks.map(function (task) {
                  return h('button', {
                    type: 'button',
                    className: 'tb-project-overview-task',
                    key: task.id,
                    title: task.title,
                    onClick: function () { props.onOpenTask(task.id); },
                  },
                    h('span', { className: 'tb-dot tb-dot-' + task.lifecycle, 'aria-hidden': 'true' }),
                    h('span', { className: 'tb-project-overview-task-title' }, task.title),
                    h('span', { className: 'tb-chip' }, lifecycleLabel(t, task.lifecycle))
                  );
                }),
                sortedTasks.length > 5
                  ? h('span', { className: 'tb-note' }, '+' + (sortedTasks.length - 5))
                  : null
              )
              : h('div', { className: 'tb-note' }, t('projectNoTasks'))
          );
        }))
      );
    }

    function ProjectDetailDialog(props) {
      const t = translate;
      const project = props.project;
      if (!project) return null;
      const tasks = props.tasks || [];
      const projectTasks = tasks
        .filter(function (task) { return task.projectId === project.id; })
        .slice()
        .sort(function (left, right) { return (right.updatedAt || 0) - (left.updatedAt || 0); });
      const taskById = new Map(projectTasks.map(function (task) { return [task.id, task]; }));
      const relations = (props.relations || []).filter(function (relation) { return relation.projectId === project.id; });
      const automations = (props.automations || []).filter(function (automation) { return automation.projectId === project.id; });
      const counts = project.taskCounts || {
        total: projectTasks.length,
        planned: 0,
        active: 0,
        review: 0,
        done: 0,
        cancelled: 0,
      };
      const workspace = (props.workspaces || []).find(function (item) {
        return item.workspaceId === project.defaultWorkspaceId;
      }) || null;
      const workspaceLabel = workspace
        ? (workspace.title || workspace.path || workspace.workspaceId)
        : (project.defaultWorkspaceId || t('noWorkspace'));
      return h(CoreDialog, {
        title: t('projectDetail'),
        Portal: props.Portal,
        wide: true,
        onClose: props.onClose,
        footer: [
          h('button', { type: 'button', className: 'tb-btn', key: 'close', onClick: props.onClose }, t('close')),
          h('button', {
            type: 'button',
            className: 'tb-btn',
            key: 'memory',
            onClick: function () { props.onOpenMemory(project.id); },
          }, t('memory')),
          h('button', {
            type: 'button',
            className: 'tb-btn',
            key: 'edit',
            onClick: function () { props.onEditProject(project.id); },
          }, t('editProject')),
          project.id !== 'inbox'
            ? h('button', {
              type: 'button',
              className: 'tb-btn',
              key: 'archive',
              onClick: function () {
                props.onSetProjectStatus(project.id, project.status === 'archived' ? 'active' : 'archived');
              },
            }, project.status === 'archived' ? t('unarchiveProject') : t('archiveProject'))
            : null,
          project.id !== 'inbox'
            ? h('button', {
              type: 'button',
              className: 'tb-btn tb-btn-danger',
              key: 'delete',
              onClick: function () { props.onDeleteProject(project.id); },
            }, t('deleteProject'))
            : null,
          h('button', {
            type: 'button',
            className: 'tb-btn tb-btn-primary',
            key: 'open',
            onClick: function () { props.onOpenProject(project.id); },
          }, t('openProject')),
        ],
      },
        h('div', { className: 'tb-detail-hero' },
          h('div', { className: 'tb-detail-hero-head' },
            h('h3', { className: 'tb-detail-title-main' }, project.name),
            h('span', { className: 'tb-chip' }, projectTaskCountLabel(t, counts.total ?? projectTasks.length))
          ),
          h('div', { className: 'tb-project-stats' },
            ['planned', 'active', 'review', 'done'].map(function (lifecycle) {
              return h('span', { className: 'tb-project-stat', key: lifecycle },
                h('span', null, lifecycleLabel(t, lifecycle)),
                h('strong', null, String(counts[lifecycle] ?? 0))
              );
            })
          ),
          h('div', { className: 'tb-project-meta' },
            h('span', { className: 'tb-chip' }, `${t('projectStatus')} · ${projectStatusLabel(t, project.status)}`),
            h('span', { className: 'tb-chip' }, `${t('memoryPolicyLabel')} · ${memoryPolicyLabel(t, project.memoryPolicy)}`),
            h('span', { className: 'tb-chip' }, projectAutomationCountLabel(t, automations.length))
          ),
          h('div', { className: 'tb-detail-meta' },
            h('span', null, `${t('defaultWorkspace')}: ${workspaceLabel}`),
            project.createdAt ? h('span', null, t('timelineCreated', { date: formatDateValue(project.createdAt) })) : null,
            project.updatedAt ? h('span', null, t('timelineUpdated', { date: formatDateValue(project.updatedAt) })) : null
          )
        ),
        h('div', { className: 'tb-detail-section' },
          h('h4', { className: 'tb-detail-section-title' }, t('projectObjective')),
          project.objective
            ? h('div', { className: 'tb-detail-text' }, project.objective)
            : h('div', { className: 'tb-note' }, t('projectNoObjective'))
        ),
        h('div', { className: 'tb-detail-section' },
          h('h4', { className: 'tb-detail-section-title' }, t('projectBackground')),
          project.background
            ? h('div', { className: 'tb-detail-text' }, project.background)
            : h('div', { className: 'tb-note' }, t('projectNoBackground'))
        ),
        h('div', { className: 'tb-detail-section' },
          h('div', { className: 'tb-detail-section-head' },
            h('h4', { className: 'tb-detail-section-title' }, t('projectTaskList')),
            h('span', { className: 'tb-detail-section-hint' }, String(projectTasks.length))
          ),
          projectTasks.length === 0
            ? h('div', { className: 'tb-note' }, t('projectNoTasks'))
            : h('div', { className: 'tb-detail-task-list' }, projectTasks.map(function (task) {
              return h('button', {
                type: 'button',
                className: 'tb-detail-task-row',
                key: task.id,
                title: task.title,
                onClick: function () { props.onOpenTask(task.id); },
              },
                h('span', { className: 'tb-detail-task-title' }, task.title),
                h('span', { className: 'tb-chip' }, lifecycleLabel(t, task.lifecycle)),
                task.dueAt ? h('span', { className: 'tb-detail-task-meta' }, t('timelineDue', { date: formatDateValue(task.dueAt) })) : null
              );
            }))
        ),
        h('div', { className: 'tb-detail-section' },
          h('div', { className: 'tb-detail-section-head' },
            h('h4', { className: 'tb-detail-section-title' }, t('projectRelations')),
            h('span', { className: 'tb-detail-section-hint' }, String(relations.length))
          ),
          relations.length === 0
            ? h('div', { className: 'tb-note' }, t('projectNoRelations'))
            : h('div', { className: 'tb-relation-list' }, relations.map(function (relation) {
              const from = taskById.get(relation.fromTaskId);
              const to = taskById.get(relation.toTaskId);
              return h('div', { className: 'tb-relation-row', key: relation.id },
                h('span', { className: 'tb-chip' }, relationTypeLabel(t, relation.type)),
                h('button', {
                  type: 'button',
                  className: 'tb-linkbtn tb-relation-task',
                  title: from?.title || relation.fromTaskId,
                  onClick: function () { props.onOpenTask(relation.fromTaskId); },
                }, from?.title || relation.fromTaskId),
                h('span', { className: 'tb-relation-arrow', 'aria-hidden': 'true' }, relation.type === 'relates_to' ? '↔' : '→'),
                h('button', {
                  type: 'button',
                  className: 'tb-linkbtn tb-relation-task',
                  title: to?.title || relation.toTaskId,
                  onClick: function () { props.onOpenTask(relation.toTaskId); },
                }, to?.title || relation.toTaskId)
              );
            }))
        ),
        h('div', { className: 'tb-detail-section' },
          h('div', { className: 'tb-detail-section-head' },
            h('h4', { className: 'tb-detail-section-title' }, t('projectAutomations')),
            h('span', { className: 'tb-detail-section-hint' }, String(automations.length))
          ),
          automations.length === 0
            ? h('div', { className: 'tb-note' }, t('projectNoAutomations'))
            : h('div', { className: 'tb-automation-list' }, automations.map(function (automation) {
              return h('div', { className: 'tb-automation-item', key: automation.scheduleId },
                h('div', { className: 'tb-automation-head' },
                  h('span', { className: 'tb-automation-title', title: automation.title }, automation.title),
                  h('span', { className: 'tb-chip' }, automationStatusLabel(t, automation.status)),
                  h('span', { className: 'tb-chip' }, automationTargetLabel(t, automation.targetKind))
                ),
                automation.rule
                  ? h('div', { className: 'tb-automation-meta' }, h('span', { className: 'tb-automation-rule' }, automation.rule))
                  : null,
                h('div', { className: 'tb-automation-meta' },
                  h('span', null, `${t('automationLinkedTask')}: `),
                  h('button', {
                    type: 'button',
                    className: 'tb-linkbtn',
                    onClick: function () { props.onOpenTask(automation.taskId); },
                  }, automation.taskTitle || automation.taskId)
                )
              );
            }))
        )
      );
    }

    function DeleteProjectDialog(props) {
      const t = translate;
      const project = props.project;
      if (!project) return null;
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(null);
      const taskCount = project.taskCounts?.total ?? 0;

      async function confirm() {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
          await props.onConfirm();
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      return h(CoreDialog, {
        title: t('deleteProject'),
        Portal: props.Portal,
        onClose: props.onClose,
        footer: [
          h('button', { type: 'button', className: 'tb-btn', key: 'cancel', onClick: props.onClose }, t('cancel')),
          h('button', {
            type: 'button',
            className: 'tb-btn tb-btn-danger',
            key: 'delete',
            disabled: busy,
            onClick: confirm,
          }, t('deleteProjectConfirm')),
        ],
      },
        h('div', { className: 'tb-field' },
          h('span', { className: 'tb-label' }, t('projectName')),
          h('div', { className: 'tb-detail-text' }, project.name)
        ),
        h('div', { className: 'tb-note' }, t('deleteProjectWarning')),
        taskCount > 0 ? h('div', { className: 'tb-note' }, t('deleteProjectTasksNote', { n: taskCount })) : null,
        error ? h('div', { className: 'tb-error' }, String(error.message || error)) : null
      );
    }

    function TaskDetailDialog(props) {
      const t = translate;
      const task = props.task;
      if (!task) return null;
      const tasks = props.tasks || [];
      const taskById = new Map(tasks.map(function (item) { return [item.id, item]; }));
      const relations = (props.relations || []).filter(function (relation) {
        return relation.fromTaskId === task.id || relation.toTaskId === task.id;
      });
      const automation = (props.automations || []).find(function (item) { return item.taskId === task.id; }) || null;
      const primarySessions = (task.sessions || []).filter(function (session) { return session.role === 'primary'; });
      const subagents = (task.sessions || []).filter(function (session) { return session.role === 'subagent'; });
      const review = task.reviewState ? reviewStateLabel(t, task.reviewState) : '';
      const reviewActions = [];
      if (task.lifecycle === 'active' && primarySessions.length > 0) {
        reviewActions.push(h('button', {
          type: 'button',
          className: 'tb-btn tb-btn-primary',
          key: 'submit_review',
          onClick: function () { props.onAction('submit_review'); },
        }, t('submitReview')));
      }
      if (task.lifecycle === 'active') {
        reviewActions.push(h('button', {
          type: 'button',
          className: 'tb-btn',
          key: 'complete',
          onClick: function () { props.onAction('complete'); },
        }, t('complete')));
      }
      if (task.lifecycle === 'review') {
        reviewActions.push(h('button', {
          type: 'button',
          className: 'tb-btn tb-btn-primary',
          key: 'accept',
          onClick: function () { props.onAction('accept'); },
        }, t('accept')));
        reviewActions.push(h('button', {
          type: 'button',
          className: 'tb-btn',
          key: 'reject',
          onClick: function () { props.onAction('reject'); },
        }, t('sendBack')));
      }
      if (task.lifecycle === 'done' || task.lifecycle === 'cancelled') {
        reviewActions.push(h('button', {
          type: 'button',
          className: 'tb-btn',
          key: 'reopen',
          onClick: function () { props.onAction('reopen'); },
        }, t('reopen')));
      }
      return h(CoreDialog, {
        title: t('taskDetail'),
        Portal: props.Portal,
        wide: true,
        onClose: props.onClose,
        footer: [
          h('button', { type: 'button', className: 'tb-btn', key: 'close', onClick: props.onClose }, t('close')),
          h('button', { type: 'button', className: 'tb-btn', key: 'sessions', onClick: props.onManageSessions }, t('manageSessions')),
          h('button', { type: 'button', className: 'tb-btn tb-btn-primary', key: 'edit', onClick: props.onEdit }, t('edit')),
        ],
      },
        h('div', { className: 'tb-detail-hero' },
          h('div', { className: 'tb-detail-hero-head' },
            h('h3', { className: 'tb-detail-title-main' }, task.title),
            h('span', { className: 'tb-chip' }, lifecycleLabel(t, task.lifecycle)),
            review ? h('span', { className: 'tb-chip' }, review) : null,
            automation ? h('span', { className: 'tb-chip tb-chip-auto', title: automation.title }, t('automationBadge')) : null
          ),
          h('div', { className: 'tb-detail-meta' },
            h('button', {
              type: 'button',
              className: 'tb-chip tb-chip-btn',
              onClick: function () { props.onOpenProject(task.projectId); },
            }, task.projectName || t('taskUnassigned')),
            task.primarySessionTitle ? h('span', null, task.primarySessionTitle) : null
          ),
          h('div', { className: 'tb-detail-meta' },
            task.createdAt ? h('span', null, t('timelineCreated', { date: formatDateValue(task.createdAt) })) : null,
            task.dueAt ? h('span', null, t('timelineDue', { date: formatDateValue(task.dueAt) })) : null,
            task.completedAt ? h('span', null, t('timelineCompleted', { date: formatDateValue(task.completedAt) })) : null,
            task.updatedAt ? h('span', null, t('timelineUpdated', { date: formatDateValue(task.updatedAt) })) : null
          )
        ),
        reviewActions.length > 0
          ? h('div', { className: 'tb-detail-section' },
            h('div', { className: 'tb-detail-actions' }, reviewActions),
            h('div', { className: 'tb-note' }, t('reviewHint'))
          )
          : null,
        h('div', { className: 'tb-detail-section' },
          h('h4', { className: 'tb-detail-section-title' }, t('taskGoal')),
          task.goal
            ? h('div', { className: 'tb-detail-text' }, task.goal)
            : h('div', { className: 'tb-note' }, t('taskNoGoal'))
        ),
        h('div', { className: 'tb-detail-section' },
          h('h4', { className: 'tb-detail-section-title' }, t('taskAcceptance')),
          task.acceptance
            ? h('div', { className: 'tb-detail-text' }, task.acceptance)
            : h('div', { className: 'tb-note' }, t('taskNoAcceptance'))
        ),
        h('div', { className: 'tb-detail-section' },
          h('div', { className: 'tb-detail-section-head' },
            h('h4', { className: 'tb-detail-section-title' }, t('primarySessionsSection')),
            h('span', { className: 'tb-detail-section-hint' }, String(primarySessions.length))
          ),
          primarySessions.length === 0
            ? h('div', { className: 'tb-note' }, t('noLinkedSessions'))
            : h('div', { className: 'tb-detail-session-list' }, primarySessions.map(function (session) {
              return h('div', { className: 'tb-detail-session-row', key: session.id },
                h('span', { className: 'tb-detail-session-title', title: session.title || '' }, session.title || t('unnamedSession')),
                h('button', {
                  type: 'button',
                  className: 'tb-btn',
                  onClick: function () { props.onOpenSession(session.id); },
                }, t('openSession'))
              );
            })),
          subagents.length > 0
            ? h('div', { className: 'tb-note' }, t('subagentSessionsSection', { n: subagents.length }))
            : null
        ),
        h('div', { className: 'tb-detail-section' },
          h('div', { className: 'tb-detail-section-head' },
            h('h4', { className: 'tb-detail-section-title' }, t('projectRelations')),
            h('span', { className: 'tb-detail-section-hint' }, String(relations.length))
          ),
          relations.length === 0
            ? h('div', { className: 'tb-note' }, t('taskDetailNoRelations'))
            : h('div', { className: 'tb-relation-list' }, relations.map(function (relation) {
              const from = taskById.get(relation.fromTaskId);
              const to = taskById.get(relation.toTaskId);
              return h('div', { className: 'tb-relation-row', key: relation.id },
                h('span', { className: 'tb-chip' }, relationTypeLabel(t, relation.type)),
                h('button', {
                  type: 'button',
                  className: 'tb-linkbtn tb-relation-task',
                  title: from?.title || relation.fromTaskId,
                  onClick: function () { props.onOpenTask(relation.fromTaskId); },
                }, from?.title || relation.fromTaskId),
                h('span', { className: 'tb-relation-arrow', 'aria-hidden': 'true' }, relation.type === 'relates_to' ? '↔' : '→'),
                h('button', {
                  type: 'button',
                  className: 'tb-linkbtn tb-relation-task',
                  title: to?.title || relation.toTaskId,
                  onClick: function () { props.onOpenTask(relation.toTaskId); },
                }, to?.title || relation.toTaskId)
              );
            }))
        ),
        automation
          ? h('div', { className: 'tb-detail-section' },
            h('h4', { className: 'tb-detail-section-title' }, t('projectAutomations')),
            h('div', { className: 'tb-automation-item' },
              h('div', { className: 'tb-automation-head' },
                h('span', { className: 'tb-automation-title', title: automation.title }, automation.title),
                h('span', { className: 'tb-chip' }, automationStatusLabel(t, automation.status)),
                h('span', { className: 'tb-chip' }, automationTargetLabel(t, automation.targetKind))
              ),
              automation.rule
                ? h('div', { className: 'tb-automation-meta' }, h('span', { className: 'tb-automation-rule' }, automation.rule))
                : null,
              automation.rule || automation.scheduledAt
                ? h('div', { className: 'tb-automation-meta' },
                  automation.scheduledAt
                    ? h('span', null, t('automationNextRun', { date: formatDateTimeValue(automation.scheduledAt) }))
                    : null,
                  automation.lastDeliveryAt
                    ? h('span', null, t('automationLastRun', { date: formatDateTimeValue(automation.lastDeliveryAt) }))
                    : null
                )
                : null,
              automation.lastSessionId
                ? h('div', { className: 'tb-automation-actions' },
                  h('button', {
                    type: 'button',
                    className: 'tb-btn',
                    onClick: function () { props.onOpenSession(automation.lastSessionId); },
                  }, t('automationOpenLast'))
                )
                : null
            )
          )
          : null
      );
    }

    function ProjectView(props) {
      const t = translate;
      const projects = props.projects || [];
      const tasks = props.tasks || [];
      const relations = props.relations || [];
      const automations = props.automations || [];
      const selectedProjectId = props.selectedProjectId;
      const searchQuery = props.searchQuery || '';
      const project = projects.find(function (item) { return item.id === selectedProjectId; }) || null;
      const projectTasks = tasks.filter(function (task) { return task.projectId === selectedProjectId; });
      const projectSelfMatched = !searchQuery || (project
        ? projectOwnMatchesQuery(project, searchQuery)
        : false);
      const visibleProjectTasks = !searchQuery || projectSelfMatched
        ? projectTasks
        : projectTasks.filter(function (task) { return taskMatchesQuery(task, searchQuery); });
      const taskById = new Map(projectTasks.map(function (task) { return [task.id, task]; }));
      const projectRelations = relations.filter(function (relation) { return relation.projectId === selectedProjectId; });
      const projectAutomations = automations.filter(function (automation) { return automation.projectId === selectedProjectId; });
      const visibleTaskIds = new Set(visibleProjectTasks.map(function (task) { return task.id; }));
      const displayRelations = searchQuery && !projectSelfMatched
        ? projectRelations.filter(function (relation) {
          return visibleTaskIds.has(relation.fromTaskId) && visibleTaskIds.has(relation.toTaskId);
        })
        : projectRelations;
      const displayAutomations = searchQuery && !projectSelfMatched
        ? projectAutomations.filter(function (automation) {
          return visibleTaskIds.has(automation.taskId)
            || String(automation.title || '').toLowerCase().includes(searchQuery);
        })
        : projectAutomations;
      const automationByTask = new Map();
      for (const automation of automations) {
        if (!automationByTask.has(automation.taskId)) automationByTask.set(automation.taskId, automation);
      }
      const [fromTaskId, setFromTaskId] = React.useState(projectTasks[0]?.id || '');
      const [toTaskId, setToTaskId] = React.useState(projectTasks[1]?.id || projectTasks[0]?.id || '');
      const [relationType, setRelationType] = React.useState('depends_on');
      const [busy, setBusy] = React.useState(false);
      const [error, setError] = React.useState(null);

      React.useEffect(function () {
        const first = projectTasks[0]?.id || '';
        const second = projectTasks[1]?.id || first;
        setFromTaskId(function (current) {
          return projectTasks.some(function (task) { return task.id === current; }) ? current : first;
        });
        setToTaskId(function (current) {
          return projectTasks.some(function (task) { return task.id === current; }) ? current : second;
        });
        setError(null);
      }, [selectedProjectId, projectTasks.length]);

      const timelineTasks = visibleProjectTasks.slice().sort(function (left, right) {
        const leftTime = left.dueAt ?? left.createdAt ?? left.completedAt ?? 0;
        const rightTime = right.dueAt ?? right.createdAt ?? right.completedAt ?? 0;
        if (leftTime !== rightTime) return leftTime - rightTime;
        return (left.createdAt ?? 0) - (right.createdAt ?? 0) || String(left.title).localeCompare(String(right.title));
      });

      async function addRelation() {
        if (busy || !fromTaskId || !toTaskId) return;
        if (fromTaskId === toTaskId) {
          setError(new Error(t('relationSelf')));
          return;
        }
        setBusy(true);
        setError(null);
        try {
          await props.onAddRelation({ fromTaskId, toTaskId, type: relationType });
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      async function removeRelation(relationId) {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
          await props.onRemoveRelation(relationId);
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }

      const counts = project
        ? (project.taskCounts || {
          total: projectTasks.length,
          planned: 0,
          active: 0,
          review: 0,
          done: 0,
          cancelled: 0,
        })
        : { total: 0, planned: 0, active: 0, review: 0, done: 0, cancelled: 0 };
      const allTaskCount = projects.reduce(function (sum, item) {
        const total = item.taskCounts?.total;
        return sum + (Number.isFinite(total)
          ? total
          : tasks.filter(function (task) { return task.projectId === item.id; }).length);
      }, 0);
      const relationTypes = ['depends_on', 'parent_of', 'relates_to'];

      return h('div', { className: 'tb-project-layout' },
        h('aside', { className: 'tb-project-list' },
          h('div', { className: 'tb-project-list-title' }, t('projectListTitle')),
          h('button', {
            type: 'button',
            className: 'tb-project-item' + (selectedProjectId === 'all' ? ' tb-project-item-active' : ''),
            onClick: function () { props.onSelectProject('all'); },
          },
            h('span', { className: 'tb-project-item-name', title: t('allProjects') }, t('allProjects')),
            h('span', { className: 'tb-project-item-count' }, String(allTaskCount))
          ),
          projects.map(function (item) {
            const total = item.taskCounts?.total ?? 0;
            return h('button', {
              type: 'button',
              key: item.id,
              className: 'tb-project-item' + (item.id === selectedProjectId ? ' tb-project-item-active' : ''),
              onClick: function () { props.onSelectProject(item.id); },
            },
              h('span', { className: 'tb-project-item-name', title: item.name }, item.name),
              h('span', { className: 'tb-project-item-count' }, String(total))
            );
          })
        ),
        selectedProjectId === 'all'
          ? h('section', { className: 'tb-project-main' },
            h(ProjectOverview, {
              projects,
              tasks,
              automations,
              previousProjectId: props.previousProjectId,
              onSelectProject: props.onSelectProject,
              onEditProject: props.onEditProject,
              onOpenProjectDetail: props.onOpenProjectDetail,
              onOpenTask: props.onOpenTask,
            })
          )
          : !project
            ? h('section', { className: 'tb-project-main' },
              h('div', { className: 'tb-project-empty' }, searchQuery ? t('searchNoResults') : t('projectNoTasks'))
            )
            : h('section', { className: 'tb-project-main' },
          h('header', { className: 'tb-project-header' },
            h('div', { className: 'tb-project-header-top' },
              h('div', { className: 'tb-project-title-wrap' },
                h('h2', { className: 'tb-project-title' }, project.name),
                h('span', { className: 'tb-project-total' }, projectTaskCountLabel(t, counts.total ?? projectTasks.length)),
                h('button', {
                  type: 'button',
                  className: 'tb-btn',
                  onClick: function () { props.onOpenProjectDetail(project.id); },
                }, t('projectDetail')),
                h('button', {
                  type: 'button',
                  className: 'tb-btn',
                  onClick: function () { props.onEditProject(project.id); },
                }, t('edit')),
                h('button', {
                  type: 'button',
                  className: 'tb-btn',
                  onClick: function () { props.onOpenMemory(project.id); },
                }, t('memory')),
                project.id !== 'inbox'
                  ? h('button', {
                    type: 'button',
                    className: 'tb-btn',
                    onClick: function () {
                      props.onSetProjectStatus(project.id, project.status === 'archived' ? 'active' : 'archived');
                    },
                  }, project.status === 'archived' ? t('unarchiveProject') : t('archiveProject'))
                  : null
              ),
              h('div', { className: 'tb-project-stats' },
                ['planned', 'active', 'review', 'done'].map(function (lifecycle) {
                  return h('span', { className: 'tb-project-stat', key: lifecycle },
                    h('span', null, lifecycleLabel(t, lifecycle)),
                    h('strong', null, String(counts[lifecycle] ?? 0))
                  );
                })
              )
            ),
            project.objective ? h('p', { className: 'tb-project-objective' }, project.objective) : null,
            project.background ? h('p', { className: 'tb-project-background' }, project.background) : null,
            h('div', { className: 'tb-project-meta' },
              h('span', { className: 'tb-chip' }, `${t('projectStatus')} · ${projectStatusLabel(t, project.status)}`),
              h('span', { className: 'tb-chip' }, `${t('memoryPolicyLabel')} · ${memoryPolicyLabel(t, project.memoryPolicy)}`)
            )
          ),
          h('section', { className: 'tb-project-section' },
            h('div', { className: 'tb-project-section-head' },
              h('h3', { className: 'tb-project-section-title' }, t('projectTimeline')),
              h('span', { className: 'tb-project-section-hint' }, t('projectTimelineHint'))
            ),
            timelineTasks.length === 0
              ? h('div', { className: 'tb-note' }, searchQuery && !projectSelfMatched ? t('searchNoResults') : t('projectNoTasks'))
              : h('div', { className: 'tb-timeline' }, timelineTasks.map(function (task) {
                const timelineDate = task.dueAt ?? task.createdAt ?? task.completedAt ?? 0;
                const automation = automationByTask.get(task.id);
                return h('div', {
                  className: 'tb-timeline-item tb-timeline-item-btn',
                  key: task.id,
                  role: 'button',
                  tabIndex: 0,
                  'aria-label': `${t('taskDetail')}: ${task.title}`,
                  onClick: function () { props.onOpenTask(task.id); },
                  onKeyDown: function (event) {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      props.onOpenTask(task.id);
                    }
                  },
                },
                  h('div', { className: 'tb-timeline-date' }, timelineDate ? formatDateValue(timelineDate) : t('timelineNoDate')),
                  h('span', { className: 'tb-timeline-dot', 'aria-hidden': 'true' }),
                  h('div', { className: 'tb-timeline-body' },
                    h('div', { className: 'tb-timeline-head' },
                      h('span', { className: 'tb-timeline-title', title: task.title }, task.title),
                      h('span', { className: 'tb-chip' }, lifecycleLabel(t, task.lifecycle)),
                      automation ? h('span', { className: 'tb-chip tb-chip-auto', title: automation.title }, t('automationBadge')) : null
                    ),
                    task.goal ? h('p', { className: 'tb-timeline-goal' }, task.goal) : null,
                    h('div', { className: 'tb-timeline-meta' },
                      task.createdAt ? h('span', null, t('timelineCreated', { date: formatDateValue(task.createdAt) })) : null,
                      task.dueAt ? h('span', null, t('timelineDue', { date: formatDateValue(task.dueAt) })) : null,
                      task.completedAt ? h('span', null, t('timelineCompleted', { date: formatDateValue(task.completedAt) })) : null,
                      task.primarySessionCount > 0 ? h('span', null, sessionCountLabel(t, task.primarySessionCount)) : null
                    )
                  )
                );
              }))
          ),
          h('section', { className: 'tb-project-section' },
            h('div', { className: 'tb-project-section-head' },
              h('h3', { className: 'tb-project-section-title' }, t('projectRelations')),
              h('span', { className: 'tb-project-section-hint' }, String(displayRelations.length))
            ),
            displayRelations.length === 0
              ? h('div', { className: 'tb-note' }, t('projectNoRelations'))
              : h('div', { className: 'tb-relation-list' }, displayRelations.map(function (relation) {
                const from = taskById.get(relation.fromTaskId);
                const to = taskById.get(relation.toTaskId);
                return h('div', { className: 'tb-relation-row', key: relation.id },
                  h('span', { className: 'tb-chip' }, relationTypeLabel(t, relation.type)),
                  h('button', {
                    type: 'button',
                    className: 'tb-linkbtn tb-relation-task',
                    title: from?.title || relation.fromTaskId,
                    onClick: function () { props.onOpenTask(relation.fromTaskId); },
                  }, from?.title || relation.fromTaskId),
                  h('span', { className: 'tb-relation-arrow', 'aria-hidden': 'true' }, relation.type === 'relates_to' ? '↔' : '→'),
                  h('button', {
                    type: 'button',
                    className: 'tb-linkbtn tb-relation-task',
                    title: to?.title || relation.toTaskId,
                    onClick: function () { props.onOpenTask(relation.toTaskId); },
                  }, to?.title || relation.toTaskId),
                  h('button', {
                    type: 'button',
                    className: 'tb-btn',
                    disabled: busy,
                    onClick: function () { void removeRelation(relation.id); },
                  }, t('relationRemove'))
                );
              })),
            projectTasks.length >= 2
              ? h('div', { className: 'tb-relation-form' },
                h('div', { className: 'tb-field' },
                  h('span', { className: 'tb-label' }, t('relationFrom')),
                  h('select', {
                    className: 'tb-select',
                    value: fromTaskId,
                    onChange: function (event) { setFromTaskId(event.target.value); },
                  }, projectTasks.map(function (task) {
                    return h('option', { value: task.id, key: task.id }, task.title);
                  }))
                ),
                h('div', { className: 'tb-field' },
                  h('span', { className: 'tb-label' }, t('relationType')),
                  h('select', {
                    className: 'tb-select',
                    value: relationType,
                    onChange: function (event) { setRelationType(event.target.value); },
                  }, relationTypes.map(function (type) {
                    return h('option', { value: type, key: type }, relationTypeLabel(t, type));
                  }))
                ),
                h('div', { className: 'tb-field' },
                  h('span', { className: 'tb-label' }, t('relationTo')),
                  h('select', {
                    className: 'tb-select',
                    value: toTaskId,
                    onChange: function (event) { setToTaskId(event.target.value); },
                  }, projectTasks.map(function (task) {
                    return h('option', { value: task.id, key: task.id }, task.title);
                  }))
                ),
                h('button', {
                  type: 'button',
                  className: 'tb-btn tb-btn-primary',
                  disabled: busy || !fromTaskId || !toTaskId,
                  onClick: function () { void addRelation(); },
                }, t('relationAdd'))
              )
              : h('div', { className: 'tb-note' }, t('relationNeedTwoTasks'))
          ),
          h('section', { className: 'tb-project-section' },
            h('div', { className: 'tb-project-section-head' },
              h('h3', { className: 'tb-project-section-title' }, t('projectAutomations')),
              h('span', { className: 'tb-project-section-hint' }, String(displayAutomations.length))
            ),
            displayAutomations.length === 0
              ? h('div', { className: 'tb-note' }, t('projectNoAutomations'))
              : h('div', { className: 'tb-automation-list' }, displayAutomations.map(function (automation) {
                const linkedTask = taskById.get(automation.taskId) || null;
                return h('div', { className: 'tb-automation-item', key: automation.scheduleId },
                  h('div', { className: 'tb-automation-head' },
                    h('span', { className: 'tb-automation-title', title: automation.title }, automation.title),
                    h('span', { className: 'tb-chip' }, automationStatusLabel(t, automation.status)),
                    h('span', { className: 'tb-chip' }, automationTargetLabel(t, automation.targetKind))
                  ),
                  h('div', { className: 'tb-automation-meta' },
                    automation.rule ? h('span', { className: 'tb-automation-rule', title: automation.rule }, automation.rule) : null,
                    automation.scheduledAt ? h('span', null, t('automationNextRun', { date: formatDateTimeValue(automation.scheduledAt) })) : null,
                    automation.lastDeliveryAt ? h('span', null, t('automationLastRun', { date: formatDateTimeValue(automation.lastDeliveryAt) })) : null
                  ),
                  h('div', { className: 'tb-automation-meta' },
                    h('span', null, `${t('automationLinkedTask')}: `),
                    h('button', {
                      type: 'button',
                      className: 'tb-linkbtn',
                      onClick: function () { props.onOpenTask(automation.taskId); },
                    }, linkedTask?.title || automation.taskTitle || automation.taskId),
                    h('span', null, automation.sessionCount > 0
                      ? (automation.sessionCount === 1
                        ? t('automationSessionOne')
                        : t('automationSessions', { n: automation.sessionCount }))
                      : t('automationNoSession'))
                  ),
                  automation.lastSessionId
                    ? h('div', { className: 'tb-automation-actions' },
                      h('button', {
                        type: 'button',
                        className: 'tb-btn',
                        onClick: function () { props.onOpenSession(automation.lastSessionId); },
                      }, t('automationOpenLast'))
                    )
                    : null
                );
              }))
          ),
          error ? h('div', { className: 'tb-error' }, String(error.message || error)) : null
        )
      );
    }

    function TaskBoardIcon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 16,
        height: 16,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.3,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
        h('rect', { x: 1.8, y: 2.2, width: 12.4, height: 11.6, rx: 2 }),
        h('path', { d: 'M5.9 2.6v10.8M10.1 2.6v10.8' })
      );
    }

    function TaskBoardPage(props) {
      const t = props && typeof props.t === 'function' ? props.t : translate;
      const [snapshot, setSnapshot] = React.useState(null);
      const [loading, setLoading] = React.useState(true);
      const [error, setError] = React.useState(null);
      const [projectFilter, setProjectFilter] = React.useState('all');
      const [search, setSearch] = React.useState('');
      const [showArchived, setShowArchived] = React.useState(false);
      const [viewMode, setViewMode] = React.useState(function () {
        try {
          return window.localStorage.getItem('dsh-task-core.view.v1') === 'projects' ? 'projects' : 'board';
        } catch {
          return 'board';
        }
      });
      const [selectedProjectId, setSelectedProjectId] = React.useState(null);
      const [lastProjectId, setLastProjectId] = React.useState(null);
      const [dialog, setDialog] = React.useState(null);
      const [notice, setNotice] = React.useState(null);
      const noticeTimer = React.useRef(null);
      const Portal = typeof props.useDocumentPortal === 'function' ? props.useDocumentPortal() : null;

      const load = React.useCallback(function (refresh) {
        return coreCall('snapshot', { refresh: !!refresh }).then(function (value) {
          setSnapshot(value);
          setError(null);
          setLoading(false);
        }).catch(function (err) {
          setError(err);
          setLoading(false);
        });
      }, []);

      React.useEffect(function () {
        void load(false);
        const timer = window.setInterval(function () { void load(false); }, 15000);
        return function () {
          window.clearInterval(timer);
          if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
        };
      }, [load]);

      React.useEffect(function () {
        try {
          window.localStorage.setItem('dsh-task-core.view.v1', viewMode);
        } catch {
          // View preference is optional.
        }
      }, [viewMode]);

      React.useEffect(function () {
        if (viewMode !== 'projects') return;
        const all = snapshot?.projects || [];
        const projects = showArchived ? all : all.filter(function (project) { return project.status !== 'archived'; });
        if (selectedProjectId === 'all') return;
        if (selectedProjectId && projects.some(function (project) { return project.id === selectedProjectId; })) return;
        const preferred = projectFilter !== 'all' && projects.some(function (project) { return project.id === projectFilter; })
          ? projectFilter
          : projects.find(function (project) { return project.id !== 'inbox'; })?.id || projects[0]?.id || 'inbox';
        setSelectedProjectId(preferred);
      }, [viewMode, projectFilter, snapshot?.projects, selectedProjectId, showArchived]);

      React.useEffect(function () {
        if (projectFilter === 'all') return;
        const all = snapshot?.projects || [];
        const projects = showArchived ? all : all.filter(function (project) { return project.status !== 'archived'; });
        if (!projects.some(function (project) { return project.id === projectFilter; })) {
          setProjectFilter('all');
        }
      }, [projectFilter, snapshot?.projects, showArchived]);

      function showNotice(text) {
        setNotice(text);
        if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
        noticeTimer.current = window.setTimeout(function () { setNotice(null); }, 3200);
      }

      function openSessionById(sessionId) {
        if (!sessionId || !taskBoardRuntime?.openSession) return;
        try {
          taskBoardRuntime.openSession(sessionId);
        } catch (err) {
          showNotice(t('openFailed'));
        }
      }

      function openSession(task) {
        openSessionById(task.primarySessionId || task.sessions?.[0]?.id);
      }

      function openProject(projectId) {
        if (!projectId) return;
        setSelectedProjectId(projectId);
        setViewMode('projects');
        setDialog(null);
      }

      function openTaskDetail(taskId) {
        if (!taskId) return;
        setDialog({ type: 'taskDetail', taskId });
      }

      function openProjectDetail(projectId) {
        if (!projectId) return;
        setDialog({ type: 'projectDetail', projectId });
      }

      function openProjectEdit(projectId) {
        if (!projectId) return;
        setDialog({ type: 'editProject', projectId });
      }

      function openMemory(projectId) {
        setDialog({ type: 'memory', projectId: projectId || null });
      }

      async function setProjectStatus(projectId, status) {
        try {
          await coreCall('updateProject', { projectId, status });
          await load(false);
          if (status === 'archived') showNotice(t('projectArchived'));
          else if (status === 'active') showNotice(t('projectUnarchived'));
          else showNotice(t('projectUpdated'));
        } catch (err) {
          showNotice(err.message || t('updateFailed'));
        }
      }

      function openDeleteProject(projectId) {
        if (!projectId) return;
        setDialog({ type: 'deleteProject', projectId });
      }

      async function startTask(task) {
        try {
          const result = await coreCall('startTask', { taskId: task.id });
          await load(false);
          if (result.sessionId) openSession({ ...task, primarySessionId: result.sessionId });
        } catch (err) {
          showNotice(err.message || t('startFailed'));
        }
      }

      async function startTaskFromDialog(task) {
        const result = await coreCall('startTask', { taskId: task.id });
        await load(false);
        return result;
      }

      async function taskAction(task, action) {
        try {
          await coreCall('taskAction', { taskId: task.id, action });
          await load(false);
        } catch (err) {
          showNotice(err.message || t('updateFailed'));
        }
      }

      async function addRelation(payload) {
        await coreCall('addTaskRelation', payload);
        await load(false);
      }

      async function removeRelation(relationId) {
        await coreCall('removeTaskRelation', { relationId });
        await load(false);
      }

      function openNewTask() {
        const scopedProjectId = viewMode === 'projects' ? selectedProjectId : projectFilter;
        const scopedVisibleId = scopedProjectId && scopedProjectId !== 'all'
          && projects.some(function (project) { return project.id === scopedProjectId; })
          ? scopedProjectId
          : null;
        const defaultProjectId = scopedVisibleId
          || projects.find(function (project) { return project.id !== 'inbox'; })?.id
          || projects[0]?.id
          || 'inbox';
        const project = projects.find(function (item) { return item.id === defaultProjectId; });
        const defaultWorkspaceId = project?.defaultWorkspaceId || workspaces()[0]?.workspaceId || '';
        setDialog({ type: 'task', projectId: defaultProjectId, workspaceId: defaultWorkspaceId });
      }

      function workspaces() {
        try {
          return taskBoardRuntime?.workspaces() || [];
        } catch {
          return [];
        }
      }

      const allProjects = snapshot?.projects || [];
      const projects = showArchived
        ? allProjects
        : allProjects.filter(function (project) { return project.status !== 'archived'; });
      const tasks = snapshot?.tasks || [];
      const visibleProjectIds = new Set(projects.map(function (project) { return project.id; }));
      const visibleProjectTasks = tasks.filter(function (task) { return visibleProjectIds.has(task.projectId); });
      const relations = snapshot?.relations || [];
      const automations = snapshot?.automations || [];
      const searchQuery = search.trim().toLowerCase();
      const matchingProjects = searchQuery
        ? projects.filter(function (project) { return projectMatchesQuery(project, searchQuery, tasks); })
        : projects;
      const searchMatchedTasks = searchQuery
        ? visibleProjectTasks.filter(function (task) { return taskMatchesQuery(task, searchQuery); })
        : visibleProjectTasks;
      const automationByTask = new Map();
      for (const automation of automations) {
        if (!automationByTask.has(automation.taskId)) automationByTask.set(automation.taskId, automation);
      }
      const selectedVisibleProjectId = selectedProjectId && selectedProjectId !== 'all'
        && projects.some(function (project) { return project.id === selectedProjectId; })
        ? selectedProjectId
        : null;
      const projectViewBaseId = selectedVisibleProjectId
        || (projectFilter !== 'all' && projects.some(function (project) { return project.id === projectFilter; }) ? projectFilter : null)
        || projects.find(function (project) { return project.id !== 'inbox'; })?.id
        || projects[0]?.id
        || 'inbox';
      const projectViewId = selectedProjectId === 'all'
        ? 'all'
        : !searchQuery
          ? projectViewBaseId
          : matchingProjects.some(function (project) { return project.id === projectViewBaseId; })
            ? projectViewBaseId
            : (matchingProjects[0]?.id ?? 'all');
      const visibleTasks = (projectFilter === 'all'
        ? visibleProjectTasks
        : visibleProjectTasks.filter(function (task) { return task.projectId === projectFilter; }))
        .filter(function (task) { return taskMatchesQuery(task, searchQuery); });
      const columns = TASK_BOARD_LIFECYCLES.map(function (lifecycle) {
        return {
          lifecycle,
          tasks: visibleTasks.filter(function (task) { return task.lifecycle === lifecycle; }),
        };
      });
      const editingTask = dialog?.type === 'editTask'
        ? tasks.find(function (task) { return task.id === dialog.taskId; }) || null
        : null;
      const sessionsTask = dialog?.type === 'sessions'
        ? tasks.find(function (task) { return task.id === dialog.taskId; }) || null
        : null;
      const detailTask = dialog?.type === 'taskDetail'
        ? tasks.find(function (task) { return task.id === dialog.taskId; }) || null
        : null;
      const detailProject = dialog?.type === 'projectDetail'
        ? projects.find(function (project) { return project.id === dialog.projectId; }) || null
        : null;
      const editingProject = dialog?.type === 'editProject'
        ? projects.find(function (project) { return project.id === dialog.projectId; }) || null
        : null;
      const deleteProjectTarget = dialog?.type === 'deleteProject'
        ? allProjects.find(function (project) { return project.id === dialog.projectId; }) || null
        : null;
      React.useEffect(function () {
        if (projectViewId && projectViewId !== 'all') setLastProjectId(projectViewId);
      }, [projectViewId]);
      const counts = { total: visibleProjectTasks.length, planned: 0, active: 0, review: 0, done: 0, cancelled: 0 };
      for (const task of visibleProjectTasks) {
        if (counts[task.lifecycle] !== undefined) counts[task.lifecycle] += 1;
      }
      const pendingMemory = snapshot?.memory?.pendingCandidates ?? 0;

      if (!snapshot && loading) {
        return h('div', { className: 'tb-root' },
          h('style', null, TASK_BOARD_CSS),
          h('div', { className: 'tb-loading' }, t('loading'))
        );
      }
      if (!snapshot && error) {
        return h('div', { className: 'tb-root' },
          h('style', null, TASK_BOARD_CSS),
          h('div', { className: 'tb-banner' }, String(error.message || error)),
          h('button', { type: 'button', className: 'tb-btn', onClick: function () { setLoading(true); void load(true); } }, t('refresh'))
        );
      }

      return h('div', { className: 'tb-root' },
        h('style', null, TASK_BOARD_CSS),
        h('div', { className: 'tb-head' },
          h('div', null,
            h('h1', { className: 'tb-h1' }, t('taskBoard')),
            h('div', { className: 'tb-sub' }, t('taskBoardSubtitle', {
              total: counts.total ?? 0,
              planned: counts.planned ?? 0,
              active: counts.active ?? 0,
              review: counts.review ?? 0,
              done: counts.done ?? 0,
            }))
          ),
          h('div', { className: 'tb-head-actions' },
            h('button', { type: 'button', className: 'tb-btn', onClick: function () { setDialog({ type: 'project' }); } }, t('newProject')),
            h('button', { type: 'button', className: 'tb-btn tb-btn-primary', onClick: openNewTask }, t('newBoardTask')),
            h('button', {
              type: 'button',
              className: 'tb-btn',
              onClick: function () { setDialog({ type: 'memory' }); },
            }, pendingMemory > 0 ? `${t('memory')} (${pendingMemory})` : t('memory')),
            h('button', { type: 'button', className: 'tb-btn', onClick: function () { void load(true); } }, t('refresh'))
          )
        ),
        h('div', { className: 'tb-toolbar' },
          h('div', { className: 'tb-viewtoggle', role: 'group', 'aria-label': t('taskBoard') },
            h('button', {
              type: 'button',
              className: 'tb-viewbtn' + (viewMode === 'board' ? ' tb-viewbtn-active' : ''),
              'aria-pressed': viewMode === 'board',
              onClick: function () { setViewMode('board'); },
            }, t('viewBoard')),
            h('button', {
              type: 'button',
              className: 'tb-viewbtn' + (viewMode === 'projects' ? ' tb-viewbtn-active' : ''),
              'aria-pressed': viewMode === 'projects',
              onClick: function () { setViewMode('projects'); },
            }, t('viewProjects'))
          ),
          h('div', { className: 'tb-search' },
            h('input', {
              type: 'search',
              className: 'tb-input tb-search-input',
              placeholder: t('searchPlaceholder'),
              value: search,
              'aria-label': t('searchPlaceholder'),
              onChange: function (event) { setSearch(event.target.value); },
            }),
            search
              ? h('button', {
                type: 'button',
                className: 'tb-search-clear',
                title: t('clearSearch'),
                'aria-label': t('clearSearch'),
                onClick: function () { setSearch(''); },
              }, '×')
              : null
          ),
          h('label', { className: 'tb-check' },
            h('input', {
              type: 'checkbox',
              checked: showArchived,
              onChange: function (event) { setShowArchived(event.target.checked); },
            }),
            h('span', null, t('showArchived'))
          ),
          viewMode === 'board'
            ? h('select', {
              className: 'tb-select',
              value: projectFilter,
              onChange: function (event) { setProjectFilter(event.target.value); },
            },
              h('option', { value: 'all' }, t('allProjects')),
              projects.map(function (project) {
                return h('option', { value: project.id, key: project.id }, project.name);
              })
            )
            : null,
          searchQuery
            ? h('span', { className: 'tb-toolbar-hint' },
              t('searchMatchTasks', { n: searchMatchedTasks.length }) + ' · ' + t('searchMatchProjects', { n: matchingProjects.length }))
            : null,
          snapshot?.bootstrap?.initialImportDone
            ? h('span', { className: 'tb-toolbar-hint' }, t('taskBoardImportedHint', {
              n: tasks.filter(function (task) { return task.source === 'import'; }).length,
            }))
            : null
        ),
        error ? h('div', { className: 'tb-banner' }, String(error.message || error)) : null,
        viewMode === 'projects'
          ? h(ProjectView, {
            projects: matchingProjects,
            tasks,
            relations,
            automations,
            selectedProjectId: projectViewId,
            previousProjectId: lastProjectId,
            searchQuery,
            onSelectProject: setSelectedProjectId,
            onOpenTask: openTaskDetail,
            onOpenProjectDetail: openProjectDetail,
            onEditProject: openProjectEdit,
            onOpenMemory: openMemory,
            onSetProjectStatus: setProjectStatus,
            onDeleteProject: openDeleteProject,
            onAddRelation: addRelation,
            onRemoveRelation: removeRelation,
            onOpenSession: openSessionById,
          })
          : searchQuery && visibleTasks.length === 0
            ? h('div', { className: 'tb-search-empty' }, t('searchNoResults'))
            : h('div', { className: 'tb-columns' }, columns.map(function (column) {
          return h('section', { className: 'tb-column', key: column.lifecycle },
            h('div', { className: 'tb-column-head' },
              h('h2', { className: 'tb-column-title' }, lifecycleLabel(t, column.lifecycle)),
              h('span', { className: 'tb-column-count' }, String(column.tasks.length))
            ),
            h('div', { className: 'tb-cards' }, column.tasks.map(function (task) {
              const primary = task.primarySessionId;
              const primaryTitle = task.primarySessionTitle || t('unnamedSession');
              const automation = automationByTask.get(task.id);
              const needsStart = !primary && (task.lifecycle === 'planned' || task.lifecycle === 'active' || task.lifecycle === 'review');
              return h('article', { className: 'tb-card', key: task.id },
                h('div', { className: 'tb-card-top' },
                  h('span', { className: 'tb-dot tb-dot-' + task.lifecycle, 'aria-hidden': 'true' }),
                  h('button', {
                    type: 'button',
                    className: 'tb-titlebtn tb-card-title',
                    title: task.title,
                    onClick: function () { openTaskDetail(task.id); },
                  }, task.title)
                ),
                task.goal ? h('p', { className: 'tb-goal' }, task.goal) : null,
                h('div', { className: 'tb-meta' },
                  h('button', {
                    type: 'button',
                    className: 'tb-chip tb-chip-btn',
                    title: task.projectName || '',
                    onClick: function () { openProject(task.projectId); },
                  }, task.projectName || 'Inbox'),
                  automation ? h('span', { className: 'tb-chip tb-chip-auto', title: automation.title }, t('automationBadge')) : null
                ),
                h('div', { className: 'tb-session-row' },
                  primary
                    ? h('button', {
                      type: 'button',
                      className: 'tb-session-open',
                      title: t('openSession'),
                      onClick: function () { openSession(task); },
                    }, h('span', { className: 'tb-session-open-text' }, primaryTitle))
                    : h('span', { className: 'tb-session-empty' }, t('noLinkedSession')),
                  h('button', {
                    type: 'button',
                    className: 'tb-session-manage',
                    title: t('taskSessions'),
                    onClick: function () { setDialog({ type: 'sessions', taskId: task.id }); },
                  }, task.primarySessionCount > 0 ? sessionCountLabel(t, task.primarySessionCount) : t('linkSessionAction'))
                ),
                h('div', { className: 'tb-card-foot' },
                  needsStart
                    ? h('button', { type: 'button', className: 'tb-btn tb-btn-primary', onClick: function () { void startTask(task); } }, t('start'))
                    : null,
                  task.lifecycle === 'active' && primary
                    ? h('button', { type: 'button', className: 'tb-btn', onClick: function () { void taskAction(task, 'submit_review'); } }, t('submitReview'))
                    : null,
                  task.lifecycle === 'active'
                    ? h('button', { type: 'button', className: 'tb-btn', onClick: function () { void taskAction(task, 'complete'); } }, t('complete'))
                    : null,
                  task.lifecycle === 'review'
                    ? h('button', { type: 'button', className: 'tb-btn tb-btn-primary', onClick: function () { void taskAction(task, 'accept'); } }, t('accept'))
                    : null,
                  task.lifecycle === 'review'
                    ? h('button', { type: 'button', className: 'tb-btn', onClick: function () { void taskAction(task, 'reject'); } }, t('sendBack'))
                    : null,
                  task.lifecycle === 'done'
                    ? h('button', { type: 'button', className: 'tb-btn', onClick: function () { void taskAction(task, 'reopen'); } }, t('reopen'))
                    : null,
                  h('button', {
                    type: 'button',
                    className: 'tb-btn',
                    onClick: function () { openTaskDetail(task.id); },
                  }, t('details')),
                  h('button', {
                    type: 'button',
                    className: 'tb-btn',
                    onClick: function () { setDialog({ type: 'editTask', taskId: task.id }); },
                  }, t('edit'))
                )
              );
            }), column.tasks.length === 0 && !searchQuery
              ? h('div', { className: 'tb-column-empty' }, t('noTasksForProject'))
              : null)
          );
        })),
        dialog?.type === 'memory'
          ? h(MemoryDialog, {
            Portal,
            projects,
            tasks,
            initialProjectId: dialog?.projectId || (viewMode === 'projects'
              ? projectViewId
              : (projectFilter === 'all' ? 'all' : projectFilter)),
            onClose: function () { setDialog(null); },
            onChanged: async function () { await load(false); },
          })
          : null,
        dialog?.type === 'project'
          ? h(NewProjectDialog, {
            Portal,
            workspaces: workspaces(),
            onClose: function () { setDialog(null); },
            onCreated: async function (project) {
              setDialog(null);
              await load(false);
              setProjectFilter(project.id);
              setSelectedProjectId(project.id);
            },
          })
          : null,
        dialog?.type === 'task'
          ? h(NewTaskDialog, {
            Portal,
            projects,
            workspaces: workspaces(),
            defaultProjectId: dialog.projectId,
            defaultWorkspaceId: dialog.workspaceId,
            onClose: function () { setDialog(null); },
            onCreated: async function (result) {
              setDialog(null);
              await load(false);
              if (result.startError) showNotice(result.startError);
              if (result.sessionId) openSession({ ...result.task, primarySessionId: result.sessionId });
            },
          })
          : null,
        dialog?.type === 'editTask' && editingTask
          ? h(EditTaskDialog, {
            Portal,
            task: editingTask,
            projects,
            onClose: function () { setDialog(null); },
            onSaved: async function (result) {
              const previous = editingTask;
              setDialog(null);
              await load(false);
              if (previous && result?.task && previous.projectId !== result.task.projectId) {
                showNotice(t('taskMoved', { project: result.task.projectName || result.task.projectId }));
              }
            },
          })
          : null,
        dialog?.type === 'sessions' && sessionsTask
          ? h(SessionsDialog, {
            Portal,
            task: sessionsTask,
            sessions: snapshot?.sessions || [],
            onClose: function () { setDialog(null); },
            onChanged: async function () { await load(false); },
            onStartSession: function () { return startTaskFromDialog(sessionsTask); },
            onOpenSession: openSessionById,
          })
          : null,
        dialog?.type === 'taskDetail' && detailTask
          ? h(TaskDetailDialog, {
            Portal,
            task: detailTask,
            tasks,
            relations,
            automations,
            onClose: function () { setDialog(null); },
            onEdit: function () { setDialog({ type: 'editTask', taskId: detailTask.id }); },
            onManageSessions: function () { setDialog({ type: 'sessions', taskId: detailTask.id }); },
            onOpenSession: openSessionById,
            onOpenProject: openProject,
            onOpenTask: openTaskDetail,
            onAction: function (action) { void taskAction(detailTask, action); },
          })
          : null,
        dialog?.type === 'projectDetail' && detailProject
          ? h(ProjectDetailDialog, {
            Portal,
            project: detailProject,
            workspaces: workspaces(),
            tasks,
            relations,
            automations,
            onClose: function () { setDialog(null); },
            onOpenProject: openProject,
            onEditProject: openProjectEdit,
            onOpenMemory: openMemory,
            onSetProjectStatus: setProjectStatus,
            onDeleteProject: openDeleteProject,
            onOpenTask: openTaskDetail,
          })
          : null,
        dialog?.type === 'editProject' && editingProject
          ? h(NewProjectDialog, {
            Portal,
            project: editingProject,
            workspaces: workspaces(),
            onClose: function () { setDialog(null); },
            onSaved: async function (project) {
              setDialog(null);
              await load(false);
              showNotice(project?.status === 'archived' ? t('projectArchived') : t('projectUpdated'));
            },
          })
          : null,
        dialog?.type === 'deleteProject' && deleteProjectTarget
          ? h(DeleteProjectDialog, {
            Portal,
            project: deleteProjectTarget,
            onClose: function () { setDialog(null); },
            onConfirm: async function () {
              const result = await coreCall('deleteProject', { projectId: deleteProjectTarget.id });
              setDialog(null);
              setProjectFilter('all');
              setSelectedProjectId('all');
              await load(false);
              if (result?.movedTaskCount > 0) {
                showNotice(t('projectDeletedWithTasks', { n: result.movedTaskCount }));
              } else {
                showNotice(t('projectDeleted'));
              }
            },
          })
          : null,
        notice ? h('div', { className: 'tb-toast', role: 'status' }, notice) : null
      );
    }

    function TaskBenchPage(props) {
      const snap = useStore(workbenchStore);
      const now = useNow();
      const [recentFilter, setRecentFilter] = React.useState('unread');
      const t = props && typeof props.t === 'function' ? props.t : translate;
      const list = recentFilter === 'unread' ? snap.unread : snap.recent;
      const total = recentFilter === 'unread' ? snap.unreadTotal : snap.recentTotal;
      const more = list.length < total;

      function switchFilter(next) {
        if (next === recentFilter) return;
        setRecentFilter(next);
        workbenchActions.resetLimit();
      }

      function onScroll(event) {
        if (!more) return;
        const el = event.currentTarget;
        if (el.scrollHeight - el.scrollTop - el.clientHeight <= 240) workbenchActions.loadMore();
      }

      const head = h('header', { className: 'wb-head' },
        h('div', { className: 'wb-head-text' },
          h('h1', { className: 'wb-h1' }, t('title')),
          h('div', { className: 'wb-sub' }, t('subtitle', {
            running: snap.rows.length,
            pending: snap.pending.length,
            unread: snap.unreadTotal,
          }))
        ),
        h('div', { className: 'wb-head-actions' },
          h('button', { type: 'button', className: 'wb-btn wb-btn-primary', onClick: workbenchActions.newTask },
            h(PlusIcon), t('newTask')),
          h('button', { type: 'button', className: 'wb-btn', onClick: workbenchActions.refresh },
            h(RefreshIcon), t('refresh'))
        )
      );

      if (snap.phase !== 'ready' && snap.rows.length === 0 && snap.pending.length === 0 && snap.recent.length === 0 && snap.unread.length === 0) {
        return h('div', { className: 'wb-root' },
          h('style', null, CSS),
          head,
          h('div', { className: 'wb-loading' }, t('loading'))
        );
      }

      return h('div', { className: 'wb-root', onScroll: onScroll },
        h('style', null, CSS),
        head,
        snap.error ? h('div', { className: 'wb-banner' }, snap.error) : null,
        h('div', { className: 'wb-cols' },
          h('section', { className: 'wb-running' },
            h('div', { className: 'wb-section-head' },
              h('h2', { className: 'wb-section-title' }, t('running')),
              h('span', { className: 'wb-count' }, String(snap.rows.length))
            ),
            snap.rows.length
              ? h('div', { className: 'wb-cards' }, snap.rows.map(function (row) {
                return h(RunningCard, { key: row.id, row: row, now: now, t: t });
              }))
              : h(Empty, { title: t('emptyRunning'), hint: t('emptyRunningHint') })
          ),
          h('aside', { className: 'wb-pending' + (snap.pending.length ? '' : ' wb-pending-empty') },
            h('div', { className: 'wb-section-head' },
              h('h2', { className: 'wb-section-title' }, t('pending')),
              h('span', { className: 'wb-count wb-count-warn' }, String(snap.pending.length))
            ),
            snap.pending.length
              ? h('div', { className: 'wb-pending-list' }, snap.pending.map(function (row) {
                return h(PendingCard, { key: row.id, row: row, now: now, t: t });
              }))
              : h('div', { className: 'wb-pending-compact' },
                h('span', { className: 'wb-dot wb-dot-idle', 'aria-hidden': true }),
                t('emptyPending')
              )
          )
        ),
        h('section', { className: 'wb-recent' },
          h('div', { className: 'wb-section-head' },
            h('h2', { className: 'wb-section-title' }, t(recentFilter === 'unread' ? 'unread' : 'recent')),
            h('span', { className: 'wb-count' }, String(total)),
            h('span', { className: 'wb-hint' }, t('recentHint')),
            h('div', { className: 'wb-tabs', role: 'tablist' },
              h('button', {
                type: 'button',
                className: 'wb-tab' + (recentFilter === 'unread' ? ' wb-tab-active' : ''),
                onClick: function () { switchFilter('unread'); },
              }, t('unread') + ' ' + snap.unreadTotal),
              h('button', {
                type: 'button',
                className: 'wb-tab' + (recentFilter === 'all' ? ' wb-tab-active' : ''),
                onClick: function () { switchFilter('all'); },
              }, t('all') + ' ' + snap.recentTotal)
            )
          ),
          list.length
            ? h('div', { className: 'wb-recent-grid' }, list.map(function (row) {
              return h(RecentCard, { key: row.id, row: row, now: now, t: t });
            }))
            : (recentFilter === 'unread'
              ? h('div', { className: 'wb-empty wb-empty-unread' },
                h('b', null, t('noUnread')),
                h('span', null, t('noUnreadHint')),
                h('button', { type: 'button', className: 'wb-btn wb-empty-action', onClick: function () { switchFilter('all'); } }, t('viewAll'))
              )
              : h(Empty, { title: t('emptyRecent'), hint: t('emptyRecentHint') })),
          more ? h('div', { className: 'wb-more' },
            h('button', { type: 'button', className: 'wb-btn', onClick: workbenchActions.loadMore }, t('loadMore'))
          ) : null
        ),
        snap.notice ? h('div', { className: 'wb-toast', role: 'status' }, snap.notice) : null
      );
    }

    const CSS = [
      '.wb-root{height:100%;overflow:auto;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);',
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;',
      'font-size:14px;padding:calc(24px + var(--dsh-frame-top-clearance,0px)) 28px 90px;box-sizing:border-box}',
      '.wb-root *{box-sizing:border-box}',
      '.wb-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:22px}',
      '.wb-h1{font-size:24px;line-height:1.15;letter-spacing:-.02em;margin:0}',
      '.wb-sub{font-size:12.5px;color:var(--dsw-alias-label-secondary);margin-top:6px}',
      '.wb-head-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end}',
      '.wb-cols{display:grid;grid-template-columns:360px minmax(0,1fr);grid-template-areas:"pending running";gap:20px;align-items:stretch}',
      '.wb-running{grid-area:running;display:flex;flex-direction:column;min-width:0;min-height:0;height:100%}',
      '.wb-section-head{display:flex;align-items:center;gap:8px;margin-bottom:12px;min-height:24px}',
      '.wb-section-title{font-size:14px;font-weight:650;margin:0;letter-spacing:-.01em}',
      '.wb-count{min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);',
      'border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:650;display:grid;place-items:center}',
      '.wb-count-warn{background:var(--dsw-alias-state-warn-tertiary);border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-label)}',
      '.wb-hint{font-size:11px;color:var(--dsw-alias-label-tertiary)}',
      '.wb-total{margin-left:auto}',
      '.wb-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px;flex:1 1 auto;align-content:start}',
      '.wb-card{position:relative;display:flex;flex-direction:column;gap:9px;background:var(--dsw-alias-bg-layer-1);',
      'border:1px solid var(--dsw-alias-border-l2);border-radius:14px;padding:14px 16px 12px;min-width:0}',
      '.wb-card:hover{border-color:var(--dsw-alias-border-l3)}',
      '.wb-blocked{border-color:var(--dsw-alias-state-warn-primary);box-shadow:inset 3px 0 0 var(--dsw-alias-state-warn-primary);padding-left:17px}',
      '.wb-card-top{display:flex;align-items:center;gap:8px;min-width:0}',
      '.wb-dot{width:8px;height:8px;border-radius:50%;flex:0 0 auto;background:var(--dsw-alias-state-success-primary)}',
      '.wb-dot-warn{background:var(--dsw-alias-state-warn-primary)}',
      '.wb-card-title{font-size:14px;font-weight:650;margin:0;min-width:0;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:-.01em}',
      '.wb-time{font-size:11.5px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;flex:0 0 auto}',
      '.wb-meta{display:flex;align-items:center;gap:7px;flex-wrap:wrap;min-width:0}',
      '.wb-chip{display:inline-flex;align-items:center;gap:5px;padding:2px 7px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);',
      'border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);font-size:11px;white-space:nowrap}',
      '.wb-ws{max-width:190px;overflow:hidden}',
      '.wb-last{font-size:12.5px;color:var(--dsw-alias-label-secondary);margin:0;line-height:1.45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:18px}',
      '.wb-card-foot{display:flex;align-items:center;gap:8px;min-height:26px}',
      '.wb-muted{font-size:11px;color:var(--dsw-alias-label-tertiary);min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.wb-pill{font-size:10.5px;padding:2px 7px;border-radius:999px;font-weight:600;white-space:nowrap}',
      '.wb-pill-warn{background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-state-warn-label);border:1px solid var(--dsw-alias-state-warn-primary)}',
      '.wb-actions{margin-left:auto;display:flex;gap:6px;flex:0 0 auto}',
      '.wb-btn{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);',
      'color:var(--dsw-alias-label-primary);border-radius:8px;padding:5px 10px;font-size:12px;line-height:1.2;cursor:pointer;font-family:inherit;white-space:nowrap}',
      '.wb-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.wb-btn-primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground);font-weight:600}',
      '.wb-btn-primary:hover{filter:brightness(.96)}',
      '.wb-btn-danger{color:var(--dsw-alias-state-error-primary)}',
      '.wb-btn-danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger)}',
      '.wb-pending{grid-area:pending;position:static;display:flex;flex-direction:column;min-width:0;min-height:0;height:100%}',
      '.wb-pending-list{display:flex;flex-direction:column;gap:10px;flex:1 1 auto}',
      '.wb-pending-compact{display:flex;align-items:center;gap:8px;padding:11px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);font-size:12px}',
      '.wb-dot-idle{background:var(--dsw-alias-label-tertiary);box-shadow:none}',
      '.wb-pending-card{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-left:3px solid var(--dsw-alias-state-warn-primary);',
      'border-radius:12px;padding:12px 14px 11px;display:flex;flex-direction:column;gap:7px;min-width:0}',
      '.wb-pending-card.wb-question{border-left-color:var(--dsw-alias-state-business-primary)}',
      '.wb-pending-top{display:flex;align-items:center;gap:7px}',
      '.wb-pending-icon{width:24px;height:24px;border-radius:7px;display:grid;place-items:center;flex:0 0 auto;',
      'background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-state-warn-label)}',
      '.wb-question-icon{background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-state-business-primary)}',
      '.wb-pending-type{font-size:11px;font-weight:700;letter-spacing:.03em;color:var(--dsw-alias-state-warn-label)}',
      '.wb-question .wb-pending-type{color:var(--dsw-alias-state-business-primary)}',
      '.wb-wait{margin-left:auto;font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}',
      '.wb-pending-title{font-size:13.5px;font-weight:650;margin:0;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}',
      '.wb-pending-ws{display:flex;align-items:center;gap:6px;min-width:0}',
      '.wb-pending-foot{display:flex;align-items:center;gap:8px;min-width:0}',
      '.wb-pending-foot .wb-btn{margin-left:auto}',
      '.wb-recent{margin-top:28px;padding-top:22px;border-top:1px solid var(--dsw-alias-border-l2)}',
      '.wb-tabs{display:flex;gap:2px;margin-left:auto;padding:2px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:8px}',
      '.wb-tab{border:0;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:11px;padding:3px 8px;border-radius:6px;cursor:pointer;font-family:inherit}',
      '.wb-tab:hover{color:var(--dsw-alias-label-primary)}',
      '.wb-tab-active{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-weight:600}',
      '.wb-unread-dot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-brand-primary);flex:0 0 auto}',
      '.wb-more{display:flex;justify-content:center;margin-top:12px}',
      '.wb-empty-action{margin-top:6px}',
      '.wb-empty-unread{display:flex;flex-direction:column;align-items:center;gap:5px;padding:18px 16px}',
      '.wb-empty-unread b{margin-bottom:0}',
      '.wb-recent-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}',
      '.wb-recent-card{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:14px;',
      'padding:13px 15px 11px;display:flex;flex-direction:column;gap:8px;min-width:0}',
      '.wb-recent-card:hover{border-color:var(--dsw-alias-border-l3)}',
      '.wb-done-icon{width:20px;height:20px;border-radius:50%;display:grid;place-items:center;flex:0 0 auto;',
      'background:var(--dsw-alias-state-success-tertiary);color:var(--dsw-alias-state-success-primary)}',
      '.wb-output{font-size:12.5px;color:var(--dsw-alias-label-secondary);line-height:1.5;margin:0;min-height:38px;',
      'display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}',
      '.wb-recent-foot{display:flex;align-items:center;gap:8px;min-width:0}',
      '.wb-path{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;color:var(--dsw-alias-label-tertiary);',
      'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}',
      '.wb-recent-foot .wb-btn{margin-left:auto;flex:0 0 auto}',
      '.wb-empty{border:1px dashed var(--dsw-alias-border-l2);border-radius:12px;padding:26px 16px;text-align:center;',
      'color:var(--dsw-alias-label-tertiary);font-size:12.5px;background:var(--dsw-alias-bg-layer-2);line-height:1.6}',
      '.wb-empty b{display:block;color:var(--dsw-alias-label-secondary);font-weight:600;margin-bottom:3px}',
      '.wb-loading{padding:60px 0;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:13px}',
      '.wb-banner{margin-bottom:14px;padding:9px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);',
      'border:1px solid var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary);font-size:12px}',
      '.wb-toast{position:fixed;left:50%;bottom:84px;transform:translateX(-50%);background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-3));',
      'color:var(--dsw-alias-label-primary);padding:9px 14px;border-radius:10px;font-size:12.5px;z-index:30;',
      'border:1px solid var(--dsw-alias-border-l2);box-shadow:0 10px 30px rgba(0,0,0,.18);max-width:min(90vw,520px);text-align:center}',
      '@media (max-width:1100px){.wb-cols{grid-template-columns:minmax(0,1fr);grid-template-areas:"pending" "running"}.wb-running,.wb-pending{height:auto}',
      '.wb-recent-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}',
      '@media (max-width:820px){.wb-root{padding:calc(20px + var(--dsh-frame-top-clearance,0px)) 16px 80px}',
      '.wb-cards{grid-template-columns:minmax(0,1fr)}.wb-recent-grid{grid-template-columns:minmax(0,1fr)}',
      '.wb-head{flex-direction:row;align-items:flex-start;gap:10px}.wb-head-text{min-width:0}',
      '.wb-head-actions{justify-content:flex-end;flex:0 0 auto}.wb-head-actions .wb-btn{padding:6px 9px}',
      '.wb-recent .wb-hint{display:none}}',
    ].join('');

    const TASK_CORE_UI_CSS = [
      '.tb-backdrop{position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.38);display:flex;align-items:center;justify-content:center;padding:24px}',
      '.tb-dialog{width:min(520px,100%);max-height:min(720px,calc(100vh - 48px));overflow:auto;background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-3));',
      'color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:14px;box-shadow:0 24px 70px rgba(0,0,0,.28);padding:18px 20px 16px}',
      '.tb-dialog *{box-sizing:border-box}',
      '.tb-dialog-head{display:flex;align-items:center;gap:12px;margin-bottom:12px}',
      '.tb-dialog-title{font-size:16px;line-height:1.25;margin:0;flex:1;min-width:0;font-weight:650}',
      '.tb-iconbtn{width:28px;height:28px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:18px;line-height:1;cursor:pointer;font-family:inherit}',
      '.tb-iconbtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.tb-dialog-body{display:flex;flex-direction:column;gap:12px}',
      '.tb-dialog-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:16px;flex-wrap:wrap}',
      '.tb-field{display:flex;flex-direction:column;gap:5px;min-width:0}',
      '.tb-label{font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-secondary)}',
      '.tb-input,.tb-select,.tb-textarea{width:100%;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);',
      'color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;padding:8px 10px;outline:none}',
      '.tb-input:focus,.tb-select:focus,.tb-textarea:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.tb-textarea{min-height:84px;resize:vertical;line-height:1.5}',
      '.tb-error{font-size:12px;color:var(--dsw-alias-state-error-primary);line-height:1.5;white-space:pre-wrap}',
      '.tb-note{font-size:12px;color:var(--dsw-alias-label-secondary);line-height:1.5}',
      '.tb-row-actions{display:flex;gap:6px;align-items:center;flex-wrap:wrap}',
      '.tb-linklist{display:flex;flex-direction:column;gap:6px;max-height:280px;overflow:auto;padding-right:2px}',
      '.tb-linkitem{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;',
      'background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);padding:8px 10px;cursor:pointer;font:inherit;font-size:13px}',
      '.tb-linkitem:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l3)}',
      '.tb-linkitem-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}',
      '.tb-linkitem-title{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.tb-linkitem-meta{font-size:11px;color:var(--dsw-alias-label-tertiary);display:flex;gap:8px;flex-wrap:wrap}',
      '.tb-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);',
      'color:var(--dsw-alias-label-primary);border-radius:8px;padding:6px 11px;font-size:12px;line-height:1.2;cursor:pointer;font-family:inherit;white-space:nowrap}',
      '.tb-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.tb-btn:disabled{opacity:.55;cursor:default}',
      '.tb-btn-primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground);font-weight:600}',
      '.tb-btn-primary:hover{filter:brightness(.96)}',
      '.tb-btn-danger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}',
      '.tb-btn-danger:hover{background:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary-foreground)}',
      '.tb-check{display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer;user-select:none;white-space:nowrap}',
      '.tb-check input{margin:0;accent-color:var(--dsw-alias-brand-primary)}',
      '.tb-chipbtn{display:inline-flex;align-items:center;gap:5px;max-width:280px;min-width:0;padding:3px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);',
      'background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;line-height:1.3;cursor:pointer}',
      '.tb-chipbtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.tb-chipbtn-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
      '.tb-chip-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary);flex:0 0 auto}',
    ].join('');

    const TASK_CHIP_CSS = TASK_CORE_UI_CSS;

    const TASK_BOARD_CSS = TASK_CORE_UI_CSS + [
      '.tb-root{height:100%;overflow:auto;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);',
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;',
      'font-size:14px;padding:calc(24px + var(--dsh-frame-top-clearance,0px)) 28px 90px;box-sizing:border-box}',
      '.tb-root *{box-sizing:border-box}',
      '.tb-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:18px;flex-wrap:wrap}',
      '.tb-h1{font-size:24px;line-height:1.15;letter-spacing:-.02em;margin:0}',
      '.tb-sub{font-size:12.5px;color:var(--dsw-alias-label-secondary);margin-top:6px}',
      '.tb-head-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end}',
      '.tb-toolbar{display:flex;align-items:center;gap:10px;margin-bottom:14px;flex-wrap:wrap}',
      '.tb-toolbar .tb-select{width:auto;min-width:180px}',
      '.tb-toolbar-hint{font-size:12px;color:var(--dsw-alias-label-tertiary)}',
      '.tb-banner{margin-bottom:14px;padding:9px 12px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);',
      'border:1px solid var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary);font-size:12px}',
      '.tb-columns{display:grid;grid-template-columns:repeat(4,minmax(232px,1fr));gap:14px;align-items:start;overflow-x:auto;padding-bottom:8px}',
      '.tb-column{background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:14px;padding:11px;min-width:0;display:flex;flex-direction:column;gap:10px}',
      '.tb-column-head{display:flex;align-items:center;gap:8px;min-height:24px;padding:1px 2px}',
      '.tb-column-title{font-size:13px;font-weight:650;letter-spacing:-.01em;margin:0}',
      '.tb-column-count{min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:var(--dsw-alias-bg-layer-1);',
      'border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:650;display:grid;place-items:center;margin-left:auto}',
      '.tb-cards{display:flex;flex-direction:column;gap:9px}',
      '.tb-card{display:flex;flex-direction:column;gap:8px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:11px 12px;min-width:0}',
      '.tb-card:hover{border-color:var(--dsw-alias-border-l3)}',
      '.tb-card-top{display:flex;align-items:center;gap:7px;min-width:0}',
      '.tb-dot{width:7px;height:7px;border-radius:50%;flex:0 0 auto;background:var(--dsw-alias-label-tertiary)}',
      '.tb-dot-active{background:var(--dsw-alias-state-success-primary)}',
      '.tb-dot-review{background:var(--dsw-alias-state-business-primary)}',
      '.tb-dot-done{background:var(--dsw-alias-label-tertiary)}',
      '.tb-dot-planned{background:var(--dsw-alias-state-warn-primary)}',
      '.tb-dot-cancelled{background:var(--dsw-alias-state-error-primary)}',
      '.tb-card-title{font-size:13.5px;font-weight:650;line-height:1.35;margin:0;min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.tb-goal{font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary);margin:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}',
      '.tb-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}',
      '.tb-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);',
      'border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);font-size:10.5px;white-space:nowrap;max-width:190px;overflow:hidden;text-overflow:ellipsis}',
      '.tb-session-count{font-size:10.5px;color:var(--dsw-alias-label-tertiary);white-space:nowrap}',
      '.tb-session-row{display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap}',
      '.tb-session-open{display:inline-flex;align-items:center;flex:1;min-width:0;text-align:left;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11.5px;line-height:1.35;padding:0;cursor:pointer}',
      '.tb-session-open:hover{color:var(--dsw-alias-label-primary);text-decoration:underline}',
      '.tb-session-open-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
      '.tb-session-empty{font-size:11px;color:var(--dsw-alias-label-tertiary)}',
      '.tb-session-manage{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);border-radius:999px;padding:2px 7px;font:inherit;font-size:10.5px;line-height:1.3;cursor:pointer;white-space:nowrap}',
      '.tb-session-manage:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.tb-linkitem-static{cursor:default}',
      '.tb-linkitem-static:hover{background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l2)}',
      '.tb-linkitem .tb-btn{padding:4px 8px;font-size:11px}',
      '.tb-card-foot{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-height:26px}',
      '.tb-card-foot .tb-btn{padding:5px 9px;font-size:11.5px}',
      '.tb-column-empty{font-size:12px;color:var(--dsw-alias-label-tertiary);padding:10px 4px;line-height:1.5}',
      '.tb-loading{padding:60px 0;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:13px}',
      '.tb-toast{position:fixed;left:50%;bottom:84px;transform:translateX(-50%);background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-3));',
      'color:var(--dsw-alias-label-primary);padding:9px 14px;border-radius:10px;font-size:12.5px;z-index:90;border:1px solid var(--dsw-alias-border-l2);',
      'box-shadow:0 10px 30px rgba(0,0,0,.18);max-width:min(90vw,520px);text-align:center}',
      '.tb-memory-list{display:flex;flex-direction:column;gap:8px;max-height:300px;overflow:auto;padding-right:2px}',
      '.tb-memory-item{display:flex;flex-direction:column;gap:5px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1);padding:8px 10px;min-width:0}',
      '.tb-memory-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}',
      '.tb-memory-title{font-size:12.5px;font-weight:650;line-height:1.35;margin:0;min-width:0;word-break:break-word}',
      '.tb-memory-body{font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;word-break:break-word;margin:0}',
      '.tb-memory-meta{font-size:10.5px;color:var(--dsw-alias-label-tertiary);line-height:1.4;min-width:0}',
      '.tb-memory-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:2px}',
      '.tb-memory-item .tb-btn{padding:4px 8px;font-size:11px}',
      '.tb-memory-filters{display:flex;gap:8px;flex-wrap:wrap;align-items:center}',
      '.tb-memory-filters .tb-input{flex:1;min-width:160px}',
      '.tb-memory-filters .tb-select{width:auto;min-width:108px}',
      '.tb-memory-importance{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--dsw-alias-label-secondary)}',
      '.tb-memory-importance .tb-select{width:auto;min-width:62px;padding:3px 6px;font-size:11px}',
      '.tb-memory-edit{display:flex;flex-direction:column;gap:8px}',
      '.tb-memory-edit .tb-textarea{min-height:64px}',
      '.tb-chip-brief{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1)}',
      '.tb-brief-preview{display:flex;flex-direction:column;gap:6px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1);padding:9px 10px}',
      '.tb-brief-summary{font-size:11.5px;color:var(--dsw-alias-label-secondary);line-height:1.45}',
      '.tb-brief-selection{display:flex;flex-direction:column;gap:4px;max-height:180px;overflow:auto;padding-right:2px}',
      '.tb-brief-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11px;min-width:0}',
      '.tb-brief-rank{font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:10.5px;color:var(--dsw-alias-label-tertiary);flex:none}',
      '.tb-brief-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11.5px}',
      '.tb-brief-details summary{cursor:pointer;font-size:11.5px;color:var(--dsw-alias-label-secondary)}',
      '.tb-brief-text{margin:6px 0 0;font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:10.5px;line-height:1.5;white-space:pre-wrap;word-break:break-word;max-height:220px;overflow:auto;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:8px}',
      '.tb-session-toggle{border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;padding:3px 0;text-align:left;cursor:pointer}',
      '.tb-session-toggle:hover{color:var(--dsw-alias-label-primary);text-decoration:underline}',
      '.tb-chip-auto{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-bg-layer-1)}',
      '.tb-viewtoggle{display:inline-flex;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-layer-1);padding:2px;gap:2px}',
      '.tb-viewbtn{border:0;background:transparent;color:var(--dsw-alias-label-secondary);border-radius:7px;padding:5px 10px;font:inherit;font-size:12px;line-height:1.2;cursor:pointer}',
      '.tb-viewbtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.tb-viewbtn-active{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}',
      '.tb-project-layout{display:grid;grid-template-columns:220px minmax(0,1fr);gap:16px;align-items:start}',
      '.tb-project-list{display:flex;flex-direction:column;gap:5px;max-height:calc(100vh - 190px);overflow:auto;padding-right:2px;position:sticky;top:0}',
      '.tb-project-list-title{font-size:11.5px;font-weight:600;color:var(--dsw-alias-label-secondary);padding:2px 6px 4px}',
      '.tb-project-item{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left;border:1px solid transparent;border-radius:9px;background:transparent;color:var(--dsw-alias-label-primary);padding:8px 9px;font:inherit;font-size:12.5px;cursor:pointer}',
      '.tb-project-item:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.tb-project-item-active{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l2);font-weight:600}',
      '.tb-project-item-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
      '.tb-project-item-count{font-size:10.5px;color:var(--dsw-alias-label-tertiary);flex:none}',
      '.tb-project-empty{color:var(--dsw-alias-label-tertiary);padding:40px 0;text-align:center}',
      '.tb-project-main{min-width:0;display:flex;flex-direction:column;gap:16px}',
      '.tb-project-header{background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:14px;padding:14px 16px;display:flex;flex-direction:column;gap:8px}',
      '.tb-project-header-top{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap}',
      '.tb-project-title-wrap{display:flex;align-items:baseline;gap:8px;min-width:0;flex-wrap:wrap}',
      '.tb-project-title{font-size:19px;line-height:1.2;margin:0;font-weight:650;letter-spacing:-.01em}',
      '.tb-project-total{font-size:11.5px;color:var(--dsw-alias-label-tertiary)}',
      '.tb-project-stats{display:flex;gap:8px;flex-wrap:wrap}',
      '.tb-project-stat{display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border-radius:999px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);font-size:11px;color:var(--dsw-alias-label-secondary)}',
      '.tb-project-stat strong{color:var(--dsw-alias-label-primary);font-weight:650}',
      '.tb-project-objective,.tb-project-background{margin:0;font-size:12.5px;line-height:1.5;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;word-break:break-word}',
      '.tb-project-background{font-size:12px}',
      '.tb-project-meta{display:flex;gap:6px;flex-wrap:wrap}',
      '.tb-project-section{background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:14px;padding:13px 14px;display:flex;flex-direction:column;gap:10px;min-width:0}',
      '.tb-project-section-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}',
      '.tb-project-section-title{font-size:13px;font-weight:650;margin:0}',
      '.tb-project-section-hint{font-size:11px;color:var(--dsw-alias-label-tertiary)}',
      '.tb-timeline{display:flex;flex-direction:column;gap:0}',
      '.tb-timeline-item{display:grid;grid-template-columns:78px 18px minmax(0,1fr);gap:6px;align-items:start;padding:6px 0}',
      '.tb-timeline-date{font-size:11px;color:var(--dsw-alias-label-tertiary);line-height:1.4;padding-top:1px}',
      '.tb-timeline-dot{width:9px;height:9px;border-radius:50%;background:var(--dsw-alias-brand-primary);margin:4px auto 0}',
      '.tb-timeline-body{min-width:0;display:flex;flex-direction:column;gap:4px}',
      '.tb-timeline-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}',
      '.tb-timeline-title{font-size:12.5px;font-weight:650;line-height:1.35;min-width:0;word-break:break-word}',
      '.tb-timeline-goal{font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary);margin:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}',
      '.tb-timeline-meta{display:flex;gap:8px;flex-wrap:wrap;font-size:10.5px;color:var(--dsw-alias-label-tertiary);line-height:1.4}',
      '.tb-relation-list{display:flex;flex-direction:column;gap:6px}',
      '.tb-relation-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-layer-1)}',
      '.tb-relation-task{font-size:12px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:280px}',
      '.tb-relation-arrow{color:var(--dsw-alias-label-tertiary)}',
      '.tb-relation-row .tb-btn{margin-left:auto}',
      '.tb-relation-form{display:grid;grid-template-columns:minmax(0,1fr) 140px minmax(0,1fr) auto;gap:8px;align-items:end}',
      '.tb-relation-form .tb-btn{height:32px}',
      '.tb-automation-list{display:flex;flex-direction:column;gap:8px}',
      '.tb-automation-item{display:flex;flex-direction:column;gap:5px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1);padding:9px 10px}',
      '.tb-automation-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.tb-automation-title{font-size:12.5px;font-weight:650;line-height:1.35}',
      '.tb-automation-meta{display:flex;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--dsw-alias-label-tertiary);line-height:1.4}',
      '.tb-automation-rule{font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);white-space:pre-wrap;word-break:break-word}',
      '.tb-automation-actions{display:flex;gap:6px;flex-wrap:wrap}',
      '.tb-automation-actions .tb-btn{padding:4px 8px;font-size:11px}',
      '.tb-dialog-wide{width:min(680px,100%)}',
      '.tb-titlebtn{border:0;background:transparent;color:inherit;padding:0;text-align:left;cursor:pointer;font-family:inherit}',
      '.tb-titlebtn:hover{text-decoration:underline}',
      '.tb-chip-btn{font-family:inherit;cursor:pointer}',
      '.tb-chip-btn:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}',
      '.tb-linkbtn{border:0;background:transparent;color:inherit;padding:0;cursor:pointer;font:inherit;text-align:left}',
      '.tb-linkbtn:hover{color:var(--dsw-alias-brand-primary);text-decoration:underline}',
      '.tb-linkbtn.tb-relation-task{font-size:12px}',
      '.tb-search{position:relative;display:flex;align-items:center;min-width:210px;flex:1;max-width:320px}',
      '.tb-search-input{padding-right:30px}',
      '.tb-search-input::-webkit-search-cancel-button{-webkit-appearance:none;appearance:none}',
      '.tb-search-clear{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:22px;height:22px;border:0;border-radius:50%;background:transparent;color:var(--dsw-alias-label-tertiary);font-size:15px;line-height:1;cursor:pointer;font-family:inherit}',
      '.tb-search-clear:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.tb-search-empty{color:var(--dsw-alias-label-tertiary);padding:36px 0;text-align:center;font-size:13px}',
      '.tb-timeline-item-btn{cursor:pointer;border-radius:10px;transition:background .12s}',
      '.tb-timeline-item-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.tb-timeline-item-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
      '.tb-project-overview{display:flex;flex-direction:column;gap:12px;min-width:0}',
      '.tb-project-overview-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}',
      '.tb-project-overview-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px;align-items:start}',
      '.tb-project-overview-card{background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:14px;padding:13px 14px;display:flex;flex-direction:column;gap:8px;min-width:0}',
      '.tb-project-overview-card-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.tb-project-overview-title{font-size:14px;font-weight:650;line-height:1.3;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px}',
      '.tb-project-overview-actions{display:flex;gap:6px;margin-left:auto;flex-wrap:wrap}',
      '.tb-project-overview-actions .tb-btn{padding:4px 8px;font-size:11px}',
      '.tb-project-overview-head .tb-btn{margin-left:auto;padding:4px 9px;font-size:11.5px}',
      '.tb-project-overview-tasks{display:flex;flex-direction:column;gap:4px;margin-top:2px}',
      '.tb-project-overview-task{display:flex;align-items:center;gap:6px;width:100%;text-align:left;border:0;background:transparent;color:var(--dsw-alias-label-primary);padding:3px 0;font:inherit;font-size:11.5px;cursor:pointer;min-width:0}',
      '.tb-project-overview-task:hover{color:var(--dsw-alias-brand-primary)}',
      '.tb-project-overview-task-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.tb-project-overview-task .tb-chip{flex:none;font-size:10px}',
      '.tb-detail-hero{display:flex;flex-direction:column;gap:8px;padding-bottom:2px}',
      '.tb-detail-hero-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap;min-width:0}',
      '.tb-detail-title-main{font-size:17px;font-weight:650;line-height:1.3;margin:0;min-width:0;word-break:break-word}',
      '.tb-detail-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:11px;color:var(--dsw-alias-label-tertiary);line-height:1.4}',
      '.tb-detail-section{display:flex;flex-direction:column;gap:7px;border-top:1px solid var(--dsw-alias-border-l2);padding-top:11px;min-width:0}',
      '.tb-detail-section-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}',
      '.tb-detail-section-title{font-size:12px;font-weight:650;margin:0;color:var(--dsw-alias-label-secondary)}',
      '.tb-detail-section-hint{font-size:10.5px;color:var(--dsw-alias-label-tertiary)}',
      '.tb-detail-text{font-size:12.5px;line-height:1.55;color:var(--dsw-alias-label-primary);white-space:pre-wrap;word-break:break-word}',
      '.tb-detail-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap}',
      '.tb-detail-actions .tb-btn{padding:5px 10px;font-size:11.5px}',
      '.tb-detail-task-list{display:flex;flex-direction:column;gap:5px}',
      '.tb-detail-task-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;width:100%;text-align:left;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);padding:7px 9px;font:inherit;font-size:12px;cursor:pointer}',
      '.tb-detail-task-row:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l3)}',
      '.tb-detail-task-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}',
      '.tb-detail-task-meta{font-size:10.5px;color:var(--dsw-alias-label-tertiary);flex:none}',
      '.tb-detail-session-list{display:flex;flex-direction:column;gap:5px}',
      '.tb-detail-session-row{display:flex;align-items:center;gap:8px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-layer-1);padding:6px 9px;min-width:0}',
      '.tb-detail-session-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;font-weight:600}',
      '.tb-detail-session-row .tb-btn{padding:4px 8px;font-size:11px;flex:none}',
      '@media (max-width:960px){.tb-project-layout{grid-template-columns:1fr}.tb-project-list{flex-direction:row;flex-wrap:wrap;max-height:none;position:static}.tb-project-item{width:auto}.tb-relation-form{grid-template-columns:1fr 1fr}.tb-relation-form .tb-btn{grid-column:1/-1}}',
      '@media (max-width:1100px){.tb-columns{grid-template-columns:repeat(4,minmax(220px,1fr))}}',
      '@media (max-width:820px){.tb-root{padding:calc(20px + var(--dsh-frame-top-clearance,0px)) 16px 80px}.tb-head{gap:10px}',
      '.tb-head-actions{justify-content:flex-end}.tb-toolbar .tb-select{min-width:150px}}',
    ].join('');

    function createMonitor(ctx) {
      let snapshot = EMPTY;
      const listeners = new Set();
      const stateById = new Map();
      const pendingDetail = new Map();
      const outputCache = new Map();
      const outputPending = new Set();
      let disposed = false;
      let polling = false;
      let timer = null;
      let noticeTimer = null;
      const unreadMap = loadUnreadMap();
      const knownRunning = new Map();
      let previousMainId;
      let mainInitialized = false;
      let recentLimit = 6;
      let lastRecentCount = 0;
      let lastUnreadCount = 0;

      function loadUnreadMap() {
        try {
          const raw = window.localStorage.getItem(UNREAD_KEY) || window.localStorage.getItem(LEGACY_UNREAD_KEY);
          const parsed = raw ? JSON.parse(raw) : {};
          return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (error) {
          return {};
        }
      }

      function saveUnreadMap() {
        try { window.localStorage.setItem(UNREAD_KEY, JSON.stringify(unreadMap)); } catch (error) { /* storage may be unavailable */ }
      }

      function markUnread(id, refresh) {
        if (unreadMap[id] !== undefined && !refresh) return false;
        unreadMap[id] = Date.now();
        saveUnreadMap();
        return true;
      }

      function markSessionRead(id) {
        if (unreadMap[id] === undefined) return false;
        delete unreadMap[id];
        saveUnreadMap();
        return true;
      }

      function findMainId(listSnap) {
        if (!listSnap || !listSnap.ids) return undefined;
        for (const id of listSnap.ids) {
          const session = listSnap.byId[id];
          if (session && (session.retainedBy && session.retainedBy.mainView) > 0) return id;
        }
        return undefined;
      }

      function viewingConversation(id, activePanel, listSnap) {
        return activePanel === null && findMainId(listSnap) === id;
      }

      function syncMainSelection(listSnap, activePanel) {
        const mainId = findMainId(listSnap);
        let changed = false;
        if (mainId && mainInitialized) {
          if (activePanel === null) changed = markSessionRead(mainId) || changed;
          else if (activePanel === PANEL_ID && mainId !== previousMainId) changed = markSessionRead(mainId) || changed;
        }
        if (mainId) mainInitialized = true;
        previousMainId = mainId;
        return changed;
      }

      function onSessionStatus() {
        const statusSnapshot = ctx.uiSession.sessionStatus.getSnapshot();
        if (!statusSnapshot || typeof statusSnapshot.forEach !== 'function') return;
        const listSnap = ctx.sessions.list.getSnapshot();
        const activePanel = ctx.layout.panelInfo.getSnapshot().activePanelId;
        let changed = false;
        statusSnapshot.forEach(function (status, id) {
          const previous = knownRunning.get(id);
          const running = status.running;
          if (typeof running === 'boolean') {
            if (previous === true && running === false && !viewingConversation(id, activePanel, listSnap)) {
              if (markUnread(id, true)) changed = true;
            }
            knownRunning.set(id, running);
          }
          if (status.completionUnread && !viewingConversation(id, activePanel, listSnap)) {
            if (markUnread(id)) changed = true;
          }
        });
        if (syncMainSelection(listSnap, activePanel)) changed = true;
        if (changed) rebuild();
      }

      function getSnapshot() {
        return snapshot;
      }

      function subscribe(listener) {
        listeners.add(listener);
        return function () { listeners.delete(listener); };
      }

      function publish(patch) {
        snapshot = Object.freeze(Object.assign({}, snapshot, patch));
        Array.from(listeners).forEach(function (listener) {
          try { listener(); } catch (error) { console.error('[workbench] listener failed', error); }
        });
      }

      function notice(text) {
        publish({ notice: text });
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(function () { publish({ notice: null }); }, 3000);
      }

      function workspaceIndex(wsSnap) {
        const index = new Map();
        const items = (wsSnap && wsSnap.items) || [];
        items.forEach(function (item) {
          (item.sessionIds || []).forEach(function (id) { index.set(id, item); });
        });
        return index;
      }

      function baseRow(session, index) {
        const ws = index.get(session.id);
        return {
          id: session.id,
          title: session.displayTitle,
          channel: channelOf(session.displayTitle),
          workspaceName: ws ? ws.title : (baseName(session.cwd) || translate('ungrouped')),
          workspacePath: ws ? ws.path : (session.cwd || ''),
          updatedAt: session.updatedAt || 0,
        };
      }

      function plainSummary(text) {
        const plain = String(text || '')
          .replace(/```[\s\S]*?```/g, ' ')
          .replace(/^#{1,6}\s+/gm, '')
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          .replace(/\*([^*]+)\*/g, '$1')
          .replace(/`([^`]+)`/g, '$1')
          .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
          .replace(/\|/g, ' ')
          .replace(/(?:^|\s)[-:]{3,}(?=\s|$)/g, ' ')
          .replace(/__([^_]+)__/g, '$1')
          .replace(/\s+/g, ' ')
          .trim();
        return plain.length > 260 ? plain.slice(0, 260) + '…' : plain;
      }

      function extractAssistant(records) {
        if (!Array.isArray(records)) return '';
        for (let i = records.length - 1; i >= 0; i -= 1) {
          const entry = records[i];
          const event = entry && entry.event;
          if (!event || event.type !== 'assistant/message') continue;
          const content = event.data && event.data.message && event.data.message.content;
          if (!Array.isArray(content)) continue;
          const text = content.filter(function (block) {
            return block && block.type === 'text' && typeof block.text === 'string';
          }).map(function (block) { return block.text; }).join('\n').trim();
          if (text) return text;
        }
        return '';
      }

      async function ensureOutput(row) {
        const key = row.id + ':' + row.completedAt;
        if (disposed || outputCache.has(key) || outputPending.has(key)) return;
        outputPending.add(key);
        let text = '';
        try {
          const result = await ctx.remote.session.wait({
            sessionId: row.id,
            timeoutMs: 1200,
            maxMessages: 1,
          });
          if (result && result.ok && result.value && result.value.reason !== 'input-required') {
            text = plainSummary(extractAssistant(result.value.output && result.value.output.records));
          }
        } catch (error) {
          console.error('[workbench] read output failed', error);
        } finally {
          outputPending.delete(key);
          outputCache.set(key, text);
          rebuild();
        }
      }

      function rebuild() {
        if (disposed) return;
        const listSnap = ctx.sessions.list.getSnapshot();
        const wsSnap = ctx.workspaces.list.getSnapshot();
        const index = workspaceIndex(wsSnap);
        const archived = new Set((wsSnap && wsSnap.archivedSessionIds) || []);
        const ready = listSnap && listSnap.phase === 'ready';

        const rows = [];
        const seen = new Set();

        if (listSnap && listSnap.ids) {
          listSnap.ids.forEach(function (id) {
            const session = listSnap.byId[id];
            if (!session || session.parentId || session.blank || archived.has(id)) return;
            seen.add(id);
            if (!session.running) return;
            const state = stateById.get(id);
            rows.push(Object.assign(baseRow(session, index), {
              pendingType: state ? state.type : null,
              waitSince: state ? state.since : null,
              detail: state ? ((pendingDetail.get(id) || {}).text || '') : '',
            }));
          });
        }

        const pending = [];
        rows.forEach(function (row) {
          if (row.pendingType) pending.push(row);
        });
        stateById.forEach(function (state, id) {
          if (seen.has(id)) {
            const already = rows.some(function (row) { return row.id === id; });
            if (already) return;
          }
          const session = listSnap && listSnap.byId ? listSnap.byId[id] : undefined;
          if (!session || session.parentId || session.blank || archived.has(id)) return;
          pending.push(Object.assign(baseRow(session, index), {
            pendingType: state.type,
            waitSince: state.since,
            detail: (pendingDetail.get(id) || {}).text || '',
          }));
        });
        pending.sort(function (a, b) { return a.waitSince - b.waitSince; });

        const pendingIds = new Set(pending.map(function (row) { return row.id; }));

        syncMainSelection(listSnap, ctx.layout.panelInfo.getSnapshot().activePanelId);

        const recentAll = [];
        if (listSnap && listSnap.ids) {
          listSnap.ids.forEach(function (id) {
            const session = listSnap.byId[id];
            if (!session || session.parentId || session.blank || archived.has(id)) return;
            if (session.running || pendingIds.has(id) || !session.updatedAt) return;
            const row = baseRow(session, index);
            recentAll.push(Object.assign(row, {
              unread: unreadMap[id] !== undefined,
              unreadAt: unreadMap[id] || 0,
            }));
          });
        }
        recentAll.sort(function (a, b) { return b.updatedAt - a.updatedAt; });
        const unreadAll = recentAll.filter(function (row) { return row.unread; });
        unreadAll.sort(function (a, b) { return (b.unreadAt || b.updatedAt) - (a.unreadAt || a.updatedAt); });

        lastRecentCount = recentAll.length;
        lastUnreadCount = unreadAll.length;

        function withOutput(row) {
          const key = row.id + ':' + row.updatedAt;
          const cached = outputCache.get(key);
          let outputState = 'loading';
          if (outputPending.has(key)) outputState = 'loading';
          else if (cached) outputState = 'ready';
          else if (outputCache.has(key)) outputState = 'empty';
          return Object.assign({}, row, {
            completedAt: row.unread ? (row.unreadAt || row.updatedAt) : row.updatedAt,
            output: cached || '',
            outputState: outputState,
          });
        }

        const recent = recentAll.slice(0, recentLimit).map(withOutput);
        const unread = unreadAll.slice(0, recentLimit).map(withOutput);

        publish({
          phase: ready ? 'ready' : 'loading',
          rows: rows,
          pending: pending,
          recent: recent,
          unread: unread,
          recentTotal: recentAll.length,
          unreadTotal: unreadAll.length,
          error: null,
        });

        const visibleRows = [];
        const visibleIds = new Set();
        unread.concat(recent).forEach(function (row) {
          if (visibleIds.has(row.id)) return;
          visibleIds.add(row.id);
          visibleRows.push(row);
        });
        visibleRows.forEach(function (row) {
          if (row.outputState === 'loading') void ensureOutput(row);
        });
      }

      async function readQuestion(id, key) {
        try {
          const page = await ctx.remote.session.events({
            address: { kind: 'session', sessionId: id },
            maxMessages: 50,
          });
          const records = page && page.ok && page.value && page.value.records;
          if (!Array.isArray(records)) return;
          for (let i = records.length - 1; i >= 0; i -= 1) {
            const event = records[i] && records[i].event;
            if (!event || event.type !== 'tool/call' || !event.data) continue;
            if (event.data.name !== 'ask_user_question') continue;
            let args;
            try { args = JSON.parse(event.data.arguments); } catch (error) { continue; }
            const item = args && args.questions && args.questions[0];
            if (!item || !item.question) continue;
            const options = Array.isArray(item.options)
              ? item.options.map(function (option) { return option && option.label; }).filter(Boolean)
              : [];
            const text = item.question + (options.length ? ' · ' + options.join(' / ') : '');
            pendingDetail.set(id, { key: key, text: text.slice(0, 160) });
            return;
          }
        } catch (error) {
          /* Question detail is best effort; the card still opens the Session. */
        }
      }

      async function poll() {
        if (disposed || polling) return;
        polling = true;
        try {
          const listSnap = ctx.sessions.list.getSnapshot();
          const wsSnap = ctx.workspaces.list.getSnapshot();
          const archived = new Set((wsSnap && wsSnap.archivedSessionIds) || []);
          const targets = [];
          if (listSnap && listSnap.ids) {
            listSnap.ids.forEach(function (id) {
              const session = listSnap.byId[id];
              if (!session || session.parentId || session.blank || archived.has(id)) return;
              if (session.running || stateById.has(id)) targets.push(id);
            });
          }
          await Promise.all(targets.slice(0, 40).map(async function (id) {
            try {
              const result = await ctx.remote.session.state({ sessionId: id });
              if (!result || !result.ok) return;
              const types = Array.isArray(result.value.pendingInput) ? result.value.pendingInput : [];
              const type = types.indexOf('approval') >= 0 ? 'approval'
                : types.indexOf('question') >= 0 ? 'question'
                  : types.indexOf('other') >= 0 ? 'other' : null;
              const previous = stateById.get(id);
              if (type) stateById.set(id, { type: type, since: previous ? previous.since : Date.now() });
              else { stateById.delete(id); pendingDetail.delete(id); }
              if (type === 'question') {
                const session = listSnap.byId[id];
                const key = session ? session.updatedAt : 0;
                const cached = pendingDetail.get(id);
                if (!cached || cached.key !== key) await readQuestion(id, key);
              }
            } catch (error) {
              /* Keep the previous observation when one request fails. */
            }
          }));
          rebuild();
        } finally {
          polling = false;
        }
      }

      function start() {
        const unsubscribeList = ctx.sessions.list.subscribe(function () { rebuild(); });
        const unsubscribeWorkspaces = ctx.workspaces.list.subscribe(function () { rebuild(); });
        const unsubscribeStatus = ctx.uiSession.sessionStatus.subscribe(onSessionStatus);
        onSessionStatus();
        const onStorage = function (event) {
          if (event.key !== UNREAD_KEY && event.key !== LEGACY_UNREAD_KEY) return;
          const next = loadUnreadMap();
          Object.keys(unreadMap).forEach(function (key) { delete unreadMap[key]; });
          Object.assign(unreadMap, next);
          rebuild();
        };
        window.addEventListener('storage', onStorage);
        void ctx.sessions.refresh().then(function () { return poll(); }).catch(function (error) {
          console.error('[workbench] initial refresh failed', error);
          publish({ phase: 'ready', error: translate('loadingFailed') });
        });
        rebuild();
        void poll();
        timer = setInterval(function () { void poll(); }, 2000);
        return function () {
          disposed = true;
          clearInterval(timer);
          clearTimeout(noticeTimer);
          unsubscribeList();
          unsubscribeWorkspaces();
          unsubscribeStatus();
          window.removeEventListener('storage', onStorage);
          listeners.clear();
        };
      }

      return {
        store: { getSnapshot: getSnapshot, subscribe: subscribe },
        actions: {
          open: function (id) {
            try {
              const session = ctx.sessions.list.getSnapshot().byId[id];
              if (markSessionRead(id)) rebuild();
              ctx.layout.selectPanel(null);
              ctx.uiWorkspace.openSession(id);
            } catch (error) {
              console.error('[workbench] open session failed', error);
            }
          },
          stop: function (id) {
            void ctx.remote.session.cancel({ sessionId: id }).then(function (result) {
              if (result && result.ok) {
                notice(translate('stopped'));
                void poll();
              } else {
                notice(translate('stopFailed'));
              }
            }).catch(function (error) {
              console.error('[workbench] stop failed', error);
              notice(translate('stopFailed'));
            });
          },
          refresh: function () {
            void ctx.sessions.refresh().then(function () { return poll(); }).catch(function (error) {
              console.error('[workbench] refresh failed', error);
              notice(translate('refreshFailed'));
            });
          },
          newTask: function () {
            try {
              ctx.uiWorkspace.startSession();
            } catch (error) {
              console.error('[workbench] new task failed', error);
              notice(translate('newTaskFailed'));
            }
          },
          loadMore: function () {
            if (recentLimit >= Math.max(lastRecentCount, lastUnreadCount)) return;
            recentLimit += 6;
            rebuild();
          },
          resetLimit: function () {
            if (recentLimit === 6) return;
            recentLimit = 6;
            rebuild();
          },
        },
        start: start,
      };
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote:session', 'sessions', 'workspaces', 'uiWorkspace', 'layout', 'uiSession', 'uiSession:sessionStatus'],
      apply: function (ctx) {
        translate = ctx.locale.bind(NS);
        ctx.effect(function () { return ctx.locale.register(NS, { zh: zh, en: en }); }, 'workbench: dictionaries');

        const monitor = createMonitor(ctx);
        workbenchStore = monitor.store;
        workbenchActions = monitor.actions;
        ctx.effect(function () { return monitor.start(); }, 'workbench: monitor');

        taskBoardRuntime = {
          openSession: async function (id) {
            try {
              const listSnap = ctx.sessions.list.getSnapshot();
              if ((!listSnap || !listSnap.byId || !listSnap.byId[id]) && typeof ctx.sessions.refresh === 'function') {
                await ctx.sessions.refresh();
              }
              ctx.uiWorkspace.openSession(id);
            } catch (error) {
              console.error('[workbench] open session failed', error);
            }
          },
          openTaskBoard: function () {
            try {
              ctx.layout.selectPanel(TASK_BOARD_PANEL);
            } catch (error) {
              console.error('[workbench] task board panel selection failed', error);
            }
          },
          workspaces: function () {
            try {
              const snapshot = ctx.workspaces.list.getSnapshot();
              return (snapshot && snapshot.items) || [];
            } catch {
              return [];
            }
          },
        };

        ctx.slots.inject('main', function () {
          const dispose = ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            locale: NS,
          }, TaskBenchPage);
          if (!landedOnTaskBench) {
            setTimeout(function () {
              if (landedOnTaskBench) return;
              landedOnTaskBench = true;
              try {
                if (ctx.layout.panelInfo.getSnapshot().activePanelId !== PANEL_ID) {
                  ctx.layout.selectPanel(PANEL_ID);
                }
              } catch (error) {
                console.error('[workbench] default panel selection failed', error);
              }
            }, 150);
          }
          return dispose;
        });
        ctx.slots.inject('main', function () {
          return ctx.slots.register({
            name: 'main',
            key: TASK_BOARD_PANEL,
            locale: NS,
          }, TaskBoardPage);
        });
        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 5,
            label: function () { return translate('panel'); },
            locale: NS,
          }, TaskBenchIcon);
        });
        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register({
            name: 'sidebar.panellist',
            id: TASK_BOARD_PANEL,
            order: 6,
            label: function () { return translate('taskBoard'); },
            locale: NS,
          }, TaskBoardIcon);
        });
        ctx.slots.inject('conversation.session.header.actions', function () {
          return ctx.slots.register({
            name: 'conversation.session.header.actions',
            id: 'task-core-link',
            order: 20,
          }, TaskChip);
        });
        ctx.slots.inject('conversation.hero.options', function () {
          return ctx.slots.register({
            name: 'conversation.hero.options',
            id: 'task-core-link',
            order: 20,
          }, TaskChip);
        });
      },
    };
  },
});
