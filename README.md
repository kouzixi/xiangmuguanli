# 项目管家 · ProjectKeeper

面向**工程咨询 / 规划设计行业**的项目管理桌面工具（对标 `F:\a\案序\projecthub.exe` 案序 2.3.1）。

不复刻它的界面，而是复用其最值得借鉴的架构思想：**统一数据模型 + 全局软删除 + SQLite 触发器自动登记同步出站队列**，
并在最小闭环（项目 / 阶段 / 画布 / 待办）之上，补齐**项目资料管理、全局搜索、版本组、随手记、浅色 / 深色外观、天地图项目地图、资料库、通讯录**。

---

## 一、快速开始

```bash
cd F:\a\案序\xiangmuguanli
npm install
npm run dev          # 开发模式：Vite dev server + Electron 桌面窗口
```

其他命令：

```bash
npm run build        # 类型检查 + 打包前端到 dist/
npm start            # 以生产构建方式启动 Electron（先 build）
npm run dev:web      # 纯浏览器预览（数据存 localStorage，无需 Electron）
```

> 原产品用 Tauri 2（Rust）。本机没有 Rust / MSVC 工具链，所以桌面壳改用 **Electron**（同为桌面应用、Node 生态、零编译依赖），
> 前端与数据层（React + Vite + SQLite）保持不变，后续若要换回 Tauri，业务代码几乎不用动。

本地数据位置（Windows）：

```
%APPDATA%\项目管家\data\projectkeeper.sqlite
```

首次启动自动建库、执行全部迁移（当前 schema v3）并写入一份**示例数据**（2 个示例项目、7 个画布主题、6 条待办、3 位人员、3 条资料库条目、2 个单位、3 位外部联系人、示例项目位置与几何），可直接使用。

---

## 二、功能清单

### M0 骨架
- Electron 桌面壳：单实例锁、系统文件对话框、原子写库、导出备份
- React 18 + TypeScript + Vite + Ant Design 5 界面
- SQLite（sql.js / WASM）运行在渲染进程，写入防抖 25ms 落盘 + 关闭 / 隐藏时强制刷盘
- **迁移机制**：`PRAGMA user_version` + `MIGRATIONS[]`（v1 建表 + 26 个触发器；v2 随手记表 + 2 个触发器；v3 项目位置 / 通讯录 / 资料库 + 10 个触发器，共 38 个）
- 全局**软删除**（`deleted_at`）
- **同步层**：`sync_outbox` + `sync_incoming` + `local_state`；「同步队列（预留）」页实时查看队列、按表统计、模拟上传清空、导出数据库备份

### M1 项目核心
- **工作台**：项目 / 洽谈中 / 已签约 / 未完成待办（含逾期）、阶段分布、置顶与最近项目、待办清单、快捷操作
- **项目**：卡片列表 + 搜索 + 阶段 / 状态筛选；新建 / 编辑；置顶；删除（软删除）
- **项目详情**：概览、画布、**资料**、待办、成员、子项目 6 个 Tab
- **子项目**：一层子项目，独立阶段 / 负责人 / 进度；主项目「共享」主题自动继承到子项目画布（只读）
- **待办**：项目待办 + 个人待办统一管理；筛选（全部 / 未完成 / 已完成 / 重要）、按项目 / 个人筛选、搜索、逾期标签、重要星标
- **人员**：本单位人员 CRUD

### M2 画布 2.0
- 思维导图式画布（@xyflow/react）：项目根节点、可嵌套的**主题节点**、**文件引用节点**（不移动 / 不复制文件，记录路径 + 身份指纹）、**收集箱**
- 系统文件对话框选择文件 / 文件夹（浏览器模式降级为手动填写路径），**同项目相同路径自动去重**
- 节点可拖拽并持久化位置；重置布局 / 适应视图 / 缩放 / MiniMap；节点颜色 / 备注 / 位置持久化
- **画布内搜索**：大纲顶部输入即筛选（主题名、文件名 / 路径、节点备注），匹配节点高亮、其余变淡，回车 / 点击定位
- **文件丢失找回**：检查 / 刷新文件信息（重新 stat，更新大小 / 修改时间 / 指纹）；文件被移动或改名后「重新关联文件位置」
- **共享资料继承**：主项目主题可标记「共享给子项目（公共资料）」，子项目画布虚线只读显示
- 从全局搜索 / 资料列表跳转时，`?tab=canvas&node=<node_key>` 自动选中并居中指定节点

