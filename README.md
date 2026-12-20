# 厦金大桥测控中心项目管理

专为**厦金大桥测控中心**项目资料管理服务的桌面工具（对标 `F:\a\案序\projecthub.exe` 案序 2.3.1）。

不复刻它的界面，而是复用其最值得借鉴的架构思想：**统一数据模型 + 全局软删除 + SQLite 触发器自动登记同步出站队列**，
并在最小闭环（项目 / 阶段 / 画布 / 待办）之上，补齐**项目资料管理（含图片 / PDF / DXF CAD 图纸 / 文本在线预览）、全局搜索、版本组、随手记、浅色 / 深色外观、天地图项目地图、资料库、通讯录、知识库、项目审查、交付记录、任务升级、自定义字段、画布网址引用**，并支持打包为 Windows 安装包。

---

## ★ v2.2.0 更新（测控中心专用 + 资料库对标案序 + 大图纸预览优化）

1. **软件更名：厦金大桥测控中心项目管理**
   - 应用标题、侧边栏品牌、窗口标题、安装包 / 快捷方式 / 卸载项名称、备份默认目录全部改为「厦金大桥测控中心项目管理」；侧边栏品牌名过长时自动换行排版。
   - 旧数据目录自动迁移：首次启动会把 `%APPDATA%\厦金大桥项目管理\`（或更早的「项目管家」目录）完整复制到新品牌目录，不丢数据。
   - 全新安装只初始化一个「厦金大桥测控中心」项目骨架（控制网与基准 / 施工测量与放样 / 沉降与位移监测 / 成果报告与验收 / 规范与依据），不再写入示例项目、示例资料库、示例通讯录等演示数据。
2. **资料库类型体系对标案序**（schema v6，新增 `library_items.sub_category` 二级类型）
   - 类别：**规范标准** / **报告模板**（文本模板、图纸模板、表格模板）/ **收集的数据**（统计数据、测绘数据、规划数据、调研数据）/ **影像资料**（航拍影像、卫星影像、现场照片）/ **地点与案例**（现场考察点、对标案例、历史遗存、调研点）/ **其他资料**。
   - 资料库页：类别 + 二级类型筛选、表格同时显示类别与二级类型；添加/编辑弹窗按类别联动二级类型下拉（也支持自定义输入）；全局搜索（Ctrl+K）与项目依据 Tab 同步支持二级类型。
   - 旧数据自动迁移：原「国家标准 / 行业标准 / 地方标准…」归入「规范标准」，「其他」归入「其他资料」。
3. **大 CAD / DXF 图纸预览优化**
   - DXF 查看器从 SVG 改为 **Canvas 2D 渲染**：几千 / 几万个点不再生成巨型 DOM path，缩放、平移流畅；文字按视口裁剪、过小字号自动跳过。
   - 解析改为 **分片异步（parseDxfAsync）**：解析时显示进度条，不阻塞界面；带点数 / 文字 / 实体安全上限，异常大图纸会提示「已精简显示」而不是卡死。
   - **测绘点（POINT 实体）单独识别并用亮点绘制**（之前会退化成零长度线段，看起来像黑屏）；工具栏显示「点 N」。
   - 主进程 DXF 全文提取遇到超长内容提前截断，导入大批量 CAD 时不再占用大量内存。

---

## 〇、v2.1.0 更新（本轮迭代：围绕「快速找到 PDF / 数据资料」）

1. **文件内容全文检索**
   - 新增 `file_texts` 表（schema v5，本机派生缓存，不参与云同步）；进入项目「资料」或启动后后台自动建立 / 更新索引，也可点「全文索引 x/y」手动刷新。
   - 提取正文：文本 / Markdown / CSV / JSON / XML / 代码（自动识别 UTF-8 / GB18030）、**DXF 图纸文字**、**PDF**（支持 FlateDecode 压缩流与 ToUnicode CMap）、**DOCX / XLSX / PPTX**（内置 ZIP 解析，无额外依赖）。
   - 全局搜索（Ctrl+K）新增「**文件内容**」分组，带命中摘要；项目「资料」页搜索框同时搜文件名 / 路径 / 主题 / 备注 / **正文**，并显示「内容命中：…」。
   - 旧版 `.doc/.xls/.ppt`、扫描件 / 图片型 PDF 会提示无法提取文字（不做 OCR）。
2. **画布文件管理增强**
   - 主题下文件较多（≥ 6 个）时按类型收成**列表节点**（PDF / CAD 图纸 / Word / 表格 / PPT / 图片 / 文本 / 音视频 / 压缩包 / 其他），可展开 / 收起，画布不再被拉得很长；双击分组节点或属性面板按钮展开。
   - 工具栏三段切换：**收成列表 / 展开全部文件 / 平铺**（偏好保存在本机 `local_state.canvas_group_mode`，默认收成列表）；折叠状态存 `canvas_collapsed` 表并参与同步。
   - **文件与文件夹排序**：画布属性面板与资料表都支持上移 / 下移重排；主题属性面板新增**一键编号**（按当前顺序写入 `sort_order` 并显示 `#1 #2 …` 序号，可取消）。
