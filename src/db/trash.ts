// 回收站：统一查看 / 恢复 / 彻底删除所有软删除记录（deleted_at 非空）。
// 原则：
//  - 恢复父记录时，把"删除时间 ≥ 父记录删除时间"的子记录一并恢复（删项目时连带删掉的东西一起回来）；
//  - 恢复子记录时，如果它的父记录还在回收站，把父记录也恢复（否则恢复了也看不见）；
//  - 彻底删除只针对软删除记录，先删子表再删父表，避免留下孤儿。
import { all, count, get, run, type Param } from './query';
import { nowIso } from '../utils';

export type TrashKind =
  | 'projects'
  | 'topics'
  | 'file_refs'
  | 'version_groups'
  | 'todos'
  | 'quick_notes'
  | 'knowledge_docs'
  | 'library_items'
  | 'project_library'
  | 'contacts'
  | 'organizations'
  | 'project_reviews'
  | 'deliveries'
  | 'web_links'
  | 'people';

export interface TrashDef {
  kind: TrashKind;
  label: string;
  pk: string;
  projectCol: string | null; // 用来显示"所属项目"
}

/** 回收站里展示的表（用户主动删除的业务数据；画布颜色/备注/位置等技术性记录不展示） */
export const TRASH_DEFS: TrashDef[] = [
  { kind: 'projects', label: '项目', pk: 'id', projectCol: null },
  { kind: 'topics', label: '画布主题', pk: 'id', projectCol: 'project_id' },
  { kind: 'file_refs', label: '资料文件', pk: 'id', projectCol: 'project_id' },
  { kind: 'version_groups', label: '版本组', pk: 'id', projectCol: 'project_id' },
  { kind: 'todos', label: '待办', pk: 'id', projectCol: 'project_id' },
  { kind: 'quick_notes', label: '随手记', pk: 'id', projectCol: null },
  { kind: 'knowledge_docs', label: '知识库文档', pk: 'id', projectCol: null },
  { kind: 'library_items', label: '资料库条目', pk: 'id', projectCol: null },
  { kind: 'project_library', label: '项目依据引用', pk: 'id', projectCol: 'project_id' },
  { kind: 'contacts', label: '联系人', pk: 'id', projectCol: null },
  { kind: 'organizations', label: '单位', pk: 'id', projectCol: null },
  { kind: 'project_reviews', label: '项目审查', pk: 'id', projectCol: 'project_id' },
  { kind: 'deliveries', label: '交付记录', pk: 'id', projectCol: 'project_id' },
  { kind: 'web_links', label: '网址引用', pk: 'id', projectCol: 'project_id' },
  { kind: 'people', label: '本单位人员', pk: 'id', projectCol: null },
];

const DEF_MAP = new Map(TRASH_DEFS.map((d) => [d.kind, d]));

const TITLE_COL: Record<TrashKind, string> = {
  projects: 'name', topics: 'name', file_refs: 'name', version_groups: 'name', todos: 'title',
  quick_notes: 'content', knowledge_docs: 'title', library_items: 'title', project_library: 'note',
  contacts: 'name', organizations: 'name', project_reviews: 'level', deliveries: 'title', web_links: 'title', people: 'name',
};
const SECOND_COL: Record<TrashKind, string | null> = {
  projects: 'code', topics: null, file_refs: 'path', version_groups: null, todos: null, quick_notes: null,
  knowledge_docs: null, library_items: 'code', project_library: null, contacts: 'phone', organizations: null,
  project_reviews: 'status', deliveries: null, web_links: 'url', people: 'phone',
};

/** 父 → 子表（子表不一定在回收站列表里，但删父时会一起软删） */
const CHILDREN: Partial<Record<TrashKind, Array<{ table: string; parentCol: string }>>> = {
  projects: [
    { table: 'topics', parentCol: 'project_id' },
    { table: 'file_refs', parentCol: 'project_id' },
    { table: 'version_groups', parentCol: 'project_id' },
    { table: 'todos', parentCol: 'project_id' },
    { table: 'project_reviews', parentCol: 'project_id' },
    { table: 'deliveries', parentCol: 'project_id' },
    { table: 'web_links', parentCol: 'project_id' },
    { table: 'project_members', parentCol: 'project_id' },
    { table: 'project_contacts', parentCol: 'project_id' },
    { table: 'project_library', parentCol: 'project_id' },
    { table: 'projects', parentCol: 'parent_id' },
  ],
  version_groups: [{ table: 'version_members', parentCol: 'group_id' }],
  project_reviews: [{ table: 'review_participants', parentCol: 'review_id' }],
  deliveries: [{ table: 'delivery_items', parentCol: 'delivery_id' }],
  knowledge_docs: [{ table: 'knowledge_docs', parentCol: 'parent_id' }],
};