### M2+ 资料管理与搜索（核心）
- **项目「资料」Tab**：
  - 汇总本项目全部文件引用 + 继承的公共资料；表格列：名称 / 所属主题 / 本机路径 / 大小 / 修改时间 / 状态（存在 / 已丢失 / 未检查）/ 操作
  - 工具栏：**搜索资料名称 / 路径 / 主题 / 备注**、按主题筛选（全部 / 收集箱 / 各主题 / 公共资料）、添加文件 / 添加文件夹、检查文件状态
  - 操作：打开文件、在画布中定位、**重新关联位置**、移除引用
  - 打开时段自动 stat 全部文件，丢失标红
- **版本组**（资料 Tab 下方）：同一文档多版本归组；新建 / 重命名 / 删除；从文件引用加入；状态（草稿 / 定稿 / 归档），**每组最多一个定稿**；成员可打开 / 移除
- **全局搜索 / 命令面板（Ctrl+K）**：跨 项目、画布主题、文件资料（名称 + 路径）、待办、人员、随手记、画布备注、版本组；关键词高亮；↑↓ / Enter / Esc 键盘操作；点击即跳转（项目详情 / 画布定位到节点 / 待办编辑框 / 随手记） 
- 侧边栏搜索入口（Ctrl+K）+ 顶部搜索触发按钮

### 地图（天地图 + GeoJSON）
- 新菜单 **地图**：左侧项目列表（搜索 / 已定位 / 未定位），右侧 Leaflet 地图（天地图矢量 / 天地图影像 / OpenStreetMap 三种底图）
- 项目标记（颜色跟随项目 / 阶段色）、点击标记在右下角显示项目卡片（打开项目 / 修改位置 / 定位）
- **位置选择器**（项目概览 / 地图 / 设置位置共用）：
  - 「选点」在地图上单击设置代表点（lng / lat）
  - 「画线」逐点画线（道路 / 管线等，存 GeoJSON LineString）、「画面」逐点画面（规划范围 / 地块等，存 GeoJSON Polygon）；至少 2 / 3 个点后点「完成绘制」，自动计算代表点（线全长中点 / 面顶点中心）
  - 支持撤销上一点、清除几何、清除位置点、手动输入经度 / 纬度、定位到坐标、切换底图
- 项目概览页显示**位置预览小地图**（自动适应几何范围）与「查看 / 修改位置」「地图中查看」按钮
- 天地图 Key 存在 `app_settings.tiandituKey`（默认已写入你提供的浏览器端 Key），可在「地图 › 地图设置」修改
- 实现细节：`MapCanvas` 组件用原生 Leaflet（不依赖其他地图库），`preferCanvas` 渲染矢量

### 资料库（资料库 + 项目依据）
- 新菜单 **资料库**：规范、标准、数据文档的统一库
  - 字段：编号（如 GB 50137-2011）、名称、类别（国家标准 / 行业标准 / 地方标准 / …可自定义）、状态（现行有效 / 已废止 / 被替代）、被哪一版替代、发布单位、实施日期、适用地区、标签（多个）、备注
  - 支持关联文件：选择文件后**复制到应用数据目录 `library/` 文件夹**，记录相对路径 / 文件名 / 大小 / 指纹；可在资料库页打开或移除文件
  - 搜索（编号 / 名称 / 发布单位 / 地区 / 标签 / 备注）+ 按类别 / 状态筛选；表格显示被引用项目数
- 项目详情的 **依据** Tab：
  - 从资料库选择条目加入项目依据（可写引用说明，失焦保存）
  - 打开资料库文件、移除依据；同一资料库条目可被多个项目引用
- 全局搜索（Ctrl+K）新增「资料库」分组；命中后跳转资料库并自动打开该条目编辑框

### 通讯录（单位 / 联系人 / 项目联系人）
- 新菜单 **通讯录**：左侧单位面板（全部联系人 / 未归单位 / 各单位 + 联系人数，支持新建 / 编辑 / 删除单位），右侧联系人表
  - 联系人与单位字段：姓名、单位、职务 / 部门、手机、座机、邮箱、微信、备注
  - 删除单位后其联系人变为「未归单位」（不删除联系人）；支持关键词搜索与按单位筛选
- 项目详情的 **联系人** Tab：
  - 从通讯录选择联系人加入项目，可填多个角色（业主经办人 / 评审专家 / 合作单位…，回车添加）与备注
  - 行内显示角色标签，可编辑角色 / 备注、移除关联
- 全局搜索（Ctrl+K）新增「通讯录」分组