3. **文件待办**
   - 待办可挂在文件引用上（`todos.file_ref_id`）：画布选中文件按 **T** 直接记待办；**Shift+T** 只看有未完成待办的文件；文件节点角标显示「待办 N」。
   - 项目「资料」页显示待办角标、支持「只看要做的」筛选和 **清单表**（批量给多个文件各记一条待办、直接勾选完成）。
   - 待办页显示所属文件标签，点击跳回画布对应文件节点。
4. **设置页：数据与备份**
   - 新菜单「设置」：立即备份到指定**备份文件夹**（可放别的硬盘）、列出历史备份并可一键恢复；可另存 / 从文件恢复；**自动备份**开关（默认关闭，开启后每天首次启动自动备份一份）。
   - 附件（资料库文件）存放目录可更换到别的硬盘，已有文件自动复制过去（原文件保留）。
5. **稳定性与性能排查修复**
   - 资料页不再把所有文件正文加载进内存：全文搜索改走数据库 LIKE 并只取命中摘要（打字搜索不卡）；文件存在检查只在文件列表变化时触发，不再每次刷新都扫盘。
   - 全文索引批量写入统一落盘、每 10 个文件让出主线程；文件被修改后能自动识别并更新正文索引与文件信息；并发初始化索引不再重复跑。
   - 全局搜索 / 资料搜索用延迟值（useDeferredValue），输入框保持跟手；持久化防抖从 25ms 提到 120ms 并减少整库写入频率。
   - 画布「收成列表 / 展开全部文件 / 平铺」改为普通按钮：就算当前已经是“收成列表”，再点一次也会收起所有已展开的分组；画布节点开启 onlyRenderVisibleElements（节点多时更流畅）；重排文件后自动清掉旧拖拽位置，顺序立即生效。
   - 从全局搜索 / 资料页定位到收起的列表里的文件时，自动展开所在分组并选中。
   - 自动备份改为应用启动时统一检查（不再依赖是否打开过设置页），并用本地日期记录避免跨天重复；连续备份不会覆盖同秒文件。
   - 修复：待办换项目时自动解除旧项目的文件关联；弹窗打开时画布快捷键 T / Shift+T 不再误触发；Electron 不支持 window.prompt 时的第三方库异常已做兜底。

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
npm run dist         # 打包 Windows 安装包（electron-builder NSIS，输出到 ../anzhuangwenj）
```

安装包：`F:\a\案序\2.2\XJJT-Setup-2.2.0.exe`（双击安装，可选择安装目录、创建桌面与开始菜单快捷方式；同目录 `win-unpacked/` 为免安装版；`latest.yml` / `.blockmap` 供自动更新使用）。

> 原产品用 Tauri 2（Rust）。本机没有 Rust / MSVC 工具链，所以桌面壳改用 **Electron**（同为桌面应用、Node 生态、零编译依赖），
> 前端与数据层（React + Vite + SQLite）保持不变，后续若要换回 Tauri，业务代码几乎不用动。

本地数据位置（Windows）：

```
%APPDATA%\厦金大桥测控中心项目管理\data\projectkeeper.sqlite
```

（首次启动会自动从旧版 `%APPDATA%\项目管家\` 迁移已有数据。升级到 2.0 后首次启动会自动补一个「厦金大桥（厦门段）」示例项目。）

首次启动自动建库、执行全部迁移（当前 schema v4）并写入一份**示例数据**（2 个示例项目、7 个画布主题、6 条待办（含 1 条带进度的任务）、3 位人员、3 条资料库条目、2 个单位、3 位外部联系人、示例项目位置与几何、2 篇知识库文档、1 条专家评审会、2 个自定义字段、1 条画布网址），可直接使用。

---

## 二、功能清单

### M0 骨架
- Electron 桌面壳：单实例锁、系统文件对话框、原子写库、导入 / 导出备份、**基于 electron-updater + GitHub Releases 的自动更新**
- React 18 + TypeScript + Vite + Ant Design 5 界面
- SQLite（sql.js / WASM）运行在渲染进程，写入防抖 25ms 落盘 + 关闭 / 隐藏时强制刷盘
- **迁移机制**：`PRAGMA user_version` + `MIGRATIONS[]`（v1 建表 + 26 个触发器；v2 随手记 + 2；v3 项目位置 / 通讯录 / 资料库 + 10；v4 任务 / 自定义字段 / 知识库 / 审查 / 交付 / 网址 + 12，共 50 个）
- 全局**软删除**（`deleted_at`）
- **同步层**：`sync_outbox` + `sync_incoming` + `local_state`；「同步队列（预留）」页实时查看队列、按表统计、模拟上传清空、导入 / 导出数据库备份

### M1 项目核心
- **工作台**：项目 / 洽谈中 / 已签约 / 未完成待办（含逾期）、阶段分布、置顶与最近项目、待办清单、快捷操作
- **项目**：卡片列表 + 搜索 + 阶段 / 状态筛选；新建 / 编辑；置顶；删除（软删除）
- **项目详情**：概览、画布、**资料**、待办、成员、子项目 6 个 Tab
- **子项目**：一层子项目，独立阶段 / 负责人 / 进度；主项目「共享」主题自动继承到子项目画布（只读）
- **待办**：项目待办 + 个人待办统一管理；筛选（全部 / 未完成 / 已完成 / 重要）、按项目 / 个人筛选、搜索、逾期标签、重要星标
- **人员**：本单位人员 CRUD

### 文件预览（v2.0.1）
- 项目「资料」Tab 与版本组成员新增「预览」按钮（眼睛图标）：
  - **DXF CAD 图纸**：内置轻量 DXF 解析 + SVG 渲染（支持直线 / 多段线 / 圆 / 圆弧 / 椭圆 / 样条 / 文字 / 块引用），可滚轮缩放、拖动平移、适应窗口
  - **图片**：png / jpg / jpeg / gif / webp / bmp / svg / ico / avif
  - **PDF**：内嵌浏览器 PDF 阅读器直接预览
  - **文本 / 代码 / 表格**：txt / md / csv / json / xml / yaml / log / 常见源代码，自动识别 UTF-8 / GBK 编码
  - 其他格式（DWG、Office 等）：提示暂不支持并一键用系统程序打开 / 在文件夹中显示
- 图标使用项目提供的厦金大桥效果图（`src/assets/bridge-photo.jpg`，自动裁掉水印并圆角处理），`npm run make-icon` 可重新生成多尺寸 ICO

### M2 画布 2.0
- 思维导图式画布（@xyflow/react）：项目根节点、可嵌套的**主题节点**、**文件引用节点**（不移动 / 不复制文件，记录路径 + 身份指纹）、**收集箱**
- **按类型收成列表**（v2.1）：文件多的主题按类型收成列表节点，可展开 / 收起；工具栏支持「收成列表 / 展开全部文件 / 平铺」；文件 / 文件夹可上移下移排序、一键编号
- **文件待办**（v2.1）：选中文件按 T 记待办，Shift+T 只看要做的，节点角标显示剩余件数
- 系统文件对话框选择文件 / 文件夹（浏览器模式降级为手动填写路径），**同项目相同路径自动去重**
- 节点可拖拽并持久化位置；重置布局 / 适应视图 / 缩放 / MiniMap；节点颜色 / 备注 / 位置持久化
- **画布内搜索**：大纲顶部输入即筛选（主题名、文件名 / 路径、节点备注），匹配节点高亮、其余变淡，回车 / 点击定位
- **文件丢失找回**：检查 / 刷新文件信息（重新 stat，更新大小 / 修改时间 / 指纹）；文件被移动或改名后「重新关联文件位置」
- **共享资料继承**：主项目主题可标记「共享给子项目（公共资料）」，子项目画布虚线只读显示
- 从全局搜索 / 资料列表跳转时，`?tab=canvas&node=<node_key>` 自动选中并居中指定节点

### M2+ 资料管理与搜索（核心）
- **文件全文检索**（v2.1）：后台自动提取 PDF / DOCX / XLSX / PPTX / DXF / 文本正文存入 `file_texts`；全局搜索新增「文件内容」分组，资料页搜索框同时搜正文并显示命中摘要
- **文件待办**（v2.1）：资料页显示待办角标、只看要做的筛选、清单表批量记待办 / 勾选完成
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

### 知识库（v4）
- 新菜单 **知识库**：可嵌套文档（左侧文档树 + 搜索标题 / 正文），右上角新建顶层文档、文档行悬停 `+` 新建子文档
- 右侧 Markdown 编辑器：标题、粗体、斜体、列表、引用、行内代码、代码块、链接工具栏；支持「编辑 / 分栏 / 预览」三种视图；`Ctrl+S` 保存；失焦/保存后缓存纯文本用于搜索
- 链接在预览中点击会用系统浏览器打开（只允许 http/https）；删除文档会一并软删除子文档
- 全文进入全局搜索（Ctrl+K 命中后跳到 `/knowledge?doc=<id>` 自动打开）

### 项目审查（v4）
- 项目详情 **「审查」Tab**：局审 / 部审 / 发改委审查 / 县审 / 市审 / 专家评审会等记录（级别、所属阶段、状态 待审/通过/修改后通过/未通过、会议日期、地点、审查意见）
- 每次审查记录**参会人员**：可从通讯录（外部专家 / 业主代表）或本单位人员选择，支持多个角色（专家组长 / 评审专家 / 业主代表 / 汇报人…）与备注，可编辑角色或移除

### 交付记录（v4）
- 项目详情 **「交付」Tab**：记录交付名称、日期、交付方式（电子 / 纸质 / 现场拷贝 / 网盘邮件 / 其他）、交付对象（多个）、备注
- 从项目文件引用中选择本次交付包含的文件，记录文件大小 / 修改时间 / 指纹快照（之后文件改动能对比）；可继续添加或移除交付文件

### 任务升级（v4）
- 待办可升级为**任务**：在待办编辑框填写「开始日期 / 进度（0-100）/ 所属阶段」即成为任务（进度留空 = 普通待办）
- 待办列表（全部待办 / 项目待办）显示「任务」标签、进度条、阶段与开始日期；示例数据中有一条「完成用地布局初稿」任务

### 自定义字段（v4）
- 项目详情「概览」新增**项目自定义字段**：字段定义支持 文本 / 数字 / 日期 / 下拉选择，可在「管理字段」里增删改（定义存 `app_settings.projectFields` 参与同步）
- 每个项目的字段值保存在 `projects.extra`（JSON）；概览里直接编辑，失焦 / 变更即保存；全局搜索会匹配自定义字段值

### 画布网址引用（v4）
- 画布新增「添加网址」：网址节点（标题可空，自动补 `https://`），可加入选中主题或收集箱，与文件引用同样的树形布局
- 节点属性面板：编辑网址 / 标题、切换所属主题、颜色、备注；「打开网址」用系统浏览器打开；支持大纲搜索 / 全局搜索定位