export interface TrashItem {
  key: string; // kind:pk
  kind: TrashKind;
  kindLabel: string;
  id: string;
  title: string;
  subtitle: string | null;
  projectId: string | null;
  projectName: string | null;
  deletedAt: string;
}

export interface TrashStats {
  kind: TrashKind;
  label: string;
  count: number;
}

export function trashStats(): TrashStats[] {
  return TRASH_DEFS.map((d) => ({
    kind: d.kind,
    label: d.label,
    count: count(`SELECT COUNT(*) AS c FROM ${d.kind} WHERE deleted_at IS NOT NULL`),
  })).filter((s) => s.count > 0);
}

export function trashTotal(): number {
  return TRASH_DEFS.reduce(
    (acc, d) => acc + count(`SELECT COUNT(*) AS c FROM ${d.kind} WHERE deleted_at IS NOT NULL`),
    0,
  );
}

function clip(s: unknown, max = 80): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  return t.length > max ? t.slice(0, max) + '…' : t;
}

export function listTrash(filter: { kind?: string; search?: string; limit?: number } = {}): TrashItem[] {
  const out: TrashItem[] = [];
  const q = (filter.search || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(2000, filter.limit ?? 500));
  const projectNames = new Map<string, string>();
  for (const r of all<{ id: string; name: string }>('SELECT id, name FROM projects')) projectNames.set(r.id, r.name);
  for (const def of TRASH_DEFS) {
    if (filter.kind && filter.kind !== 'all' && filter.kind !== def.kind) continue;
    const titleCol = TITLE_COL[def.kind];
    const secCol = SECOND_COL[def.kind];
    const rows = all<Record<string, unknown>>(
      `SELECT ${def.pk} AS id, ${titleCol} AS title${secCol ? `, ${secCol} AS sub` : ''}${
        def.projectCol ? `, ${def.projectCol} AS project_id` : ''
      }, deleted_at FROM ${def.kind} WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT ?`,
      [limit],
    );
    for (const r of rows) {
      const title = clip(r.title, 90) || '（无标题）';
      const sub = secCol ? clip(r.sub, 100) : '';
      if (q && !title.toLowerCase().includes(q) && !(sub || '').toLowerCase().includes(q)) continue;
      const pid = def.projectCol ? ((r.project_id as string | null) ?? null) : null;
      out.push({
        key: `${def.kind}:${r.id}`,
        kind: def.kind,
        kindLabel: def.label,
        id: r.id as string,
        title,
        subtitle: sub || null,
        projectId: pid,
        projectName: pid ? projectNames.get(pid) ?? '（项目已删除）' : null,
        deletedAt: r.deleted_at as string,
      });
    }
  }
  out.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
  return out.slice(0, limit);
}

// ---------------- 恢复 ----------------

function revive(table: string, where: string, params: Param[]): number {
  const before = count(`SELECT COUNT(*) AS c FROM ${table} WHERE ${where}`, params);
  if (before > 0) run(`UPDATE ${table} SET deleted_at = NULL, updated_at = ? WHERE ${where}`, [nowIso(), ...params]);
  return before;
}

