// 数据库迁移定义。每个元素是一个版本的 SQL，按 PRAGMA user_version 顺序执行。
//
// 承袭的架构思想（来自案序 producthub 的公开可观察结构）：
//   1. 所有业务表统一带 id / created_at / updated_at / deleted_at，删除=软删除（deleted_at 置时间），为二期云同步铺路；
//   2. 每张可同步表上挂 AFTER INSERT / AFTER UPDATE 触发器，自动把改动登记进 sync_outbox（待上传队列），
//      业务代码完全不用关心「上传」这件事；
//   3. sync_incoming 记录「正在写入的云端记录」，触发器看到它同 row_id + updated_at 就不再登记，避免云同步回环。
//   4. local_state 只存本机状态（设备号、游标、密钥等），不参与同步。

/** 参与云同步的表（都必须有 id 和 updated_at） */
export const SYNCED_TABLES = [
  'stages',
  'people',
  'projects',
  'project_members',
  'todos',
  'topics',
  'file_refs',
  'version_groups',
  'version_members',
  'canvas_colors',
  'canvas_notes',
  'canvas_positions',
  'app_settings',
];

function syncTriggers(tbl: string): string {
  // app_settings 的主键是 key，其余表的主键都是 id
  const idCol = tbl === 'app_settings' ? 'key' : 'id';
  return `
CREATE TRIGGER sync_${tbl}_ai AFTER INSERT ON ${tbl}
WHEN NOT EXISTS (
  SELECT 1 FROM sync_incoming WHERE tbl = '${tbl}' AND row_id = NEW.${idCol} AND updated_at = NEW.updated_at
)
BEGIN
  INSERT OR REPLACE INTO sync_outbox (tbl, row_id, changed_at)
  VALUES ('${tbl}', NEW.${idCol}, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;

CREATE TRIGGER sync_${tbl}_au AFTER UPDATE ON ${tbl}
WHEN NOT EXISTS (
  SELECT 1 FROM sync_incoming WHERE tbl = '${tbl}' AND row_id = NEW.${idCol} AND updated_at = NEW.updated_at
)
BEGIN
  INSERT OR REPLACE INTO sync_outbox (tbl, row_id, changed_at)
  VALUES ('${tbl}', NEW.${idCol}, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
END;
`;
}