### 外观与随手记
- **浅色 / 深色 / 跟随系统**三档切换（侧边栏底部），持久化在 `local_state.ui_theme`（只属于本机、不参与同步）；深色下 Ant Design 组件、React Flow 画布、自定义面板 / 卡片全部适配 CSS 变量
- **随手记**：便签卡片、置顶、着色、搜索、新建 / 编辑（失焦保存）/ 删除；内容进入全局搜索
- 项目卡片、工作台、表单等界面细节统一使用主题变量

---

## 三、架构：数据模型 + 软删除 + 触发器同步

### 1. 统一表纪律

所有业务表都带：

```sql
id          TEXT PRIMARY KEY   -- UUID（app_settings 用 key 作主键）
created_at  TEXT NOT NULL
updated_at  TEXT NOT NULL
deleted_at  TEXT               -- NULL = 有效；有值 = 已软删除
```

删除一律是 `UPDATE ... SET deleted_at = now, updated_at = now`，不物理删数据。

### 2. 表清单（schema v3）

| 域 | 表 |
|---|---|
| 项目 | `stages`、`people`、`projects`（含 `parent_id`、`pinned_at`、`color`）、`project_members`、`todos` |
| 画布 | `topics`、`file_refs`、`version_groups`、`version_members`、`canvas_colors`、`canvas_notes`、`canvas_positions` |
| 随手记 | `quick_notes`（v2） |
| 通讯录（v3） | `organizations`、`contacts`、`project_contacts` |
| 资料库（v3） | `library_items`、`project_library` |
| 设置 | `app_settings`（含 `tiandituKey`） |
| 同步 | `local_state`、`sync_outbox`、`sync_incoming` |

### 3. 触发器自动登记 outbox

每张可同步表（19 张，共 38 个触发器）都有 `sync_<表>_ai`（AFTER INSERT）与 `sync_<表>_au`（AFTER UPDATE）：

```sql
CREATE TRIGGER sync_todos_ai AFTER INSERT ON todos
WHEN NOT EXISTS (
  SELECT 1 FROM sync_incoming WHERE tbl = 'todos' AND row_id = NEW.id AND updated_at = NEW.updated_at
)
BEGIN
  INSERT OR REPLACE INTO sync_outbox (tbl, row_id, changed_at)
  VALUES ('todos', NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
```

业务代码完全不用关心「待上传」；`sync_incoming` 用于云端回写时防回环；`local_state` 只放本机状态（`ui_theme`、未来的设备号 / 游标 / 密钥等）。

### 4. 文件「身份指纹」

`file_refs.fingerprint = hash(name + size + modified)`；文件被移动 / 改名后可「重新关联文件位置」，
`applyRelink` 会更新路径 / 大小 / 修改时间 / 指纹（自定义显示名保留，默认显示名跟随新文件名）。

---

## 四、对案序 2.3.1 的观察（含收费 / 试用模式）与模仿范围

对 `projecthub.exe` 与它在本机产生的 `projecthub.db` 做了只读分析（未修改原软件数据）：

- **授权 / 收费模式**：登录后 `local_state.license` 是一个 JWT，载荷含 `pro`、`sync`、`trial`、`iat`、`exp`；
  `local_state.accountInfo` 含 `proUntil`、`syncUntil`、`trialUntil`、`quotaBytes`（100 MB 云同步配额）、`maxDevices`（3 台）、`syncBytes`。
  即：**Pro 功能 + 云同步**属于付费 / 订阅项，新注册账号送 30 天试用（本机试用期到 2027-01-16）。
  云同步服务端为 `https://api.anxuapp.com`（本原型不接它，只保留本机 outbox 架构）。
- **原软件功能面**（来自其迁移脚本注释与表结构）：项目管理 / 阶段 / 子项目 / 画布 2.0（主题、文件引用、共享）/
  版本组 / 待办升级为任务（进度、开始日期、优先级、提醒、多人负责人）/ 知识库（嵌套文档、正文 JSON、纯文本搜索、版本历史、封面）/
  随手记 / 联系人（单位、角色）/ 审查（局审、部审、专家评审会…）/ 资料库（规范标准、自定义类型与字段、地理范围）/
  交付记录（打包交付、版本快照）/ 项目自定义字段 / 画布卡片与联系线 / 网址引用 / 时间轴依赖 / 智能体（MCP，127.0.0.1:8787）/ 账号与云同步。
- **已模仿落地**：随手记、版本组、资料检索与全局搜索、文件丢失找回 / 重新关联、画布内搜索与节点定位、
  共享资料继承、主题外观（浅 / 深 / 跟随系统）、**天地图项目地图（选点 / 画线 / 画面 + 天地图 Key 设置）**、
  **资料库（含复制文件到 library/ 文件夹 + 项目依据）**、**通讯录（单位 / 外部联系人 / 项目联系人）**、
  画布 / 表格 / 属性面板的完整交互闭环。