### 设置与备份（v2.1）
- 新菜单「设置」：数据目录 / 数据库路径 / schema 版本；备份到指定文件夹、备份列表与一键恢复、备份到文件 / 从文件恢复、自动备份开关（默认关闭）；附件（资料库文件）目录可更换并自动复制已有文件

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
| 知识库（v4） | `knowledge_docs` |
| 审查（v4） | `project_reviews`、`review_participants` |
| 交付（v4） | `deliveries`、`delivery_items` |
| 网址引用（v4） | `web_links` |
| 设置 | `app_settings`（含 `tiandituKey`、`projectFields` 等） |
| 同步 | `local_state`、`sync_outbox`、`sync_incoming` |

### 3. 触发器自动登记 outbox

每张可同步表（25 张，共 50 个触发器）都有 `sync_<表>_ai`（AFTER INSERT）与 `sync_<表>_au`（AFTER UPDATE）：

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
- **v4 已模仿落地**：知识库（Markdown 文档 / 嵌套 / 预览 / 搜索）、项目审查（含参会人员与角色）、交付记录（含文件快照）、
  任务升级（开始日期 / 进度 / 阶段）、项目自定义字段、画布网址引用。
- **尚未落地（后续）**：知识库版本历史 / 附件 / 封面、画布卡片与联系线（思路）、时间轴依赖、资料库自定义类型 / 地理范围、
  待办提醒 / 多人负责人 / 优先级、项目成员角色、**智能体（MCP，未做）**、云端账号同步（需要服务端 `https://api.anxuapp.com` 对应接口）。

