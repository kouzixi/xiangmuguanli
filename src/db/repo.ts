// 数据访问层：所有 SQL 都在这里，页面/组件只调用这些函数。
// 注意：所有删除都是「软删除」（deleted_at 置时间），不真正删数据，为云同步铺路。
import { all, count, get, run, runNoPersist, type Param } from './query';
import { fingerprintOf, nowIso, uid } from '../utils';
import type { DealStatus } from '../utils';
import type {
  CanvasMeta,
  Contact,
  ContactView,
  Delivery,
  DeliveryItem,
  FileRef,
  FileTextRecord,
  KnowledgeDoc,
  LibraryItem,
  LibraryItemView,
  NearbyTransferHistory,
  Organization,
  OrganizationView,
  OutboxRow,
  Person,
  ProjectActivity,
  ProjectContactView,
  ProjectFieldDef,
  ProjectLibraryView,
  ProjectMemberView,
  ProjectView,
  QuickNote,
  Review,
  ReviewParticipantView,
  ReviewView,
  SearchGroup,
  Stage,
  StageStat,
  TodoView,
  Topic,
  VersionGroup,
  VersionMember,
  WebLink,
} from '../types';


// ============================================================
// 项目动态（时间线）：谁在何时新增 / 修改 / 交付了什么
// ============================================================
function activityActor(): string {
  try {
    return getLocalState('sync_device_name') || '本机';
  } catch {
    return '本机';
  }
}

