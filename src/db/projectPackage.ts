// 项目包（.xjjtproj）：把一个项目（含子项目、主题、资料引用与文件实体、待办、通讯录引用、
// 资料库引用等）打包导出，或从同事发来的项目包里导入。
// 打包 / 解包走主进程 IPC（fflate zipSync / unzipSync），这里负责收集数据、重映射 ID、落位文件。
import { all, get, run } from './query';
import {
  deleteContact,
  deleteLibraryItem,
  deleteOrganization,
  deletePerson,
  deleteProject,
} from './repo';
import { desktop } from '../desktop';
import { nowIso, uid } from '../utils';
import type {
  ProjectPackageFileEntry,
  ProjectPackageManifest,
  ProjectPackageSkippedFile,
  ProjectStashFile,
} from '../env';

type Row = Record<string, unknown>;

// ============================================================
// 通用小工具
// ============================================================

export function safeName(name: string): string {
  const s = String(name ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/^\.+$/, '_')
    .trim();
  return s || 'file';
}

function pathSep(p: string): string {
  return p.includes('\\') ? '\\' : '/';
}

function joinPath(base: string, ...parts: string[]): string {
  const sep = pathSep(base);
  let out = base.replace(/[\\/]+$/, '');
  for (const part of parts) {
    const seg = String(part ?? '')
      .replace(/^[\\/]+/, '')
      .replace(/[\\/]+/g, sep)
      .replace(/[\\/]+$/, '');
    if (seg) out += sep + seg;
  }
  return out;
}

function basenameLike(p: string): string {
  const s = String(p ?? '');
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return i >= 0 ? s.slice(i + 1) : s;
}

function dateStamp(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

function ph(n: number): string {
  return Array.from({ length: n }, () => '?').join(',');
}

function chunk<T>(arr: T[], size = 300): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function toRows(v: unknown): Row[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Row[]) : [];
}

function asStr(v: unknown): string {
  if (v == null) return '';
  return typeof v === 'string' ? v : String(v);
}

/** 读取某张表里 id 在 ids 中、且未删除的行 */
function rowsByIds(tbl: string, col: string, ids: string[]): Row[] {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (!uniq.length) return [];
  const out: Row[] = [];
  for (const c of chunk(uniq)) {
    out.push(
      ...all<Row>(`SELECT * FROM ${tbl} WHERE ${col} IN (${ph(c.length)}) AND deleted_at IS NULL`, c),
    );
  }
  return out;
}

async function appInfoSafe(): Promise<{ version?: string; name?: string; libraryDir?: string; dataDir?: string }> {
  try {
    return (await desktop.appInfo()) || {};
  } catch {
    return {};
  }
}

async function deviceName(): Promise<string> {
  try {
    const st = await desktop.nearbyState();
    return st && st.device && st.device.name ? String(st.device.name) : '';
  } catch {
    return '';
  }
}

async function getLibraryDir(): Promise<string> {
  if (!desktop.isElectron) return '';
  try {
    const d = await desktop.libraryDir();
    if (d) return d;
  } catch {
    /* ignore */
  }
  const info = await appInfoSafe();
  return info.libraryDir || '';
}

async function userDataDir(): Promise<string> {
  const info = await appInfoSafe();
  const d = String(info.dataDir || '');
  if (!d) return '';
  const i = Math.max(d.lastIndexOf('/'), d.lastIndexOf('\\'));
  return i > 0 ? d.slice(0, i) : d;
}

/** 资料库 file_path（相对资料库目录）→ 本机绝对路径 */
function resolveLibraryAbs(relPath: string, libDir: string): string {
  const rel = String(relPath || '').trim();
  if (!rel) return '';
  if (/^([A-Za-z]:[\\/]|\\\\|\/)/.test(rel)) return rel;
  if (!libDir) return '';
  return joinPath(libDir, rel);
}

async function pathExists(p: string): Promise<boolean> {
  if (!p || !desktop.isElectron) return false;
  try {
    const r = await desktop.statPaths([p]);
    return !!r[0]?.exists;
  } catch {
    return false;
  }
}

// ============================================================
// 数据结构
// ============================================================

export interface ProjectPackageData {
  version: number;
  exportedAt: string;
  exportedFrom: string;
  project: Row;
  subprojects: Row[];
  stages: Row[];
  people: Row[];
  project_members: Row[];
  topics: Row[];
  file_refs: Row[];
  todos: Row[];
  web_links: Row[];
  version_groups: Row[];
  version_members: Row[];
  project_reviews: Row[];
  review_participants: Row[];
  deliveries: Row[];
  delivery_items: Row[];
  canvas_colors: Row[];
  canvas_notes: Row[];
  canvas_positions: Row[];
  canvas_collapsed: Row[];
  project_contacts: Row[];
  project_library: Row[];
  contacts: Row[];
  organizations: Row[];
  library_items: Row[];
  quick_notes: Row[];
  [key: string]: unknown;
}

export interface ProjectPackageBuild {
  manifest: ProjectPackageManifest;
  dataJson: string;
  files: ProjectPackageFileEntry[];
  data: ProjectPackageData;
}

export interface BuildProjectPackageOptions {
  exportedFrom?: string;
}

export interface ExportProjectPackageResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  filesCount?: number;
  bytes?: number;
  skipped?: ProjectPackageSkippedFile[];
  missingFiles?: Array<{ name: string; path: string }>;
  projectName?: string;
  error?: string;
}

export interface ProjectPackageReadResult {
  ok: boolean;
  canceled?: boolean;
  error?: string;
  path?: string;
  manifest?: ProjectPackageManifest;
  data?: ProjectPackageData;
  dataJson?: string;
  files?: ProjectStashFile[];
  stashDir?: string;
}

export type ImportConflictStrategy = 'skip' | 'overwrite' | 'copy';

