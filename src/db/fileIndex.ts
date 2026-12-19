// 文件正文全文索引：把本机文件的正文提取出来存入 file_texts（本机派生缓存）。
// 在 Electron 下由主进程提取（文本 / DXF / PDF / DOCX / XLSX / PPTX），浏览器预览模式跳过。
import { desktop } from '../desktop';
import { getFileText, listFileRefs, listProjects, setFileText } from './repo';
import type { FileRef } from '../types';

/** 正在索引中的项目（避免重复并发跑同一项目） */
const running = new Set<string>();

/** 判断某个文件引用当前索引是否最新 */
export function isRefIndexed(ref: FileRef): boolean {
  const rec = getFileText(ref.id);
  if (!rec) return false;
  return rec.indexed_size === ref.size && rec.indexed_modified === (ref.modified ?? null);
}

export type IndexResult = 'indexed' | 'skipped' | 'failed';

/** 给一个文件引用建立（或更新）全文索引 */
export async function indexRef(ref: FileRef, opts: { force?: boolean } = {}): Promise<IndexResult> {
  if (ref.is_dir || !desktop.isElectron) return 'skipped';
  const rec = getFileText(ref.id);
  const same =
    !!rec &&
    rec.indexed_size === ref.size &&
    rec.indexed_modified === (ref.modified ?? null);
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
      setFileText(ref.id, ref.project_id, {
        content: '',
        status: 'error',
        message: res?.message ?? '解析失败',
        indexed_size: ref.size,
        indexed_modified: ref.modified ?? null,
      });
    }
    return 'failed';
  }

  setFileText(ref.id, ref.project_id, {
    content: res.status === 'ok' ? res.text : '',
    status: res.status,
    message: res.message ?? null,
    indexed_size: ref.size,
    indexed_modified: ref.modified ?? null,
  });
  return res.status === 'ok' ? 'indexed' : 'failed';
}

export interface IndexSummary {
  indexed: number;
  failed: number;
  skipped: number;
}

/** 给一个项目的全部文件刷新全文索引（只处理新增 / 修改过的文件） */
export async function indexProjectFiles(projectId: string, opts: { force?: boolean } = {}): Promise<IndexSummary> {
  const summary: IndexSummary = { indexed: 0, failed: 0, skipped: 0 };
  if (!desktop.isElectron) return summary;
  if (running.has(projectId)) return summary;
  running.add(projectId);
  try {
    // 每次重新读取，拿到最新的文件引用
    const refs = listFileRefs(projectId);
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
    }
    return summary;
  } finally {
    running.delete(projectId);
  }
}

/** 给所有项目的文件刷新全文索引（启动时后台跑一次） */
export async function indexAllFiles(opts: { force?: boolean } = {}): Promise<IndexSummary> {
  const total: IndexSummary = { indexed: 0, failed: 0, skipped: 0 };
  if (!desktop.isElectron) return total;
  for (const p of listProjects()) {
    try {
      const s = await indexProjectFiles(p.id, opts);
      total.indexed += s.indexed;
      total.failed += s.failed;
      total.skipped += s.skipped;
    } catch (e) {
      console.error('[index] project failed', p.id, e);
    }
  }
  return total;
}
