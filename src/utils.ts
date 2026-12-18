export function nowIso(): string {
  return new Date().toISOString();
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** 文件「身份指纹」：文件移动/改名后用于找回。这里用 名称 + 大小 + 修改时间 做一个稳定的短指纹。 */
export function fingerprintOf(name: string, size: number, modified: number | null): string {
  const s = `${name}|${size}|${modified ?? 0}`;
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  }
  return `${size.toString(36)}-${(modified ?? 0).toString(36)}-${h.toString(36)}`;
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null) return '—';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)} ${units[i]}`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = iso.length <= 10 ? new Date(iso + 'T00:00:00') : new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** 返回距离今天的自然日差（正数=还有几天，负数=已过期几天，0=今天） */
export function daysFromToday(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(dateStr.slice(0, 10) + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return null;
  return Math.round((d.getTime() - today.getTime()) / 86400000);
}

export function toDateInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function offsetDateInput(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toDateInput(d);
}

export const DEAL_STATUS = {
  negotiating: { label: '洽谈中', color: 'blue' },
  won: { label: '已签约', color: 'green' },
  lost: { label: '已丢单', color: 'default' },
  paused: { label: '已暂停', color: 'orange' },
} as const;

export type DealStatus = keyof typeof DEAL_STATUS;

/** 画布节点默认色板（主题按层级分配） */
export const TOPIC_PALETTE = ['#2563eb', '#0891b2', '#7c3aed', '#db2777', '#ea580c', '#16a34a', '#0d9488', '#9333ea'];

export const PRESET_COLORS = [
  '#2563eb', '#0891b2', '#0d9488', '#16a34a', '#ca8a04', '#ea580c',
  '#dc2626', '#db2777', '#9333ea', '#7c3aed', '#475569', '#64748b',
];