export interface ImportProjectPackageOptions {
  cleanupSamples: boolean;
  conflict: ImportConflictStrategy;
}

export interface CleanedSamplesInfo {
  projects: Array<{ id: string; name: string }>;
  library_items: Array<{ id: string; title: string }>;
  contacts: Array<{ id: string; name: string }>;
  organizations: Array<{ id: string; name: string }>;
  people: Array<{ id: string; name: string }>;
  total: number;
}

export interface ImportProjectPackageStats {
  inserted: Record<string, number>;
  totalInserted: number;
  filesPlaced: number;
  filesMissing: number;
  cleanedSamples: CleanedSamplesInfo;
  idRemapped: boolean;
}

export interface ImportProjectPackageResult {
  skipped?: boolean;
  skippedReason?: string;
  projectId?: string;
  projectName?: string;
  stats: ImportProjectPackageStats;
}

// ============================================================
// 导出：构建项目包数据
// ============================================================

export async function buildProjectPackage(
  projectId: string,
  opts: BuildProjectPackageOptions = {},
): Promise<ProjectPackageBuild> {
  const root = get<Row>('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL', [projectId]);
  if (!root) throw new Error('项目不存在或已删除');

  // 递归收集子孙项目（parent_id 链）
  const subprojects: Row[] = [];
  const seen = new Set<string>([projectId]);
  let frontier = [projectId];
  while (frontier.length) {
    const kids = rowsByIds('projects', 'parent_id', frontier);
    const next: string[] = [];
    for (const k of kids) {
      const id = asStr(k.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      subprojects.push(k);
      next.push(id);
    }
    frontier = next;
  }
  const allProjects = [root, ...subprojects];
  const pids = allProjects.map((p) => asStr(p.id)).filter(Boolean);

  const topics = rowsByIds('topics', 'project_id', pids);
  const file_refs = rowsByIds('file_refs', 'project_id', pids);
  const todos = rowsByIds('todos', 'project_id', pids);
  const web_links = rowsByIds('web_links', 'project_id', pids);
  const version_groups = rowsByIds('version_groups', 'project_id', pids);
  const version_members = rowsByIds('version_members', 'project_id', pids);
  const project_reviews = rowsByIds('project_reviews', 'project_id', pids);
  const review_participants = rowsByIds(
    'review_participants',
    'review_id',
    project_reviews.map((r) => asStr(r.id)),
  );
  const deliveries = rowsByIds('deliveries', 'project_id', pids);
  const delivery_items = rowsByIds(
    'delivery_items',
    'delivery_id',
    deliveries.map((r) => asStr(r.id)),
  );
  const canvas_colors = rowsByIds('canvas_colors', 'project_id', pids);
  const canvas_notes = rowsByIds('canvas_notes', 'project_id', pids);
  const canvas_positions = rowsByIds('canvas_positions', 'project_id', pids);
  const canvas_collapsed = rowsByIds('canvas_collapsed', 'project_id', pids);
  const project_members = rowsByIds('project_members', 'project_id', pids);
  const project_contacts = rowsByIds('project_contacts', 'project_id', pids);
  const project_library = rowsByIds('project_library', 'project_id', pids);

  // 人员：项目负责人 + 成员 + 审查参与人
  const peopleIds = new Set<string>();
  for (const p of allProjects) if (p.owner_id) peopleIds.add(asStr(p.owner_id));
  for (const m of project_members) if (m.person_id) peopleIds.add(asStr(m.person_id));
  for (const rp of review_participants) if (rp.person_id) peopleIds.add(asStr(rp.person_id));
  const people = rowsByIds('people', 'id', [...peopleIds]);

  // 联系人 + 单位：项目联系人 + 审查参与人
  const contactIds = new Set<string>();
  for (const pc of project_contacts) if (pc.contact_id) contactIds.add(asStr(pc.contact_id));
  for (const rp of review_participants) if (rp.contact_id) contactIds.add(asStr(rp.contact_id));
  const contacts = rowsByIds('contacts', 'id', [...contactIds]);
  const orgIds = new Set<string>();
  for (const c of contacts) if (c.org_id) orgIds.add(asStr(c.org_id));
  const organizations = rowsByIds('organizations', 'id', [...orgIds]);

  // 资料库条目：项目依据引用 + replaced_by 链
  const library_items: Row[] = [];
  {
    const libSeen = new Set<string>();
    let pending = project_library.map((pl) => asStr(pl.item_id)).filter(Boolean);
    while (pending.length) {
      const ids = pending.filter((id) => !libSeen.has(id));
      if (!ids.length) break;
      const rows = rowsByIds('library_items', 'id', ids);
      const next: string[] = [];
      for (const r of rows) {
        const id = asStr(r.id);
        if (!id || libSeen.has(id)) continue;
        libSeen.add(id);
        library_items.push(r);
        if (r.replaced_by && !libSeen.has(asStr(r.replaced_by))) next.push(asStr(r.replaced_by));
      }
      pending = next;
    }
  }

  // 阶段：项目 / 任务 / 审查用到的阶段
  const stageIds = new Set<string>();
  for (const p of allProjects) if (p.stage_id) stageIds.add(asStr(p.stage_id));
  for (const t of todos) if (t.stage_id) stageIds.add(asStr(t.stage_id));
  for (const r of project_reviews) if (r.stage_id) stageIds.add(asStr(r.stage_id));
  const stages = rowsByIds('stages', 'id', [...stageIds]);

  const exportedAt = nowIso();
  const exportedFrom = opts.exportedFrom ?? (await deviceName());
  const info = await appInfoSafe();
  const libDir = await getLibraryDir();

  // 资料文件实体：file_refs（is_dir = 0）
  const missingFiles: Array<{ name: string; path: string }> = [];
  const files: ProjectPackageFileEntry[] = [];
  let filesBytes = 0;
  const refsWithFile = file_refs.filter((r) => Number(r.is_dir ?? 0) === 0);
  {
    const paths = refsWithFile.map((r) => asStr(r.path)).filter(Boolean);
    const statMap = new Map<string, { exists: boolean; size: number }>();
    if (paths.length && desktop.isElectron) {
      try {
        const stats = await desktop.statPaths([...new Set(paths)]);
        for (const s of stats) statMap.set(s.path, { exists: s.exists, size: s.size });
      } catch {
        /* ignore */
      }
    }
    for (const r of refsWithFile) {
      const abs = asStr(r.path);
      const name = asStr(r.name) || basenameLike(abs);
      const st = statMap.get(abs);
      if (!abs || !st || !st.exists) {
        missingFiles.push({ name, path: abs });
        continue;
      }
      filesBytes += st.size || Number(r.size ?? 0);
      files.push({ rel: `files/refs/${asStr(r.id)}/${safeName(name)}`, abs, refId: asStr(r.id) });
    }
  }

  // 资料库附件
  {
    const libWithFile = library_items.filter((it) => asStr(it.file_path).trim() !== '');
    const pairs = libWithFile.map((it) => ({ item: it, abs: resolveLibraryAbs(asStr(it.file_path), libDir) }));
    const statMap = new Map<string, { exists: boolean; size: number }>();
    if (pairs.length && desktop.isElectron) {
      try {
        const stats = await desktop.statPaths(pairs.map((x) => x.abs).filter(Boolean));
        for (const s of stats) statMap.set(s.path, { exists: s.exists, size: s.size });
      } catch {
        /* ignore */
      }
    }
    for (const { item, abs } of pairs) {
      const fname = asStr(item.file_name) || basenameLike(abs);
      const st = statMap.get(abs);
      if (!abs || !st || !st.exists) {
        missingFiles.push({ name: fname, path: abs });
        continue;
      }
      filesBytes += st.size || Number(item.file_size ?? 0);
      files.push({ rel: `files/library/${asStr(item.id)}/${safeName(fname)}`, abs, itemId: asStr(item.id) });
    }
  }

  const counts: Record<string, number> = {
    subprojects: subprojects.length,
    stages: stages.length,
    people: people.length,
    project_members: project_members.length,
    topics: topics.length,
    file_refs: file_refs.length,
    todos: todos.length,
    web_links: web_links.length,
    version_groups: version_groups.length,
    version_members: version_members.length,
    project_reviews: project_reviews.length,
    review_participants: review_participants.length,
    deliveries: deliveries.length,
    delivery_items: delivery_items.length,
    canvas_colors: canvas_colors.length,
    canvas_notes: canvas_notes.length,
    canvas_positions: canvas_positions.length,
    canvas_collapsed: canvas_collapsed.length,
    project_contacts: project_contacts.length,
    project_library: project_library.length,
    contacts: contacts.length,
    organizations: organizations.length,
    library_items: library_items.length,
    files: files.length,
    missingFiles: missingFiles.length,
  };

  const manifest: ProjectPackageManifest = {
    format: 'xjjtproj',
    version: 1,
    appName: info.name || '厦金大桥测控中心项目管理',
    appVersion: info.version || '',
    projectName: asStr(root.name),
    projectCode: (root.code as string | null | undefined) ?? null,
    ownerUnit: (root.owner_unit as string | null | undefined) ?? null,
    exportedAt,
    exportedFrom,
    counts,
    filesCount: files.length,
    filesBytes,
    missingFiles,
    skippedBigFiles: [],
  };

  const data: ProjectPackageData = {
    version: 1,
    exportedAt,
    exportedFrom,
    project: root,
    subprojects,
    stages,
    people,
    project_members,
    topics,
    file_refs,
    todos,
    web_links,
    version_groups,
    version_members,
    project_reviews,
    review_participants,
    deliveries,
    delivery_items,
    canvas_colors,
    canvas_notes,
    canvas_positions,
    canvas_collapsed,
    project_contacts,
    project_library,
    contacts,
    organizations,
    library_items,
    // 随手记是个人便签，不导出
    quick_notes: [],
  };

  return { manifest, dataJson: JSON.stringify(data), files, data };
}

/** 完整导出流程：构建 → 选保存位置 → 写 zip */
export async function exportProjectPackage(projectId: string): Promise<ExportProjectPackageResult> {
  const build = await buildProjectPackage(projectId);
  const projName = asStr(build.data.project.name) || '项目';
  const defaultName = `${safeName(projName)}-项目包.${dateStamp()}.xjjtproj`;
  const pick = await desktop.projectPickSavePath(defaultName);
  if (!pick || !pick.ok) {
    if (pick && pick.canceled) return { ok: false, canceled: true };
    return { ok: false, error: (pick && pick.error) || '无法选择保存路径' };
  }
  if (pick.canceled || !pick.path) return { ok: false, canceled: true };

  const r = await desktop.projectExport({
    targetPath: pick.path,
    manifest: build.manifest,
    dataJson: build.dataJson,
    files: build.files,
  });
  if (!r || !r.ok) {
    return { ok: false, path: pick.path, error: (r && r.error) || '导出失败', projectName: projName };
  }
  return {
    ok: true,
    path: r.path || pick.path,
    filesCount: r.stats?.files ?? build.files.length,
    bytes: r.stats?.bytes ?? build.manifest.filesBytes,
    skipped: r.stats?.skipped ?? [],
    missingFiles: build.manifest.missingFiles,
    projectName: projName,
  };
}

// ============================================================
// 导入：读取项目包
// ============================================================

function deriveStashDir(extractTo: string): string {
  const m = /^(.*?[\\/]import-stash[\\/][^\\/]+)/.exec(String(extractTo || ''));
  return m ? m[1] : '';
}

export async function readProjectPackage(): Promise<ProjectPackageReadResult> {
  const r = await desktop.projectImportRead();
  if (!r || !r.ok) {
    return { ok: false, canceled: r?.canceled, error: r?.error || '读取项目包失败' };
  }
  const raw = String(r.dataJson || '');
  let data: ProjectPackageData;
  try {
    data = JSON.parse(raw) as ProjectPackageData;
  } catch {
    return { ok: false, error: '项目包 data.json 解析失败' };
  }
  if (!data || typeof data !== 'object' || !data.project || typeof data.project !== 'object') {
    return { ok: false, error: '项目包内容格式不正确' };
  }
  const files = Array.isArray(r.files) ? r.files : [];
  let stashDir = r.stashDir || '';
  if (!stashDir && files.length) stashDir = deriveStashDir(files[0].extractTo || '');
  return {
    ok: true,
    path: r.path,
    manifest: r.manifest,
    data,
    dataJson: raw,
    files,
    stashDir,
  };
}

// ============================================================
// 导入：预检（重名项目 / 示例数据识别）
// ============================================================

export function findDuplicateProject(
  code?: string | null,
  name?: string | null,
): { id: string; name: string; code: string | null } | null {
  const c = String(code ?? '').trim();
  const n = String(name ?? '').trim();
  if (c) {
    const row = get<{ id: string; name: string; code: string | null }>(
      'SELECT id, name, code FROM projects WHERE deleted_at IS NULL AND code = ? ORDER BY created_at ASC LIMIT 1',
      [c],
    );
    if (row) return row;
    return null;
  }
  if (n) {
    const row = get<{ id: string; name: string; code: string | null }>(
      'SELECT id, name, code FROM projects WHERE deleted_at IS NULL AND name = ? ORDER BY created_at ASC LIMIT 1',
      [n],
    );
    if (row) return row;
  }
  return null;
}

const SAMPLE_PROJECT_WHERE = "(code LIKE 'XQ-2025-%' OR name LIKE '%示例%' OR name LIKE '%厦门段%')";
const SAMPLE_LIB_WHERE = "(title LIKE '示例%' OR code LIKE 'TEST-%')";
const SAMPLE_CONTACT_NAMES = "('陈主任','刘科长','周总工')";
const SAMPLE_ORG_WHERE = "(name LIKE '%示例%' OR name IN ('滨江区自然资源和规划局','市规划设计研究院'))";
const SAMPLE_PEOPLE_NAMES = "('张工','李工','王工')";

function sampleProjectCandidates(excludeIds: Set<string>): Array<{ id: string; name: string }> {
  const rows = all<{ id: string; name: string; parent_id: string | null }>(
    `SELECT id, name, parent_id FROM projects WHERE deleted_at IS NULL AND ${SAMPLE_PROJECT_WHERE} ORDER BY created_at ASC`,
  );
  // 父项目被排除（如刚导入的项目）时，其子项目也不算示例
  const excluded = new Set(excludeIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of rows) {
      if (excluded.has(r.id)) continue;
      if (r.parent_id && excluded.has(r.parent_id)) {
        excluded.add(r.id);
        changed = true;
      }
    }
  }
  // 只清理顶层示例项目（子项目随父项目一起软删）
  const rowIds = new Set(rows.map((r) => r.id));
  return rows
    .filter((r) => !excluded.has(r.id) && !(r.parent_id && rowIds.has(r.parent_id) && !excluded.has(r.parent_id)))
    .map((r) => ({ id: r.id, name: r.name }));
}

