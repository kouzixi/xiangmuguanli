// 自动备份（启动时检查）：开启后每天首次启动自动备份一份到备份文件夹。
// 放在 App 启动流程里调用（不能依赖「设置」页面是否被打开）。
import { desktop } from '../desktop';
import { exportBytes } from './database';
import { getLocalState, setLocalState } from './repo';

export function localDateStamp(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

export interface AutoBackupResult {
  did: boolean;
  path?: string;
  error?: string;
}

/** 若开启了自动备份且今天还没备份过，则备份一份；返回是否执行了备份 */
export async function autoBackupIfNeeded(): Promise<AutoBackupResult> {
  if (!desktop.isElectron) return { did: false };
  let enabled = false;
  let dir = '';
  let lastDate = '';
  try {
    enabled = getLocalState('autoBackup') === '1';
    dir = (getLocalState('backupDir') ?? '').trim();
    lastDate = getLocalState('lastBackupDate') ?? '';
    if (!lastDate) {
      // 兼容旧记录（UTC ISO 时间）：转成本地日期判断
      const at = getLocalState('lastBackupAt') ?? '';
      if (at) {
        const d = new Date(at);
        if (!Number.isNaN(d.getTime())) lastDate = localDateStamp(d);
      }
    }
  } catch {
    return { did: false };
  }
  if (!enabled || !dir) return { did: false };
  if (lastDate === localDateStamp()) return { did: false };
  try {
    const r = await desktop.backupWrite(dir, exportBytes());
    if (r.ok) {
      try {
        setLocalState('lastBackupAt', new Date().toISOString());
        setLocalState('lastBackupDate', localDateStamp());
      } catch {
        /* ignore */
      }
      return { did: true, path: r.path };
    }
    return { did: false, error: r.error };
  } catch (e) {
    return { did: false, error: e instanceof Error ? e.message : String(e) };
  }
}