- **尚未落地（后续）**：知识库富文本与版本历史、项目审查（局审 / 部审 / 专家评审会）、交付记录、项目自定义字段、
  任务升级（进度 / 优先级 / 提醒 / 多人负责）、画布卡片 / 联系线 / 网址引用、时间轴依赖、资料库自定义类型 / 地理范围 / 封面、
  **智能体（MCP，本次未做）**、云端账号同步（需要服务端 `https://api.anxuapp.com` 对应接口）。

---

## 五、目录结构

```
xiangmuguanli/
├── package.json / tsconfig.json / vite.config.ts / index.html
├── electron/
│   ├── main.cjs          # 主进程：窗口、IPC（db 读写、选文件、stat、打开文件、导出备份、冒烟测试钩子）
│   └── preload.cjs       # contextBridge 暴露 window.desktop
├── scripts/
│   ├── dev.mjs           # 开发启动：Vite dev server + Electron
│   └── smoke-steps*.cjs  # 自动化冒烟测试步骤
├── src/
│   ├── main.tsx / App.tsx / app-context.ts / desktop.ts / types.ts / utils.ts / styles.css
│   ├── db/
│   │   ├── schema.ts     # 迁移 SQL（v1 建表 + 触发器 + 种子；v2 随手记）
│   │   ├── database.ts   # sql.js 初始化、迁移、防抖持久化、导出备份
│   │   ├── query.ts      # all / get / run 封装
│   │   ├── repo.ts       # 业务 SQL（项目、待办、画布、版本组、随手记、搜索、outbox…）
│   │   ├── fileOps.ts    # 文件引用公共操作（去重添加、重新关联）
│   │   └── seed.ts       # 首次启动示例数据
│   ├── components/
│   │   ├── CanvasView.tsx        # 画布 2.0（树形布局 + React Flow + 大纲筛选 + 属性面板）
│   │   ├── CommandPalette.tsx    # 全局搜索（Ctrl+K）
│   │   ├── MapCanvas.tsx         # Leaflet 地图容器（天地图矢量 / 影像 + OSM，标记 / 几何 / 草稿）
│   │   ├── LocationPickerModal.tsx # 项目位置选择器（选点 / 画线 / 画面）
│   │   ├── ProjectFormModal.tsx / TodoFormModal.tsx / PromptDialog.tsx / ColorSwatches.tsx / DueTag.tsx
│   └── pages/
│       ├── DashboardPage.tsx / ProjectsPage.tsx / ProjectDetailPage.tsx
│       ├── TodosPage.tsx / PeoplePage.tsx / SyncPage.tsx / NotesPage.tsx
│       ├── MapPage.tsx / LibraryPage.tsx / ContactsPage.tsx
│       └── project/ OverviewTab / MaterialsTab / LibraryRefsTab / TodosTab / MembersTab / ContactsTab / SubprojectsTab
│   └── utils/ (map.ts 等)
└── dist/                 # 前端构建产物（npm run build 生成）
```

---

## 六、自动化冒烟测试

Electron 主进程内置冒烟钩子（`SMOKE_TEST=1`）：加载完成后在渲染进程执行脚本并打印结果，自动退出。
`window.__pk.repo` 暴露数据仓库（仅原型调试用）；`window.__errors` 收集渲染期未捕获错误。

```bash
# 1) 基础：页面 + 画布 + 数据仓库写入 + 触发器 + 共享/颜色/备注/位置
SMOKE_TEST=1 SMOKE_STEPS=scripts/smoke-steps.cjs npx electron .

# 2) 子项目继承主项目共享主题
SMOKE_TEST=1 SMOKE_STEPS=scripts/smoke-steps-inherit.cjs npx electron .

# 3) UI 交互：项目弹窗、画布中通过弹窗新建主题
SMOKE_TEST=1 SMOKE_STEPS=scripts/smoke-steps-ui.cjs npx electron .

# 4) v2：资料检索 + 全局搜索 + 版本组 + 随手记 + 深色模式 + 画布节点定位
SMOKE_TEST=1 SMOKE_STEPS=scripts/smoke-steps-v2.cjs npx electron .

# 5) 全局搜索 → 待办编辑框 / 随手记 跳转
SMOKE_TEST=1 SMOKE_STEPS=scripts/smoke-steps-v2-nav.cjs npx electron .

# 6) 深色模式跨启动持久化（先 dark 再 verify，verify 会切回浅色）
SMOKE_TEST=1 SMOKE_STEPS=scripts/smoke-steps-theme-dark.cjs npx electron .
SMOKE_TEST=1 SMOKE_STEPS=scripts/smoke-steps-theme-verify.cjs npx electron .

# 7) v3：地图（天地图瓦片加载 / 选点 / 保存）+ 资料库 + 通讯录 + 项目依据 / 项目联系人
SMOKE_TEST=1 SMOKE_STEPS=scripts/smoke-steps-v3.cjs npx electron .
```

