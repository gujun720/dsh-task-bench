# dsh-task-bench

[![verify](https://github.com/gujun720/dsh-task-bench/actions/workflows/verify.yml/badge.svg)](https://github.com/gujun720/dsh-task-bench/actions/workflows/verify.yml)

[中文](#中文) · [English](#english)

---

## 中文

### 任务中心（Task Bench）与任务板（Task Board）

一个给 DeepSeek Harness（DSH）用的任务工作区：**Task Bench** 看会话的运行、待处理、未读；**Task Board** 看项目与任务的生命周期。

#### 为什么

DSH 的会话是并行的，但默认一次只看一个。任务一多，很容易出现：

- 哪个会话还在跑？
- 哪个在等我审批/回答？
- 哪个跑完了但我还没看结果？

这个插件把这三件事压成一屏，并给会话加了“未读完成”状态。默认落在任务中心，手机上也是单列。

同时，会话并不等于任务。这个 bundle 还包含一个 Host 侧的 **Task Core** 数据层：它维护 Project、Task、Task ↔ Session 关联，并在首次启动时只用元数据把历史 Session 归入项目/任务；Task Board 就是它的任务生命周期视图。

#### 特性

- **进行中**：`running` 的根会话，按最近活动排序；等待审批/回答的会话也保留在这里，并标为阻塞。
- **待处理**：`approval` / `question` 按等待时间排序；提问卡尽量显示 `ask_user_question` 的原文和选项，点 `Answer →` 跳到会话作答。
- **未读 / 全部**：后台跑完、你还没打开的会话进入“未读”；打开即已读。默认 6 张，滚动到底自动加载更多；切到“全部”看所有最近完成。
- **工作区名**：每张卡显示工作区名称和来源渠道，路径作为次要信息。
- **桌面布局**：待处理在左、进行中在右，两列始终等高；手机端待处理在上，进行中在下。
- **手机端**：单列布局，有待处理时排最前；右上角可直接新建会话。
- **默认页**：登录/刷新后自动落在任务中心，不再先看到 New Session。
- **停止**：进行中卡片可直接停止当前回合。

#### 任务板

- **四列**：`待开始 / 进行中 / 待验收 / 已完结`。待开始表示任务已创建但还没有启动 Session。
- **新建项目 / 新建任务**：在 Task Board 顶栏创建；新任务可以保存为待开始，也可以直接创建并启动 Session。
- **编辑任务**：任务卡上的 `编辑` 可以修改标题、目标、验收标准和所属项目；移动项目后，任务关联的 Session 也归入新项目。
- **会话归属**：新 Session 按 workspace 自动归入 Project，但默认不自动创建 Task。会话标题旁（空白会话则在新会话区域）有 `项目 · 任务` 标签，可一键创建任务或关联已有任务。
- **启动**：从任务卡点开始会创建并打开 Session；标签会显示所属项目与任务。
- **历史导入**：首次启动时扫描现有 Session，按根会话生成导入任务，并把子 Agent 会话挂到父任务；整个元数据导入不调用 LLM。
- **Task Bench 用词**：Task Bench 的 `+ New task` 已改为 `+ New session`；创建 Task 的入口在 Task Board。

当前是 Phase 1：任务记忆的自动抽取、项目级知识沉淀、Session brief 注入，以及已取消/已归档视图尚未实现，将在后续阶段接入。数据层说明见 [docs/TASK_CORE.md](docs/TASK_CORE.md)。

#### 安装

要求：DSH `>= 0.4.0-rc.2`，Web profile，Node `>= 22.19`。

从 npm（发布后）：

```sh
dsh plugin --profile web add -w dsh-task-bench
```

从 GitHub 安装：

```sh
dsh plugin --profile web add -w github:gujun720/dsh-task-bench
```

从本地目录：

```sh
dsh plugin --profile web add -w /absolute/path/to/dsh-task-bench
```

或在 DSH 的 **Plugins → Add plugin** 中选择本地目录。安装后：

1. 重启 DSH 或重新加载插件（Task Core 在 Host 侧）；只改了 `client.js` 时刷新页面即可；
2. 侧栏出现 **Task Bench**（中文界面为“任务中心”）；
3. 刷新后默认就落在这个页面。

#### 使用

- 顶部 `Unread` / `All` 切换完成列表；默认只看未读。
- `Unread N` / `All N` 是总数，列表默认 6 张，滚动到底加载下一批。
- `View output →` 打开会话并标记已读；`Open` / `Answer →` 同理。
- 侧栏直接点开某个会话也会清除它的未读。
- `+ New session` 打开当前/最近工作区的空白新会话。
- 侧栏图标的角标是“待处理”数量（审批 + 提问）。
- Task Board 的 `+ New task` 才是创建 Task；`+ New project` 创建 Project。

#### 未读状态怎么保存

目前是**纯浏览器侧**：

```json
// localStorage["dsh-task-bench.unread.v1"]
{ "session-...": 1795939909363 }
```

- key 是会话 ID，value 是进入未读的时间戳；不在 map 里就是已读。
- 插件订阅 `ctx.uiSession.sessionStatus`，观察到 `running: true → false`，且你当时没在看该会话，就记为未读。
- 打开会话（任务中心或侧栏）会删除对应 key。
- 多标签页通过 `storage` 事件同步。
- 旧 key `dsh-workbench.unread.v1` 仍作为 fallback，升级不丢未读状态。

边界：

- 只在页面打开期间观察到的完成会记为未读；页面关闭期间完成的任务不会补记。
- 不跨设备/浏览器同步；手机和电脑各算各的。
- 失败和主动停止目前也显示为“完成”，没有单独状态。
- 最近输出只取最后一条 assistant 文本，并剥掉常见 Markdown 标记。

#### 架构

```mermaid
flowchart LR
  TB[Task Bench panel] --> S[ctx.sessions / session.state]
  TB --> W[ctx.workspaces]
  TB --> U[ctx.uiSession.sessionStatus]
  TB --> L[localStorage unread map]
  TB --> R[ctx.remote.session.wait]
  TBO[Task Board panel] --> API[/task-core authenticated API/]
  API --> CORE[Task Core Host]
  CORE --> DB[(SQLite $DSH_HOME/task-core)]
  CORE --> SC[ctx.sessionPersistence / sessionQuery / workspaceRegistry]
```

- 无构建步骤：`client.js` 是一个浏览器端 Cordis 模块，`window.__ModuleLoader__.load` 注册 lazy factory。
- `index.js` 在 Host 侧启动 Task Core，注册 `/task-core` 和 `/app/task-core` 路由；数据存 SQLite，不复制完整会话日志。
- Task Bench 面板注册在 `main` 的 `workbench` key 和 `sidebar.panellist`；默认选中用 `ctx.layout.selectPanel`。
- Task Board 面板注册在 `main` 的 `task-board` key；Task Core 的 API 也提供项目/任务创建、Session 关联和启动操作。
- 会话标题旁和空白会话的新会话区域注册了 `项目 · 任务` 标签，用来创建或关联任务。
- 主题跟随 `--dsw-alias-*` token，明暗模式自动适配。

更多实现细节见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 和 [docs/TASK_CORE.md](docs/TASK_CORE.md)。

#### 兼容与边界

- 仅 Web profile；依赖 `session`、`workspaces`、`uiSession`、`uiWorkspace`、`layout` 客户端服务。
- 不在任务中心里直接批准/回答问题；点“处理/Answer”跳到会话，这是当前版本的刻意取舍。
- 不聚合子 Agent：它们折叠在父会话下。
- 未读状态不写入 Host，不适合多用户/多设备共享。
- Task Core 使用 `$DSH_HOME/task-core/task-core.sqlite`；Task/Project/关联会持久化，但记忆自动抽取与注入尚未实现。
- 一个 Session 最多一个主 Task；一个 Task 可以有多个 Session。

#### 开发

```sh
# 本地链接安装
dsh plugin --profile web add -w /absolute/path/to/dsh-task-bench

# 改完 client.js 后刷新页面即可；Host 改动需要重载/重启 DSH
```

没有依赖、没有打包步骤；发布前检查：

```sh
node --check client.js
node --check index.js
node --check task-core.js
node -e "JSON.parse(require('fs').readFileSync('package.json'))"
```

#### License

MIT

---

## English

### Task Bench and Task Board

A task workspace for DeepSeek Harness (DSH): **Task Bench** handles running sessions, pending items, and unread completions; **Task Board** handles project and task lifecycle.

#### Why

DSH sessions run in parallel, but the default UI shows one at a time. With several tasks in flight it is hard to tell:

- Which session is still running?
- Which one is waiting for my approval or answer?
- Which one finished while I was not looking?

This plugin puts those three questions on one screen and adds an unread state for completed sessions. It is the default landing page, and it collapses to a single column on phones.

A session is not a task, though. The bundle also ships a Host-side **Task Core** ledger: projects, tasks, and task ↔ session links. On first start it imports existing sessions using metadata only; Task Board is the task-lifecycle view over that ledger.

#### Features

- **Running** — root sessions with `running === true`, newest activity first. Sessions waiting for an approval or answer stay here and are marked as blocked.
- **Pending** — `approval` / `question` sessions sorted by wait time. Question cards show the `ask_user_question` text and options when available; `Answer →` opens the session to answer.
- **Unread / All** — a session that finishes in the background while you are not viewing it becomes unread; opening it marks it read. Six cards by default, load more on scroll; switch to All to see every recent completion.
- **Workspace names** — every card shows the workspace name and source channel; the path is secondary.
- **Desktop layout** — Pending on the left and Running on the right, always equal height; on mobile Pending comes first.
- **Mobile** — one column, pending items first when present, and `+ New session` in the top-right corner.
- **Default page** — after login or refresh, Task Bench is selected instead of New Session.
- **Stop** — stop the current turn directly from a running card.

#### Task Board

- **Four columns** — `Planned / In progress / In review / Done`. Planned means the task exists but has no session yet.
- **Projects and tasks** — created from the Task Board toolbar. A task can be saved as planned or created and started in one step.
- **Edit** — the `Edit` action on a task card changes its title, goal, acceptance, and project. Moving a task moves its linked sessions to the new project too.
- **Session links** — new sessions are assigned to the project inferred from their workspace, but do not create a task by default. The session header (or the new-session area for a blank session) shows a `Project · Task` chip with one-click create/link actions.
- **Start** — starting a task creates and opens its session; the chip shows the linked project and task.
- **History** — the first start imports existing sessions as tasks (one per root session), attaching subagent sessions to the parent task. The metadata import does not call an LLM.
- **Task Bench wording** — Task Bench's `+ New task` is now `+ New session`; Task creation lives in Task Board.

This is Phase 1: automatic memory extraction, project knowledge, session brief injection, and cancelled/archived views are not implemented yet. See [docs/TASK_CORE.md](docs/TASK_CORE.md) for the data layer.

#### Install

Requirements: DSH `>= 0.4.0-rc.2`, Web profile, Node `>= 22.19`.

From npm (once published):

```sh
dsh plugin --profile web add -w dsh-task-bench
```

From GitHub:

```sh
dsh plugin --profile web add -w github:gujun720/dsh-task-bench
```

From a local directory:

```sh
dsh plugin --profile web add -w /absolute/path/to/dsh-task-bench
```

You can also use **Plugins → Add plugin** in DSH and pick the local directory. After installation:

1. Restart DSH or reload the plugin (Task Core runs on the Host); refresh the page after client-only changes;
2. **Task Bench** appears in the sidebar (任务中心 in the Chinese UI);
3. The page opens on Task Bench by default.

#### Usage

- Use `Unread` / `All` to switch the completion list; Unread is the default.
- `Unread N` / `All N` are totals; the list shows six cards and loads the next batch at the bottom.
- `View output →` opens the session and marks it read; `Open` / `Answer →` do the same.
- Opening a session from the sidebar also clears its unread state.
- `+ New session` opens a blank session in the current or most recent workspace.
- The sidebar badge counts pending items (approvals + questions).
- Task Board's `+ New task` creates a Task; `+ New project` creates a Project.

#### How unread state is stored

It is currently **browser-only**:

```json
// localStorage["dsh-task-bench.unread.v1"]
{ "session-...": 1795939909363 }
```

- The key is the session ID; the value is the time it became unread. Absence means read.
- The plugin subscribes to `ctx.uiSession.sessionStatus`; a `running: true → false` transition marks the session unread when you are not viewing it.
- Opening the session from Task Bench or the sidebar deletes the key.
- Multiple tabs stay in sync through the `storage` event.
- The old key `dsh-workbench.unread.v1` is kept as a fallback, so upgrades do not lose unread state.

Limits:

- Only completions observed while the page is open are recorded; tasks that finish while the page is closed are not backfilled.
- State is per browser/profile and is not synced across devices.
- Failed and manually stopped sessions currently look like completed ones.
- The output preview is the last assistant text with common Markdown markers stripped.

#### Architecture

```mermaid
flowchart LR
  TB[Task Bench panel] --> S[ctx.sessions / session.state]
  TB --> W[ctx.workspaces]
  TB --> U[ctx.uiSession.sessionStatus]
  TB --> L[localStorage unread map]
  TB --> R[ctx.remote.session.wait]
  TBO[Task Board panel] --> API[/task-core authenticated API/]
  API --> CORE[Task Core Host]
  CORE --> DB[(SQLite $DSH_HOME/task-core)]
  CORE --> SC[ctx.sessionPersistence / sessionQuery / workspaceRegistry]
```

- No build step: `client.js` is a browser-side Cordis module registered through `window.__ModuleLoader__.load` as a lazy factory.
- `index.js` starts Task Core on the Host and registers the authenticated `/task-core` and `/app/task-core` routes; it stores SQLite metadata, not full transcripts.
- Task Bench occupies the `main` slot under `workbench` and the `sidebar.panellist` entry; the default selection uses `ctx.layout.selectPanel`.
- Task Board occupies the `main` slot under `task-board`; Task Core's API also creates projects/tasks, links sessions, and starts sessions.
- The session header and blank-session hero register a `Project · Task` chip for creating or linking a task.
- The theme follows `--dsw-alias-*` tokens and adapts to light/dark mode.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/TASK_CORE.md](docs/TASK_CORE.md).

#### Compatibility and limits

- Web profile only; depends on the `session`, `workspaces`, `uiSession`, `uiWorkspace`, and `layout` Client services.
- Approvals and questions are answered in the session, not inside Task Bench; this is a deliberate tradeoff in the current version.
- Subagents are folded under their parent session, not listed separately.
- Unread state is not written to the Host and is not suitable for multi-user or multi-device sharing.
- Task Core stores data in `$DSH_HOME/task-core/task-core.sqlite`; tasks/projects/links persist, but automatic memory extraction and brief injection are not implemented yet.
- A session has at most one primary task; a task can have many sessions.

#### Development

```sh
# Link the local checkout
dsh plugin --profile web add -w /absolute/path/to/dsh-task-bench

# After editing client.js, refresh the page.
# Host changes need a DSH reload/restart.
```

No runtime dependencies and no bundler. Before publishing:

```sh
node --check client.js
node --check index.js
node --check task-core.js
node -e "JSON.parse(require('fs').readFileSync('package.json'))"
```

#### License

MIT