/** 恢复一条记录（及其被连带删除的子记录）。返回恢复的记录数。 */
export function restoreTrashItem(kind: string, id: string): number {
  const def = DEF_MAP.get(kind as TrashKind);
  if (!def) return 0;
  const row = get<{ deleted_at: string | null }>(`SELECT deleted_at FROM ${def.kind} WHERE ${def.pk} = ?`, [id]);
  if (!row || !row.deleted_at) return 0;
  const at = row.deleted_at;
  let total = revive(def.kind, `${def.pk} = ? AND deleted_at IS NOT NULL`, [id]);

  // 子记录：删除时间不早于父记录的，视为被连带删除，一起恢复
  for (const k of CHILDREN[def.kind] || []) {
    total += revive(k.table, `${k.parentCol} = ? AND deleted_at IS NOT NULL AND deleted_at >= ?`, [id, at]);
  }
  // 知识库：递归恢复后代文档
  if (def.kind === 'knowledge_docs') {
    const docs = all<{ id: string; parent_id: string | null; deleted_at: string | null }>(
      'SELECT id, parent_id, deleted_at FROM knowledge_docs WHERE deleted_at IS NOT NULL',
    );
    const restored = new Set<string>([id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const d of docs) {
        if (d.parent_id && restored.has(d.parent_id) && !restored.has(d.id) && d.deleted_at && d.deleted_at >= at) {
          restored.add(d.id);
          changed = true;
        }
      }
    }
    for (const did of restored) {
      if (did !== id) total += revive('knowledge_docs', 'id = ? AND deleted_at IS NOT NULL', [did]);
    }
  }
  // 父记录还在回收站 → 一并恢复（否则恢复出来也看不见）
  if (def.projectCol) {
    const pid = get<{ pid: string | null }>(`SELECT ${def.projectCol} AS pid FROM ${def.kind} WHERE ${def.pk} = ?`, [id])?.pid;
    if (pid) total += revive('projects', 'id = ? AND deleted_at IS NOT NULL', [pid]);
  }
  const PARENT_OF: Partial<Record<TrashKind, { table: string; col: string }>> = {
    topics: { table: 'topics', col: 'parent_id' },
    file_refs: { table: 'topics', col: 'id' },
    project_library: { table: 'library_items', col: 'id' },
  };
  const po = PARENT_OF[def.kind];
  if (po) {
    const pid = get<{ pid: string | null }>(`SELECT ${po.col} AS pid FROM ${def.kind} WHERE ${def.pk} = ?`, [id])?.pid;
    if (pid) total += revive(po.table, 'id = ? AND deleted_at IS NOT NULL', [pid]);
  }
  return total;
}

export function restoreTrashMany(items: Array<{ kind: string; id: string }>): number {
  // 先恢复项目，再恢复其它，避免父级顺序问题
  const sorted = [...items].sort((a, b) => (a.kind === 'projects' ? -1 : b.kind === 'projects' ? 1 : 0));
  let total = 0;
  for (const it of sorted) total += restoreTrashItem(it.kind, it.id);
  return total;
}

// ---------------- 彻底删除 ----------------

/** 彻底删除项目时，它下面“存活”的主题/资料/待办等一并清理（否则会触发外键约束，且它们已随项目不可见） */
const PROJECT_LIVE_CHILDREN: Array<{ table: string; col: string }> = [
  { table: 'review_participants', col: 'review_id' },
  { table: 'delivery_items', col: 'delivery_id' },
  { table: 'version_members', col: 'group_id' },
  { table: 'canvas_collapsed', col: 'project_id' },
  { table: 'canvas_colors', col: 'project_id' },
  { table: 'canvas_notes', col: 'project_id' },
  { table: 'canvas_positions', col: 'project_id' },
  { table: 'project_members', col: 'project_id' },
  { table: 'project_contacts', col: 'project_id' },
  { table: 'project_library', col: 'project_id' },
  { table: 'web_links', col: 'project_id' },
  { table: 'file_refs', col: 'project_id' },
  { table: 'todos', col: 'project_id' },
  { table: 'deliveries', col: 'project_id' },
  { table: 'project_reviews', col: 'project_id' },
  { table: 'version_groups', col: 'project_id' },
  { table: 'topics', col: 'project_id' },
];

