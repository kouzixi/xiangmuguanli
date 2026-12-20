// 资料文件同步：把项目资料（file_refs）与资料库附件（library_items）的实体文件上传到服务器共享目录；
// 其他电脑打开/预览时按「本机原路径 → 共享 UNC 路径 → HTTP 下载缓存」三级解析。
// 文件上传走独立通道（分块/断点续传/SHA-256 校验/去重），不阻塞元数据同步队列。
import { desktop } from '../desktop';
import { all } from './query';
import { updateFileRef, updateLibraryItem } from './repo';
import { getSyncConfig, isSyncConfigured } from './syncEngine';
import type { FileRef, LibraryItem, LibraryItemView } from '../types';

export interface FileProgress {
  taskId: string;
  kind: 'materials' | 'library' | 'download';
  name: string;
  direction: 'upload' | 'download';
  phase: 'hashing' | 'uploading' | 'downloading' | 'exists' | 'done' | 'failed';
  loaded: number;
  total: number;
  speed: number;
  error?: string;
}

const progressMap = new Map<string, FileProgress>();
const listeners = new Set<() => void>();
let eventsInited = false;
let notifier: (() => void) | null = null;
let notifyTimer: ReturnType<typeof setTimeout> | null = null;
let runPromise: Promise<void> | null = null;
/** 本机没有源文件 / 上传失败的 key，本次会话不再反复重试 */
const failedKeys = new Set<string>();

export function setFileSyncNotifier(fn: () => void): void {
  notifier = fn;
}

function emitProgress(): void {
  for (const l of listeners) {
    try {
      l();
    } catch {
      /* ignore */
    }
  }
}

export function subscribeFileProgress(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getFileProgressList(): FileProgress[] {
  return [...progressMap.values()];
}

/** 模块初始化：订阅主进程的文件传输进度事件（幂等） */
export function initFileSyncEvents(): void {
  if (eventsInited || !desktop.isElectron) return;
  eventsInited = true;
  desktop.onSyncFileEvent((ev) => {
    const id = String(ev.taskId || `${ev.direction}:${ev.name}`);
    if (ev.phase === 'done' || ev.phase === 'exists') {
      const prev = progressMap.get(id);
      progressMap.set(id, {
        taskId: id,
        kind: (ev.kind === 'download' ? 'download' : ev.kind) as FileProgress['kind'],
        name: ev.name || prev?.name || '',
        direction: ev.direction === 'download' ? 'download' : 'upload',
        phase: ev.phase,
        loaded: ev.loaded ?? prev?.total ?? 0,
        total: ev.total ?? prev?.total ?? 0,
        speed: 0,
      });
      emitProgress();
      setTimeout(() => {
        const cur = progressMap.get(id);
        if (cur && (cur.phase === 'done' || cur.phase === 'exists')) {
          progressMap.delete(id);
          emitProgress();
        }
      }, 1800);
      return;
    }
    progressMap.set(id, {
      taskId: id,
      kind: (ev.kind === 'download' ? 'download' : ev.kind) as FileProgress['kind'],
      name: ev.name || '',
      direction: ev.direction === 'download' ? 'download' : 'upload',
      phase: ev.phase,
      loaded: Number(ev.loaded) || 0,
      total: Number(ev.total) || 0,
      speed: Number(ev.speed) || 0,
      error: ev.error,
    });
    emitProgress();
  });
}

function scheduleNotify(): void {
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    try {
      notifier?.();
    } catch {
      /* ignore */
    }
  }, 350);
}

// ---------------- 待上传扫描 ----------------

function topicPathMap(projectId: string): Map<string, string> {
  const topics = all<{ id: string; parent_id: string | null; name: string }>(
    'SELECT id, parent_id, name FROM topics WHERE project_id = ? AND deleted_at IS NULL',
    [projectId],
  );
  const byId = new Map(topics.map((t) => [t.id, t]));
  const cache = new Map<string, string>();
  const resolve = (id: string, depth = 0): string => {
    if (cache.has(id)) return cache.get(id) || '';
    const t = byId.get(id);
    if (!t || depth > 12) return '';
    const parent = t.parent_id ? resolve(t.parent_id, depth + 1) : '';
    const full = parent ? `${parent}/${t.name}` : t.name;
    cache.set(id, full);
    return full;
  };
  const out = new Map<string, string>();
  for (const t of topics) out.set(t.id, resolve(t.id));
  return out;
}

interface PendingRef {
  ref: FileRef;
  projectName: string;
  topicPath: string;
}

