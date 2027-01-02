# dsh-task-bench

[![verify](https://github.com/gujun720/dsh-task-bench/actions/workflows/verify.yml/badge.svg)](https://github.com/gujun720/dsh-task-bench/actions/workflows/verify.yml)

[中文](#中文) · [English](#english)

---

## 中文

### 执行中心（Execution Center）与任务和项目（Projects & tasks）

一个给 DeepSeek Harness（DSH）用的任务工作区：**执行中心**看会话的运行、待处理、未读；**任务和项目**看项目、任务及其时间线和关系。

#### 为什么

DSH 的会话是并行的，但默认一次只看一个。任务一多，很容易出现：

- 哪个会话还在跑？
- 哪个在等我审批/回答？
- 哪个跑完了但我还没看结果？

这个插件把这三件事压成一屏，并给会话加了“未读完成”状态。默认落在执行中心，手机上也是单列。

同时，会话并不等于任务。这个 bundle 还包含一个 Host 侧的 **Task Core** 数据层：它维护 Project、Task、Task ↔ Session 关联，并在首次启动时只用元数据把历史 Session 归入项目/任务；任务和项目就是它的项目/任务视图。

#### 特性

- **进行中**：`running` 的根会话，按最近活动排序；等待审批/回答的会话也保留在这里，并标为阻塞。
- **待处理**：`approval` / `question` 按等待时间排序；提问卡尽量显示 `ask_user_question` 的原文和选项，点 `Answer →` 跳到会话作答。
- **未读 / 全部**：后台跑完、你还没打开的会话进入“未读”；打开即已读。默认 6 张，滚动到底自动加载更多；切到“全部”看所有最近完成。
- **工作区名**：每张卡显示工作区名称和来源渠道，路径作为次要信息。
- **桌面布局**：待处理在左、进行中在右，两列始终等高；手机端待处理在上，进行中在下。
- **手机端**：单列布局，有待处理时排最前；右上角可直接新建会话。
- **默认页**：登录/刷新后自动落在执行中心，不再先看到 New Session。
- **停止**：进行中卡片可直接停止当前回合。

#### 任务和项目

- **四列**：`待开始 / 进行中 / 待验收 / 已完结`。待开始表示任务已创建但还没有主会话；进行中表示已有主会话在工作；待验收表示交付等待你确认；已完结表示已验收或已直接完成。
- **新建项目 / 新建任务**：在任务和项目顶栏创建；新任务可以保存为待开始，也可以直接创建并启动 Session。
- **项目编辑**：项目头部、项目详情和“全部项目”卡片都有编辑入口，可以修改项目名称、目标、背景、默认工作区、记忆策略和项目状态（进行中 / 已暂停 / 已完成 / 已归档）；保存后项目视图和任务卡立即更新，并刷新相关会话的 Task Core Brief。
- **项目归档**：项目头部和项目详情提供“归档项目 / 取消归档”。已归档项目默认从项目列表、“全部项目”概览和状态视图隐藏，其任务也不出现在默认任务视图中；工具栏“显示已归档”可以查看并恢复。
- **删除项目**：项目详情里可以删除项目。确认后任务和会话移到 Inbox，任务级记忆、事件、队列和 Brief 跟随任务迁移；项目级记忆、任务关系、工作区映射和项目设置会被删除，无法恢复。Inbox 不能删除或归档；DSH 定时任务本身不会被删除。
- **编辑任务**：任务卡上的 `编辑` 可以修改标题、目标、验收标准、截止日期和所属项目；移动项目后，任务关联的 Session 也归入新项目。
- **状态 / 项目视图**：顶栏可切换“状态”和“项目”。状态视图是原来的四列任务视图；项目视图左侧是项目列表，右侧是项目目标/背景、任务时间线、任务关系和自动化任务。
- **搜索**：工具栏搜索框同时筛选任务和项目，匹配任务标题、目标、验收标准、会话标题和项目名称/目标/背景；状态和项目视图都会生效，并显示匹配数量。
- **时间线**：项目视图按截止日期（没有则按创建/完成时间）排列任务，显示创建、截止、完成和主会话数量；任务卡上可以直接设置或清除截止日期。
- **详情与点击**：项目视图的时间线任务整行可点击并打开任务详情；项目头部有“项目详情”按钮，显示项目目标/背景、任务列表、任务关系和自动化。状态视图的任务卡标题、“详情”按钮以及任务卡上的项目标签都可点击；任务详情里的项目标签、会话、关系名称和自动化任务也可继续进入对应对象。任务详情还会按当前状态显示提交验收、完成、验收通过、退回或重新打开。
- **全部项目**：项目视图左侧有“全部项目”入口，展示每个项目的目标、背景、生命周期统计、记忆策略、自动化数量和任务预览，并可直接打开项目详情或编辑项目。进入全部项目概览时左侧项目列表仍然保留，顶部有“返回项目”按钮可以回到上一个项目，也可以直接点左侧项目切换。
- **任务关系**：同一项目内可以为任务添加 `依赖`（`depends_on`）、`包含`（`parent_of`）和 `相关`（`relates_to`）关系。依赖和包含会检查环路，任务最多一个上级；创建、移除关系会更新任务事件，并把关系写入任务 Brief。任务移到其他项目时，跨项目的关系会被清理。
- **子 Agent**：任务卡上的会话计数只统计主会话；任务会话弹窗把主会话和子 Agent 分开，子 Agent 折叠在“Subagents (N)”里。子 Agent 不单独占用任务卡，也不展开到项目时间线中。
- **自动化任务**：DSH 的定时任务（`schedule`）会自动映射到 Task Core：已有目标会话时复用其关联任务，否则为定时任务创建 `source = 'automation'` 的任务；定时任务产生的会话会关联到该任务和项目。项目视图的“自动化任务”区块显示规则、状态、下次/上次运行时间、关联任务和主会话数量，并可直接打开最近一次会话。当前示例：每周一 09:00 生成上海封路施工周报的定时任务已映射到 WRQ 项目下的“上海封路信息周报”任务。
- **会话管理**：任务卡显示主会话标题，会话行上的计数按钮打开“任务会话”弹窗。弹窗里可以关联已有会话、新建会话并关联、移除会话；一个任务可以有多个会话，一个会话只能属于一个主任务。移除任务最后一个会话时，进行中的任务会回到待开始。
- **会话归属**：新 Session 按 workspace 自动归入 Project，但默认不自动创建 Task。会话标题旁（空白会话则在新会话区域）有 `项目 · 任务` 标签，可一键创建任务或关联已有任务。
- **验收流转**：进行中任务可在任务卡或任务详情点 `提交验收` 进入待验收（Agent 用 `task_update` 的 `submit_review` 也一样）；待验收时 `验收通过` 进入已完结，`退回` 回到进行中。`完成` 表示跳过验收直接关闭；Agent 也可以直接完成，但保留 `unreviewed` 标记。验收和退回只能由用户在界面完成。在会话里也可以直接告诉 Agent“完成后请调用 task_update 的 submit_review 提交验收”，任务 Brief 本身也会提醒它这样做。
- **启动**：从任务卡点开始会创建并打开 Session；标签会显示所属项目与任务。
- **记忆**：顶栏 `记忆` 打开项目/任务记忆弹窗。项目头部和项目详情里也有 `记忆` 入口，会直接打开该项目对应的记忆弹窗。`待确认` 中的项目候选可以采纳或忽略，`已沉淀` 中的条目可以归档；选中某个项目后可以切换记忆策略（自动 / 混合 / 手动）。每轮会话结束后会抽取一次任务/项目记忆：任务记忆自动生效，项目记忆默认自动采纳，新项目也默认自动采纳。提炼时优先 decision / constraint，其次 convention / fact / failed_approach，最后 open_question / artifact / summary；任务 Brief 最多加载 10 条项目记忆和 6 条任务记忆，按置顶、重要性和更新时间排序。`扫描历史会话` 会把已关联会话排入后台队列，提炼历史决策和约束。记忆弹窗支持搜索、按类型和范围过滤、显示已归档、置顶、调整重要度（0-5）、编辑内容以及归档/恢复；还可以选择项目 Brief 或某个任务 Brief 进行预览，查看入选排名、限额和完整文本。
- **Brief 注入**：已有会话关联任务后，以及会话启动、任务字段或记忆更新时，会向根会话注入一份紧凑的 Task Core 快照（项目目标/背景、任务目标/验收、项目与任务记忆）。同一快照版本不会重复注入，子 Agent 不注入。记忆弹窗里的 Brief 预览显示项目/任务记忆的入选排名、限额、总数，以及每条记忆是否进入 Brief。
- **Agent 工具**：`task_update` 可以读取上下文、创建任务、关联/解除会话、修改任务、提交验收、完成、重开或取消；`task_memory` 可以列出、搜索或添加任务/项目记忆。用户专属的验收动作不在 Agent 工具里。
- **历史导入**：首次启动时扫描现有 Session，按根会话生成导入任务，并把子 Agent 会话挂到父任务；整个元数据导入不调用 LLM。
- **执行中心用词**：执行中心的 `+ New task` 已改为 `+ New session`；创建 Task 的入口在任务和项目。

当前是 Phase 3.5：在 Phase 3.4 的自动采纳和类别优先级之上，补充了记忆搜索/过滤、置顶与重要度调整、内容编辑、归档/恢复，以及项目和任务的 Brief 预览。记忆搜索仍是轻量文本匹配；任务关系目前是列表编辑，没有图形化关系图；不支持跨项目关系；合并/拆分重复记忆目前通过手动编辑和归档/恢复完成，没有自动合并；更细的项目 curator 和任务的已取消/已归档视图尚未实现。修改项目默认工作区只影响之后新建任务/会话的默认工作区，不会迁移已有任务和会话；归档不停止已有会话或定时任务；删除项目不可恢复。数据层和抽取规则见 [docs/TASK_CORE.md](docs/TASK_CORE.md)。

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
2. 侧栏出现 **执行中心**（英文界面为 Execution Center）；
3. 刷新后默认就落在这个页面。

#### 使用

- 顶部 `Unread` / `All` 切换完成列表；默认只看未读。
- `Unread N` / `All N` 是总数，列表默认 6 张，滚动到底加载下一批。
- `View output →` 打开会话并标记已读；`Open` / `Answer →` 同理。
- 侧栏直接点开某个会话也会清除它的未读。
- `+ New session` 打开当前/最近工作区的空白新会话。
- 侧栏图标的角标是“待处理”数量（审批 + 提问）。
- 任务和项目的 `+ New task` 才是创建 Task；`+ New project` 创建 Project。

#### 未读状态怎么保存

目前是**纯浏览器侧**：

```json
// localStorage["dsh-task-bench.unread.v1"]
{ "session-...": 1795939909363 }
```

- key 是会话 ID，value 是进入未读的时间戳；不在 map 里就是已读。
- 插件订阅 `ctx.uiSession.sessionStatus`，观察到 `running: true → false`，且你当时没在看该会话，就记为未读。
- 打开会话（执行中心或侧栏）会删除对应 key。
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
  TB[Execution Center panel] --> S[ctx.sessions / session.state]
  TB --> W[ctx.workspaces]
  TB --> U[ctx.uiSession.sessionStatus]
  TB --> L[localStorage unread map]
  TB --> R[ctx.remote.session.wait]
  TBO[Projects & tasks panel] --> API[/task-core authenticated API/]
  API --> CORE[Task Core Host]
  CORE --> DB[(SQLite $DSH_HOME/task-core)]
  CORE --> SC[ctx.sessionPersistence / sessionQuery / workspaceRegistry]
  CORE --> MEMS[MemoryService]
  MEMS --> JOBS[(memory_jobs queue)]
  MEMS --> LLM[ctx.llm / default model]
  MEMS --> SC
  MEMS --> AGENT[agent.inject brief]
  CORE --> AUT[AutomationService]
  AUT --> SCH[ctx.schedule optional]
  AUT --> CORE
  AG[Agent tools task_update / task_memory] --> CORE
```

- 无构建步骤：`client.js` 是一个浏览器端 Cordis 模块，`window.__ModuleLoader__.load` 注册 lazy factory。
- `index.js` 在 Host 侧启动 Task Core，注册 `/task-core` 和 `/app/task-core` 路由；`memory-service.js` 负责抽取队列和 Brief 注入，`automation-service.js` 读取可选的 DSH `schedule` 服务并把定时任务映射到任务和项目，`agent-tools.js` 注册 Agent 工具；数据存 SQLite，不复制完整会话日志。
- 执行中心面板注册在 `main` 的 `workbench` key 和 `sidebar.panellist`；默认选中用 `ctx.layout.selectPanel`。
- 任务和项目面板注册在 `main` 的 `task-board` key；Task Core 的 API 也提供项目/任务创建、Session 关联、任务关系和启动操作。面板在纯客户端维护搜索筛选、任务/项目详情弹窗和全部项目概览；这些操作读取同一份 `snapshot` 数据，不新增 Host API。
- 面板名称改成“执行中心 / 任务和项目”，但内部 key 仍是 `workbench` / `task-board`，包名仍是 `dsh-task-bench`，已有设置和 localStorage 继续生效。
- 会话结束后由 `session/event` 的 `turn/end` 触发记忆抽取；`memory_jobs` 保存持久化队列，`session_briefs` 防止同一版本重复注入。
- `task_relations` 保存同项目任务之间的逻辑关系；`automations` 保存 DSH 定时任务到 Task Core 任务的映射。`buildTaskBrief` 会把当前任务的关系写进注入内容。
- 会话标题旁和空白会话的新会话区域注册了 `项目 · 任务` 标签，用来创建或关联任务。
- 主题跟随 `--dsw-alias-*` token，明暗模式自动适配。

更多实现细节见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 和 [docs/TASK_CORE.md](docs/TASK_CORE.md)。

#### 兼容与边界

- 仅 Web profile；依赖 `session`、`workspaces`、`uiSession`、`uiWorkspace`、`layout` 客户端服务。
- 不在执行中心里直接批准/回答问题；点“处理/Answer”跳到会话，这是当前版本的刻意取舍。
- 子 Agent 不单独占任务卡：任务会话弹窗中它们折叠在父任务的主会话下。
- 未读状态不写入 Host，不适合多用户/多设备共享。
- Task Core 使用 `$DSH_HOME/task-core/task-core.sqlite`；Project、Task、Session 关联、记忆和注入记录都持久化。
- 一个 Session 最多一个主 Task；一个 Task 可以有多个 Session。
- 记忆抽取需要可用的模型；任务结束后会自动调用模型并产生 token 消耗。`扫描历史会话` 会产生更多模型调用。
- 记忆证据只保存 Session ID 和事件序号范围，不复制完整会话日志、工具输出或附件。
- 子 Agent 的会话不触发独立抽取，也不接收 Brief 注入；它们继承父会话的任务。
- 任务关系只支持同一项目内的依赖/包含/相关；没有图形化关系图，也不能跨项目建立关系。任务移动项目时，与旧项目任务的关系会被删除。
- 自动化任务映射依赖 DSH 的可选 `schedule` 服务；该服务不可用或读取失败时会跳过同步、保留已有映射，不会创建定时任务本身。只有定时任务从 catalog 中消失时，映射行才会被标记为 `missing`。DSH 仍是定时规则和投递历史的权威。
- 项目视图的时间线按 `dueAt ?? createdAt ?? completedAt` 排序；没有截止日期的任务会落在创建时间的位置。
- 项目默认工作区不能与其他项目重复；修改默认工作区只更新映射和之后新建任务/会话的默认值，不迁移已有任务和会话。Inbox 不能归档或删除；归档只影响项目列表/任务板展示，不会停止已有会话或 DSH 定时任务；删除项目不可恢复，任务和会话会移到 Inbox。
- 任务取消/归档视图尚未实现； cancelled 任务目前会从四列视图消失。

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
node --check memory-service.js
node --check agent-tools.js
node --check automation-service.js
node -e "JSON.parse(require('fs').readFileSync('package.json'))"
```

#### License

MIT

---

## English

### Execution Center and Projects & tasks

A task workspace for DeepSeek Harness (DSH): **Execution Center** handles running sessions, pending items, and unread completions; **Projects & tasks** handles projects, tasks, their timeline and relations, and automations.

#### Why

DSH sessions run in parallel, but the default UI shows one at a time. With several tasks in flight it is hard to tell:

- Which session is still running?
- Which one is waiting for my approval or answer?
- Which one finished while I was not looking?

This plugin puts those three questions on one screen and adds an unread state for completed sessions. It is the default landing page, and it collapses to a single column on phones.

A session is not a task, though. The bundle also ships a Host-side **Task Core** ledger: projects, tasks, and task ↔ session links. On first start it imports existing sessions using metadata only; Projects & tasks is the task-lifecycle view over that ledger.

#### Features

- **Running** — root sessions with `running === true`, newest activity first. Sessions waiting for an approval or answer stay here and are marked as blocked.
- **Pending** — `approval` / `question` sessions sorted by wait time. Question cards show the `ask_user_question` text and options when available; `Answer →` opens the session to answer.
- **Unread / All** — a session that finishes in the background while you are not viewing it becomes unread; opening it marks it read. Six cards by default, load more on scroll; switch to All to see every recent completion.
- **Workspace names** — every card shows the workspace name and source channel; the path is secondary.
- **Desktop layout** — Pending on the left and Running on the right, always equal height; on mobile Pending comes first.
- **Mobile** — one column, pending items first when present, and `+ New session` in the top-right corner.
- **Default page** — after login or refresh, Execution Center is selected instead of New Session.
- **Stop** — stop the current turn directly from a running card.

#### Projects & tasks

- **Four columns** — `Planned / In progress / In review / Done`. Planned means no primary session yet; In progress means a session is working on it; In review means the work is delivered and waiting for your confirmation; Done means accepted or closed directly.
- **Projects and tasks** — created from the Projects & tasks toolbar. A task can be saved as planned or created and started in one step.
- **Project editing** — the project header, Project details, and All projects cards have an edit action for name, objective, background, default workspace, memory policy, and status (`active` / `paused` / `completed` / `archived`). Saving refreshes the project view/task cards and related session briefs.
- **Project archive** — the project header and Project details provide Archive / Unarchive. Archived projects are hidden by default from the project list, All projects overview, and Status board, and their tasks are hidden from the default task views; a toolbar `Show archived` toggle reveals them for viewing or restoring.
- **Delete project** — Project details can delete a project. After confirmation, tasks and sessions move to Inbox, while task-level memory, events, jobs, and briefs move with their tasks; project-level memory, task relations, workspace mappings, and project settings are deleted and cannot be recovered. Inbox cannot be deleted or archived; DSH schedules themselves are not deleted.
- **Edit** — the `Edit` action on a task card changes its title, goal, acceptance, due date, and project. Moving a task moves its linked sessions to the new project too.
- **Status / Projects views** — the toolbar switches between the four-column Status board and the Projects view. Projects shows a project list on the left, then the project objective/background, task timeline, task relations, and automations on the right.
- **Search** — the toolbar search filters tasks and projects by task title, goal, acceptance, session title, and project name/objective/background. It applies in both views and shows the number of matches.
- **Timeline** — the project view orders tasks by due date (falling back to creation/completion time) and shows created, due, completed, and primary session counts. A task card can set or clear its due date.
- **Details and click-through** — a timeline row opens Task details; a `Project details` button in the project header shows the objective/background, task list, relations, and automations. Status task titles, the `Details` button, and the project chip on a task card are clickable too; from Task details the project chip, sessions, relation names, and automation task can be followed. Task details also expose Submit for review, Complete, Accept, Send back, or Reopen for the current lifecycle.
- **All projects** — the project list has an `All projects` entry that shows every project's objective, background, lifecycle counts, memory policy, automation count, and task preview, with shortcuts to Project details and Edit. The project list stays visible in the overview, and a `Back to project` button returns to the previous project; clicking a project in the list works as well.
- **Task relations** — within one project, tasks can have `depends_on`, `parent_of`, and `relates_to` links. Dependency and parent links reject cycles, and a task has at most one parent. Adding or removing a relation records a task event and appears in the task brief. Moving a task to another project drops relations to tasks outside the new project.
- **Subagents** — the task card session count counts only primary sessions; the Task sessions dialog separates primary sessions from a collapsed `Subagents (N)` section. Subagents do not take their own card or timeline row.
- **Automations** — DSH schedules map into Task Core automatically: an existing target session reuses its linked task, otherwise an `automation` task is created. Sessions produced by the schedule are linked to that task and project. The project view's Automations section shows the rule, status, next/last run, linked task, and primary session count, with a shortcut to the latest session. Example: the weekly Monday 09:00 Shanghai road-closure report schedule is mapped to the `上海封路信息周报` task under the WRQ project.
- **Sessions** — task cards show the primary session title, and the session count opens the Task sessions dialog. There you can link an existing session, create and link a new one, or unlink a session. A task can have multiple sessions; a session belongs to at most one primary task. Removing the last session from an in-progress task returns it to Planned.
- **Session links** — new sessions are assigned to the project inferred from their workspace, but do not create a task by default. The session header (or the new-session area for a blank session) shows a `Project · Task` chip with one-click create/link actions.
- **Review flow** — `Submit for review` moves an in-progress task to In review from the task card or Task details (the agent tool `task_update` action `submit_review` does the same); `Accept` closes it and `Send back` returns it to In progress. `Complete` closes directly without review; agents may complete directly too but keep `unreviewed`. Accept and Send back are user-only. You can also tell the agent in a session to call `task_update` `submit_review` when done; the task brief already reminds it.
- **Start** — starting a task creates and opens its session; the chip shows the linked project and task.
- **Memory** — the `Memory` toolbar button opens the project/task memory dialog. The project header and Project details also have a `Memory` entry that opens the Memory dialog for that project directly. Pending project candidates can be approved or dismissed, active items can be archived, and a selected project has a memory policy (auto / hybrid / manual). Each turn end triggers memory extraction: task memory becomes active immediately and project memory auto-adopts by default, and new projects default to auto. Extraction prioritizes decision/constraint, then convention/fact/failed_approach, and finally open_question/artifact/summary. A task brief loads at most 10 project items and 6 task items, ordered by pinned, importance, and update time. `Scan history` queues linked sessions to extract historical decisions and constraints. The dialog supports search, kind/scope filters, show archived, pin/unpin, importance adjustment (0-5), content editing, and archive/restore. It can preview the project Brief or any task Brief in the project, including selected ranks, limits, and the full text.
- **Brief injection** — linked root sessions receive a compact Task Core snapshot (project objective/background, task goal/acceptance, project and task memory) when they start and when task fields or memory change. The same revision is not injected twice, and subagents are skipped. The memory dialog's Brief preview shows project/task memory ranks, limits, totals, and whether each memory enters the Brief.
- **Agent tools** — `task_update` reads context, creates tasks, links/unlinks sessions, updates tasks, submits review, completes, reopens, or cancels. `task_memory` lists, searches, or adds task/project memory. User-only acceptance stays outside the tools.
- **History** — the first start imports existing sessions as tasks (one per root session), attaching subagent sessions to the parent task. The metadata import does not call an LLM.
- **Execution Center wording** — Execution Center's `+ New task` is now `+ New session`; Task creation lives in Projects & tasks.

Phase 3.5 builds on the Phase 3.4 auto-adopt and category priorities: the Memory dialog now supports search/filtering, pinning, importance adjustment, content editing, archive/restore, and project/task Brief preview. Memory search is still lightweight text matching; task relations are a list editor with no visual graph and cannot cross projects; merging/splitting duplicate memory is manual through editing and archive/restore, with no automatic merge; a richer project curator and task-level cancelled/archived views are not implemented. Changing a project's default workspace affects only new tasks/sessions and does not move existing ones; archiving does not stop existing sessions or schedules; deleting a project cannot be undone. See [docs/TASK_CORE.md](docs/TASK_CORE.md) for the data layer.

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
2. **Execution Center** appears in the sidebar (执行中心 in the Chinese UI);
3. The page opens on Execution Center by default.

#### Usage

- Use `Unread` / `All` to switch the completion list; Unread is the default.
- `Unread N` / `All N` are totals; the list shows six cards and loads the next batch at the bottom.
- `View output →` opens the session and marks it read; `Open` / `Answer →` do the same.
- Opening a session from the sidebar also clears its unread state.
- `+ New session` opens a blank session in the current or most recent workspace.
- The sidebar badge counts pending items (approvals + questions).
- Projects & tasks's `+ New task` creates a Task; `+ New project` creates a Project.

#### How unread state is stored

It is currently **browser-only**:

```json
// localStorage["dsh-task-bench.unread.v1"]
{ "session-...": 1795939909363 }
```

- The key is the session ID; the value is the time it became unread. Absence means read.
- The plugin subscribes to `ctx.uiSession.sessionStatus`; a `running: true → false` transition marks the session unread when you are not viewing it.
- Opening the session from Execution Center or the sidebar deletes the key.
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
  TB[Execution Center panel] --> S[ctx.sessions / session.state]
  TB --> W[ctx.workspaces]
  TB --> U[ctx.uiSession.sessionStatus]
  TB --> L[localStorage unread map]
  TB --> R[ctx.remote.session.wait]
  TBO[Projects & tasks panel] --> API[/task-core authenticated API/]
  API --> CORE[Task Core Host]
  CORE --> DB[(SQLite $DSH_HOME/task-core)]
  CORE --> SC[ctx.sessionPersistence / sessionQuery / workspaceRegistry]
  CORE --> MEMS[MemoryService]
  MEMS --> JOBS[(memory_jobs queue)]
  MEMS --> LLM[ctx.llm / default model]
  MEMS --> SC
  MEMS --> AGENT[agent.inject brief]
  CORE --> AUT[AutomationService]
  AUT --> SCH[ctx.schedule optional]
  AUT --> CORE
  AG[Agent tools task_update / task_memory] --> CORE
```

- No build step: `client.js` is a browser-side Cordis module registered through `window.__ModuleLoader__.load` as a lazy factory.
- `index.js` starts Task Core on the Host and registers the authenticated `/task-core` and `/app/task-core` routes. `memory-service.js` owns the extraction queue and brief injection, `automation-service.js` reads the optional DSH `schedule` service to map schedules onto tasks/projects, and `agent-tools.js` registers the agent tools; the SQLite store keeps metadata, not full transcripts.
- Execution Center occupies the `main` slot under `workbench` and the `sidebar.panellist` entry; the default selection uses `ctx.layout.selectPanel`.
- Projects & tasks occupies the `main` slot under `task-board`; Task Core's API also creates projects/tasks, links sessions, edits relations, and starts sessions. Search, Task/Project details, and the All projects overview are client-side over the same `snapshot`; they add no Host API.
- The panel names changed to Execution Center / Projects & tasks, but internal keys stay `workbench` / `task-board`, the package name stays `dsh-task-bench`, and existing settings/localStorage keep working.
- `session/event` (`turn/end`) triggers extraction; `memory_jobs` stores the durable queue and `session_briefs` prevents duplicate injections of one revision.
- `task_relations` stores logical links between tasks in one project; `automations` stores the schedule-to-task mapping. `buildTaskBrief` includes the task's current relations.
- The session header and blank-session hero register a `Project · Task` chip for creating or linking a task.
- The theme follows `--dsw-alias-*` tokens and adapts to light/dark mode.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/TASK_CORE.md](docs/TASK_CORE.md).

#### Compatibility and limits

- Web profile only; depends on the `session`, `workspaces`, `uiSession`, `uiWorkspace`, and `layout` Client services.
- Approvals and questions are answered in the session, not inside Execution Center; this is a deliberate tradeoff in the current version.
- Subagents do not get their own task card: they are grouped under the parent task's sessions in the Task sessions dialog.
- Unread state is not written to the Host and is not suitable for multi-user or multi-device sharing.
- Task Core stores data in `$DSH_HOME/task-core/task-core.sqlite`; projects, tasks, session links, memory, and injection records persist.
- A session has at most one primary task; a task can have many sessions.
- Memory extraction needs an available model and consumes tokens. `Scan history` can make many model calls.
- Task relations are limited to `depends_on`, `parent_of`, and `relates_to` within one project; there is no visual graph and no cross-project relation. Moving a task drops relations to tasks left behind.
- Automation mapping relies on the optional DSH `schedule` service. When it is unavailable or cannot be read, sync is skipped and existing rows are kept; the plugin never creates the schedule itself. A row is marked `missing` only when its schedule disappears from the catalog. DSH remains the authority for rules and delivery history.
- The project timeline sorts by `dueAt ?? createdAt ?? completedAt`; tasks without a due date appear at their creation time.
- A project's default workspace must not belong to another project; changing it updates the mapping and the default for new tasks/sessions without moving existing ones. Inbox cannot be archived or deleted; archiving only affects the project/task views and does not stop sessions or DSH schedules; deleting a project cannot be undone and moves its tasks/sessions to Inbox.
- Memory evidence stores only session IDs and event sequence ranges; full transcripts, tool output, and attachments are not copied.
- Subagent sessions do not trigger independent extraction and do not receive brief injection; they inherit their parent task.
- Cancelled/archived views are not implemented yet; a cancelled task currently disappears from the four-column board.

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
node --check memory-service.js
node --check agent-tools.js
node -e "JSON.parse(require('fs').readFileSync('package.json'))"
```

#### License

MIT