function sampleLibraryItemCandidates(): Array<{ id: string; title: string }> {
  const rows = all<{ id: string; title: string }>(
    `SELECT id, title FROM library_items WHERE deleted_at IS NULL AND ${SAMPLE_LIB_WHERE}`,
  );
  return rows.filter(
    (r) => !get('SELECT 1 AS x FROM project_library WHERE deleted_at IS NULL AND item_id = ? LIMIT 1', [r.id]),
  );
}

function sampleContactCandidates(): Array<{ id: string; name: string }> {
  const rows = all<{ id: string; name: string }>(
    `SELECT id, name FROM contacts WHERE deleted_at IS NULL AND name IN ${SAMPLE_CONTACT_NAMES}`,
  );
  return rows.filter(
    (r) =>
      !get('SELECT 1 AS x FROM project_contacts WHERE deleted_at IS NULL AND contact_id = ? LIMIT 1', [r.id]) &&
      !get('SELECT 1 AS x FROM review_participants WHERE deleted_at IS NULL AND contact_id = ? LIMIT 1', [r.id]),
  );
}

function sampleOrganizationCandidates(): Array<{ id: string; name: string }> {
  const rows = all<{ id: string; name: string }>(
    `SELECT id, name FROM organizations WHERE deleted_at IS NULL AND ${SAMPLE_ORG_WHERE}`,
  );
  // 被非示例联系人引用的单位不删（避免真实联系人变成无单位；示例联系人本身会被一起清理）
  return rows.filter(
    (r) =>
      !get(
        `SELECT 1 AS x FROM contacts WHERE deleted_at IS NULL AND org_id = ? AND name NOT IN ${SAMPLE_CONTACT_NAMES} LIMIT 1`,
        [r.id],
      ),
  );
}