const V1_CORE = `
-- ============ 阶段（项目生命周期） ============
CREATE TABLE stages (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  color       TEXT NOT NULL DEFAULT '#64748b',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);

-- ============ 本单位人员 ============
CREATE TABLE people (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  phone       TEXT,
  email       TEXT,
  note        TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);

-- ============ 项目 ============
CREATE TABLE projects (
  id           TEXT PRIMARY KEY,
  code         TEXT,
  name         TEXT NOT NULL,
  client       TEXT,
  stage_id     TEXT REFERENCES stages(id),
  owner_id     TEXT REFERENCES people(id),
  deal_status  TEXT NOT NULL DEFAULT 'negotiating'
               CHECK (deal_status IN ('negotiating', 'won', 'lost', 'paused')),
  progress     INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  note         TEXT,
  parent_id    TEXT REFERENCES projects(id),   -- 子项目（只有一层），NULL = 主项目
  pinned_at    TEXT,                            -- 置顶时间；NULL = 未置顶
  color        TEXT,                            -- 用户选的项目颜色 #rrggbb
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);
CREATE INDEX idx_projects_stage ON projects(stage_id);
CREATE INDEX idx_projects_parent ON projects(parent_id);

-- ============ 项目成员 ============
CREATE TABLE project_members (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  person_id   TEXT NOT NULL REFERENCES people(id),
  role        TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_project_members_project ON project_members(project_id);
CREATE INDEX idx_project_members_person ON project_members(person_id);

-- ============ 待办（项目待办 / 个人待办） ============
CREATE TABLE todos (
  id           TEXT PRIMARY KEY,
  project_id   TEXT REFERENCES projects(id),   -- NULL = 个人待办
  title        TEXT NOT NULL,
  note         TEXT,
  done         INTEGER NOT NULL DEFAULT 0,
  done_at      TEXT,
  due_date     TEXT,                            -- YYYY-MM-DD
  assignee_id  TEXT REFERENCES people(id),
  important    INTEGER NOT NULL DEFAULT 0,
  sort_order   REAL NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);
CREATE INDEX idx_todos_project ON todos(project_id);

-- ============ 画布 2.0：主题与文件引用 ============
-- 主题只存在于软件里（不在硬盘上建文件夹），可以嵌套；
-- 文件引用指向电脑上任意位置的文件，文件本身不移动。
CREATE TABLE topics (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  parent_id   TEXT REFERENCES topics(id),      -- NULL = 直接挂在项目下
  name        TEXT NOT NULL,
  shared      INTEGER NOT NULL DEFAULT 0,      -- 1 = 共享给子项目（公共资料）
  sort_order  REAL NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_topics_project ON topics(project_id);

CREATE TABLE file_refs (
  id           TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL REFERENCES projects(id),
  topic_id     TEXT REFERENCES topics(id),     -- NULL = 在「收集箱」里，尚未分类
  path         TEXT NOT NULL,
  name         TEXT NOT NULL,
  is_dir       INTEGER NOT NULL DEFAULT 0,
  size         INTEGER NOT NULL DEFAULT 0,
  modified     INTEGER,                         -- 毫秒时间戳
  fingerprint  TEXT,                            -- 引用时记下的身份指纹，文件移动/改名后用来找回
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);
CREATE INDEX idx_refs_project ON file_refs(project_id);
CREATE INDEX idx_refs_topic ON file_refs(topic_id);

-- ============ 版本组：同一文档的多个版本归组，标出定稿 ============
CREATE TABLE version_groups (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_version_groups_project ON version_groups(project_id);

CREATE TABLE version_members (
  id           TEXT PRIMARY KEY,
  group_id     TEXT NOT NULL REFERENCES version_groups(id),
  project_id   TEXT NOT NULL REFERENCES projects(id),
  path         TEXT NOT NULL,
  name         TEXT NOT NULL,
  size         INTEGER NOT NULL DEFAULT 0,
  modified     INTEGER,
  fingerprint  TEXT,
  status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'final', 'archived')),
  note         TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);
CREATE INDEX idx_version_members_group ON version_members(group_id);
CREATE INDEX idx_version_members_project ON version_members(project_id);

-- ============ 画布节点的颜色 / 备注 / 位置（按 项目 + 节点key 记录） ============
-- node_key 约定：project / inbox / topic:<id> / ref:<id> / shared:topic:<id> / shared:ref:<id>
CREATE TABLE canvas_colors (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  node_key    TEXT NOT NULL,
  color       TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE UNIQUE INDEX idx_canvas_colors_node ON canvas_colors(project_id, node_key);

CREATE TABLE canvas_notes (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  node_key    TEXT NOT NULL,
  note        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE UNIQUE INDEX idx_canvas_notes_node ON canvas_notes(project_id, node_key);

CREATE TABLE canvas_positions (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  node_key    TEXT NOT NULL,
  x           REAL NOT NULL,
  y           REAL NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE UNIQUE INDEX idx_canvas_positions_node ON canvas_positions(project_id, node_key);

-- ============ 应用设置（键值对，参与同步） ============
CREATE TABLE app_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);

-- ============ 同步层（本机这一侧） ============
CREATE TABLE local_state (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);

CREATE TABLE sync_outbox (
  tbl         TEXT NOT NULL,
  row_id      TEXT NOT NULL,
  extra       TEXT,
  changed_at  TEXT NOT NULL,
  PRIMARY KEY (tbl, row_id)
);

CREATE TABLE sync_incoming (
  tbl         TEXT NOT NULL,
  row_id      TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX idx_sync_incoming ON sync_incoming(tbl, row_id);

-- ============ 种子数据：默认阶段 ============
INSERT INTO stages (id, name, color, sort_order, created_at, updated_at) VALUES
  ('stage-01', '前期准备', '#64748b', 1, '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z'),
  ('stage-02', '方案设计', '#3b82f6', 2, '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z'),
  ('stage-03', '初步设计', '#6366f1', 3, '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z'),
  ('stage-04', '施工图设计', '#8b5cf6', 4, '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z'),
  ('stage-05', '施工实施', '#f59e0b', 5, '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z');
`;

function v1(): string {
  // 触发器要在 sync_outbox / sync_incoming 建好之后再创建
  return (
    V1_CORE +
    '\n-- ============ 同步触发器（自动登记改动到 sync_outbox） ============\n' +
    SYNCED_TABLES.map(syncTriggers).join('\n')
  );
}

// v2：随手记（临时想到的事先记下来，纯文字、可多行，跟着账号云同步）
const V2_QUICK_NOTES = `
CREATE TABLE quick_notes (
  id          TEXT PRIMARY KEY,
  content     TEXT NOT NULL DEFAULT '',
  color       TEXT,                            -- 便签颜色 #rrggbb；空 = 默认
  pinned_at   TEXT,                            -- 置顶时间；NULL = 未置顶
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_quick_notes_pinned ON quick_notes(pinned_at);
` + syncTriggers('quick_notes');