function pendingRefs(): PendingRef[] {
  const rows = all<FileRef & { project_name: string }>(
    `SELECT r.*, p.name AS project_name FROM file_refs r
     JOIN projects p ON p.id = r.project_id AND p.deleted_at IS NULL
     WHERE r.deleted_at IS NULL AND r.is_dir = 0
       AND (r.storage_path IS NULL OR r.storage_path = '')
     ORDER BY r.created_at ASC LIMIT 500`,
  );
  const topicMaps = new Map<string, Map<string, string>>();
  const out: PendingRef[] = [];
  for (const r of rows) {
    if (failedKeys.has(`ref:${r.id}`)) continue;
    let tm = topicMaps.get(r.project_id);
    if (!tm) {
      tm = topicPathMap(r.project_id);
      topicMaps.set(r.project_id, tm);
    }
    out.push({
      ref: r,
      projectName: r.project_name || '未命名项目',
      topicPath: r.topic_id ? tm.get(r.topic_id) || '' : '收集箱',
    });
  }
  return out;
}

function pendingLibrary(): LibraryItem[] {
  return all<LibraryItem>(
    `SELECT * FROM library_items
     WHERE deleted_at IS NULL AND file_path IS NOT NULL AND file_path <> ''
       AND (storage_path IS NULL OR storage_path = '')
     ORDER BY created_at ASC LIMIT 500`,
  ).filter((it) => !failedKeys.has(`lib:${it.id}`));
}

/** 待上传实体文件数量（项目资料 + 资料库附件） */
export function countPendingUploads(): number {
  const refs = all<{ id: string }>(
    "SELECT id FROM file_refs WHERE deleted_at IS NULL AND is_dir = 0 AND (storage_path IS NULL OR storage_path = '')",
  ).filter((r) => !failedKeys.has(`ref:${r.id}`));
  const libs = all<{ id: string }>(
    "SELECT id FROM library_items WHERE deleted_at IS NULL AND file_path IS NOT NULL AND file_path <> '' AND (storage_path IS NULL OR storage_path = '')",
  ).filter((i) => !failedKeys.has(`lib:${i.id}`));
  return refs.length + libs.length;
}

async function uploadOneRef(p: PendingRef, serverUrl: string, token: string): Promise<boolean> {
  const relDir = `${p.projectName}/${p.topicPath}`.replace(/\/+$/, '');
  const taskId = `ref:${p.ref.id}`;
  const r = await desktop.syncUploadFile({
    taskId,
    serverUrl,
    token,
    kind: 'materials',
    sourcePath: p.ref.path,
    name: p.ref.name,
    relDir,
  });
  if (r.ok && r.storageRel) {
    updateFileRef(p.ref.id, {
      storage_path: r.storageRel,
      sha256: r.sha256 ?? null,
      size: typeof r.size === 'number' ? r.size : p.ref.size,
    });
    scheduleNotify();
    return true;
  }
  return false;
}

async function uploadOneLibrary(item: LibraryItem, serverUrl: string, token: string): Promise<boolean> {
  const taskId = `lib:${item.id}`;
  const r = await desktop.syncUploadFile({
    taskId,
    serverUrl,
    token,
    kind: 'library',
    libraryRel: item.file_path || '',
    name: item.file_name || item.title || '附件',
    relDir: '',
  });
  if (r.ok && r.storageRel) {
    updateLibraryItem(item.id, {
      storage_path: r.storageRel,
      sha256: r.sha256 ?? null,
    });
    scheduleNotify();
    return true;
  }
  return false;
}

/** 启动后台文件上传队列（串行，避免打满带宽；已在上传则复用同一任务） */
export function enqueuePendingUploads(): Promise<void> {
  initFileSyncEvents();
  if (runPromise) return runPromise;
  if (!isSyncConfigured()) return Promise.resolve();
  const cfg = getSyncConfig();
  if (!cfg.serverUrl || !cfg.token) return Promise.resolve();
  runPromise = (async () => {
    try {
      // 项目资料
      const refs = pendingRefs();
      for (const p of refs) {
        try {
          // 本机没有这个文件（其他同事的资料还没同步下来 / 路径不存在）：静默跳过
          if (!(await existsPath(p.ref.path))) {
            failedKeys.add(`ref:${p.ref.id}`);
            continue;
          }
          const ok = await uploadOneRef(p, cfg.serverUrl, cfg.token);
          if (!ok) failedKeys.add(`ref:${p.ref.id}`);
        } catch (e) {
          failedKeys.add(`ref:${p.ref.id}`);
          console.error('[fileSync] ref upload failed', p.ref.id, e);
        }
      }
      // 资料库附件
      const libs = pendingLibrary();
      for (const item of libs) {
        try {
          const ok = await uploadOneLibrary(item, cfg.serverUrl, cfg.token);
          if (!ok) failedKeys.add(`lib:${item.id}`);
        } catch (e) {
          failedKeys.add(`lib:${item.id}`);
          console.error('[fileSync] library upload failed', item.id, e);
        }
      }
      scheduleNotify();
    } finally {
      runPromise = null;
    }
  })();
  return runPromise;
}