function samplePeopleCandidates(): Array<{ id: string; name: string }> {
  const rows = all<{ id: string; name: string }>(
    `SELECT id, name FROM people WHERE deleted_at IS NULL AND name IN ${SAMPLE_PEOPLE_NAMES}`,
  );
  return rows.filter(
    (r) =>
      !get('SELECT 1 AS x FROM project_members WHERE deleted_at IS NULL AND person_id = ? LIMIT 1', [r.id]) &&
      !get('SELECT 1 AS x FROM projects WHERE deleted_at IS NULL AND owner_id = ? LIMIT 1', [r.id]),
  );
}

export interface SampleDetection {
  projects: Array<{ id: string; name: string }>;
  libraryItems: Array<{ id: string; title: string }>;
  contacts: Array<{ id: string; name: string }>;
  organizations: Array<{ id: string; name: string }>;
  people: Array<{ id: string; name: string }>;
  total: number;
  hasAny: boolean;
}

/** 检测本机当前存在的「示例项目 / 示例资料 / 示例通讯录」（用于导入时的清理提示） */
export function detectSampleData(excludeProjectIds: string[] = []): SampleDetection {
  const projects = sampleProjectCandidates(new Set(excludeProjectIds));
  const libraryItems = sampleLibraryItemCandidates();
  const contacts = sampleContactCandidates();
  const organizations = sampleOrganizationCandidates();
  const people = samplePeopleCandidates();
  const total = projects.length + libraryItems.length + contacts.length + organizations.length + people.length;
  return { projects, libraryItems, contacts, organizations, people, total, hasAny: total > 0 };
}