function v3(): string {
  const core = `
-- ============ 项目位置 / 几何（天地图 + GeoJSON，坐标为 WGS-84 / CGCS2000） ============
ALTER TABLE projects ADD COLUMN address TEXT;
ALTER TABLE projects ADD COLUMN lng REAL;        -- 代表点经度
ALTER TABLE projects ADD COLUMN lat REAL;        -- 代表点纬度
ALTER TABLE projects ADD COLUMN geometry TEXT;   -- GeoJSON LineString / MultiLineString / Polygon / MultiPolygon

-- ============ 通讯录：单位与外部联系人 ============
CREATE TABLE organizations (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  note        TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);

CREATE TABLE contacts (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  org_id      TEXT REFERENCES organizations(id),   -- NULL = 未归入单位
  title       TEXT,                                -- 职务 / 部门
  phone       TEXT,                                -- 手机
  tel         TEXT,                                -- 座机
  email       TEXT,
  wechat      TEXT,
  note        TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_contacts_org ON contacts(org_id);

-- 项目联系人：外部联系人关联到项目，同一项目里可有多个角色
CREATE TABLE project_contacts (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  contact_id  TEXT NOT NULL REFERENCES contacts(id),
  roles       TEXT NOT NULL DEFAULT '[]',          -- JSON 数组，如 ["业主经办人","评审专家"]
  note        TEXT,
  sort_order  REAL NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_project_contacts_project ON project_contacts(project_id);
CREATE INDEX idx_project_contacts_contact ON project_contacts(contact_id);

-- ============ 资料库：规范、标准、数据文档 ============
CREATE TABLE library_items (
  id              TEXT PRIMARY KEY,
  code            TEXT,                                -- 编号，如 GB 50137-2011
  title           TEXT NOT NULL,
  category        TEXT NOT NULL DEFAULT '其他',        -- 国家标准 / 行业标准 / 地方标准 / …
  status          TEXT NOT NULL DEFAULT 'current'
                  CHECK (status IN ('current', 'abolished', 'replaced')),
  replaced_by     TEXT REFERENCES library_items(id),   -- 被哪一版替代
  issuer          TEXT,                                -- 发布单位
  effective_date  TEXT,                                -- 实施日期 YYYY-MM-DD
  region          TEXT,                                -- 适用地区
  tags            TEXT NOT NULL DEFAULT '[]',          -- JSON 数组
  note            TEXT,
  file_path       TEXT,                                -- 相对资料库文件夹（应用数据目录 library/），用 / 分隔
  file_name       TEXT,
  file_size       INTEGER,
  fingerprint     TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);
CREATE INDEX idx_library_items_code ON library_items(code);
CREATE INDEX idx_library_items_category ON library_items(category);

-- 项目依据：项目引用的资料
CREATE TABLE project_library (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  item_id     TEXT NOT NULL REFERENCES library_items(id),
  note        TEXT,
  sort_order  REAL NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_project_library_project ON project_library(project_id);
CREATE INDEX idx_project_library_item ON project_library(item_id);

-- 默认天地图 Key（可在「地图 › 地图设置」中修改）
INSERT OR IGNORE INTO app_settings (key, value, created_at, updated_at) VALUES
  ('tiandituKey', '980e5e2e48bdbc970cbef359b23e951f', '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z');
`;
  return (
    core +
    '\n-- 同步触发器（通讯录 + 资料库）\n' +
    ['organizations', 'contacts', 'project_contacts', 'library_items', 'project_library'].map(syncTriggers).join('\n')
  );
}

