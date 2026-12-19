// 文件正文全文索引：把本机文件的正文提取出来存入 file_texts（本机派生缓存）。
// 在 Electron 下由主进程提取（文本 / DXF / PDF / DOCX / XLSX / PPTX），浏览器预览模式跳过。
//
// 性能要点：
//  - 批量索引时用 deferPersist 写入，最后统一 persistNow，避免每提取一个文件就整库导出落盘；
//  - 每处理 10 个文件让出一次主线程，避免一次循环卡住渲染；
//  - 同一项目并发调用会复用同一个索引任务，不会重复跑。
import { desktop } from '../desktop';
import { persistNow } from './database';
import { getFileText, listFileRefs, listProjects, setFileText, updateFileRef } from './repo';
import { fingerprintOf } from '../utils';
import type { FileRef } from '../types';

/** 正在索引中的项目：projectId -> Promise（并发调用复用同一个任务） */
const running = new Map<string, Promise<IndexSummary>>();

/** 判断某个文件引用当前索引是否最新 */
export function isRefIndexed(ref: FileRef): boolean {
  const rec = getFileText(ref.id);
  if (!rec) return false;
  return rec.indexed_size === ref.size && rec.indexed_modified === (ref.modified ?? null);
}

export type IndexResult = 'indexed' | 'skipped' | 'failed';

/** 给一个文件引用建立（或更新）全文索引（写入不立即落盘，由调用方统一持久化） */
export async function indexRef(ref: FileRef, opts: { force?: boolean } = {}): Promise<IndexResult> {
  if (ref.is_dir || !desktop.isElectron) return 'skipped';

  // 用磁盘上的真实大小 / 修改时间判断索引是否过期（文件改了但引用信息没刷新也能更新索引）
  let size = ref.size;
  let modified = ref.modified ?? null;
  let exists: boolean | null = null;
  try {
    const st = (await desktop.statPaths([ref.path]))[0];
    if (st) {
      exists = st.exists;
      if (st.exists) {
        size = st.size;
        modified = st.modified ?? null;
      }
    }
  } catch {
    /* stat 失败时退回引用里记录的值 */
  }

  const rec = getFileText(ref.id);
  if (exists === false) {
    if (!rec) {
      setFileText(
        ref.id,
        ref.project_id,
        {
          content: '',
          status: 'error',
          message: '文件不存在或无法读取',
          indexed_size: null,
          indexed_modified: null,
        },
        { deferPersist: true },
      );
      return 'failed';
    }
    return 'skipped';
  }

  const same = !!rec && rec.indexed_size === size && rec.indexed_modified === modified;
  if (same && !opts.force) return 'skipped';

  let res;
  try {
    res = await desktop.extractText(ref.path);
  } catch (e) {
    res = { ok: false, status: 'error' as const, text: '', message: e instanceof Error ? e.message : String(e) };
  }

  if (!res || !res.ok) {
    // 读取/解析失败时保留旧索引（如果有），避免误操作把已建立的索引清掉
    if (!rec) {
      setFileText(
        ref.id,
        ref.project_id,
        {
          content: '',
          status: 'error',
          message: res?.message ?? '解析失败',
          indexed_size: size,
          indexed_modified: modified,
        },
        { deferPersist: true },
      );
    }
    return 'failed';
  }

  setFileText(
    ref.id,
    ref.project_id,
    {
      content: res.status === 'ok' ? res.text : '',
      status: res.status,
      message: res.message ?? null,
      indexed_size: size,
      indexed_modified: modified,
    },
    { deferPersist: true },
  );

  // 文件信息变了：顺手把引用的 大小 / 修改时间 / 指纹 更新准确
  if (size !== ref.size || modified !== (ref.modified ?? null)) {
    updateFileRef(ref.id, {
      size,
      modified,
      fingerprint: fingerprintOf(ref.name, size, modified),
    });
  }

  return res.status === 'ok' ? 'indexed' : 'failed';
}

export interface IndexSummary {
  indexed: number;
  failed: number;
  skipped: number;
}

async function doIndexProjectFiles(projectId: string, opts: { force?: boolean }): Promise<IndexSummary> {
  const summary: IndexSummary = { indexed: 0, failed: 0, skipped: 0 };
  if (!desktop.isElectron) return summary;
  try {
    // 每次重新读取，拿到最新的文件引用
    const refs = listFileRefs(projectId);
    let n = 0;
    for (const ref of refs) {
      try {
        const r = await indexRef(ref, opts);
        if (r === 'indexed') summary.indexed++;
        else if (r === 'failed') summary.failed++;
        else summary.skipped++;
      } catch (e) {
        console.error('[index] ref failed', ref.id, e);
        summary.failed++;
      }
      n++;
      // 每 10 个文件让出一次主线程，避免大项目索引时界面卡顿
      if (n % 10 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    if (summary.indexed > 0 || summary.failed > 0) {
      await persistNow();
    }
    return summary;
  } finally {
    /* 由外层 finally 清理 running */
  }
}

/** 给一个项目的全部文件刷新全文索引（只处理新增 / 修改过的文件；并发调用会复用同一任务） */
export function indexProjectFiles(projectId: string, opts: { force?: boolean } = {}): Promise<IndexSummary> {
  const existing = running.get(projectId);
  if (existing) return existing;
  const task = doIndexProjectFiles(projectId, opts).finally(() => {
    running.delete(projectId);
  });
  running.set(projectId, task);
  return task;
}

/** 给所有项目的文件刷新全文索引（启动时后台跑一次） */
export async function indexAllFiles(opts: { force?: boolean } = {}): Promise<IndexSummary> {
  const total: IndexSummary = { indexed: 0, failed: 0, skipped: 0 };
  if (!desktop.isElectron) return total;
  const projects = listProjects();
  for (const p of projects) {
    try {
      const s = await indexProjectFiles(p.id, opts);
      total.indexed += s.indexed;
      total.failed += s.failed;
      total.skipped += s.skipped;
    } catch (e) {
      console.error('[index] project failed', p.id, e);
    }
    // 项目之间让出主线程
    await new Promise((r) => setTimeout(r, 0));
  }
  return total;
}