> 冒烟脚本会往数据库里写测试数据；跑完后删掉 `%APPDATA%\项目管家\data\projectkeeper.sqlite` 即可回到全新示例数据。
> （Git Bash 语法；PowerShell 用 `$env:SMOKE_TEST=1; ...`）

已验证通过的项：
- v1 → v2 迁移升级（26 + 2 个触发器）、首次启动种子写入并落盘
- 全部 8 个页面渲染无报错；画布节点布局 / 共享继承 / 颜色 / 备注 / 位置
- 全局搜索（Ctrl+K）：项目 / 主题 / 文件 / 待办 / 人员 / 随手记 / 画布备注 / 版本组命中与高亮，Enter 跳转画布并定位节点、跳转待办自动打开编辑框、跳转随手记
- 项目「资料」Tab：行列展示、自动文件状态检查、资料搜索（1 条命中）、版本组（成员 / 定稿唯一性）
- 随手记：新建、UI 输入失焦保存入库、搜索
- 深色模式：切换即时生效、`local_state.ui_theme` 持久化、重启后保持、切回浅色
- v3：schema v2→v3 升级、38 个触发器、示例资料库 3 条 / 单位 2 个 / 联系人 3 位 / 项目依据 2 条 / 项目联系人 3 个 / 示例项目位置（Polygon）
- 地图页：Leaflet 加载、天地图瓦片实际加载 32 张（Key 可用）、项目列表 / 标记 / 项目卡片、位置选择器选点保存入库、项目概览位置预览小地图
- 资料库：搜索过滤（1 条命中）、添加资料弹窗、条目 CRUD + 被替代关系 + 项目引用计数
- 通讯录：单位面板 / 联系人表 / 按单位筛选；项目联系人 Tab 显示角色；项目依据 Tab 显示条目与引用说明
- 全局搜索：资料库条目命中 → 跳转资料库并自动打开编辑框；通讯录联系人命中
- 开发模式（`npm run dev`）与生产模式（`npm start`）均可启动

---

## 七、已知限制 & 下一步路线

**已知限制**
- 原生打包（electron-builder 生成安装包）尚未配置；当前用 `npm start` / `npm run dev` 运行
- Electron 二进制在 npm 11 下可能被 `allowScripts` 拦截；换机 `npm install` 后如遇 `Electron failed to install correctly`，
  执行 `node node_modules/electron/install.js` 或允许 electron 安装脚本
- 浏览器预览模式（`dev:web`）没有系统文件对话框，只能手动填写文件引用路径；不检查文件存在
- 文件丢失后是手动「重新关联位置」，尚未做按指纹自动扫描找回
- 地图瓦片需要联网（天地图 Key 为浏览器端类型，在桌面 Chromium 内核中可直接加载）；当前环境 OSM 可能较慢，可切换回天地图底图
- 资料库文件导入（复制到 `library/` 文件夹）仅在桌面版可用；浏览器预览模式不支持
- 云同步、知识库、项目审查、交付记录等尚未做；**智能体（MCP）本次未实现**
- 画布节点位置用绝对坐标保存，窗口缩放后不会自动重排（可通过「重置布局」恢复）

**后续路线（按价值排序）**
1. **资料增强**：按指纹自动找回移动后的文件；版本组在画布上的节点展示；资料导出清单
2. **知识库**：富文本（JSON 正文 + 纯文本全文搜索）、附件、版本历史
3. **项目审查**：局审 / 部审 / 发改委审查 / 专家评审会，参会人员（可复用通讯录联系人）
4. **智能体（MCP）**：本机 HTTP JSON-RPC + token 鉴权，工具覆盖搜索 / 项目 / 待办 / 随手记等
5. **交付记录 / 自定义字段 / 任务升级 / 画布卡片与联系线 / 时间轴依赖**
6. **云同步**：账号体系、`sync_outbox` 上传 / `sync_incoming` 回写、数据密钥加密、冲突合并（按 `updated_at` + 软删除）
7. **打包发布**：electron-builder（NSIS 安装包 / 自动更新）
