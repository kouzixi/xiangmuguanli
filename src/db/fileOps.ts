// 文件引用的公共操作：路径解析、重新关联（文件被移动/改名后找回）、批量添加（去重）。
import { desktop } from '../desktop';
import { fingerprintOf } from '../utils';
import { addFileRef, listFileRefs, updateFileRef } from './repo';
import type { FileRef } from '../types';

export function baseName(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? p;
}

/** 文件被移动 / 改名后：把引用指向新路径。如果显示名还是旧文件名则一并改成新文件名，自定义名称保持不变。 */
export function applyRelink(
  ref: Pick<FileRef, 'id' | 'path' | 'name'>,
  picked: { path: string; name: string; size: number; modified: number | null },
): void {
  const oldBase = baseName(ref.path);
  const name = ref.name === oldBase ? picked.name : ref.name;
  updateFileRef(ref.id, {
    path: picked.path,
    name,
    size: picked.size,
    modified: picked.modified,
    fingerprint: fingerprintOf(picked.name, picked.size, picked.modified),
  });
}

export interface AddRefsResult {
  added: number;
  skipped: number;
}

/** 批量添加已选中的文件/文件夹到某个主题（topicId = null 表示收集箱）；同一项目内相同路径自动跳过 */
export function addPickedRefs(
  projectId: string,
  topicId: string | null,
  picked: Array<{ path: string; name: string; is_dir: number; size: number; modified: number | null }>,
): AddRefsResult {
  const existing = new Set(listFileRefs(projectId).map((r) => r.path.toLowerCase()));
  let added = 0;
  let skipped = 0;
  for (const f of picked) {
    const key = f.path.toLowerCase();
    if (existing.has(key)) {
      skipped++;
      continue;
    }
    addFileRef(projectId, topicId, {
      path: f.path,
      name: f.name,
      is_dir: f.is_dir,
      size: f.size,
      modified: f.modified,
    });
    existing.add(key);
    added++;
  }
  return { added, skipped };
}

/** 弹出系统文件/文件夹选择框并添加引用；浏览器预览模式返回 canceled */
export async function pickAndAddRefs(
  projectId: string,
  topicId: string | null,
  kind: 'files' | 'folders',
): Promise<{ picked: number; added: number; skipped: number; canceled: boolean }> {
  if (!desktop.isElectron) return { picked: 0, added: 0, skipped: 0, canceled: true };
  const chosen = kind === 'folders' ? await desktop.pickFolders() : await desktop.pickFiles();
  if (!chosen.length) return { picked: 0, added: 0, skipped: 0, canceled: true };
  const r = addPickedRefs(projectId, topicId, chosen);
  return { picked: chosen.length, ...r, canceled: false };
}