---

## 五、目录结构

```
xiangmuguanli/
├── package.json / tsconfig.json / vite.config.ts / index.html
├── electron/
│   ├── main.cjs          # 主进程：窗口、IPC（db 读写、选文件、stat、打开文件、导入 / 导出备份、冒烟测试钩子）
│   └── preload.cjs       # contextBridge 暴露 window.desktop
├── scripts/
│   ├── dev.mjs           # 开发启动：Vite dev server + Electron
│   ├── make-icon.cjs     # 生成厦金大桥图标（SVG → PNG → 多尺寸 ICO）
│   └── smoke-steps*.cjs  # 自动化冒烟测试步骤
├── src/
│   ├── main.tsx / App.tsx / app-context.ts / desktop.ts / types.ts / utils.ts / styles.css
│   ├── db/
│   │   ├── schema.ts     # 迁移 SQL（v1 建表 + 触发器 + 种子；v2 随手记）
│   │   ├── database.ts   # sql.js 初始化、迁移、防抖持久化、导入 / 导出备份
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
│       ├── MapPage.tsx / LibraryPage.tsx / ContactsPage.tsx / KnowledgePage.tsx
│       └── project/ OverviewTab / MaterialsTab / LibraryRefsTab / ReviewsTab / DeliveriesTab / TodosTab / MembersTab / ContactsTab / SubprojectsTab
│   └── utils/ (map.ts、markdown.tsx 等)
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

# 8) v4：知识库 + 审查 + 交付 + 任务升级 + 自定义字段 + 画布网址引用
SMOKE_TEST=1 SMOKE_STEPS=scripts/smoke-steps-v4.cjs npx electron .

# 9) v5（2.1.0）：全文检索 + 画布按类型收成列表 / 展开 / 编号 + 文件待办 + 设置与备份
node scripts/make-smoke-fixtures.cjs
SMOKE_TEST=1 SMOKE_STEPS=scripts/smoke-steps-v5.cjs npx electron .
# 冒烟测试可用独立的 userData 目录，避免污染真实数据：
# SMOKE_USERDATA="C:/Temp/xjjt-smoke" SMOKE_TEST=1 SMOKE_STEPS=scripts/smoke-steps-v5.cjs npx electron .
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
- v4：schema v3→v4 升级与全新建库（50 个触发器）；知识库新建/编辑/保存/搜索、Markdown 预览；审查 CRUD + 参会人员角色；
  交付记录 + 文件快照；任务进度 / 开始日期 / 阶段（含示例任务与列表展示）；自定义字段定义与值读写；网址引用节点显示 / 属性面板 / 搜索
- 打包验证：`厦金大桥项目管理-Setup-2.0.1.exe` 安装包生成；`win-unpacked/厦金大桥项目管理.exe` 首启建库（v4）、示例数据写入、全部页面渲染 `errors: []`
- 开发模式（`npm run dev`）与生产模式（`npm start`）均可启动

---

## 七、已知限制 & 下一步路线

**已知限制**
- 安装包未配置代码签名（Windows 首次运行可能提示未知发布者，点「更多信息 → 仍要运行」即可）
- Electron 二进制在 npm 11 下可能被 `allowScripts` 拦截；换机 `npm install` 后如遇 `Electron failed to install correctly`，
  执行 `node node_modules/electron/install.js` 或允许 electron 安装脚本
- 浏览器预览模式（`dev:web`）没有系统文件对话框，只能手动填写文件引用路径；不检查文件存在
- 文件丢失后是手动「重新关联位置」，尚未做按指纹自动扫描找回
- 地图瓦片需要联网（天地图 Key 为浏览器端类型，在桌面 Chromium 内核中可直接加载）；当前环境 OSM 可能较慢，可切换回天地图底图
- 资料库文件导入（复制到 `library/` 文件夹）仅在桌面版可用；浏览器预览模式不支持
- 云同步、知识库、项目审查、交付记录等尚未做；**智能体（MCP）本次未实现**
- 画布节点位置用绝对坐标保存，窗口缩放后不会自动重排（可通过「重置布局」恢复）
- 文件全文索引为纯 Node 内置模块实现：旧版 `.doc/.xls/.ppt` 不支持；扫描件 / 图片型 PDF 提取不到文字（不做 OCR）；可安装 WPS/Office 另存为 docx/xlsx/pptx 后再索引
- 浏览器预览模式（`dev:web`）不支持全文索引、备份文件夹与附件目录切换

**后续路线（按价值排序）**
1. **资料增强**：按指纹自动找回移动后的文件；版本组在画布上的节点展示；资料导出清单
2. **知识库增强**：版本历史、附件上传、文档封面
3. **画布思路增强**：卡片 / 联系线、时间轴依赖
4. **智能体（MCP）**：本机 HTTP JSON-RPC + token 鉴权，工具覆盖搜索 / 项目 / 待办 / 随手记等
5. **提醒与协作**：待办提醒 / 多人负责 / 优先级；项目成员角色
6. **云同步**：账号体系、`sync_outbox` 上传 / `sync_incoming` 回写、数据密钥加密、冲突合并（按 `updated_at` + 软删除）
7. **发布优化**：代码签名、自动更新（latest.yml + blockmap 已生成）


---

## 八、安装包、版本管理与自动更新

- 2.0 安装包目录：`F:\a\案序\2.0\`
  - `XJJT-Setup-2.0.1.exe`：NSIS 安装包（x64，111 MB）
  - `XJJT-Setup-2.0.1.exe.blockmap`、`latest.yml`：electron-updater 自动更新元数据
  - `win-unpacked/`：免安装版（直接运行 `厦金大桥项目管理.exe`）
  - `软件图标-厦金大桥.png`：厦金大桥图标预览（`build/icon.ico` 为实际图标，由 `npm run make-icon` 生成）
- 安装器为「可选安装目录」模式（oneClick: false），安装后创建桌面快捷方式与开始菜单项「厦金大桥项目管理」
- 用户数据位置：`%APPDATA%\厦金大桥测控中心项目管理\data\projectkeeper.sqlite`，资料库文件：`%APPDATA%\厦金大桥测控中心项目管理\library\`
- 本地 Git：仓库位于 `F:\a\案序\xiangmuguanli\.git`（分支 `main`），远程
  `origin = git@github.com:kouzixi/xiangmuguanli.git`（SSH 走 `ssh.github.com:443`）
- **自动更新怎么工作（与案序同类机制）**：
  1. 应用启动 5 秒后（以及用户在「同步队列 › 软件更新」点「检查更新」时）由 `electron-updater` 向 GitHub Releases 请求 `latest.yml`；
  2. 比较 `latest.yml` 里的版本号与当前版本，有新版本则自动下载差分/全量安装包（进度通过 IPC 实时显示）；
  3. 下载完成后提示「重启安装」，调用 `quitAndInstall()` 静默升级。
- **发布新版本步骤**：
  1. 修改 `package.json` 的 `version`（如 2.0.1）；
  2. 执行 `npm run dist`，在 `F:\a\案序\anzhuangwenj\` 得到新安装包 + `latest.yml` + `.blockmap`；
  3. 在 GitHub 仓库 `kouzixi/xiangmuguanli` 的 Releases 中新建标签（如 `v2.0.1`），把 `XJJT-Setup-<版本>.exe`、`.blockmap`、`latest.yml` 上传为 Release 附件并发布；
  4. 已安装的客户端下次启动或点「检查更新」即可收到升级。
  > 注意：electron-updater 从 GitHub Releases 读取元数据需要仓库为 **Public**（公开）；若仓库是 Private，需要在打包时配置带 token 的发布方式，或改用自建服务器 `generic` 更新源。
- 若本机无法访问 GitHub 下载 NSIS 工具，可先设置环境变量
  `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`（`electronDownload.mirror` 已写入 package.json 的 build 配置）