/**
 * 清理本机示例数据（软删除：进回收站）：示例项目 / 示例资料 / 示例联系人 / 示例单位 / 示例人员。
 * 导入项目包时的「清理示例」与首次连接同步服务器时的提示共用这套逻辑。
 */
export function cleanupSampleData(excludeProjectIds: string[] = []): CleanedSamplesInfo {
  const cleaned = emptyCleaned();
  const exclude = new Set<string>(excludeProjectIds);
  for (const p of sampleProjectCandidates(exclude)) {
    deleteProject(p.id);
    cleaned.projects.push(p);
  }
  for (const it of sampleLibraryItemCandidates()) {
    deleteLibraryItem(it.id);
    cleaned.library_items.push({ id: it.id, title: it.title });
  }
  for (const c of sampleContactCandidates()) {
    deleteContact(c.id);
    cleaned.contacts.push({ id: c.id, name: c.name });
  }
  for (const o of sampleOrganizationCandidates()) {
    deleteOrganization(o.id);
    cleaned.organizations.push({ id: o.id, name: o.name });
  }
  for (const pe of samplePeopleCandidates()) {
    deletePerson(pe.id);
    cleaned.people.push({ id: pe.id, name: pe.name });
  }
  cleaned.total =
    cleaned.projects.length +
    cleaned.library_items.length +
    cleaned.contacts.length +
    cleaned.organizations.length +
    cleaned.people.length;
  return cleaned;
}

// ============================================================
// 导入：写入数据库
// ============================================================

const TABLE_ORDER = [
  'stages',
  'organizations',
  'contacts',
  'people',
  'projects',
  'project_members',
  'project_contacts',
  'library_items',
  'project_library',
  'topics',
  'file_refs',
  'todos',
  'web_links',
  'version_groups',
  'version_members',
  'project_reviews',
  'review_participants',
  'deliveries',
  'delivery_items',
  'canvas_colors',
  'canvas_notes',
  'canvas_positions',
  'canvas_collapsed',
] as const;

/** 参与 ID 冲突检测 / 重映射的表（stages 除外：阶段是全局基础数据，同 ID 直接复用本机行） */
const REMAP_TABLES = TABLE_ORDER.filter((t) => t !== 'stages');

const REF_COLS = [
  'project_id',
  'parent_id',
  'topic_id',
  'ref_id',
  'person_id',
  'contact_id',
  'org_id',
  'stage_id',
  'owner_id',
  'group_id',
  'review_id',
  'delivery_id',
  'item_id',
  'member_id',
  'todo_id',
  'file_ref_id',
  'assignee_id',
  'replaced_by',
];

const FK_MAP: Record<string, Array<{ col: string; tbl: string }>> = {
  projects: [
    { col: 'stage_id', tbl: 'stages' },
    { col: 'owner_id', tbl: 'people' },
    { col: 'parent_id', tbl: 'projects' },
  ],
  project_members: [
    { col: 'project_id', tbl: 'projects' },
    { col: 'person_id', tbl: 'people' },
  ],
  todos: [
    { col: 'project_id', tbl: 'projects' },
    { col: 'assignee_id', tbl: 'people' },
    { col: 'stage_id', tbl: 'stages' },
  ],
  topics: [
    { col: 'project_id', tbl: 'projects' },
    { col: 'parent_id', tbl: 'topics' },
  ],
  file_refs: [
    { col: 'project_id', tbl: 'projects' },
    { col: 'topic_id', tbl: 'topics' },
  ],
  version_groups: [{ col: 'project_id', tbl: 'projects' }],
  version_members: [
    { col: 'group_id', tbl: 'version_groups' },
    { col: 'project_id', tbl: 'projects' },
  ],
  canvas_colors: [{ col: 'project_id', tbl: 'projects' }],
  canvas_notes: [{ col: 'project_id', tbl: 'projects' }],
  canvas_positions: [{ col: 'project_id', tbl: 'projects' }],
  canvas_collapsed: [{ col: 'project_id', tbl: 'projects' }],
  contacts: [{ col: 'org_id', tbl: 'organizations' }],
  project_contacts: [
    { col: 'project_id', tbl: 'projects' },
    { col: 'contact_id', tbl: 'contacts' },
  ],
  library_items: [{ col: 'replaced_by', tbl: 'library_items' }],
  project_library: [
    { col: 'project_id', tbl: 'projects' },
    { col: 'item_id', tbl: 'library_items' },
  ],
  project_reviews: [
    { col: 'project_id', tbl: 'projects' },
    { col: 'stage_id', tbl: 'stages' },
  ],
  review_participants: [
    { col: 'review_id', tbl: 'project_reviews' },
    { col: 'contact_id', tbl: 'contacts' },
    { col: 'person_id', tbl: 'people' },
  ],
  deliveries: [{ col: 'project_id', tbl: 'projects' }],
  delivery_items: [
    { col: 'delivery_id', tbl: 'deliveries' },
    { col: 'project_id', tbl: 'projects' },
  ],
  web_links: [
    { col: 'project_id', tbl: 'projects' },
    { col: 'topic_id', tbl: 'topics' },
  ],
};