// ---------------- 打开 / 预览时的文件解析 ----------------

export interface ResolvedFile {
  ok: boolean;
  path?: string;
  source?: 'local' | 'share' | 'server' | 'none';
  error?: string;
}

function joinUnc(base: string, rel: string): string {
  const b = base.replace(/[\\/]+$/, '');
  const r = rel.replace(/^[\\/]+/, '').split('/').join('\\');
  return `${b}\\${r}`;
}

async function existsPath(p: string): Promise<boolean> {
  if (!desktop.isElectron || !p) return false;
  try {
    const r = await desktop.statPaths([p]);
    return !!r[0]?.exists;
  } catch {
    return false;
  }
}

async function downloadFromServer(task: {
  taskId: string;
  storageRel: string;
  sha256?: string | null;
  name: string;
}): Promise<ResolvedFile> {
  const cfg = getSyncConfig();
  if (!cfg.serverUrl || !cfg.token) return { ok: false, source: 'none', error: '文件不在本机，且未配置同步服务器' };
  initFileSyncEvents();
  const r = await desktop.syncDownloadFile({
    taskId: `dl:${task.taskId}`,
    serverUrl: cfg.serverUrl,
    token: cfg.token,
    storageRel: task.storageRel,
    sha256: task.sha256 ?? null,
    name: task.name,
  });
  if (r.ok && r.path) return { ok: true, path: r.path, source: 'server' };
  return { ok: false, source: 'none', error: r.error || '从服务器下载失败' };
}

/** 项目资料：按 本地原路径 → 共享 UNC → 服务器 HTTP 下载缓存 的顺序找到可用文件 */
export async function resolveFileRefPath(ref: Pick<FileRef, 'id' | 'path' | 'name' | 'storage_path' | 'sha256'>): Promise<ResolvedFile> {
  if (ref.path && (await existsPath(ref.path))) return { ok: true, path: ref.path, source: 'local' };
  const cfg = getSyncConfig();
  if (ref.storage_path && cfg.shareUnc) {
    const unc = joinUnc(cfg.shareUnc, ref.storage_path);
    if (await existsPath(unc)) return { ok: true, path: unc, source: 'share' };
  }
  if (ref.storage_path) {
    const r = await downloadFromServer({ taskId: `ref:${ref.id}`, storageRel: ref.storage_path, sha256: ref.sha256, name: ref.name });
    if (r.ok) return r;
    return { ok: false, source: 'none', error: r.error || '文件不在本机，且无法从服务器下载' };
  }
  return { ok: false, source: 'none', error: '文件不在本机，也还没有同步到服务器（可能正在上传中）' };
}

async function libraryDir(): Promise<string> {
  try {
    const info = await desktop.appInfo();
    return info.libraryDir || '';
  } catch {
    return '';
  }
}

/** 资料库附件：本地资料库文件 → 共享 UNC → 服务器 HTTP 下载缓存 */
export async function resolveLibraryItemPath(
  item: Pick<LibraryItem | LibraryItemView, 'id' | 'file_path' | 'file_name' | 'storage_path' | 'sha256' | 'title'>,
): Promise<ResolvedFile> {
  if (item.file_path) {
    const dir = await libraryDir();
    if (dir) {
      const local = `${dir.replace(/[\\/]+$/, '')}\\${item.file_path.replace(/^[\\/]+/, '')}`;
      if (await existsPath(local)) return { ok: true, path: local, source: 'local' };
    }
  }
  const cfg = getSyncConfig();
  if (item.storage_path && cfg.shareUnc) {
    const unc = joinUnc(cfg.shareUnc, item.storage_path);
    if (await existsPath(unc)) return { ok: true, path: unc, source: 'share' };
  }
  if (item.storage_path) {
    const r = await downloadFromServer({
      taskId: `lib:${item.id}`,
      storageRel: item.storage_path,
      sha256: item.sha256,
      name: item.file_name || item.title || '附件',
    });
    if (r.ok) return r;
    return { ok: false, source: 'none', error: r.error || '附件不在本机，且无法从服务器下载' };
  }
  return { ok: false, source: 'none', error: '附件还没有同步到服务器（可能正在上传中）' };
}
