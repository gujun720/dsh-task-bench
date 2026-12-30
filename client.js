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
      panel: '任务中心',
      title: '任务中心',
      newTask: '新任务',
      newTaskFailed: '新建任务失败',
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
    };

    const en = {
      panel: 'Task Bench',
      title: 'Task Bench',
      newTask: 'New task',
      newTaskFailed: 'Could not start a new task',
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
        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 5,
            label: function () { return translate('panel'); },
            locale: NS,
          }, TaskBenchIcon);
        });
      },
    };
  },
});