interface ColInfo {
  name: string;
  notnull: number;
  pk: number;
}

const colInfoCache = new Map<string, ColInfo[]>();

function tableInfo(tbl: string): ColInfo[] {
  let v = colInfoCache.get(tbl);
  if (!v) {
    try {
      v = all<ColInfo>(`PRAGMA table_info(${tbl})`);
    } catch {
      v = [];
    }
    colInfoCache.set(tbl, v);
  }
  return v;
}

function toParam(v: unknown): string | number | null | Uint8Array {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') return v;
  if (v instanceof Uint8Array) return v;
  try {
    return JSON.stringify(v);
  } catch {
    return null;
  }
}

function remapNodeKey(key: string, idMap: Map<string, string>): string {
  const m = /^(shared:)?(topic|ref):(.+)$/.exec(key);
  if (!m) return key;
  const mapped = idMap.get(m[3]);
  if (!mapped) return key;
  return `${m[1] || ''}${m[2]}:${mapped}`;
}

function remapRow(row: Row, tbl: string, idMap: Map<string, string>, remapped: boolean): Row {
  const out: Row = { ...row };
  if (!remapped) return out;
  const oldId = asStr(out.id);
  if (oldId && idMap.has(oldId)) out.id = idMap.get(oldId) as string;
  for (const col of REF_COLS) {
    const v = out[col];
    if (typeof v === 'string' && v && idMap.has(v)) out[col] = idMap.get(v) as string;
  }
  if (tbl.startsWith('canvas_') && typeof out.node_key === 'string') {
    out.node_key = remapNodeKey(out.node_key, idMap);
  }
  return out;
}

/** 外键保护：引用的父记录在本机不存在时，可空外键置空（避免外键约束报错） */
function applyFkGuard(tbl: string, row: Row, cols: string[]): void {
  const defs = FK_MAP[tbl];
  if (!defs) return;
  const info = tableInfo(tbl);
  for (const d of defs) {
    if (!cols.includes(d.col)) continue;
    const v = row[d.col];
    if (v == null || v === '') continue;
    const id = asStr(v);
    if (get(`SELECT 1 AS x FROM ${d.tbl} WHERE id = ? LIMIT 1`, [id])) continue;
    const ci = info.find((c) => c.name === d.col);
    if (ci && ci.notnull) continue; // 必填外键无法置空
    row[d.col] = null;
  }
}

function orderProjects(list: Row[]): Row[] {
  const map = new Map<string, Row>();
  for (const p of list) {
    const id = asStr(p.id);
    if (id) map.set(id, { ...p });
  }
  // 父项目不在包内的，视为顶层项目
  for (const p of map.values()) {
    const pid = p.parent_id == null ? '' : asStr(p.parent_id);
    if (pid && !map.has(pid)) p.parent_id = null;
  }
  const out: Row[] = [];
  const added = new Set<string>();
  const addWithParents = (row: Row, stack: Set<string>): void => {
    const id = asStr(row.id);
    if (!id || added.has(id)) return;
    const pid = row.parent_id == null ? '' : asStr(row.parent_id);
    if (pid && map.has(pid) && !added.has(pid) && !stack.has(pid)) {
      stack.add(id);
      addWithParents(map.get(pid) as Row, stack);
      stack.delete(id);
    }
    if (added.has(id)) return;
    added.add(id);
    out.push(row);
  };
  for (const p of map.values()) addWithParents(p, new Set());
  return out;
}

/** 覆盖导入前，把本机同项目及其子记录全部软删（进回收站） */
function softDeleteLocalProject(id: string): void {
  const t = nowIso();
  const childTables = [
    'topics',
    'file_refs',
    'version_groups',
    'version_members',
    'todos',
    'project_reviews',
    'deliveries',
    'delivery_items',
    'web_links',
    'project_members',
    'project_contacts',
    'project_library',
    'canvas_colors',
    'canvas_notes',
    'canvas_positions',
    'canvas_collapsed',
  ];
  run(
    'UPDATE review_participants SET deleted_at = ?, updated_at = ? WHERE deleted_at IS NULL AND review_id IN (SELECT id FROM project_reviews WHERE project_id = ?)',
    [t, t, id],
  );
  for (const tbl of childTables) {
    run(`UPDATE ${tbl} SET deleted_at = ?, updated_at = ? WHERE project_id = ? AND deleted_at IS NULL`, [t, t, id]);
  }
  deleteProject(id);
}

function emptyCleaned(): CleanedSamplesInfo {
  return { projects: [], library_items: [], contacts: [], organizations: [], people: [], total: 0 };
}

function emptyStats(idRemapped = false): ImportProjectPackageStats {
  return {
    inserted: {},
    totalInserted: 0,
    filesPlaced: 0,
    filesMissing: 0,
    cleanedSamples: emptyCleaned(),
    idRemapped,
  };
}

function upsertRow(tbl: string, row: Row): boolean {
  const info = tableInfo(tbl);
  if (!info.length) return false;
  const localCols = info.map((c) => c.name).filter((c) => row[c] !== undefined);
  if (!localCols.length) return false;
  applyFkGuard(tbl, row, localCols);
  const idVal = asStr(row.id);
  const exists = idVal ? !!get(`SELECT 1 AS x FROM ${tbl} WHERE id = ? LIMIT 1`, [idVal]) : false;
  if (exists) {
    const nonId = localCols.filter((c) => c !== 'id');
    if (!nonId.length) return false;
    const sets = nonId.map((c) => `${c} = ?`).join(', ');
    const params = nonId.map((c) => toParam(row[c]));
    params.push(idVal);
    run(`UPDATE ${tbl} SET ${sets} WHERE id = ?`, params);
    return true;
  }
  const params = localCols.map((c) => toParam(row[c]));
  run(
    `INSERT OR REPLACE INTO ${tbl} (${localCols.join(', ')}) VALUES (${ph(localCols.length)})`,
    params,
  );
  return true;
}