function v4(): string {
  const core = `
-- ============ 任务升级：待办 → 任务（有进度/开始日期/阶段） ============
ALTER TABLE todos ADD COLUMN start_date TEXT;
ALTER TABLE todos ADD COLUMN progress INTEGER;     -- NULL = 普通待办；有值为任务（0-100）
ALTER TABLE todos ADD COLUMN stage_id TEXT;        -- 任务属于项目的哪个阶段

-- ============ 项目自定义字段 ============
ALTER TABLE projects ADD COLUMN extra TEXT NOT NULL DEFAULT '{}';   -- JSON：{字段 id: 值}

-- ============ 知识库：可嵌套文档（Markdown 正文 + 纯文本搜索） ============
CREATE TABLE knowledge_docs (
  id            TEXT PRIMARY KEY,
  parent_id     TEXT REFERENCES knowledge_docs(id),
  title         TEXT NOT NULL DEFAULT '',
  icon          TEXT,
  content       TEXT,                          -- Markdown 正文
  content_text  TEXT NOT NULL DEFAULT '',      -- 纯文本，用于搜索
  sort_order    REAL NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE INDEX idx_knowledge_parent ON knowledge_docs(parent_id);

-- ============ 项目审查：局审 / 部审 / 发改委审查 / 专家评审会… ============
CREATE TABLE project_reviews (
  id           TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL REFERENCES projects(id),
  stage_id     TEXT REFERENCES stages(id),
  level        TEXT NOT NULL,                   -- 审查级别 / 名称
  status       TEXT NOT NULL DEFAULT 'pending', -- pending / passed / conditional / failed
  review_date  TEXT,                            -- 会议日期 YYYY-MM-DD
  location     TEXT,
  opinion      TEXT,                            -- 审查意见摘要
  sort_order   REAL NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);
CREATE INDEX idx_reviews_project ON project_reviews(project_id);

CREATE TABLE review_participants (
  id          TEXT PRIMARY KEY,
  review_id   TEXT NOT NULL REFERENCES project_reviews(id),
  contact_id  TEXT REFERENCES contacts(id),
  person_id   TEXT REFERENCES people(id),
  roles       TEXT NOT NULL DEFAULT '[]',       -- JSON：专家组长、评审专家、业主代表、汇报人…
  note        TEXT,
  sort_order  REAL NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_review_participants_review ON review_participants(review_id);

-- ============ 交付记录：把哪些文件、在什么时候、交给谁 ============
CREATE TABLE deliveries (
  id            TEXT PRIMARY KEY,
  project_id    TEXT NOT NULL REFERENCES projects(id),
  title         TEXT NOT NULL,
  delivered_at  TEXT,                            -- YYYY-MM-DD
  recipients    TEXT NOT NULL DEFAULT '[]',      -- JSON 数组：["陈主任 / 滨江区自然资源和规划局", ...]
  method        TEXT NOT NULL,                   -- 电子交付 / 纸质交付 / 现场拷贝 / 网盘邮件 / 其他
  target_path   TEXT,
  note          TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE INDEX idx_deliveries_project ON deliveries(project_id);

CREATE TABLE delivery_items (
  id           TEXT PRIMARY KEY,
  delivery_id  TEXT NOT NULL REFERENCES deliveries(id),
  project_id   TEXT NOT NULL REFERENCES projects(id),
  ref_id       TEXT,
  source_path  TEXT NOT NULL,
  name         TEXT NOT NULL,
  sent_name    TEXT NOT NULL,
  size         INTEGER,
  modified     INTEGER,
  fingerprint  TEXT,
  version      TEXT,
  sort_order   REAL NOT NULL DEFAULT 0,
  note         TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);
CREATE INDEX idx_delivery_items_delivery ON delivery_items(delivery_id);

-- ============ 画布网址引用：政策原文、规范公告、甲方网盘链接… ============
CREATE TABLE web_links (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  topic_id    TEXT REFERENCES topics(id),       -- NULL = 收集箱
  url         TEXT NOT NULL,
  title       TEXT NOT NULL DEFAULT '',
  note        TEXT,
  sort_order  REAL NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_web_links_project ON web_links(project_id);
`;
  return (
    core +
    '\n-- 同步触发器（知识库 + 审查 + 交付 + 网址）\n' +
    ['knowledge_docs', 'project_reviews', 'review_participants', 'deliveries', 'delivery_items', 'web_links']
      .map(syncTriggers)
      .join('\n')
  );
}

function v5(): string {
  const core = `
-- ============ 文件全文索引（本机派生缓存，不参与云同步，重建即可） ============
CREATE TABLE file_texts (
  ref_id           TEXT PRIMARY KEY,
  project_id       TEXT NOT NULL,
  content          TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'ok',   -- ok / empty / unsupported / error / too_large
  message          TEXT,
  indexed_size     INTEGER,
  indexed_modified INTEGER,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX idx_file_texts_project ON file_texts(project_id);

-- ============ 文件待办：待办直接挂在某个文件引用上 ============
ALTER TABLE todos ADD COLUMN file_ref_id TEXT;
CREATE INDEX idx_todos_file_ref ON todos(file_ref_id);

-- ============ 画布：文件排序 / 一键编号 ============
ALTER TABLE file_refs ADD COLUMN sort_order REAL NOT NULL DEFAULT 0;
ALTER TABLE topics ADD COLUMN numbered INTEGER NOT NULL DEFAULT 0;

-- ============ 画布：按类型收成列表的折叠状态 ============
CREATE TABLE canvas_collapsed (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  node_key    TEXT NOT NULL,
  collapsed   INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE UNIQUE INDEX idx_canvas_collapsed_node ON canvas_collapsed(project_id, node_key);
`;
  return core + '\n-- 同步触发器（画布折叠）\n' + syncTriggers('canvas_collapsed');
}