/** 彻底删除一个项目（含其全部子记录） */
function purgeProject(id: string): void {
  // 先删子表里的行（review_participants / delivery_items / version_members 需要先解引用父表）
  const reviews = all<{ id: string }>('SELECT id FROM project_reviews WHERE project_id = ?', [id]);
  for (const r of reviews) run('DELETE FROM review_participants WHERE review_id = ?', [r.id]);
  const dels = all<{ id: string }>('SELECT id FROM deliveries WHERE project_id = ?', [id]);
  for (const d of dels) run('DELETE FROM delivery_items WHERE delivery_id = ?', [d.id]);
  const vgs = all<{ id: string }>('SELECT id FROM version_groups WHERE project_id = ?', [id]);
  for (const v of vgs) run('DELETE FROM version_members WHERE group_id = ?', [v.id]);
  run('DELETE FROM file_texts WHERE ref_id IN (SELECT id FROM file_refs WHERE project_id = ?)', [id]);
  run('DELETE FROM canvas_collapsed WHERE project_id = ?', [id]);
  run('DELETE FROM canvas_colors WHERE project_id = ?', [id]);
  run('DELETE FROM canvas_notes WHERE project_id = ?', [id]);
  run('DELETE FROM canvas_positions WHERE project_id = ?', [id]);
  run('DELETE FROM project_members WHERE project_id = ?', [id]);
  run('DELETE FROM project_contacts WHERE project_id = ?', [id]);
  run('DELETE FROM project_library WHERE project_id = ?', [id]);
  run('DELETE FROM web_links WHERE project_id = ?', [id]);
  run('DELETE FROM file_refs WHERE project_id = ?', [id]);
  run('DELETE FROM todos WHERE project_id = ?', [id]);
  run('DELETE FROM deliveries WHERE project_id = ?', [id]);
  run('DELETE FROM project_reviews WHERE project_id = ?', [id]);
  run('DELETE FROM version_groups WHERE project_id = ?', [id]);
  run('DELETE FROM topics WHERE project_id = ?', [id]);
  // 子项目先删
  run('DELETE FROM projects WHERE parent_id = ?', [id]);
  run('DELETE FROM projects WHERE id = ?', [id]);
}

/** 彻底删除一条记录及其仍处于软删除状态的子记录（不可恢复，调用前必须二次确认） */
export function purgeTrashItem(kind: string, id: string): void {
  const def = DEF_MAP.get(kind as TrashKind);
  if (!def) return;
  if (def.kind === 'projects') {
    purgeProject(id);
    return;
  }
  for (const k of CHILDREN[def.kind] || []) {
    // 子项目：先递归彻底删除它的子树
    if (k.table === def.kind) {
      const kids = all<{ id: string }>(`SELECT id FROM ${k.table} WHERE ${k.parentCol} = ? AND deleted_at IS NOT NULL`, [id]);
      for (const c of kids) purgeTrashItem(kind, c.id);
      continue;
    }
    run(`DELETE FROM ${k.table} WHERE ${k.parentCol} = ? AND deleted_at IS NOT NULL`, [id]);
  }
  if (def.kind === 'file_refs') run('DELETE FROM file_texts WHERE ref_id = ?', [id]);
  run(`DELETE FROM ${def.kind} WHERE ${def.pk} = ?`, [id]);
}

/** 清空整个回收站（只删软删除记录）；先子后父，避免外键/孤儿问题 */
export function emptyTrash(): number {
  let total = 0;
  const soft = 'deleted_at IS NOT NULL';
  // 1) 纯子表
  for (const t of ['delivery_items', 'review_participants', 'version_members', 'project_members', 'project_contacts', 'canvas_colors', 'canvas_notes', 'canvas_positions', 'canvas_collapsed']) {
    total += count(`SELECT COUNT(*) AS c FROM ${t} WHERE ${soft}`);
    run(`DELETE FROM ${t} WHERE ${soft}`);
  }
  // 2) 项目：逐个彻底删除（含其存活子记录），子项目优先
  const projects = all<{ id: string; parent_id: string | null }>(
    `SELECT id, parent_id FROM projects WHERE ${soft} ORDER BY (parent_id IS NULL) ASC, created_at ASC`,
  );
  for (const p of projects) {
    total += count(`SELECT COUNT(*) AS c FROM projects WHERE id = ?`, [p.id]);
    purgeProject(p.id);
  }
  // 3) 知识库：子文档先删
  total += count(`SELECT COUNT(*) AS c FROM knowledge_docs WHERE ${soft}`);
  run(`DELETE FROM knowledge_docs WHERE ${soft} AND parent_id IS NOT NULL`);
  run(`DELETE FROM knowledge_docs WHERE ${soft}`);
  // 4) 其余表
  for (const def of TRASH_DEFS) {
    if (def.kind === 'projects' || def.kind === 'knowledge_docs') continue;
    total += count(`SELECT COUNT(*) AS c FROM ${def.kind} WHERE ${soft}`);
    if (def.kind === 'file_refs') {
      run('DELETE FROM file_texts WHERE ref_id IN (SELECT id FROM file_refs WHERE deleted_at IS NOT NULL)');
    }
    run(`DELETE FROM ${def.kind} WHERE ${soft}`);
  }
  return total;
}