export async function importProjectPackage(
  pkg: ProjectPackageReadResult,
  opts: ImportProjectPackageOptions,
): Promise<ImportProjectPackageResult> {
  let data = pkg.data;
  if (!data) {
    try {
      data = JSON.parse(String(pkg.dataJson || '')) as ProjectPackageData;
    } catch {
      data = undefined as unknown as ProjectPackageData;
    }
  }
  if (!data || typeof data !== 'object' || !data.project || typeof data.project !== 'object') {
    throw new Error('项目包数据无效');
  }
  const conflict: ImportConflictStrategy = opts?.conflict ?? 'copy';
  const cleanupSamples = !!opts?.cleanupSamples;

  const pkgProject: Row = { ...data.project };
  const pkgName = asStr(pkgProject.name) || '未命名项目';
  const pkgCode = pkgProject.code == null ? '' : asStr(pkgProject.code);

  // 1) 预检：同编号（编号为空则同名）项目
  const dup = findDuplicateProject(pkgCode, pkgName);
  if (dup && conflict === 'skip') {
    return {
      skipped: true,
      skippedReason: `本机已存在同编号/同名项目「${dup.name}」，已跳过导入`,
      stats: emptyStats(),
    };
  }
  if (dup && conflict === 'overwrite') {
    // 同编号/同名的本地项目可能不止一个（例如种子骨架 + 用户手动建的），全部软删后再导入
    const c = String(pkgCode ?? '').trim();
    const n = String(pkgName ?? '').trim();
    const dups = all<{ id: string }>(
      c
        ? 'SELECT id FROM projects WHERE deleted_at IS NULL AND code = ?'
        : 'SELECT id FROM projects WHERE deleted_at IS NULL AND name = ?',
      [c || n],
    );
    for (const d of dups) softDeleteLocalProject(d.id);
  }
  const copyMode = conflict === 'copy';
  if (dup && copyMode) {
    pkgProject.name = `${pkgName}（导入）`;
    if (pkgCode) pkgProject.code = `${pkgCode}-IMP`;
  }

  // 2) 组织待导入的行
  const tableRows: Record<string, Row[]> = {};
  tableRows.stages = toRows(data.stages).map((r) => ({ ...r }));
  tableRows.organizations = toRows(data.organizations).map((r) => ({ ...r }));
  tableRows.contacts = toRows(data.contacts).map((r) => ({ ...r }));
  tableRows.people = toRows(data.people).map((r) => ({ ...r }));
  tableRows.projects = orderProjects([pkgProject, ...toRows(data.subprojects)]);
  tableRows.project_members = toRows(data.project_members).map((r) => ({ ...r }));
  tableRows.project_contacts = toRows(data.project_contacts).map((r) => ({ ...r }));
  tableRows.library_items = toRows(data.library_items).map((r) => ({ ...r }));
  tableRows.project_library = toRows(data.project_library).map((r) => ({ ...r }));
  tableRows.topics = toRows(data.topics).map((r) => ({ ...r }));
  tableRows.file_refs = toRows(data.file_refs).map((r) => ({ ...r }));
  tableRows.todos = toRows(data.todos).map((r) => ({ ...r }));
  tableRows.web_links = toRows(data.web_links).map((r) => ({ ...r }));
  tableRows.version_groups = toRows(data.version_groups).map((r) => ({ ...r }));
  tableRows.version_members = toRows(data.version_members).map((r) => ({ ...r }));
  tableRows.project_reviews = toRows(data.project_reviews).map((r) => ({ ...r }));
  tableRows.review_participants = toRows(data.review_participants).map((r) => ({ ...r }));
  tableRows.deliveries = toRows(data.deliveries).map((r) => ({ ...r }));
  tableRows.delivery_items = toRows(data.delivery_items).map((r) => ({ ...r }));
  tableRows.canvas_colors = toRows(data.canvas_colors).map((r) => ({ ...r }));
  tableRows.canvas_notes = toRows(data.canvas_notes).map((r) => ({ ...r }));
  tableRows.canvas_positions = toRows(data.canvas_positions).map((r) => ({ ...r }));
  tableRows.canvas_collapsed = toRows(data.canvas_collapsed).map((r) => ({ ...r }));

  // 3) ID 策略：copy 模式或原 ID 在本机已存在时，重新生成全部 ID
  let hasCollision = false;
  outer: for (const tbl of REMAP_TABLES) {
    for (const row of tableRows[tbl] || []) {
      const id = asStr(row.id);
      if (!id) continue;
      if (get(`SELECT 1 AS x FROM ${tbl} WHERE id = ? LIMIT 1`, [id])) {
        hasCollision = true;
        break outer;
      }
    }
  }
  const idRemapped = copyMode || hasCollision;
  const idMap = new Map<string, string>();
  if (idRemapped) {
    for (const tbl of REMAP_TABLES) {
      for (const row of tableRows[tbl] || []) {
        const oldId = asStr(row.id);
        if (!oldId || idMap.has(oldId)) continue;
        idMap.set(oldId, uid());
      }
    }
  }

  // 导入前先看哪些原路径文件在本机已存在（同机 / 共享盘），存在就不拷贝
  const pkgFileRefs = tableRows.file_refs.filter((r) => Number(r.is_dir ?? 0) === 0);
  const pkgLibItems = tableRows.library_items;
  const existingLocalPaths = new Set<string>();
  if (desktop.isElectron) {
    const paths = [...new Set(pkgFileRefs.map((r) => asStr(r.path)).filter(Boolean))];
    if (paths.length) {
      try {
        const stats = await desktop.statPaths(paths);
        for (const s of stats) if (s.exists) existingLocalPaths.add(s.path);
      } catch {
        /* ignore */
      }
    }
  }

  // 4) 按外键顺序写入
  const stats = emptyStats(idRemapped);
  const insertedProjectIds: string[] = [];
  for (const tbl of TABLE_ORDER) {
    const cols = tableInfo(tbl).map((c) => c.name);
    if (!cols.length) continue;
    for (const raw of tableRows[tbl] || []) {
      if (tbl === 'stages') {
        const id = asStr(raw.id);
        if (id && get('SELECT 1 AS x FROM stages WHERE id = ? LIMIT 1', [id])) continue;
      }
      const row = remapRow(raw, tbl, idMap, idRemapped);
      if (!asStr(row.id)) row.id = uid();
      try {
        if (upsertRow(tbl, row)) {
          stats.inserted[tbl] = (stats.inserted[tbl] || 0) + 1;
          stats.totalInserted++;
          if (tbl === 'projects') insertedProjectIds.push(asStr(row.id));
        }
      } catch (e) {
        console.error('[projectPackage] 写入失败', tbl, row.id, e);
        throw new Error(`导入 ${tbl} 记录失败：${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  const rootOldId = asStr(data.project.id);
  const newProjectId = idRemapped ? idMap.get(rootOldId) ?? rootOldId : rootOldId;
  const importedProjectName = asStr(pkgProject.name);

  // 5) 文件落位
  const files = Array.isArray(pkg.files) ? pkg.files : [];
  const userData = await userDataDir();
  const importedDir = userData ? joinPath(userData, 'imported', safeName(importedProjectName)) : '';
  const libraryDir = await getLibraryDir();
  const refNewId = (oldId: string): string => (idRemapped ? idMap.get(oldId) ?? oldId : oldId);

  for (const f of files) {
    const rel = String(f.rel || '').replace(/\\/g, '/');
    const extractTo = String(f.extractTo || '');
    const mRef = /^files\/refs\/([^/]+)\//.exec(rel);
    const mLib = /^files\/library\/([^/]+)\//.exec(rel);
    try {
      if (mRef) {
        const oldRefId = mRef[1];
        const newRefId = refNewId(oldRefId);
        const orig = pkgFileRefs.find((r) => asStr(r.id) === oldRefId);
        const origPath = asStr(orig?.path);
        if (origPath && existingLocalPaths.has(origPath)) {
          // 本机已有同样的原路径，直接沿用
          stats.filesPlaced++;
          continue;
        }
        if (!extractTo || !(await pathExists(extractTo))) {
          stats.filesMissing++;
          continue;
        }
        const fileName = safeName(asStr(orig?.name) || f.name || 'file');
        const placed = await desktop.projectImportPlaceFile(extractTo, importedDir, fileName);
        if (!placed || !placed.ok || !placed.path) {
          stats.filesMissing++;
          continue;
        }
        run('UPDATE file_refs SET path = ?, updated_at = ? WHERE id = ?', [placed.path, nowIso(), newRefId]);
        stats.filesPlaced++;
      } else if (mLib) {
        const oldItemId = mLib[1];
        const newItemId = refNewId(oldItemId);
        const orig = pkgLibItems.find((r) => asStr(r.id) === oldItemId);
        const origRel = asStr(orig?.file_path);
        const fname = asStr(orig?.file_name) || f.name || 'file';
        const localAbs = origRel ? resolveLibraryAbs(origRel, libraryDir) : '';
        if (localAbs && (await pathExists(localAbs))) {
          // 本机资料库已有该文件，直接沿用记录
          stats.filesPlaced++;
          continue;
        }
        if (!libraryDir || !extractTo || !(await pathExists(extractTo))) {
          stats.filesMissing++;
          continue;
        }
        const placed = await desktop.projectImportPlaceFile(extractTo, libraryDir, safeName(fname));
        if (!placed || !placed.ok || !placed.path) {
          stats.filesMissing++;
          continue;
        }
        // 资料库 file_path 相对资料库目录存放
        const relName = basenameLike(placed.path);
        run('UPDATE library_items SET file_path = ?, file_name = ?, updated_at = ? WHERE id = ?', [
          relName,
          fname,
          nowIso(),
          newItemId,
        ]);
        stats.filesPlaced++;
      } else {
        stats.filesMissing++;
      }
    } catch (e) {
      console.error('[projectPackage] 文件落位失败', rel, e);
      stats.filesMissing++;
    }
  }

  // 6) 清理本机示例项目 / 示例资料
  if (cleanupSamples) {
    const exclude = new Set<string>(insertedProjectIds);
    if (newProjectId) exclude.add(newProjectId);
    stats.cleanedSamples = cleanupSampleData([...exclude]);
  }

  return {
    projectId: newProjectId,
    projectName: importedProjectName,
    stats,
  };
}

/** 导入结果的一行式中文摘要（UI 提示用） */
export function summarizeImportResult(r: ImportProjectPackageResult): string {
  if (r.skipped) return r.skippedReason || '已跳过导入';
  const s = r.stats;
  const parts = [`已导入 ${s.totalInserted} 条记录`, `放置 ${s.filesPlaced} 个文件`];
  if (s.filesMissing > 0) parts.push(`${s.filesMissing} 个文件缺失`);
  if (s.cleanedSamples.total > 0) {
    const c = s.cleanedSamples;
    const segs: string[] = [`${c.projects.length} 个示例项目`];
    if (c.library_items.length) segs.push(`${c.library_items.length} 条示例资料`);
    if (c.contacts.length) segs.push(`${c.contacts.length} 个示例联系人`);
    if (c.organizations.length) segs.push(`${c.organizations.length} 个示例单位`);
    if (c.people.length) segs.push(`${c.people.length} 个示例人员`);
    parts.push(`清理了 ${segs.join('、')}`);
  }
  return parts.join('，');
}

export type { ProjectPackageManifest, ProjectPackageFileEntry };