// v6：资料库对标案序类型体系（新增二级类型 sub_category，并把旧的规范标准类别归为「规范标准」）
function v6(): string {
  return `
ALTER TABLE library_items ADD COLUMN sub_category TEXT;               -- 二级类型：文本模板 / 图纸模板 / 航拍影像 / 现场照片…
UPDATE library_items SET category = '规范标准'
  WHERE category IN ('国家标准', '行业标准', '地方标准', '团体标准', '企业标准');
UPDATE library_items SET category = '其他资料' WHERE category = '其他';
CREATE INDEX idx_library_items_sub_category ON library_items(sub_category);
`;
}

// v7：附近同事（局域网传输）收发历史记录（只存在本机，不参与云同步）
function v7(): string {
  return `
CREATE TABLE nearby_transfers (
  id            TEXT PRIMARY KEY,
  direction     TEXT NOT NULL CHECK (direction IN ('send', 'receive')),
  peer_name     TEXT NOT NULL DEFAULT '',
  peer_id       TEXT,
  name          TEXT NOT NULL DEFAULT '',
  file_count    INTEGER NOT NULL DEFAULT 0,
  total_bytes   INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'transferring',
  error         TEXT,
  save_path     TEXT,
  paths_json    TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  finished_at   TEXT
);
CREATE INDEX idx_nearby_transfers_created ON nearby_transfers(created_at);
`;
}

// v8：资料文件同步到服务器（记录服务器相对路径 + SHA-256 校验值）
function v8(): string {
  return `
ALTER TABLE file_refs ADD COLUMN storage_path TEXT;     -- 服务器共享根目录下的相对路径，如 materials/项目/主题/文件.pdf
ALTER TABLE file_refs ADD COLUMN sha256 TEXT;           -- 文件内容 SHA-256（完整性校验 / 去重 / 本机缓存）
ALTER TABLE library_items ADD COLUMN storage_path TEXT;  -- 资料库附件在服务器上的相对路径（library/...）
ALTER TABLE library_items ADD COLUMN sha256 TEXT;
`;
}

// v9：项目单位（承接/实施本项目的单位）
function v9(): string {
  return `
ALTER TABLE projects ADD COLUMN owner_unit TEXT;
UPDATE stages SET name='前期准备' WHERE id='stage-01' AND name='前期洽谈';
UPDATE stages SET name='施工图设计' WHERE id='stage-04' AND name='施工图';
UPDATE stages SET name='施工实施' WHERE id='stage-05' AND name='施工配合';
`;
}

// v10：最近变更（本机记录「谁、何时、改了什么」，只存在本机，不参与云同步）
function v10(): string {
  return `
CREATE TABLE IF NOT EXISTS sync_recent_changes (
  seq         INTEGER PRIMARY KEY,
  tbl         TEXT NOT NULL,
  row_id      TEXT NOT NULL,
  device_id   TEXT NOT NULL DEFAULT '',
  device_name TEXT NOT NULL DEFAULT '',
  changed_at  TEXT NOT NULL,
  title       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sync_recent_time ON sync_recent_changes(changed_at);
`;
}

// v11：项目动态（项目时间线：谁在何时新增 / 修改 / 交付了什么，可手动补记）
function v11(): string {
  const core = `
CREATE TABLE project_activities (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id),
  kind        TEXT NOT NULL DEFAULT 'manual',
  title       TEXT NOT NULL,
  detail      TEXT,
  actor       TEXT,
  ref_type    TEXT,
  ref_id      TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
CREATE INDEX idx_project_activities_project ON project_activities(project_id, created_at);
`;
  return core + '\n-- 同步触发器（项目动态）\n' + syncTriggers('project_activities');
}

export const MIGRATIONS: string[] = [v1(), V2_QUICK_NOTES, v3(), v4(), v5(), v6(), v7(), v8(), v9(), v10(), v11()];