export function logProjectActivity(
  projectId: string | null | undefined,
  kind: string,
  title: string,
  detail?: string | null,
  refType?: string | null,
  refId?: string | null,
): void {
  if (!projectId) return;
  try {
    const exists = get<{ id: string }>('SELECT id FROM projects WHERE id = ?', [projectId]);
    if (!exists) return;
    const id = uid();
    const t = nowIso();
    run(
      `INSERT INTO project_activities (id, project_id, kind, title, detail, actor, ref_type, ref_id, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [id, projectId, kind, title, detail ?? null, activityActor(), refType ?? null, refId ?? null, t, t],
    );
  } catch (e) {
    console.error('[activity] log failed', e);
  }
}

export function listProjectActivities(projectId: string, limit = 200): ProjectActivity[] {
  return all<ProjectActivity>(
    'SELECT * FROM project_activities WHERE project_id = ? AND deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT ?',
    [projectId, Math.max(1, Math.min(1000, Math.floor(Number(limit) || 200)))],
  );
}

export function addProjectActivityNote(projectId: string, content: string): void {
  const text = String(content || '').trim();
  if (!text) return;
  logProjectActivity(projectId, 'manual', text);
}

/** 导出项目动态为按日期分组的纯文本小结 */
export function buildProjectActivitySummary(projectId: string): string {
  const p = get<{ name: string; code: string | null }>('SELECT name, code FROM projects WHERE id = ?', [projectId]);
  const list = listProjectActivities(projectId, 1000);
  const lines: string[] = [];
  lines.push(`项目动态小结：${p?.name ?? projectId}${p?.code ? '（' + p.code + '）' : ''}`);
  lines.push(`导出时间：${nowIso()}`);
  lines.push('');
  const byDay = new Map<string, ProjectActivity[]>();
  for (const a of list) {
    const day = String(a.created_at || '').slice(0, 10) || '未知日期';
    const arr = byDay.get(day) || [];
    arr.push(a);
    byDay.set(day, arr);
  }
  for (const day of [...byDay.keys()].sort((a, b) => (a < b ? 1 : -1))) {
    lines.push(`【${day}】`);
    for (const a of byDay.get(day) || []) {
      const time = String(a.created_at || '').slice(11, 16);
      const actor = a.actor ? `（${a.actor}）` : '';
      lines.push(`- ${time} ${a.title}${a.detail ? '：' + a.detail : ''}${actor}`);
    }
    lines.push('');
  }
  if (!list.length) lines.push('（暂无动态记录）');
  return lines.join('\n');
}

function buildPatch(patch: Record<string, unknown>): { sets: string[]; params: Param[] } {
  const sets: string[] = [];
  const params: Param[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    sets.push(`${k} = ?`);
    params.push((v ?? null) as Param);
  }
  return { sets, params };
}

// ============================================================
// 阶段
// ============================================================

export function listStages(): Stage[] {
  return all<Stage>('SELECT * FROM stages WHERE deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC');
}

export function createStage(input: { name: string; color?: string; sort_order?: number }): string {
  const id = uid();
  const t = nowIso();
  run(
    'INSERT INTO stages (id, name, color, sort_order, created_at, updated_at) VALUES (?,?,?,?,?,?)',
    [id, input.name, input.color ?? '#64748b', input.sort_order ?? 99, t, t],
  );
  return id;
}

export function updateStage(id: string, patch: { name?: string; color?: string; sort_order?: number }): void {
  const { sets, params } = buildPatch({ ...patch, updated_at: nowIso() });
  run(`UPDATE stages SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function deleteStage(id: string): void {
  run('UPDATE stages SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
}

// ============================================================
// 人员（本单位）
// ============================================================

export function listPeople(): Person[] {
  return all<Person>('SELECT * FROM people WHERE deleted_at IS NULL ORDER BY name ASC');
}

export function createPerson(input: { name: string; phone?: string | null; email?: string | null; note?: string | null }): string {
  const id = uid();
  const t = nowIso();
  run(
    'INSERT INTO people (id, name, phone, email, note, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
    [id, input.name, input.phone ?? null, input.email ?? null, input.note ?? null, t, t],
  );
  return id;
}

export function updatePerson(
  id: string,
  patch: { name?: string; phone?: string | null; email?: string | null; note?: string | null },
): void {
  const { sets, params } = buildPatch({ ...patch, updated_at: nowIso() });
  run(`UPDATE people SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function deletePerson(id: string): void {
  run('UPDATE people SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
}

// ============================================================
// 项目
// ============================================================

const PROJECT_SELECT = `
SELECT p.*,
  s.name  AS stage_name, s.color AS stage_color,
  pe.name AS owner_name,
  pa.name AS parent_name,
  (SELECT COUNT(*) FROM projects c WHERE c.parent_id = p.id AND c.deleted_at IS NULL) AS child_count,
  (SELECT COUNT(*) FROM todos t WHERE t.project_id = p.id AND t.deleted_at IS NULL AND t.done = 0)  AS open_todos,
  (SELECT COUNT(*) FROM todos t WHERE t.project_id = p.id AND t.deleted_at IS NULL)                AS total_todos,
  (SELECT COUNT(*) FROM project_members m WHERE m.project_id = p.id AND m.deleted_at IS NULL)      AS member_count
FROM projects p
LEFT JOIN stages s  ON s.id = p.stage_id AND s.deleted_at IS NULL
LEFT JOIN people pe ON pe.id = p.owner_id AND pe.deleted_at IS NULL
LEFT JOIN projects pa ON pa.id = p.parent_id AND pa.deleted_at IS NULL
`;

export interface ProjectFilter {
  stageId?: string;
  dealStatus?: string;
  search?: string;
  parentId?: string | null;
}

export function listProjects(filter: ProjectFilter = {}): ProjectView[] {
  const where: string[] = ['p.deleted_at IS NULL'];
  const params: Param[] = [];
  if (filter.stageId) {
    where.push('p.stage_id = ?');
    params.push(filter.stageId);
  }
  if (filter.dealStatus) {
    where.push('p.deal_status = ?');
    params.push(filter.dealStatus);
  }
  if (filter.search && filter.search.trim()) {
    const q = `%${filter.search.trim()}%`;
    where.push('(p.name LIKE ? OR IFNULL(p.code, \'\') LIKE ? OR IFNULL(p.owner_unit, \'\') LIKE ? OR IFNULL(p.client, \'\') LIKE ?)');
    params.push(q, q, q, q);
  }
  if (filter.parentId === null) {
    where.push('p.parent_id IS NULL');
  } else if (filter.parentId) {
    where.push('p.parent_id = ?');
    params.push(filter.parentId);
  }
  return all<ProjectView>(
    `${PROJECT_SELECT} WHERE ${where.join(' AND ')}
     ORDER BY (p.pinned_at IS NULL) ASC, p.pinned_at DESC, p.updated_at DESC`,
    params,
  );
}

export function getProject(id: string): ProjectView | undefined {
  return get<ProjectView>(`${PROJECT_SELECT} WHERE p.id = ? AND p.deleted_at IS NULL`, [id]);
}

export function listSubprojects(parentId: string): ProjectView[] {
  return all<ProjectView>(
    `${PROJECT_SELECT} WHERE p.parent_id = ? AND p.deleted_at IS NULL
     ORDER BY (p.pinned_at IS NULL) ASC, p.pinned_at DESC, p.updated_at DESC`,
    [parentId],
  );
}

export interface ProjectInput {
  id?: string;
  name: string;
  code?: string | null;
  owner_unit?: string | null;
  client?: string | null;
  stage_id?: string | null;
  owner_id?: string | null;
  deal_status?: DealStatus;
  progress?: number;
  note?: string | null;
  parent_id?: string | null;
  color?: string | null;
  address?: string | null;
  lng?: number | null;
  lat?: number | null;
  geometry?: string | null;
  extra?: string;
}

export function createProject(input: ProjectInput): string {
  const id = input.id || uid();
  const t = nowIso();
  run(
    `INSERT INTO projects (id, code, name, owner_unit, client, stage_id, owner_id, deal_status, progress, note, parent_id, color, extra, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      input.code ?? null,
      input.name,
      input.owner_unit ?? null,
      input.client ?? null,
      input.stage_id ?? null,
      input.owner_id ?? null,
      input.deal_status ?? 'negotiating',
      Math.max(0, Math.min(100, Math.round(input.progress ?? 0))),
      input.note ?? null,
      input.parent_id ?? null,
      input.color ?? null,
      input.extra ?? '{}',
      t,
      t,
    ],
  );
  logProjectActivity(id, 'project', `创建项目「${input.name}」`);
  return id;
}

export function updateProject(id: string, patch: Partial<ProjectInput>): void {
  const before = get<{ name: string }>('SELECT name FROM projects WHERE id = ?', [id]);
  const { sets, params } = buildPatch({ ...patch, updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
  const labels: Record<string, string> = {
    name: '项目名称',
    code: '项目编号',
    owner_unit: '项目单位',
    client: '业主单位',
    stage_id: '当前阶段',
    owner_id: '负责人',
    deal_status: '项目状态',
    progress: '进度',
    note: '项目说明',
    parent_id: '所属主项目',
    color: '项目颜色',
    address: '项目地址',
    lng: '经度',
    lat: '纬度',
    geometry: '项目范围',
    extra: '自定义字段',
  };
  const changed = Object.keys(patch)
    .filter((k) => k in labels && (patch as Record<string, unknown>)[k] !== undefined)
    .map((k) => labels[k]);
  if (changed.length) {
    logProjectActivity(id, 'project', `修改了项目信息`, changed.join('、'), 'project', id);
  }
  if (patch.name && before && before.name !== patch.name) {
    logProjectActivity(id, 'project', `项目名称改为「${patch.name}」`);
  }
}

export function setProjectPinned(id: string, pinned: boolean): void {
  run('UPDATE projects SET pinned_at = ?, updated_at = ? WHERE id = ?', [pinned ? nowIso() : null, nowIso(), id]);
}

export function deleteProject(id: string): void {
  const before = get<{ name: string }>('SELECT name FROM projects WHERE id = ?', [id]);
  const t = nowIso();
  run('UPDATE projects SET deleted_at = ?, updated_at = ? WHERE parent_id = ? AND deleted_at IS NULL', [t, t, id]);
  run('UPDATE projects SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
  if (before) logProjectActivity(id, 'project', `删除了项目「${before.name}」`);
}

export function memberList(projectId: string): ProjectMemberView[] {
  return all<ProjectMemberView>(
    `SELECT m.id, m.project_id, m.person_id, m.role, p.name, p.phone, p.email
     FROM project_members m JOIN people p ON p.id = m.person_id AND p.deleted_at IS NULL
     WHERE m.project_id = ? AND m.deleted_at IS NULL
     ORDER BY m.created_at ASC`,
    [projectId],
  );
}

export function addMember(projectId: string, personId: string, role: string | null): void {
  const existing = get<{ id: string }>(
    'SELECT id FROM project_members WHERE project_id = ? AND person_id = ?',
    [projectId, personId],
  );
  const t = nowIso();
  if (existing) {
    run('UPDATE project_members SET role = ?, deleted_at = NULL, updated_at = ? WHERE id = ?', [role, t, existing.id]);
  } else {
    run(
      'INSERT INTO project_members (id, project_id, person_id, role, created_at, updated_at) VALUES (?,?,?,?,?,?)',
      [uid(), projectId, personId, role, t, t],
    );
  }
}

export function updateMemberRole(memberId: string, role: string | null): void {
  run('UPDATE project_members SET role = ?, updated_at = ? WHERE id = ?', [role, nowIso(), memberId]);
}

export function removeMember(memberId: string): void {
  run('UPDATE project_members SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), memberId]);
}

export function stageStats(): StageStat[] {
  const stages = listStages();
  return stages.map((s) => ({
    stage_id: s.id,
    name: s.name,
    color: s.color,
    count: count('SELECT COUNT(*) AS c FROM projects WHERE stage_id = ? AND deleted_at IS NULL', [s.id]),
  }));
}

// ============================================================
// 待办
// ============================================================

const TODO_SELECT = `
SELECT t.*, p.name AS project_name, p.color AS project_color, pe.name AS assignee_name, s.name AS stage_name,
       fr.name AS file_name, fr.path AS file_path
FROM todos t
LEFT JOIN projects p ON p.id = t.project_id AND p.deleted_at IS NULL
LEFT JOIN people pe  ON pe.id = t.assignee_id AND pe.deleted_at IS NULL
LEFT JOIN stages s  ON s.id = t.stage_id AND s.deleted_at IS NULL
LEFT JOIN file_refs fr ON fr.id = t.file_ref_id AND fr.deleted_at IS NULL
`;

export interface TodoFilter {
  projectId?: string;
  personalOnly?: boolean;
  done?: 0 | 1;
  important?: boolean;
  search?: string;
  /** 只看挂在某个文件上的待办 */
  fileRefId?: string;
}

export function listTodos(filter: TodoFilter = {}): TodoView[] {
  const where: string[] = ['t.deleted_at IS NULL'];
  const params: Param[] = [];
  if (filter.projectId) {
    where.push('t.project_id = ?');
    params.push(filter.projectId);
  }
  if (filter.personalOnly) {
    where.push('t.project_id IS NULL');
  }
  if (filter.done !== undefined) {
    where.push('t.done = ?');
    params.push(filter.done);
  }
  if (filter.important) {
    where.push('t.important = 1');
  }
  if (filter.fileRefId) {
    where.push('t.file_ref_id = ?');
    params.push(filter.fileRefId);
  }
  if (filter.search && filter.search.trim()) {
    const q = `%${filter.search.trim()}%`;
    where.push('(t.title LIKE ? OR IFNULL(t.note, \'\') LIKE ?)');
    params.push(q, q);
  }
  return all<TodoView>(
    `${TODO_SELECT} WHERE ${where.join(' AND ')}
     ORDER BY t.done ASC, t.important DESC, (t.due_date IS NULL) ASC, t.due_date ASC, t.created_at DESC`,
    params,
  );
}

export interface TodoInput {
  title: string;
  project_id?: string | null;
  note?: string | null;
  due_date?: string | null;
  assignee_id?: string | null;
  important?: number;
  start_date?: string | null;
  progress?: number | null;
  stage_id?: string | null;
  file_ref_id?: string | null;
}

export function createTodo(input: TodoInput): string {
  const id = uid();
  const t = nowIso();
  run(
    `INSERT INTO todos (id, project_id, title, note, done, due_date, assignee_id, important, start_date, progress, stage_id, file_ref_id, sort_order, created_at, updated_at)
     VALUES (?,?,?,?,0,?,?,?,?,?,?,?,0,?,?)`,
    [
      id,
      input.project_id ?? null,
      input.title,
      input.note ?? null,
      input.due_date ?? null,
      input.assignee_id ?? null,
      input.important ?? 0,
      input.start_date ?? null,
      input.progress ?? null,
      input.stage_id ?? null,
      input.file_ref_id ?? null,
      t,
      t,
    ],
  );
  logProjectActivity(input.project_id ?? null, 'todo', `新增待办「${input.title}」`, null, 'todo', id);
  return id;
}

export function updateTodo(
  id: string,
  patch: {
    title?: string;
    project_id?: string | null;
    note?: string | null;
    due_date?: string | null;
    assignee_id?: string | null;
    important?: number;
    start_date?: string | null;
    progress?: number | null;
    stage_id?: string | null;
    file_ref_id?: string | null;
  },
): void {
  // 待办换了所属项目时，自动解除原来的文件关联（文件属于旧项目）
  if (patch.project_id !== undefined && patch.file_ref_id === undefined) {
    const cur = get<{ project_id: string | null }>('SELECT project_id FROM todos WHERE id = ?', [id]);
    if (cur && (cur.project_id ?? null) !== (patch.project_id ?? null)) {
      patch = { ...patch, file_ref_id: null };
    }
  }
  const { sets, params } = buildPatch({ ...patch, updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE todos SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function toggleTodo(id: string, done: boolean): void {
  run('UPDATE todos SET done = ?, done_at = ?, updated_at = ? WHERE id = ?', [
    done ? 1 : 0,
    done ? nowIso() : null,
    nowIso(),
    id,
  ]);
  const row = get<{ project_id: string | null; title: string }>('SELECT project_id, title FROM todos WHERE id = ?', [id]);
  if (row?.project_id) {
    logProjectActivity(row.project_id, 'todo', done ? `完成待办「${row.title}」` : `重新打开待办「${row.title}」`, null, 'todo', id);
  }
}

export function deleteTodo(id: string): void {
  run('UPDATE todos SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
}

/** 文件待办汇总：ref_id -> {open, total} */
export function fileTodoCounts(projectId: string): Record<string, { open: number; total: number }> {
  const rows = all<{ file_ref_id: string; open_cnt: number; total_cnt: number }>(
    `SELECT file_ref_id,
            SUM(CASE WHEN done = 0 THEN 1 ELSE 0 END) AS open_cnt,
            COUNT(*) AS total_cnt
     FROM todos
     WHERE project_id = ? AND deleted_at IS NULL AND file_ref_id IS NOT NULL
     GROUP BY file_ref_id`,
    [projectId],
  );
  const out: Record<string, { open: number; total: number }> = {};
  for (const r of rows) {
    out[r.file_ref_id] = { open: Number(r.open_cnt ?? 0), total: Number(r.total_cnt ?? 0) };
  }
  return out;
}

/** 某个文件引用上的待办（未完成在前） */
export function listFileTodos(projectId: string, refId: string): TodoView[] {
  return all<TodoView>(
    `${TODO_SELECT} WHERE t.project_id = ? AND t.file_ref_id = ? AND t.deleted_at IS NULL
     ORDER BY t.done ASC, t.created_at ASC`,
    [projectId, refId],
  );
}

/** 给某个文件引用直接记一件待办 */
export function createFileTodo(projectId: string, refId: string, title: string, note: string | null = null): string {
  return createTodo({ title, project_id: projectId, file_ref_id: refId, note });
}

export function todoSummary(): { open: number; done: number; important: number; overdue: number } {
  const today = new Date().toISOString().slice(0, 10);
  const row = get<{ open: number; done: number; important: number; overdue: number }>(
    `SELECT
       SUM(CASE WHEN t.done = 0 THEN 1 ELSE 0 END) AS open,
       SUM(CASE WHEN t.done = 1 THEN 1 ELSE 0 END) AS done,
       SUM(CASE WHEN t.done = 0 AND t.important = 1 THEN 1 ELSE 0 END) AS important,
       SUM(CASE WHEN t.done = 0 AND t.due_date IS NOT NULL AND t.due_date < ?
                 AND (t.project_id IS NULL OR (p.id IS NOT NULL AND p.deal_status NOT IN ('lost','paused'))) THEN 1 ELSE 0 END) AS overdue
     FROM todos t
     LEFT JOIN projects p ON p.id = t.project_id AND p.deleted_at IS NULL
     WHERE t.deleted_at IS NULL`,
    [today],
  );
  return {
    open: Number(row?.open ?? 0),
    done: Number(row?.done ?? 0),
    important: Number(row?.important ?? 0),
    overdue: Number(row?.overdue ?? 0),
  };
}

export interface ReminderTodo {
  id: string;
  title: string;
  due_date: string;
  project_id: string | null;
  project_name: string | null;
}

/** 到期待办提醒：未完成、截止日期 <= 今天、且属于进行中项目（跟踪中/实施中）或个人待办；已暂停/已完结项目的旧待办不提醒 */
export function listDueReminderTodos(): ReminderTodo[] {
  const today = new Date().toISOString().slice(0, 10);
  return all<ReminderTodo>(
    `SELECT t.id, t.title, t.due_date, t.project_id, p.name AS project_name
     FROM todos t
     LEFT JOIN projects p ON p.id = t.project_id AND p.deleted_at IS NULL
     WHERE t.deleted_at IS NULL AND t.done = 0
       AND t.due_date IS NOT NULL AND t.due_date <= ?
       AND (t.project_id IS NULL OR (p.id IS NOT NULL AND p.deal_status NOT IN ('lost','paused')))
     ORDER BY t.due_date ASC, t.important DESC, t.created_at ASC
     LIMIT 50`,
    [today],
  );
}

// ============================================================
// 画布：主题 / 文件引用 / 颜色 / 备注 / 位置
// ============================================================

export function listTopics(projectId: string): Topic[] {
  return all<Topic>(
    'SELECT * FROM topics WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC',
    [projectId],
  );
}

export function createTopic(projectId: string, parentId: string | null, name: string, fixedId?: string): string {
  const id = fixedId || uid();
  const t = nowIso();
  const maxRow = get<{ m: number | null }>(
    'SELECT MAX(sort_order) AS m FROM topics WHERE project_id = ? AND parent_id IS ? AND deleted_at IS NULL',
    [projectId, parentId],
  );
  run(
    'INSERT INTO topics (id, project_id, parent_id, name, shared, sort_order, created_at, updated_at) VALUES (?,?,?,?,0,?,?,?)',
    [id, projectId, parentId, name, (maxRow?.m ?? 0) + 1, t, t],
  );
  return id;
}

export function renameTopic(id: string, name: string): void {
  run('UPDATE topics SET name = ?, updated_at = ? WHERE id = ?', [name, nowIso(), id]);
}

export function setTopicShared(id: string, shared: boolean): void {
  run('UPDATE topics SET shared = ?, updated_at = ? WHERE id = ?', [shared ? 1 : 0, nowIso(), id]);
}

/** 删除主题（软删除）：子主题和其中的文件引用上移一层，归到父主题（或收集箱） */
export function deleteTopic(id: string): void {
  const topic = get<Topic>('SELECT * FROM topics WHERE id = ? AND deleted_at IS NULL', [id]);
  if (!topic) return;
  const t = nowIso();
  run('UPDATE topics SET parent_id = ?, updated_at = ? WHERE parent_id = ? AND deleted_at IS NULL', [
    topic.parent_id,
    t,
    id,
  ]);
  run('UPDATE file_refs SET topic_id = ?, updated_at = ? WHERE topic_id = ? AND deleted_at IS NULL', [
    topic.parent_id,
    t,
    id,
  ]);
  run('UPDATE topics SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
}

export function listFileRefs(projectId: string): FileRef[] {
  return all<FileRef>(
    'SELECT * FROM file_refs WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC',
    [projectId],
  );
}

export interface FileRefInput {
  path: string;
  name: string;
  is_dir?: number;
  size?: number;
  modified?: number | null;
}

export function addFileRef(projectId: string, topicId: string | null, input: FileRefInput): string {
  const id = uid();
  const t = nowIso();
  const size = input.size ?? 0;
  const modified = input.modified ?? null;
  const maxRow = get<{ m: number | null }>(
    'SELECT MAX(sort_order) AS m FROM file_refs WHERE project_id = ? AND topic_id IS ? AND deleted_at IS NULL',
    [projectId, topicId],
  );
  run(
    `INSERT INTO file_refs (id, project_id, topic_id, path, name, is_dir, size, modified, fingerprint, sort_order, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      projectId,
      topicId,
      input.path,
      input.name,
      input.is_dir ?? 0,
      size,
      modified,
      fingerprintOf(input.name, size, modified),
      (maxRow?.m ?? 0) + 1,
      t,
      t,
    ],
  );
  logProjectActivity(projectId, 'file', `${input.is_dir ? '添加了文件夹' : '添加了资料'}「${input.name}」`, null, 'file_ref', id);
  return id;
}

export function updateFileRef(
  id: string,
  patch: {
    topic_id?: string | null;
    path?: string;
    name?: string;
    size?: number;
    modified?: number | null;
    fingerprint?: string | null;
    sort_order?: number;
    storage_path?: string | null;
    sha256?: string | null;
  },
): void {
  const { sets, params } = buildPatch({ ...patch, updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE file_refs SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

/**
 * 按给定顺序重排同一主题下的文件引用（拖动 / 上移下移）。
 * 只会重写传入的 ref id 的 sort_order，不在列表里的不变。
 */
export function reorderFileRefs(ids: string[]): void {
  const t = nowIso();
  ids.forEach((id, idx) => {
    run('UPDATE file_refs SET sort_order = ?, updated_at = ? WHERE id = ?', [idx + 1, t, id]);
  });
}

/** 一键编号：按当前顺序给主题下的文件重新写入 1..N，并标记该主题为已编号 */
export function renumberTopicFiles(projectId: string, topicId: string | null): number {
  const refs = all<{ id: string }>(
    'SELECT id FROM file_refs WHERE project_id = ? AND topic_id IS ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC',
    [projectId, topicId],
  );
  const t = nowIso();
  refs.forEach((r, idx) => {
    run('UPDATE file_refs SET sort_order = ?, updated_at = ? WHERE id = ?', [idx + 1, t, r.id]);
  });
  if (topicId) {
    run('UPDATE topics SET numbered = 1, updated_at = ? WHERE id = ?', [t, topicId]);
  }
  return refs.length;
}

export function setTopicNumbered(id: string, numbered: boolean): void {
  run('UPDATE topics SET numbered = ?, updated_at = ? WHERE id = ?', [numbered ? 1 : 0, nowIso(), id]);
}

export function deleteFileRef(id: string): void {
  const before = get<{ project_id: string; name: string }>('SELECT project_id, name FROM file_refs WHERE id = ?', [id]);
  const t = nowIso();
  run('UPDATE file_refs SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
  if (before) logProjectActivity(before.project_id, 'file', `删除了资料「${before.name}」`, null, 'file_ref', id);
  // 全文索引是本机缓存，可重建；待办上的 file_ref_id 保留（回收站恢复文件后关联自动恢复）
  run('DELETE FROM file_texts WHERE ref_id = ?', [id]);
}

export function getCanvasMeta(projectId: string): CanvasMeta {
  const colors: Record<string, string> = {};
  const notes: Record<string, string> = {};
  const positions: Record<string, { x: number; y: number }> = {};
  const collapsed: Record<string, boolean> = {};
  for (const row of all<{ node_key: string; color: string }>(
    'SELECT node_key, color FROM canvas_colors WHERE project_id = ? AND deleted_at IS NULL',
    [projectId],
  )) {
    colors[row.node_key] = row.color;
  }
  for (const row of all<{ node_key: string; note: string }>(
    'SELECT node_key, note FROM canvas_notes WHERE project_id = ? AND deleted_at IS NULL',
    [projectId],
  )) {
    notes[row.node_key] = row.note;
  }
  for (const row of all<{ node_key: string; x: number; y: number }>(
    'SELECT node_key, x, y FROM canvas_positions WHERE project_id = ? AND deleted_at IS NULL',
    [projectId],
  )) {
    positions[row.node_key] = { x: Number(row.x), y: Number(row.y) };
  }
  for (const row of all<{ node_key: string; collapsed: number }>(
    'SELECT node_key, collapsed FROM canvas_collapsed WHERE project_id = ? AND deleted_at IS NULL',
    [projectId],
  )) {
    collapsed[row.node_key] = !!row.collapsed;
  }
  return { colors, notes, positions, collapsed };
}

/** 设置「按类型收成列表」节点的折叠状态；传 null 恢复默认（收起） */
export function setCanvasCollapsed(projectId: string, nodeKey: string, collapsed: boolean | null): void {
  const t = nowIso();
  const existing = get<{ id: string }>(
    'SELECT id FROM canvas_collapsed WHERE project_id = ? AND node_key = ?',
    [projectId, nodeKey],
  );
  if (existing) {
    if (collapsed == null) {
      run('UPDATE canvas_collapsed SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, existing.id]);
    } else {
      run(
        'UPDATE canvas_collapsed SET collapsed = ?, deleted_at = NULL, updated_at = ? WHERE id = ?',
        [collapsed ? 1 : 0, t, existing.id],
      );
    }
    return;
  }
  if (collapsed == null) return;
  run(
    'INSERT INTO canvas_collapsed (id, project_id, node_key, collapsed, created_at, updated_at) VALUES (?,?,?,?,?,?)',
    [uid(), projectId, nodeKey, collapsed ? 1 : 0, t, t],
  );
}

/** 批量设置折叠状态（展开全部 / 收成列表） */
export function setCanvasCollapsedBatch(projectId: string, nodeKeys: string[], collapsed: boolean): void {
  for (const k of nodeKeys) setCanvasCollapsed(projectId, k, collapsed);
}

type MetaTable = 'canvas_colors' | 'canvas_notes' | 'canvas_positions';

/**
 * 按「项目 + 节点key」写节点元数据；如果之前被软删除过则复活同一条记录，避免唯一索引冲突。
 * 传 null 表示恢复默认（软删除）。
 */
export function setCanvasColor(projectId: string, nodeKey: string, color: string | null): void {
  const t = nowIso();
  const existing = get<{ id: string }>('SELECT id FROM canvas_colors WHERE project_id = ? AND node_key = ?', [
    projectId,
    nodeKey,
  ]);
  if (existing) {
    if (color == null) {
      run('UPDATE canvas_colors SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, existing.id]);
    } else {
      run('UPDATE canvas_colors SET color = ?, deleted_at = NULL, updated_at = ? WHERE id = ?', [color, t, existing.id]);
    }
    return;
  }
  if (color == null) return;
  run(
    'INSERT INTO canvas_colors (id, project_id, node_key, color, created_at, updated_at) VALUES (?,?,?,?,?,?)',
    [uid(), projectId, nodeKey, color, t, t],
  );
}

export function setCanvasNote(projectId: string, nodeKey: string, note: string | null): void {
  const t = nowIso();
  const existing = get<{ id: string }>('SELECT id FROM canvas_notes WHERE project_id = ? AND node_key = ?', [
    projectId,
    nodeKey,
  ]);
  const v = note && note.trim() ? note : null;
  if (existing) {
    if (v == null) {
      run('UPDATE canvas_notes SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, existing.id]);
    } else {
      run('UPDATE canvas_notes SET note = ?, deleted_at = NULL, updated_at = ? WHERE id = ?', [v, t, existing.id]);
    }
    return;
  }
  if (v == null) return;
  run(
    'INSERT INTO canvas_notes (id, project_id, node_key, note, created_at, updated_at) VALUES (?,?,?,?,?,?)',
    [uid(), projectId, nodeKey, v, t, t],
  );
}

export function setCanvasPosition(projectId: string, nodeKey: string, x: number, y: number): void {
  const t = nowIso();
  const existing = get<{ id: string }>('SELECT id FROM canvas_positions WHERE project_id = ? AND node_key = ?', [
    projectId,
    nodeKey,
  ]);
  if (existing) {
    run('UPDATE canvas_positions SET x = ?, y = ?, deleted_at = NULL, updated_at = ? WHERE id = ?', [x, y, t, existing.id]);
  } else {
    run(
      'INSERT INTO canvas_positions (id, project_id, node_key, x, y, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
      [uid(), projectId, nodeKey, x, y, t, t],
    );
  }
}

/** 重置画布布局：手动位置全部软删除，回到自动树形布局 */
export function resetCanvasPositions(projectId: string): void {
  const t = nowIso();
  run('UPDATE canvas_positions SET deleted_at = ?, updated_at = ? WHERE project_id = ? AND deleted_at IS NULL', [
    t,
    t,
    projectId,
  ]);
}

/** 清除指定节点的拖拽位置（重新排序后让节点跟随新的自动布局顺序） */
export function clearCanvasPositionsFor(projectId: string, nodeKeys: string[]): void {
  if (!nodeKeys.length) return;
  const t = nowIso();
  for (const k of nodeKeys) {
    run(
      'UPDATE canvas_positions SET deleted_at = ?, updated_at = ? WHERE project_id = ? AND node_key = ? AND deleted_at IS NULL',
      [t, t, projectId, k],
    );
  }
}

/**
 * 子项目画布继承主项目的「共享」主题（公共资料）。
 * 只取主项目里 shared=1 的主题及其所有后代主题、以及这些主题下的文件引用。
 * 返回值是只读数据，节点 key 加 `shared:` 前缀。
 */
export function listInheritedShared(projectId: string): { topics: Topic[]; refs: FileRef[] } {
  const proj = get<{ parent_id: string | null }>('SELECT parent_id FROM projects WHERE id = ? AND deleted_at IS NULL', [
    projectId,
  ]);
  if (!proj?.parent_id) return { topics: [], refs: [] };
  const parentTopics = all<Topic>(
    'SELECT * FROM topics WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC',
    [proj.parent_id],
  );
  const sharedRoots = parentTopics.filter((t) => t.shared === 1);
  if (!sharedRoots.length) return { topics: [], refs: [] };
  const include = new Set<string>(sharedRoots.map((t) => t.id));
  let changed = true;
  while (changed) {
    changed = false;
    for (const t of parentTopics) {
      if (t.parent_id && include.has(t.parent_id) && !include.has(t.id)) {
        include.add(t.id);
        changed = true;
      }
    }
  }
  const topics = parentTopics.filter((t) => include.has(t.id));
  const refs = all<FileRef>(
    'SELECT * FROM file_refs WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC',
    [proj.parent_id],
  ).filter((r) => r.topic_id && include.has(r.topic_id));
  return { topics, refs };
}

// ============================================================
// 同步层（本机 outbox 观察）
// ============================================================

export function outboxTotal(): number {
  return count('SELECT COUNT(*) AS c FROM sync_outbox');
}

export function listOutbox(limit = 100): OutboxRow[] {
  return all<OutboxRow>('SELECT tbl, row_id, extra, changed_at FROM sync_outbox ORDER BY changed_at DESC LIMIT ?', [limit]);
}

export function outboxTableStats(): Array<{ tbl: string; cnt: number }> {
  return all<{ tbl: string; cnt: number }>(
    'SELECT tbl, COUNT(*) AS cnt FROM sync_outbox GROUP BY tbl ORDER BY cnt DESC',
  );
}

/** 模拟「上传成功」：清空待上传队列。真正的云端同步会在上传成功后删除对应 outbox 记录。 */
export function clearOutbox(): void {
  run('DELETE FROM sync_outbox');
}

export function listLocalState(): Array<{ key: string; value: string }> {
  return all<{ key: string; value: string }>('SELECT key, value FROM local_state ORDER BY key ASC');
}

export function setLocalState(key: string, value: string): void {
  run('INSERT OR REPLACE INTO local_state (key, value) VALUES (?, ?)', [key, value]);
}

export function getLocalState(key: string): string | null {
  const row = get<{ value: string }>('SELECT value FROM local_state WHERE key = ?', [key]);
  return row ? row.value : null;
}

export function deleteLocalState(key: string): void {
  run('DELETE FROM local_state WHERE key = ?', [key]);
}

/** 读取一张表的全部行（同步模拟/调试用） */
export function listAllOf(tbl: string, limit = 200): Record<string, unknown>[] {
  const allowed = new Set([
    'stages', 'people', 'projects', 'project_members', 'todos', 'topics', 'file_refs',
    'version_groups', 'version_members', 'canvas_colors', 'canvas_notes', 'canvas_positions', 'canvas_collapsed',
    'file_texts', 'app_settings', 'quick_notes',
    'organizations', 'contacts', 'project_contacts', 'library_items', 'project_library',
    'knowledge_docs', 'project_reviews', 'review_participants', 'deliveries', 'delivery_items', 'web_links',
  ]);
  if (!allowed.has(tbl)) return [];
  return all<Record<string, unknown>>(`SELECT * FROM ${tbl} LIMIT ?`, [limit]);
}

// ============================================================
// 随手记（快速记下临时想到的事，纯文字）
// ============================================================

export function listQuickNotes(): QuickNote[] {
  return all<QuickNote>(
    'SELECT * FROM quick_notes WHERE deleted_at IS NULL ORDER BY (pinned_at IS NULL) ASC, pinned_at DESC, updated_at DESC',
  );
}

export function createQuickNote(content = '', color: string | null = null): string {
  const id = uid();
  const t = nowIso();
  run(
    'INSERT INTO quick_notes (id, content, color, created_at, updated_at) VALUES (?,?,?,?,?)',
    [id, content, color, t, t],
  );
  return id;
}

export function updateQuickNote(
  id: string,
  patch: { content?: string; color?: string | null; pinned_at?: string | null },
): void {
  const { sets, params } = buildPatch({ ...patch, updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE quick_notes SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function deleteQuickNote(id: string): void {
  run('UPDATE quick_notes SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
}

export function toggleQuickNotePin(id: string, pinned: boolean): void {
  run('UPDATE quick_notes SET pinned_at = ?, updated_at = ? WHERE id = ?', [
    pinned ? nowIso() : null,
    nowIso(),
    id,
  ]);
}

// ============================================================
// 版本组：同一份文档的多个版本归一组，标出「定稿」
// ============================================================

export function listVersionGroups(projectId: string): VersionGroup[] {
  const groups = all<Omit<VersionGroup, 'members'>>(
    'SELECT * FROM version_groups WHERE project_id = ? AND deleted_at IS NULL ORDER BY created_at ASC',
    [projectId],
  );
  const members = all<VersionMember>(
    'SELECT * FROM version_members WHERE project_id = ? AND deleted_at IS NULL ORDER BY created_at ASC',
    [projectId],
  );
  return groups.map((g) => ({ ...g, members: members.filter((m) => m.group_id === g.id) }));
}

export function createVersionGroup(projectId: string, name: string): string {
  const id = uid();
  const t = nowIso();
  run(
    'INSERT INTO version_groups (id, project_id, name, created_at, updated_at) VALUES (?,?,?,?,?)',
    [id, projectId, name, t, t],
  );
  return id;
}

export function renameVersionGroup(id: string, name: string): void {
  run('UPDATE version_groups SET name = ?, updated_at = ? WHERE id = ?', [name, nowIso(), id]);
}

/** 删除版本组（软删除，组内成员记录一起软删除；不碰电脑上的文件） */
export function deleteVersionGroup(id: string): void {
  const t = nowIso();
  run('UPDATE version_members SET deleted_at = ?, updated_at = ? WHERE group_id = ? AND deleted_at IS NULL', [t, t, id]);
  run('UPDATE version_groups SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
}

/** 把一条文件引用加入版本组；同一组内相同路径不重复添加，返回 null */
export function addVersionMember(
  groupId: string,
  projectId: string,
  ref: { path: string; name: string; size: number; modified: number | null; fingerprint: string | null },
): string | null {
  const dup = get<{ id: string }>(
    'SELECT id FROM version_members WHERE group_id = ? AND path = ? AND deleted_at IS NULL',
    [groupId, ref.path],
  );
  if (dup) return null;
  const id = uid();
  const t = nowIso();
  run(
    `INSERT INTO version_members (id, group_id, project_id, path, name, size, modified, fingerprint, status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?, 'draft', ?, ?)`,
    [id, groupId, projectId, ref.path, ref.name, ref.size, ref.modified, ref.fingerprint, t, t],
  );
  return id;
}

export function removeVersionMember(id: string): void {
  run('UPDATE version_members SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
}

/** 设置版本状态：每组最多一个定稿，标为定稿时把组内其他定稿改回草稿 */
export function setVersionMemberStatus(id: string, status: 'draft' | 'final' | 'archived'): void {
  const m = get<VersionMember>('SELECT * FROM version_members WHERE id = ? AND deleted_at IS NULL', [id]);
  if (!m) return;
  const t = nowIso();
  if (status === 'final') {
    run(
      "UPDATE version_members SET status = 'draft', updated_at = ? WHERE group_id = ? AND status = 'final' AND deleted_at IS NULL AND id <> ?",
      [t, m.group_id, id],
    );
  }
  run('UPDATE version_members SET status = ?, updated_at = ? WHERE id = ?', [status, t, id]);
}

// ============================================================
// 文件全文索引（file_texts，本机派生缓存）
// ============================================================

export function getFileText(refId: string): FileTextRecord | undefined {
  return get<FileTextRecord>('SELECT * FROM file_texts WHERE ref_id = ?', [refId]);
}

export function listFileTexts(projectId: string): FileTextRecord[] {
  return all<FileTextRecord>('SELECT * FROM file_texts WHERE project_id = ?', [projectId]);
}

export function setFileText(
  refId: string,
  projectId: string,
  input: {
    content: string;
    status: FileTextRecord['status'];
    message?: string | null;
    indexed_size: number | null;
    indexed_modified: number | null;
  },
  opts: { deferPersist?: boolean } = {},
): void {
  const t = nowIso();
  const write = opts.deferPersist ? runNoPersist : run;
  const existing = get<{ ref_id: string }>('SELECT ref_id FROM file_texts WHERE ref_id = ?', [refId]);
  if (existing) {
    write(
      `UPDATE file_texts SET project_id = ?, content = ?, status = ?, message = ?, indexed_size = ?, indexed_modified = ?, updated_at = ?
       WHERE ref_id = ?`,
      [projectId, input.content, input.status, input.message ?? null, input.indexed_size, input.indexed_modified, t, refId],
    );
  } else {
    write(
      `INSERT INTO file_texts (ref_id, project_id, content, status, message, indexed_size, indexed_modified, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [refId, projectId, input.content, input.status, input.message ?? null, input.indexed_size, input.indexed_modified, t, t],
    );
  }
}

/** 已成功建立全文索引的文件数（不加载正文，轻量） */
export function countIndexedFiles(projectId: string): number {
  return count("SELECT COUNT(*) AS c FROM file_texts WHERE project_id = ? AND status = 'ok'", [projectId]);
}

export function deleteFileText(refId: string): void {
  run('DELETE FROM file_texts WHERE ref_id = ?', [refId]);
}

/** 截取命中关键词前后的一小段文字，用于搜索结果摘要 */
export function snippetAround(text: string, rawQuery: string, radius = 32): string {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return text.slice(0, radius * 2);
  const idx = text.toLowerCase().indexOf(q);
  const start = Math.max(0, idx - radius);
  const end = Math.min(text.length, idx + q.length + radius);
  const seg = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${seg}${end < text.length ? '…' : ''}`;
}

/** 全文搜索：在已建立索引的文件正文里找，返回文件引用 + 摘要 */
export function searchFileContents(
  rawQuery: string,
  projectId?: string,
  limit = 20,
): Array<{ ref_id: string; name: string; path: string; project_id: string; pname: string; snippet: string }> {
  const q = rawQuery.trim();
  if (!q) return [];
  const like = `%${q}%`;
  const where = ['ft.status = \'ok\'', 'r.deleted_at IS NULL', 'p.deleted_at IS NULL', 'ft.content LIKE ?'];
  const params: Param[] = [like];
  if (projectId) {
    where.push('r.project_id = ?');
    params.push(projectId);
  }
  params.push(limit);
  const rows = all<{ ref_id: string; name: string; path: string; project_id: string; pname: string; content: string }>(
    `SELECT r.id AS ref_id, r.name, r.path, r.project_id, p.name AS pname, ft.content
     FROM file_texts ft
     JOIN file_refs r ON r.id = ft.ref_id
     JOIN projects p ON p.id = r.project_id
     WHERE ${where.join(' AND ')}
     ORDER BY r.updated_at DESC
     LIMIT ?`,
    params,
  );
  return rows.map((r) => ({
    ref_id: r.ref_id,
    name: r.name,
    path: r.path,
    project_id: r.project_id,
    pname: r.pname,
    snippet: snippetAround(r.content, q),
  }));
}

// ============================================================
// 全局搜索：跨 项目 / 主题 / 文件资料 / 待办 / 人员 / 随手记 / 画布备注
// ============================================================

function clip(s: string, max = 64): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max) + '…' : t;
}

export function searchAll(rawQuery: string): SearchGroup[] {
  const q = rawQuery.trim();
  if (!q) return [];
  const like = `%${q}%`;
  const groups: SearchGroup[] = [];

  // 项目
  const projects = all<{ id: string; name: string; code: string | null; client: string | null }>(
    `SELECT id, name, code, client FROM projects
     WHERE deleted_at IS NULL
       AND (name LIKE ? OR IFNULL(code, '') LIKE ? OR IFNULL(client, '') LIKE ? OR IFNULL(note, '') LIKE ? OR IFNULL(extra, '') LIKE ?)
     ORDER BY updated_at DESC LIMIT 8`,
    [like, like, like, like, like],
  );
  if (projects.length) {
    groups.push({
      label: '项目',
      hits: projects.map((p) => ({
        key: `project:${p.id}`,
        kind: 'project' as const,
        title: p.name,
        subtitle: [p.code, p.client].filter(Boolean).join(' · ') || '未编号',
        projectId: p.id,
      })),
    });
  }

  // 画布主题
  const topics = all<{ id: string; name: string; project_id: string; pname: string }>(
    `SELECT t.id, t.name, t.project_id, p.name AS pname
     FROM topics t JOIN projects p ON p.id = t.project_id AND p.deleted_at IS NULL
     WHERE t.deleted_at IS NULL AND t.name LIKE ?
     ORDER BY t.updated_at DESC LIMIT 8`,
    [like],
  );
  if (topics.length) {
    groups.push({
      label: '画布主题',
      hits: topics.map((t) => ({
        key: `topic:${t.id}`,
        kind: 'topic' as const,
        title: t.name,
        subtitle: t.pname,
        projectId: t.project_id,
        nodeKey: `topic:${t.id}`,
      })),
    });
  }

  // 文件资料（名称 / 路径）
  const refs = all<{ id: string; name: string; path: string; project_id: string; pname: string }>(
    `SELECT r.id, r.name, r.path, r.project_id, p.name AS pname
     FROM file_refs r JOIN projects p ON p.id = r.project_id AND p.deleted_at IS NULL
     WHERE r.deleted_at IS NULL AND (r.name LIKE ? OR r.path LIKE ?)
     ORDER BY r.updated_at DESC LIMIT 10`,
    [like, like],
  );
  if (refs.length) {
    groups.push({
      label: '文件资料',
      hits: refs.map((r) => ({
        key: `ref:${r.id}`,
        kind: 'ref' as const,
        title: r.name,
        subtitle: `${r.pname} · ${r.path}`,
        projectId: r.project_id,
        nodeKey: `ref:${r.id}`,
      })),
    });
  }

  // 文件内容（全文索引）：PDF / Word / Excel / PPT / DXF / 文本里的正文
  const contentHits = searchFileContents(q, undefined, 10);
  if (contentHits.length) {
    groups.push({
      label: '文件内容',
      hits: contentHits.map((h) => ({
        key: `refContent:${h.ref_id}`,
        kind: 'ref' as const,
        title: h.name,
        subtitle: `${h.pname} · 内容：${h.snippet}`,
        projectId: h.project_id,
        nodeKey: `ref:${h.ref_id}`,
      })),
    });
  }

  // 待办
  const todos = all<{ id: string; title: string; project_id: string | null; pname: string | null }>(
    `SELECT t.id, t.title, t.project_id, p.name AS pname
     FROM todos t LEFT JOIN projects p ON p.id = t.project_id AND p.deleted_at IS NULL
     WHERE t.deleted_at IS NULL AND (t.title LIKE ? OR IFNULL(t.note, '') LIKE ?)
     ORDER BY t.updated_at DESC LIMIT 8`,
    [like, like],
  );
  if (todos.length) {
    groups.push({
      label: '待办',
      hits: todos.map((t) => ({
        key: `todo:${t.id}`,
        kind: 'todo' as const,
        title: t.title,
        subtitle: t.pname ?? '个人待办',
        projectId: t.project_id,
        todoId: t.id,
      })),
    });
  }

  // 人员
  const people = all<{ id: string; name: string; phone: string | null; email: string | null; note: string | null }>(
    `SELECT id, name, phone, email, note FROM people
     WHERE deleted_at IS NULL
       AND (name LIKE ? OR IFNULL(phone, '') LIKE ? OR IFNULL(email, '') LIKE ? OR IFNULL(note, '') LIKE ?)
     ORDER BY name ASC LIMIT 6`,
    [like, like, like, like],
  );
  if (people.length) {
    groups.push({
      label: '人员',
      hits: people.map((p) => ({
        key: `person:${p.id}`,
        kind: 'person' as const,
        title: p.name,
        subtitle: [p.phone, p.email, p.note].filter(Boolean).join(' · '),
      })),
    });
  }

  // 随手记
  const qnotes = all<{ id: string; content: string }>(
    'SELECT id, content FROM quick_notes WHERE deleted_at IS NULL AND content LIKE ? ORDER BY updated_at DESC LIMIT 6',
    [like],
  );
  if (qnotes.length) {
    groups.push({
      label: '随手记',
      hits: qnotes.map((n) => ({
        key: `quickNote:${n.id}`,
        kind: 'quickNote' as const,
        title: clip(n.content) || '（空便签）',
        subtitle: '随手记',
        noteId: n.id,
      })),
    });
  }

  // 画布备注
  const cnotes = all<{
    id: string;
    project_id: string;
    node_key: string;
    note: string;
    pname: string;
  }>(
    `SELECT n.id, n.project_id, n.node_key, n.note, p.name AS pname
     FROM canvas_notes n JOIN projects p ON p.id = n.project_id AND p.deleted_at IS NULL
     WHERE n.deleted_at IS NULL AND n.note LIKE ?
     ORDER BY n.updated_at DESC LIMIT 6`,
    [like],
  );
  if (cnotes.length) {
    const hits = cnotes.map((n) => {
      let label = '画布';
      let nodeKey: string | undefined = n.node_key;
      if (n.node_key === 'project') {
        label = n.pname;
        nodeKey = undefined;
      } else if (n.node_key === 'inbox') {
        label = '收集箱';
      } else if (n.node_key.startsWith('topic:')) {
        const t = get<{ name: string }>('SELECT name FROM topics WHERE id = ? AND deleted_at IS NULL', [
          n.node_key.slice(6),
        ]);
        label = t?.name ?? '主题';
      } else if (n.node_key.startsWith('ref:')) {
        const r = get<{ name: string }>('SELECT name FROM file_refs WHERE id = ? AND deleted_at IS NULL', [
          n.node_key.slice(4),
        ]);
        label = r?.name ?? '文件';
      } else if (n.node_key.startsWith('shared:topic:')) {
        const t = get<{ name: string }>('SELECT name FROM topics WHERE id = ? AND deleted_at IS NULL', [
          n.node_key.slice(13),
        ]);
        label = t?.name ?? '公共主题';
      } else if (n.node_key.startsWith('shared:ref:')) {
        const r = get<{ name: string }>('SELECT name FROM file_refs WHERE id = ? AND deleted_at IS NULL', [
          n.node_key.slice(11),
        ]);
        label = r?.name ?? '公共文件';
      }
      return {
        key: `canvasNote:${n.id}`,
        kind: 'canvasNote' as const,
        title: label,
        subtitle: `备注：${clip(n.note)} · ${n.pname}`,
        projectId: n.project_id,
        nodeKey,
      };
    });
    groups.push({ label: '画布备注', hits });
  }

  // 版本组
  const vgs = all<{ id: string; name: string; project_id: string; pname: string }>(
    `SELECT g.id, g.name, g.project_id, p.name AS pname
     FROM version_groups g JOIN projects p ON p.id = g.project_id AND p.deleted_at IS NULL
     WHERE g.deleted_at IS NULL AND g.name LIKE ?
     ORDER BY g.updated_at DESC LIMIT 5`,
    [like],
  );
  if (vgs.length) {
    groups.push({
      label: '版本组',
      hits: vgs.map((g) => ({
        key: `version:${g.id}`,
        kind: 'topic' as const,
        title: g.name,
        subtitle: `${g.pname} · 版本组（打开项目资料）`,
        projectId: g.project_id,
      })),
    });
  }


  // 通讯录（外部联系人）
  const cts = all<{ id: string; name: string; title: string | null; phone: string | null; email: string | null; wechat: string | null; org_name: string | null }>(
    `SELECT c.id, c.name, c.title, c.phone, c.email, c.wechat, o.name AS org_name
     FROM contacts c LEFT JOIN organizations o ON o.id = c.org_id AND o.deleted_at IS NULL
     WHERE c.deleted_at IS NULL
       AND (c.name LIKE ? OR IFNULL(c.phone, '') LIKE ? OR IFNULL(c.tel, '') LIKE ? OR IFNULL(c.email, '') LIKE ?
            OR IFNULL(c.wechat, '') LIKE ? OR IFNULL(c.title, '') LIKE ? OR IFNULL(c.note, '') LIKE ? OR IFNULL(o.name, '') LIKE ?)
     ORDER BY c.name ASC LIMIT 6`,
    [like, like, like, like, like, like, like, like],
  );
  if (cts.length) {
    groups.push({
      label: '通讯录',
      hits: cts.map((c) => ({
        key: `contact:${c.id}`,
        kind: 'contact' as const,
        title: c.name,
        subtitle: [c.org_name ?? '未归单位', c.title, c.phone].filter(Boolean).join(' · '),
        contactId: c.id,
      })),
    });
  }

  // 资料库
  const libs = all<{ id: string; code: string | null; title: string; category: string; sub_category: string | null; status: string; issuer: string | null }>(
    `SELECT id, code, title, category, sub_category, status, issuer FROM library_items
     WHERE deleted_at IS NULL
       AND (title LIKE ? OR IFNULL(code, '') LIKE ? OR IFNULL(issuer, '') LIKE ? OR IFNULL(note, '') LIKE ?
            OR IFNULL(region, '') LIKE ? OR IFNULL(tags, '') LIKE ? OR IFNULL(sub_category, '') LIKE ?)
     ORDER BY (status = 'current') DESC, code ASC LIMIT 8`,
    [like, like, like, like, like, like, like],
  );
  if (libs.length) {
    const STATUS_LABEL: Record<string, string> = { current: '现行', abolished: '已废止', replaced: '被替代' };
    groups.push({
      label: '资料库',
      hits: libs.map((l) => ({
        key: `library:${l.id}`,
        kind: 'library' as const,
        title: `${l.code ? l.code + ' ' : ''}${l.title}`,
        subtitle: [l.category, l.sub_category, STATUS_LABEL[l.status] ?? l.status, l.issuer].filter(Boolean).join(' · '),
        libraryId: l.id,
      })),
    });
  }


  // 知识库
  const docs = all<{ id: string; title: string; content_text: string }>(
    `SELECT id, title, content_text FROM knowledge_docs
     WHERE deleted_at IS NULL AND (title LIKE ? OR IFNULL(content_text, '') LIKE ?)
     ORDER BY updated_at DESC LIMIT 6`,
    [like, like],
  );
  if (docs.length) {
    groups.push({
      label: '知识库',
      hits: docs.map((d) => ({
        key: `doc:${d.id}`,
        kind: 'doc' as const,
        title: d.title || '未命名文档',
        subtitle: clip(d.content_text || '空文档', 60),
        docId: d.id,
      })),
    });
  }

  // 画布网址引用
  const wlinks = all<{ id: string; title: string; url: string; project_id: string; pname: string }>(
    `SELECT w.id, w.title, w.url, w.project_id, p.name AS pname
     FROM web_links w JOIN projects p ON p.id = w.project_id AND p.deleted_at IS NULL
     WHERE w.deleted_at IS NULL AND (w.title LIKE ? OR w.url LIKE ? OR IFNULL(w.note, '') LIKE ?)
     ORDER BY w.updated_at DESC LIMIT 6`,
    [like, like, like],
  );
  if (wlinks.length) {
    groups.push({
      label: '网址引用',
      hits: wlinks.map((w) => ({
        key: `weblink:${w.id}`,
        kind: 'link' as const,
        title: w.title || w.url,
        subtitle: `${w.pname} · ${w.url}`,
        projectId: w.project_id,
        nodeKey: `link:${w.id}`,
        webLinkId: w.id,
      })),
    });
  }

  return groups;
}

// ============================================================
// 应用设置（键值对 JSON/TEXT，参与同步）
// ============================================================

export function getAppSetting(key: string): string | null {
  const row = get<{ value: string }>('SELECT value FROM app_settings WHERE key = ? AND deleted_at IS NULL', [key]);
  return row ? row.value : null;
}

export function setAppSetting(key: string, value: string): void {
  const existing = get<{ key: string }>('SELECT key FROM app_settings WHERE key = ?', [key]);
  const t = nowIso();
  if (existing) {
    run('UPDATE app_settings SET value = ?, deleted_at = NULL, updated_at = ? WHERE key = ?', [value, t, key]);
  } else {
    run('INSERT INTO app_settings (key, value, created_at, updated_at) VALUES (?,?,?,?)', [key, value, t, t]);
  }
}

export function getTiandituKey(): string {
  return getAppSetting('tiandituKey') ?? '';
}

// ============================================================
// 通讯录：单位 / 外部联系人 / 项目联系人
// ============================================================

function parseJsonArray(s: string | null | undefined): string[] {
  if (!s) return [];
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

export function listOrganizations(): OrganizationView[] {
  return all<OrganizationView>(
    `SELECT o.*, (SELECT COUNT(*) FROM contacts c WHERE c.org_id = o.id AND c.deleted_at IS NULL) AS contact_count
     FROM organizations o WHERE o.deleted_at IS NULL ORDER BY o.name ASC`,
  );
}

export function createOrganization(name: string, note: string | null = null): string {
  const id = uid();
  const t = nowIso();
  run('INSERT INTO organizations (id, name, note, created_at, updated_at) VALUES (?,?,?,?,?)', [id, name, note, t, t]);
  return id;
}

export function updateOrganization(id: string, patch: { name?: string; note?: string | null }): void {
  const { sets, params } = buildPatch({ ...patch, updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE organizations SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function deleteOrganization(id: string): void {
  // 单位软删除后，该单位下的联系人变成「未归单位」（联系人本身不删）
  run('UPDATE organizations SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
}

export interface ContactFilter {
  search?: string;
  orgId?: string; // 'all' | 'none' | organization id
}

export function listContacts(filter: ContactFilter = {}): ContactView[] {
  const where: string[] = ['c.deleted_at IS NULL'];
  const params: Param[] = [];
  if (filter.orgId === 'none') {
    where.push('(c.org_id IS NULL OR o.id IS NULL)');
  } else if (filter.orgId && filter.orgId !== 'all') {
    where.push('c.org_id = ?');
    params.push(filter.orgId);
  }
  if (filter.search && filter.search.trim()) {
    const q = `%${filter.search.trim()}%`;
    where.push(
      `(c.name LIKE ? OR IFNULL(c.phone, '') LIKE ? OR IFNULL(c.tel, '') LIKE ? OR IFNULL(c.email, '') LIKE ?
        OR IFNULL(c.wechat, '') LIKE ? OR IFNULL(c.title, '') LIKE ? OR IFNULL(c.note, '') LIKE ? OR IFNULL(o.name, '') LIKE ?)`,
    );
    params.push(q, q, q, q, q, q, q, q);
  }
  return all<ContactView>(
    `SELECT c.*, o.name AS org_name FROM contacts c
     LEFT JOIN organizations o ON o.id = c.org_id AND o.deleted_at IS NULL
     WHERE ${where.join(' AND ')} ORDER BY c.name ASC`,
    params,
  );
}

export interface ContactInput {
  name: string;
  org_id?: string | null;
  title?: string | null;
  phone?: string | null;
  tel?: string | null;
  email?: string | null;
  wechat?: string | null;
  note?: string | null;
}

export function createContact(input: ContactInput): string {
  const id = uid();
  const t = nowIso();
  run(
    `INSERT INTO contacts (id, name, org_id, title, phone, tel, email, wechat, note, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      input.name,
      input.org_id ?? null,
      input.title ?? null,
      input.phone ?? null,
      input.tel ?? null,
      input.email ?? null,
      input.wechat ?? null,
      input.note ?? null,
      t,
      t,
    ],
  );
  return id;
}

export function updateContact(id: string, patch: Partial<ContactInput>): void {
  const { sets, params } = buildPatch({ ...patch, updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE contacts SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function deleteContact(id: string): void {
  run('UPDATE contacts SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
}

export function listProjectContacts(projectId: string): ProjectContactView[] {
  const rows = all<{
    id: string;
    project_id: string;
    contact_id: string;
    roles: string;
    note: string | null;
    name: string;
    org_name: string | null;
    title: string | null;
    phone: string | null;
    email: string | null;
    wechat: string | null;
  }>(
    `SELECT pc.id, pc.project_id, pc.contact_id, pc.roles, pc.note,
            c.name, o.name AS org_name, c.title, c.phone, c.email, c.wechat
     FROM project_contacts pc
     JOIN contacts c ON c.id = pc.contact_id AND c.deleted_at IS NULL
     LEFT JOIN organizations o ON o.id = c.org_id AND o.deleted_at IS NULL
     WHERE pc.project_id = ? AND pc.deleted_at IS NULL
     ORDER BY pc.sort_order ASC, pc.created_at ASC`,
    [projectId],
  );
  return rows.map((r) => ({ ...r, roles: parseJsonArray(r.roles) }));
}

export function addProjectContact(projectId: string, contactId: string, roles: string[], note: string | null): void {
  const existing = get<{ id: string }>(
    'SELECT id FROM project_contacts WHERE project_id = ? AND contact_id = ?',
    [projectId, contactId],
  );
  const t = nowIso();
  if (existing) {
    run(
      'UPDATE project_contacts SET roles = ?, note = ?, deleted_at = NULL, updated_at = ? WHERE id = ?',
      [JSON.stringify(roles), note, t, existing.id],
    );
  } else {
    run(
      `INSERT INTO project_contacts (id, project_id, contact_id, roles, note, sort_order, created_at, updated_at)
       VALUES (?,?,?,?,?,0,?,?)`,
      [uid(), projectId, contactId, JSON.stringify(roles), note, t, t],
    );
  }
}

export function updateProjectContact(id: string, patch: { roles?: string[]; note?: string | null }): void {
  const p: Record<string, unknown> = {};
  if (patch.roles !== undefined) p.roles = JSON.stringify(patch.roles);
  if (patch.note !== undefined) p.note = patch.note;
  const { sets, params } = buildPatch({ ...p, updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE project_contacts SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function removeProjectContact(id: string): void {
  run('UPDATE project_contacts SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
}

// ============================================================
// 资料库：规范、标准、数据文档 + 项目依据
// ============================================================

export interface LibraryFilter {
  search?: string;
  category?: string;
  subCategory?: string;
  status?: string;
}

export function listLibraryItems(filter: LibraryFilter = {}): LibraryItemView[] {
  const where: string[] = ['l.deleted_at IS NULL'];
  const params: Param[] = [];
  if (filter.category && filter.category !== 'all') {
    where.push('l.category = ?');
    params.push(filter.category);
  }
  if (filter.subCategory && filter.subCategory !== 'all') {
    where.push('l.sub_category = ?');
    params.push(filter.subCategory);
  }
  if (filter.status && filter.status !== 'all') {
    where.push('l.status = ?');
    params.push(filter.status);
  }
  if (filter.search && filter.search.trim()) {
    const q = `%${filter.search.trim()}%`;
    where.push(
      `(l.title LIKE ? OR IFNULL(l.code, '') LIKE ? OR IFNULL(l.issuer, '') LIKE ? OR IFNULL(l.note, '') LIKE ?
        OR IFNULL(l.region, '') LIKE ? OR IFNULL(l.tags, '') LIKE ? OR IFNULL(l.sub_category, '') LIKE ?)`,
    );
    params.push(q, q, q, q, q, q, q);
  }
  const rows = all<LibraryItemView>(
    `SELECT l.*, r.title AS replaced_by_title, r.code AS replaced_by_code,
       (SELECT COUNT(*) FROM project_library pl WHERE pl.item_id = l.id AND pl.deleted_at IS NULL) AS project_count
     FROM library_items l
     LEFT JOIN library_items r ON r.id = l.replaced_by AND r.deleted_at IS NULL
     WHERE ${where.join(' AND ')}
     ORDER BY (l.status = 'current') DESC, IFNULL(l.code, l.title) ASC`,
    params,
  );
  return rows.map((r) => ({ ...r, tags_arr: parseJsonArray(r.tags) }));
}

export function getLibraryItem(id: string): LibraryItemView | undefined {
  const row = get<LibraryItemView>(
    `SELECT l.*, r.title AS replaced_by_title, r.code AS replaced_by_code,
       (SELECT COUNT(*) FROM project_library pl WHERE pl.item_id = l.id AND pl.deleted_at IS NULL) AS project_count
     FROM library_items l
     LEFT JOIN library_items r ON r.id = l.replaced_by AND r.deleted_at IS NULL
     WHERE l.id = ? AND l.deleted_at IS NULL`,
    [id],
  );
  return row ? { ...row, tags_arr: parseJsonArray(row.tags) } : undefined;
}

export interface LibraryItemInput {
  code?: string | null;
  title: string;
  category?: string;
  sub_category?: string | null;
  status?: 'current' | 'abolished' | 'replaced';
  replaced_by?: string | null;
  issuer?: string | null;
  effective_date?: string | null;
  region?: string | null;
  tags?: string[];
  note?: string | null;
  file_path?: string | null;
  file_name?: string | null;
  file_size?: number | null;
  fingerprint?: string | null;
  storage_path?: string | null;
  sha256?: string | null;
}

function libraryFields(input: Partial<LibraryItemInput>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (input.code !== undefined) out.code = input.code;
  if (input.title !== undefined) out.title = input.title;
  if (input.category !== undefined) out.category = input.category;
  if (input.sub_category !== undefined) out.sub_category = input.sub_category;
  if (input.status !== undefined) out.status = input.status;
  if (input.replaced_by !== undefined) out.replaced_by = input.replaced_by;
  if (input.issuer !== undefined) out.issuer = input.issuer;
  if (input.effective_date !== undefined) out.effective_date = input.effective_date;
  if (input.region !== undefined) out.region = input.region;
  if (input.tags !== undefined) out.tags = JSON.stringify(input.tags);
  if (input.note !== undefined) out.note = input.note;
  if (input.file_path !== undefined) out.file_path = input.file_path;
  if (input.file_name !== undefined) out.file_name = input.file_name;
  if (input.file_size !== undefined) out.file_size = input.file_size;
  if (input.fingerprint !== undefined) out.fingerprint = input.fingerprint;
  if (input.storage_path !== undefined) out.storage_path = input.storage_path;
  if (input.sha256 !== undefined) out.sha256 = input.sha256;
  return out;
}

export function createLibraryItem(input: LibraryItemInput): string {
  const id = uid();
  const t = nowIso();
  run(
    `INSERT INTO library_items (id, code, title, category, sub_category, status, replaced_by, issuer, effective_date, region, tags, note,
       file_path, file_name, file_size, fingerprint, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      input.code ?? null,
      input.title,
      input.category ?? '其他资料',
      input.sub_category ?? null,
      input.status ?? 'current',
      input.replaced_by ?? null,
      input.issuer ?? null,
      input.effective_date ?? null,
      input.region ?? null,
      JSON.stringify(input.tags ?? []),
      input.note ?? null,
      input.file_path ?? null,
      input.file_name ?? null,
      input.file_size ?? null,
      input.fingerprint ?? null,
      t,
      t,
    ],
  );
  return id;
}

export function updateLibraryItem(id: string, patch: Partial<LibraryItemInput>): void {
  const { sets, params } = buildPatch({ ...libraryFields(patch), updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE library_items SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function deleteLibraryItem(id: string): void {
  const t = nowIso();
  run('UPDATE project_library SET deleted_at = ?, updated_at = ? WHERE item_id = ? AND deleted_at IS NULL', [t, t, id]);
  run('UPDATE library_items SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
}

export function listLibraryCategories(): string[] {
  return all<{ category: string }>(
    'SELECT DISTINCT category FROM library_items WHERE deleted_at IS NULL ORDER BY category ASC',
  ).map((r) => r.category);
}

export function listLibrarySubCategories(category?: string): string[] {
  const rows = category
    ? all<{ sub_category: string | null }>(
        "SELECT DISTINCT sub_category FROM library_items WHERE deleted_at IS NULL AND sub_category IS NOT NULL AND sub_category <> '' AND category = ? ORDER BY sub_category ASC",
        [category],
      )
    : all<{ sub_category: string | null }>(
        "SELECT DISTINCT sub_category FROM library_items WHERE deleted_at IS NULL AND sub_category IS NOT NULL AND sub_category <> '' ORDER BY sub_category ASC",
      );
  return rows.map((r) => r.sub_category ?? '').filter(Boolean);
}

export function listProjectLibrary(projectId: string): ProjectLibraryView[] {
  return all<ProjectLibraryView>(
    `SELECT pl.id, pl.project_id, pl.item_id, pl.note, pl.sort_order, pl.created_at,
            l.code, l.title, l.category, l.sub_category, l.status, l.replaced_by, l.issuer, l.effective_date, l.region,
            l.note AS item_note, l.file_path, l.file_name, l.file_size, l.storage_path, l.sha256
     FROM project_library pl
     JOIN library_items l ON l.id = pl.item_id AND l.deleted_at IS NULL
     WHERE pl.project_id = ? AND pl.deleted_at IS NULL
     ORDER BY pl.sort_order ASC, pl.created_at ASC`,
    [projectId],
  );
}

export function addProjectLibrary(projectId: string, itemId: string, note: string | null = null): void {
  const existing = get<{ id: string }>(
    'SELECT id FROM project_library WHERE project_id = ? AND item_id = ?',
    [projectId, itemId],
  );
  const t = nowIso();
  if (existing) {
    run(
      'UPDATE project_library SET note = ?, deleted_at = NULL, updated_at = ? WHERE id = ?',
      [note, t, existing.id],
    );
  } else {
    run(
      `INSERT INTO project_library (id, project_id, item_id, note, sort_order, created_at, updated_at)
       VALUES (?,?,?,?,0,?,?)`,
      [uid(), projectId, itemId, note, t, t],
    );
  }
}

export function updateProjectLibraryNote(linkId: string, note: string | null): void {
  run('UPDATE project_library SET note = ?, updated_at = ? WHERE id = ?', [note, nowIso(), linkId]);
}

export function removeProjectLibrary(linkId: string): void {
  run('UPDATE project_library SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), linkId]);
}

// 兼容：给工具/调试用（返回库条目原始类型）
export type { LibraryItem, Organization, Contact };

// ============================================================
// 项目自定义字段（字段定义存 app_settings.projectFields，值存 projects.extra）
// ============================================================

export function getProjectFieldDefs(): ProjectFieldDef[] {
  const raw = getAppSetting('projectFields');
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((x) => x && x.id && x.name)
      .map((x) => ({
        id: String(x.id),
        name: String(x.name),
        kind: (['text', 'number', 'date', 'select'].includes(x.kind) ? x.kind : 'text') as ProjectFieldDef['kind'],
        options: Array.isArray(x.options) ? x.options.map((o: unknown) => String(o)) : [],
      }));
  } catch {
    return [];
  }
}

export function setProjectFieldDefs(defs: ProjectFieldDef[]): void {
  setAppSetting('projectFields', JSON.stringify(defs));
}

export function parseProjectExtra(extra: string | null | undefined): Record<string, string> {
  if (!extra) return {};
  try {
    const v = JSON.parse(extra);
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const out: Record<string, string> = {};
      for (const [k, val] of Object.entries(v)) out[k] = val == null ? '' : String(val);
      return out;
    }
  } catch {
    /* ignore */
  }
  return {};
}

export function saveProjectExtra(projectId: string, extra: Record<string, string>): void {
  updateProject(projectId, { extra: JSON.stringify(extra) });
}

// ============================================================
// 知识库：可嵌套文档（Markdown 正文 + 纯文本搜索）
// ============================================================

export function listKnowledgeDocs(): KnowledgeDoc[] {
  return all<KnowledgeDoc>(
    'SELECT * FROM knowledge_docs WHERE deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC',
  );
}

export function getKnowledgeDoc(id: string): KnowledgeDoc | undefined {
  return get<KnowledgeDoc>('SELECT * FROM knowledge_docs WHERE id = ? AND deleted_at IS NULL', [id]);
}

function stripMarkdownToText(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~\-|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function createKnowledgeDoc(parentId: string | null, title = '未命名文档'): string {
  const id = uid();
  const t = nowIso();
  const maxRow = get<{ m: number | null }>(
    'SELECT MAX(sort_order) AS m FROM knowledge_docs WHERE parent_id IS ? AND deleted_at IS NULL',
    [parentId],
  );
  run(
    `INSERT INTO knowledge_docs (id, parent_id, title, icon, content, content_text, sort_order, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [id, parentId, title, '📄', '', '', (maxRow?.m ?? 0) + 1, t, t],
  );
  return id;
}

export function updateKnowledgeDoc(
  id: string,
  patch: { title?: string; content?: string; icon?: string | null },
): void {
  const p: Record<string, unknown> = {};
  if (patch.title !== undefined) p.title = patch.title;
  if (patch.icon !== undefined) p.icon = patch.icon;
  if (patch.content !== undefined) {
    p.content = patch.content;
    p.content_text = stripMarkdownToText(patch.content);
  }
  const { sets, params } = buildPatch({ ...p, updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE knowledge_docs SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

/** 删除文档（软删除，含所有后代文档） */
export function deleteKnowledgeDoc(id: string): void {
  const docs = listKnowledgeDocs();
  const toDelete = new Set<string>([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const d of docs) {
      if (d.parent_id && toDelete.has(d.parent_id) && !toDelete.has(d.id)) {
        toDelete.add(d.id);
        changed = true;
      }
    }
  }
  const t = nowIso();
  for (const docId of toDelete) {
    run('UPDATE knowledge_docs SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, docId]);
  }
}

// ============================================================
// 项目审查（局审 / 部审 / 发改委审查 / 专家评审会…）
// ============================================================

export interface ReviewInput {
  level: string;
  stage_id?: string | null;
  status?: Review['status'];
  review_date?: string | null;
  location?: string | null;
  opinion?: string | null;
}

export function listReviews(projectId: string): ReviewView[] {
  const reviews = all<Review & { stage_name?: string | null }>(
    `SELECT r.*, s.name AS stage_name
     FROM project_reviews r
     LEFT JOIN stages s ON s.id = r.stage_id AND s.deleted_at IS NULL
     WHERE r.project_id = ? AND r.deleted_at IS NULL
     ORDER BY (r.review_date IS NULL) ASC, r.review_date ASC, r.created_at ASC`,
    [projectId],
  );
  const rows = all<{
    id: string;
    review_id: string;
    contact_id: string | null;
    person_id: string | null;
    roles: string;
    note: string | null;
    contact_name: string | null;
    contact_title: string | null;
    contact_org: string | null;
    person_name: string | null;
  }>(
    `SELECT rp.id, rp.review_id, rp.contact_id, rp.person_id, rp.roles, rp.note,
            c.name AS contact_name, c.title AS contact_title, o.name AS contact_org, p.name AS person_name
     FROM review_participants rp
     LEFT JOIN contacts c ON c.id = rp.contact_id AND c.deleted_at IS NULL
     LEFT JOIN organizations o ON o.id = c.org_id AND o.deleted_at IS NULL
     LEFT JOIN people p ON p.id = rp.person_id AND p.deleted_at IS NULL
     WHERE rp.deleted_at IS NULL
       AND rp.review_id IN (SELECT id FROM project_reviews WHERE project_id = ? AND deleted_at IS NULL)
     ORDER BY rp.sort_order ASC, rp.created_at ASC`,
    [projectId],
  );
  const participants: ReviewParticipantView[] = rows.map((r) => {
    const isContact = !!r.contact_id;
    return {
      id: r.id,
      review_id: r.review_id,
      kind: isContact ? 'contact' : 'person',
      target_id: (isContact ? r.contact_id : r.person_id) ?? '',
      name: (isContact ? r.contact_name : r.person_name) ?? '（已删除）',
      org_name: isContact ? r.contact_org : null,
      title: isContact ? r.contact_title : null,
      roles: parseJsonArray(r.roles),
      note: r.note,
    };
  });
  return reviews.map((r) => ({ ...r, participants: participants.filter((p) => p.review_id === r.id) }));
}

export function createReview(projectId: string, input: ReviewInput): string {
  const id = uid();
  const t = nowIso();
  run(
    `INSERT INTO project_reviews (id, project_id, stage_id, level, status, review_date, location, opinion, sort_order, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,0,?,?)`,
    [
      id,
      projectId,
      input.stage_id ?? null,
      input.level,
      input.status ?? 'pending',
      input.review_date ?? null,
      input.location ?? null,
      input.opinion ?? null,
      t,
      t,
    ],
  );
  logProjectActivity(projectId, 'review', `新增审查「${input.level}」`, null, 'review', id);
  return id;
}

export function updateReview(id: string, patch: Partial<ReviewInput>): void {
  const { sets, params } = buildPatch({ ...patch, updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE project_reviews SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function deleteReview(id: string): void {
  const t = nowIso();
  run('UPDATE review_participants SET deleted_at = ?, updated_at = ? WHERE review_id = ? AND deleted_at IS NULL', [t, t, id]);
  run('UPDATE project_reviews SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
}

export function addReviewParticipant(
  reviewId: string,
  kind: 'contact' | 'person',
  targetId: string,
  roles: string[],
  note: string | null = null,
): void {
  const t = nowIso();
  run(
    `INSERT INTO review_participants (id, review_id, contact_id, person_id, roles, note, sort_order, created_at, updated_at)
     VALUES (?,?,?,?,?,?,0,?,?)`,
    [
      uid(),
      reviewId,
      kind === 'contact' ? targetId : null,
      kind === 'person' ? targetId : null,
      JSON.stringify(roles),
      note,
      t,
      t,
    ],
  );
}

export function updateReviewParticipant(
  id: string,
  patch: { roles?: string[]; note?: string | null },
): void {
  const p: Record<string, unknown> = {};
  if (patch.roles !== undefined) p.roles = JSON.stringify(patch.roles);
  if (patch.note !== undefined) p.note = patch.note;
  const { sets, params } = buildPatch({ ...p, updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE review_participants SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function removeReviewParticipant(id: string): void {
  run('UPDATE review_participants SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
}

// ============================================================
// 交付记录（把哪些文件、什么时候、交给谁）
// ============================================================

export interface DeliveryInput {
  title: string;
  delivered_at?: string | null;
  recipients?: string[];
  method: string;
  target_path?: string | null;
  note?: string | null;
}

export function listDeliveries(projectId: string): Delivery[] {
  const rows = all<Omit<Delivery, 'recipients' | 'items'> & { recipients: string }>(
    'SELECT * FROM deliveries WHERE project_id = ? AND deleted_at IS NULL ORDER BY (delivered_at IS NULL) ASC, delivered_at DESC, created_at DESC',
    [projectId],
  );
  const items = all<DeliveryItem>(
    'SELECT * FROM delivery_items WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC',
    [projectId],
  );
  return rows.map((r) => ({
    ...r,
    recipients: parseJsonArray(r.recipients),
    items: items.filter((i) => i.delivery_id === r.id),
  }));
}

export function createDelivery(projectId: string, input: DeliveryInput): string {
  const id = uid();
  const t = nowIso();
  run(
    `INSERT INTO deliveries (id, project_id, title, delivered_at, recipients, method, target_path, note, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      projectId,
      input.title,
      input.delivered_at ?? null,
      JSON.stringify(input.recipients ?? []),
      input.method,
      input.target_path ?? null,
      input.note ?? null,
      t,
      t,
    ],
  );
  logProjectActivity(projectId, 'delivery', `新增交付「${input.title}」`, input.recipients?.length ? `交付给：${input.recipients.join('、')}` : null, 'delivery', id);
  return id;
}

export function updateDelivery(id: string, patch: Partial<DeliveryInput>): void {
  const p: Record<string, unknown> = {};
  if (patch.title !== undefined) p.title = patch.title;
  if (patch.delivered_at !== undefined) p.delivered_at = patch.delivered_at;
  if (patch.recipients !== undefined) p.recipients = JSON.stringify(patch.recipients);
  if (patch.method !== undefined) p.method = patch.method;
  if (patch.target_path !== undefined) p.target_path = patch.target_path;
  if (patch.note !== undefined) p.note = patch.note;
  const { sets, params } = buildPatch({ ...p, updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE deliveries SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function deleteDelivery(id: string): void {
  const t = nowIso();
  run('UPDATE delivery_items SET deleted_at = ?, updated_at = ? WHERE delivery_id = ? AND deleted_at IS NULL', [t, t, id]);
  run('UPDATE deliveries SET deleted_at = ?, updated_at = ? WHERE id = ?', [t, t, id]);
}

export function addDeliveryItem(
  deliveryId: string,
  projectId: string,
  item: {
    refId?: string | null;
    sourcePath: string;
    name: string;
    sentName?: string;
    size?: number | null;
    modified?: number | null;
    fingerprint?: string | null;
    version?: string | null;
    note?: string | null;
  },
): string {
  const id = uid();
  const t = nowIso();
  run(
    `INSERT INTO delivery_items (id, delivery_id, project_id, ref_id, source_path, name, sent_name, size, modified, fingerprint, version, sort_order, note, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?,?,?)`,
    [
      id,
      deliveryId,
      projectId,
      item.refId ?? null,
      item.sourcePath,
      item.name,
      item.sentName ?? item.name,
      item.size ?? null,
      item.modified ?? null,
      item.fingerprint ?? null,
      item.version ?? null,
      item.note ?? null,
      t,
      t,
    ],
  );
  return id;
}

export function removeDeliveryItem(id: string): void {
  run('UPDATE delivery_items SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
}

// ============================================================
// 画布网址引用（web_links）
// ============================================================

export function listWebLinks(projectId: string): WebLink[] {
  return all<WebLink>(
    'SELECT * FROM web_links WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC',
    [projectId],
  );
}

export function createWebLink(
  projectId: string,
  topicId: string | null,
  url: string,
  title = '',
  note: string | null = null,
): string {
  const id = uid();
  const t = nowIso();
  const maxRow = get<{ m: number | null }>(
    'SELECT MAX(sort_order) AS m FROM web_links WHERE project_id = ? AND topic_id IS ? AND deleted_at IS NULL',
    [projectId, topicId],
  );
  run(
    `INSERT INTO web_links (id, project_id, topic_id, url, title, note, sort_order, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [id, projectId, topicId, url, title, note, (maxRow?.m ?? 0) + 1, t, t],
  );
  return id;
}

export function updateWebLink(
  id: string,
  patch: { topic_id?: string | null; url?: string; title?: string; note?: string | null },
): void {
  const { sets, params } = buildPatch({ ...patch, updated_at: nowIso() });
  if (!sets.length) return;
  run(`UPDATE web_links SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function deleteWebLink(id: string): void {
  run('UPDATE web_links SET deleted_at = ?, updated_at = ? WHERE id = ?', [nowIso(), nowIso(), id]);
}

// ============================================================
// 附近同事：收发历史（只存本机）
// ============================================================

export function startNearbyTransfer(input: {
  id: string;
  direction: 'send' | 'receive';
  peer_name: string;
  peer_id?: string | null;
  name: string;
  file_count?: number;
  total_bytes?: number;
  save_path?: string | null;
  paths_json?: string | null;
  created_at?: string;
}): void {
  const t = input.created_at || nowIso();
  run(
    `INSERT OR REPLACE INTO nearby_transfers (id, direction, peer_name, peer_id, name, file_count, total_bytes, status, error, save_path, paths_json, created_at, updated_at, finished_at)
     VALUES (?,?,?,?,?,?,?, 'transferring', NULL, ?, ?, ?, ?, NULL)`,
    [
      input.id,
      input.direction,
      input.peer_name ?? '',
      input.peer_id ?? null,
      input.name ?? '',
      input.file_count ?? 0,
      input.total_bytes ?? 0,
      input.save_path ?? null,
      input.paths_json ?? null,
      t,
      t,
    ],
  );
}

export function finishNearbyTransfer(
  id: string,
  patch: { status: string; error?: string | null; save_path?: string | null; finished_at?: string },
): void {
  const t = nowIso();
  const sets: string[] = ['status = ?', 'updated_at = ?', 'finished_at = ?'];
  const params: Param[] = [patch.status, t, patch.finished_at ?? t];
  if (patch.error !== undefined) {
    sets.push('error = ?');
    params.push(patch.error ?? null);
  }
  if (patch.save_path) {
    sets.push('save_path = ?');
    params.push(patch.save_path);
  }
  run(`UPDATE nearby_transfers SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function listNearbyTransfers(limit = 60): NearbyTransferHistory[] {
  return all<NearbyTransferHistory>('SELECT * FROM nearby_transfers ORDER BY created_at DESC LIMIT ?', [limit]);
}

export function getNearbyTransfer(id: string): NearbyTransferHistory | undefined {
  return get<NearbyTransferHistory>('SELECT * FROM nearby_transfers WHERE id = ?', [id]);
}

export function deleteNearbyTransfer(id: string): void {
  run('DELETE FROM nearby_transfers WHERE id = ?', [id]);
}

export function clearNearbyTransfers(): void {
  run('DELETE FROM nearby_transfers');
}

export type { MetaTable };
