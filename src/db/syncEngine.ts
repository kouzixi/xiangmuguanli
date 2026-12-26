// 客户端同步引擎：读 sync_outbox 推送到同步服务端，再按服务端 seq 游标拉取增量写回本地 SQLite。
// 设计：
//  - 推送：outbox 里的 (tbl, row_id) 查当前行（含软删除墓碑）整行 JSON 上传；成功后只删除「发送期间未被再次修改」的 outbox 记录。
//  - 拉取：按服务端递增 seq 游标分页拉取；写入前先在 sync_incoming 登记 (tbl,row_id,updated_at) 防止触发器回环；
//          冲突按 updated_at 后改覆盖（本地更新的跳过远端，保留本地改动）；软删除通过 deleted_at 墓碑同步。
//  - 本地独有数据不同步：local_state / sync_outbox / sync_incoming / file_texts / nearby_transfers。
import { desktop } from '../desktop';
import { getDb, persistNow } from './database';
import { all, get, run, runNoPersist, type Param } from './query';
import { getLocalState, setLocalState } from './repo';
import { nowIso, uid } from '../utils';

interface SyncTableDef {
  name: string;
  pk: string;
}

/** 参与同步的业务表（server 端只存 tbl/rowId/payload JSON，不关心列结构；客户端按本地表结构过滤列） */
export const SYNC_TABLE_DEFS: SyncTableDef[] = [
  { name: 'stages', pk: 'id' },
  { name: 'people', pk: 'id' },
  { name: 'projects', pk: 'id' },
  { name: 'project_members', pk: 'id' },
  { name: 'todos', pk: 'id' },
  { name: 'topics', pk: 'id' },
  { name: 'file_refs', pk: 'id' },
  { name: 'version_groups', pk: 'id' },
  { name: 'version_members', pk: 'id' },
  { name: 'canvas_colors', pk: 'id' },
  { name: 'canvas_notes', pk: 'id' },
  { name: 'canvas_positions', pk: 'id' },
  { name: 'canvas_collapsed', pk: 'id' },
  { name: 'quick_notes', pk: 'id' },
  { name: 'organizations', pk: 'id' },
  { name: 'contacts', pk: 'id' },
  { name: 'project_contacts', pk: 'id' },
  { name: 'library_items', pk: 'id' },
  { name: 'project_library', pk: 'id' },
  { name: 'knowledge_docs', pk: 'id' },
  { name: 'project_reviews', pk: 'id' },
  { name: 'review_participants', pk: 'id' },
  { name: 'deliveries', pk: 'id' },
  { name: 'delivery_items', pk: 'id' },
  { name: 'web_links', pk: 'id' },
  { name: 'project_activities', pk: 'id' },
  { name: 'app_settings', pk: 'key' },
];

const TABLE_MAP = new Map(SYNC_TABLE_DEFS.map((t) => [t.name, t]));

/** 客户端同步协议版本（与服务端 electron/sync.cjs 保持一致） */
export const SYNC_PROTOCOL = 2;
const SYNC_HEADERS = { 'X-Sync-Protocol': String(SYNC_PROTOCOL) };

const LS = {
  serverUrl: 'sync_server_url',
  token: 'sync_token',
  auto: 'sync_auto',
  cursor: 'sync_cursor',
  lastAt: 'sync_last_at',
  lastError: 'sync_last_error',
  lastResult: 'sync_last_result',
  deviceId: 'sync_device_id',
  shareUnc: 'sync_share_unc',
};

export interface SyncConfig {
  serverUrl: string;
  token: string;
  autoSync: boolean;
  deviceId: string;
  shareUnc: string;
}

export interface SyncStatus extends SyncConfig {
  cursor: number;
  lastAt: string;
  lastError: string;
  lastResult: string;
}

export interface SyncResult {
  ok: boolean;
  pushed: number;
  pulled: number;
  conflicts: number;
  skipped: number;
  cursor: number;
  error?: string;
  finishedAt: string;
}

function normalizeUrl(raw: string): string {
  let u = String(raw || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  return u.replace(/\/+$/, '');
}

/** 表名 → 中文名（列表展示 / 最近变通用）；未收录的表直接显示原表名 */
export const SYNC_TABLE_LABEL: Record<string, string> = {
  projects: '项目',
  topics: '主题',
  file_refs: '资料文件',
  todos: '待办',
  contacts: '联系人',
  organizations: '单位',
  people: '人员',
  library_items: '资料库',
  knowledge_docs: '知识库',
  project_reviews: '审查',
  deliveries: '交付',
  web_links: '网址',
  canvas_notes: '画布备注',
  project_activities: '项目动态',
  stages: '阶段',
};

export interface ParsedConnectCode {
  host: string;
  port: number;
  token: string;
  name?: string;
}

/**
 * 解析连接码，支持三种写法：
 *  ① 完整连接码 xjjt://sync?host=<ip>&port=<port>&token=<token>&name=<name>
 *  ② 纯 URL http://ip:port（或带 ?token=...；令牌可另填）
 *  ③ ip:port 简写（令牌另填）
 */
export function parseConnectCode(input: string): ParsedConnectCode | null {
  const raw = String(input || '')
    .trim()
    .replace(/^[\s"'`]+|[\s"'`]+$/g, '')
    .trim();
  if (!raw) return null;
  const validPort = (n: number) => Number.isFinite(n) && n >= 1 && n <= 65535;
  const clean = (s: string | null) => String(s ?? '').trim();

  // ① 完整连接码
  if (/^xjjt:\/\//i.test(raw)) {
    const qi = raw.indexOf('?');
    if (qi < 0) return null;
    let sp: URLSearchParams;
    try {
      sp = new URLSearchParams(raw.slice(qi + 1));
    } catch {
      return null;
    }
    const host = clean(sp.get('host'));
    const port = parseInt(clean(sp.get('port')), 10);
    if (!host || !validPort(port)) return null;
    const token = clean(sp.get('token'));
    const name = clean(sp.get('name'));
    return name ? { host, port, token, name } : { host, port, token };
  }

  // ② 纯 URL http://ip:port
  if (/^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      const host = clean(u.hostname);
      const port = u.port ? parseInt(u.port, 10) : u.protocol === 'https:' ? 443 : 80;
      if (!host || !validPort(port)) return null;
      const token = clean(u.searchParams.get('token'));
      const name = clean(u.searchParams.get('name'));
      return name ? { host, port, token, name } : { host, port, token };
    } catch {
      return null;
    }
  }

  // ③ ip:port 简写
  const m = /^([^\s:/?#]+):(\d{1,5})(?:\/.*)?$/.exec(raw);
  if (m) {
    const host = clean(m[1]);
    const port = parseInt(m[2], 10);
    if (!host || !validPort(port)) return null;
    return { host, port, token: '' };
  }
  return null;
}

function ensureDeviceId(): string {
  let id = '';
  try {
    id = getLocalState(LS.deviceId) ?? '';
  } catch {
    id = '';
  }
  if (!id) {
    id = uid();
    try {
      setLocalState(LS.deviceId, id);
    } catch {
      /* ignore */
    }
  }
  return id;
}

export function getSyncStatus(): SyncStatus {
  const read = (k: string, def = '') => {
    try {
      return getLocalState(k) ?? def;
    } catch {
      return def;
    }
  };
  const autoRaw = read(LS.auto, '1');
  return {
    serverUrl: read(LS.serverUrl),
    token: read(LS.token),
    autoSync: autoRaw !== '0',
    deviceId: ensureDeviceId(),
    cursor: parseInt(read(LS.cursor, '0'), 10) || 0,
    lastAt: read(LS.lastAt),
    lastError: read(LS.lastError),
    lastResult: read(LS.lastResult),
    shareUnc: read(LS.shareUnc),
  };
}

export function getSyncConfig(): SyncConfig {
  const s = getSyncStatus();
  return { serverUrl: s.serverUrl, token: s.token, autoSync: s.autoSync, deviceId: s.deviceId, shareUnc: s.shareUnc };
}

export function setSyncConfig(patch: { serverUrl?: string; token?: string; autoSync?: boolean; shareUnc?: string }): void {
  if (patch.serverUrl !== undefined) {
    const next = normalizeUrl(patch.serverUrl);
    const prev = (getLocalState(LS.serverUrl) ?? '').trim();
    setLocalState(LS.serverUrl, next);
    // 换了服务器后旧游标失效，重置为 0
    if (normalizeUrl(prev) !== next) setLocalState(LS.cursor, '0');
  }
  if (patch.token !== undefined) setLocalState(LS.token, String(patch.token || '').trim());
  if (patch.autoSync !== undefined) setLocalState(LS.auto, patch.autoSync ? '1' : '0');
  if (patch.shareUnc !== undefined) setLocalState(LS.shareUnc, String(patch.shareUnc || '').trim());
}

/** 把本机所有可同步业务表的现有行全部登记进待上传队列（换服务器 / 补传历史数据时用） */
export function enqueueAllRowsForSync(): { total: number; byTable: Record<string, number> } {
  const byTable: Record<string, number> = {};
  let total = 0;
  const ts = nowIso();
  for (const def of SYNC_TABLE_DEFS) {
    try {
      const rows = all<Record<string, unknown>>(`SELECT ${def.pk} AS pk FROM ${def.name}`);
      for (const r of rows) {
        if (r.pk === null || r.pk === undefined) continue;
        run('INSERT OR REPLACE INTO sync_outbox (tbl, row_id, changed_at) VALUES (?,?,?)', [def.name, String(r.pk), ts]);
        byTable[def.name] = (byTable[def.name] || 0) + 1;
        total++;
      }
    } catch (e) {
      console.error('[sync] enqueue all rows failed', def.name, e);
    }
  }
  return { total, byTable };
}

export function isSyncConfigured(): boolean {
  const c = getSyncConfig();
  return !!c.serverUrl && !!c.token;
}

/** 测试与同步服务端的连通性 / 令牌 */
export async function testSyncConnection(
  serverUrlRaw: string,
  tokenRaw: string,
): Promise<{ ok: boolean; error?: string; seq?: number; name?: string }> {
  const url = normalizeUrl(serverUrlRaw);
  const token = String(tokenRaw || '').trim();
  if (!url) return { ok: false, error: '请填写服务器地址' };
  if (!token) return { ok: false, error: '请填写同步令牌' };
  try {
    const res = await desktop.syncRequest({
      url,
      method: 'GET',
      path: '/api/health',
      token,
      headers: SYNC_HEADERS,
      timeoutMs: 8000,
    });
    if (!res.ok) return { ok: false, error: res.error || '无法连接服务器' };
    if (res.status === 401) return { ok: false, error: '同步令牌不正确' };
    if (res.status !== 200) return { ok: false, error: `服务器返回错误（${res.status}）` };
    const data = (res.data || {}) as { ok?: boolean; app?: string; seq?: number; name?: string; protocol?: number };
    if (!data.ok || data.app !== 'xjjt-sync') return { ok: false, error: '该地址不是本软件的同步服务端' };
    const srvProto = Number(data.protocol) || 1;
    if (srvProto > SYNC_PROTOCOL) {
      return { ok: false, error: `服务器协议版本（${srvProto}）高于本机客户端（${SYNC_PROTOCOL}），请先升级本机软件` };
    }
    return { ok: true, seq: Number(data.seq) || 0, name: data.name || '' };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 读取本地行，序列化成纯 JSON 对象（null/数字/字符串） */
function readRowPayload(tbl: string, pk: string, rowId: string): { payload: Record<string, unknown>; updated_at: string } | null {
  const row = get<Record<string, unknown>>(`SELECT * FROM ${tbl} WHERE ${pk} = ?`, [rowId]);
  if (!row) return null;
  const payload: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    payload[k] = v === undefined ? null : v;
  }
  return { payload, updated_at: String(row.updated_at ?? '') };
}

let cachedDeviceName = '';

/** 本机设备名（主进程 os.hostname()），取不到则空串 */
async function localDeviceName(): Promise<string> {
  if (cachedDeviceName) return cachedDeviceName;
  try {
    const info = await desktop.appInfo();
    cachedDeviceName = String(info?.deviceName || info?.name || '').trim();
  } catch {
    cachedDeviceName = '';
  }
  return cachedDeviceName;
}

/** 推送本机 outbox 到服务端 */
async function pushOutbox(cfg: SyncConfig): Promise<number> {
  let pushed = 0;
  const deviceName = await localDeviceName();
  if (deviceName) {
    try {
      if (getLocalState('sync_device_name') !== deviceName) setLocalState('sync_device_name', deviceName);
    } catch {
      /* ignore */
    }
  }
  const maxBatches = 80;
  for (let b = 0; b < maxBatches; b++) {
    const rows = all<{ tbl: string; row_id: string; changed_at: string }>(
      'SELECT tbl, row_id, changed_at FROM sync_outbox ORDER BY changed_at ASC LIMIT 200',
    );
    if (!rows.length) break;

    const batch: Array<{
      tbl: string;
      rowId: string;
      payload: Record<string, unknown>;
      snapshotUpdatedAt: string;
      changedAt: string;
    }> = [];
    const invalid: Array<{ tbl: string; row_id: string }> = [];
    for (const row of rows) {
      const def = TABLE_MAP.get(row.tbl);
      if (!def) {
        invalid.push(row);
        continue;
      }
      const data = readRowPayload(def.name, def.pk, row.row_id);
      if (!data) {
        invalid.push(row);
        continue;
      }
      batch.push({
        tbl: def.name,
        rowId: row.row_id,
        payload: data.payload,
        snapshotUpdatedAt: data.updated_at,
        changedAt: row.changed_at,
      });
    }
    for (const inv of invalid) {
      runNoPersist('DELETE FROM sync_outbox WHERE tbl = ? AND row_id = ?', [inv.tbl, inv.row_id]);
    }
    if (!batch.length) continue;

    const res = await desktop.syncRequest({
      url: cfg.serverUrl,
      method: 'POST',
      path: '/api/sync/push',
      token: cfg.token,
      body: {
        deviceId: cfg.deviceId,
        deviceName,
        changes: batch.map((c) => ({ tbl: c.tbl, rowId: c.rowId, payload: c.payload })),
      },
      // 非 ASCII 设备名做 encodeURIComponent，服务端解码；同时 body 里也带一份
      headers: deviceName ? { ...SYNC_HEADERS, 'X-Device-Name': encodeURIComponent(deviceName) } : SYNC_HEADERS,
      timeoutMs: 60000,
    });
    if (!res.ok) throw new Error(res.error || '连接同步服务器失败');
    if (res.status === 401) throw new Error('同步令牌不正确');
    const data = (res.data || {}) as { ok?: boolean; error?: string };
    if (res.status === 426) throw new Error(data.error || '客户端版本过旧，请升级后再同步');
    if (res.status !== 200 || !data.ok) throw new Error(data.error || `服务器返回错误（${res.status}）`);

    // 只删除发送期间没有被再次修改的 outbox 记录
    for (const c of batch) {
      const def = TABLE_MAP.get(c.tbl);
      if (!def) continue;
      const cur = get<{ updated_at?: string }>(`SELECT updated_at FROM ${def.name} WHERE ${def.pk} = ?`, [c.rowId]);
      const curUpdated = String(cur?.updated_at ?? '');
      if (curUpdated === c.snapshotUpdatedAt) {
        runNoPersist('DELETE FROM sync_outbox WHERE tbl = ? AND row_id = ? AND changed_at = ?', [c.tbl, c.rowId, c.changedAt]);
      }
    }
    pushed += batch.length;
  }
  return pushed;
}

const columnCache = new Map<string, { cols: string[]; set: Set<string> }>();

function tableColumns(tbl: string): { cols: string[]; set: Set<string> } {
  const cached = columnCache.get(tbl);
  if (cached) return cached;
  const res = getDb().exec(`PRAGMA table_info(${tbl})`);
  const cols: string[] = [];
  if (res.length && res[0].values) {
    for (const row of res[0].values) {
      // PRAGMA table_info: cid, name, type, notnull, dflt_value, pk
      if (row && row[1]) cols.push(String(row[1]));
    }
  }
  const out = { cols, set: new Set(cols) };
  columnCache.set(tbl, out);
  return out;
}

interface RemoteChange {
  seq: number;
  tbl: string;
  rowId: string;
  payload: Record<string, unknown>;
  deviceId?: string;
  deviceName?: string;
  createdAt?: string;
}

/** 从变更 payload 里取一个可读的标题，用于「最近变更」列表 */
function changeTitle(payload: Record<string, unknown>): string {
  const pick = (k: string): string => {
    const v = payload[k];
    if (v === undefined || v === null) return '';
    if (typeof v === 'object') return '';
    return String(v).replace(/\s+/g, ' ').trim();
  };
  const name = pick('name');
  if (name) return name.slice(0, 120);
  const title = pick('title');
  if (title) return title.slice(0, 120);
  const content = pick('content');
  if (content) return content.slice(0, 40);
  const key = pick('key');
  if (key) return key.slice(0, 120);
  return '';
}

/** 把一批远端变更写入本地数据库（单事务） */
function applyRemoteChanges(
  list: RemoteChange[],
  opts: { preferRemote?: boolean } = {},
): { applied: number; conflicts: number; skipped: number } {
  let applied = 0;
  let conflicts = 0;
  let skipped = 0;
  if (!list.length) return { applied, conflicts, skipped };
  const db = getDb();
  let fkWasOn = true;
  try {
    db.run('PRAGMA foreign_keys = OFF');
    fkWasOn = false;
  } catch {
    /* ignore */
  }
  db.run('BEGIN');
  try {
    for (const ch of list) {
      const def = TABLE_MAP.get(ch.tbl);
      if (!def) {
        skipped++;
        continue;
      }
      const payload = ch.payload && typeof ch.payload === 'object' ? { ...ch.payload } : null;
      if (!payload) {
        skipped++;
        continue;
      }
      const pkVal = payload[def.pk] === undefined || payload[def.pk] === null ? ch.rowId : String(payload[def.pk]);
      payload[def.pk] = pkVal;
      const incomingUpdated = String(payload.updated_at ?? '');
      const local = get<{ updated_at?: string }>(`SELECT updated_at FROM ${def.name} WHERE ${def.pk} = ?`, [pkVal]);
      const localUpdated = String(local?.updated_at ?? '');
      // 首次同步时，阶段、默认设置等基础数据以服务器为准，避免新装电脑的默认值盖掉团队改过的配置
      const baseTable = ch.tbl === 'stages' || ch.tbl === 'app_settings';
      const forceRemote = !!opts.preferRemote && baseTable;
      if (local && localUpdated && incomingUpdated) {
        if (localUpdated === incomingUpdated) {
          // 自己推上去又拉回来的回声 / 已同步过
          skipped++;
          continue;
        }
        if (localUpdated > incomingUpdated && !forceRemote) {
          // 本地版本更新：保留本地，不覆盖
          conflicts++;
          skipped++;
          continue;
        }
      }
      const { cols, set: colSet } = tableColumns(def.name);
      const useCols = Object.keys(payload).filter((k) => colSet.has(k));
      if (!useCols.includes(def.pk)) {
        if (colSet.has(def.pk)) useCols.push(def.pk);
      }
      if (!useCols.length) {
        skipped++;
        continue;
      }
      const updateCols = useCols.filter((c) => c !== def.pk);
      const placeholders = useCols.map(() => '?').join(',');
      const sql =
        updateCols.length > 0
          ? `INSERT INTO ${def.name} (${useCols.join(', ')}) VALUES (${placeholders}) ON CONFLICT(${def.pk}) DO UPDATE SET ${updateCols
              .map((c) => `${c} = excluded.${c}`)
              .join(', ')}`
          : `INSERT OR IGNORE INTO ${def.name} (${useCols.join(', ')}) VALUES (${placeholders})`;
      // 先在 sync_incoming 登记，避免触发器把远端写入又登记进 outbox
      runNoPersist('DELETE FROM sync_incoming WHERE tbl = ? AND row_id = ?', [def.name, pkVal]);
      if (incomingUpdated) {
        runNoPersist('INSERT INTO sync_incoming (tbl, row_id, updated_at) VALUES (?,?,?)', [def.name, pkVal, incomingUpdated]);
      } else {
        // 没有 updated_at 的行：用不会匹配触发器判断的占位值
        runNoPersist('INSERT INTO sync_incoming (tbl, row_id, updated_at) VALUES (?,?,?)', [def.name, pkVal, '__none__']);
      }
      try {
        runNoPersist(
          sql,
          useCols.map((c) => {
            const v = payload[c];
            return (v === undefined ? null : v) as Param;
          }),
        );
      } catch (e) {
        console.error('[sync] apply row failed', def.name, pkVal, e);
        skipped++;
      }
      // 触发器的 WHEN 已执行完毕，登记可以清掉
      runNoPersist('DELETE FROM sync_incoming WHERE tbl = ? AND row_id = ?', [def.name, pkVal]);
      // 远端版本已覆盖本地，撤销该行本地待上传（避免把被覆盖的旧本地值又推回服务器）
      runNoPersist('DELETE FROM sync_outbox WHERE tbl = ? AND row_id = ?', [def.name, pkVal]);
      applied++;
      // 记一笔「最近变更」（谁、何时、改了什么）：本机独有，不参与同步
      try {
        const devId = String(ch.deviceId || '');
        const devName = String(ch.deviceName || '').trim() || devId.slice(0, 6);
        runNoPersist(
          'INSERT OR REPLACE INTO sync_recent_changes (seq, tbl, row_id, device_id, device_name, changed_at, title) VALUES (?,?,?,?,?,?,?)',
          [
            Number(ch.seq) || 0,
            ch.tbl,
            pkVal,
            devId,
            devName,
            String(ch.createdAt || '') || nowIso(),
            changeTitle(payload),
          ],
        );
      } catch {
        /* 记录失败不影响同步 */
      }
    }
    const lastSeq = list[list.length - 1].seq;
    runNoPersist('INSERT OR REPLACE INTO local_state (key, value) VALUES (?, ?)', [LS.cursor, String(lastSeq)]);
    db.run('COMMIT');
  } catch (e) {
    try {
      db.run('ROLLBACK');
    } catch {
      /* ignore */
    }
    if (!fkWasOn) {
      try {
        db.run('PRAGMA foreign_keys = ON');
      } catch {
        /* ignore */
      }
    }
    throw e;
  }
  if (!fkWasOn) {
    try {
      db.run('PRAGMA foreign_keys = ON');
    } catch {
      /* ignore */
    }
  }
  return { applied, conflicts, skipped };
}

/** 拉取服务端增量 */
async function pullRemote(
  cfg: SyncConfig,
  opts: { preferRemote?: boolean } = {},
): Promise<{ pulled: number; conflicts: number; skipped: number; cursor: number }> {
  let cursor = getSyncStatus().cursor;
  let pulled = 0;
  let conflicts = 0;
  let skipped = 0;
  for (let page = 0; page < 200; page++) {
    const res = await desktop.syncRequest({
      url: cfg.serverUrl,
      method: 'GET',
      path: `/api/sync/pull?cursor=${cursor}&limit=300&deviceId=${encodeURIComponent(cfg.deviceId)}`,
      token: cfg.token,
      headers: SYNC_HEADERS,
      timeoutMs: 60000,
    });
    if (!res.ok) throw new Error(res.error || '连接同步服务器失败');
    if (res.status === 401) throw new Error('同步令牌不正确');
    if (res.status === 426) {
      const raw = res.data && typeof res.data === 'object' ? (res.data as { error?: string }).error : '';
      throw new Error(String(raw || '客户端版本过旧，请升级后再同步'));
    }
    const data = (res.data || {}) as {
      ok?: boolean;
      error?: string;
      changes?: RemoteChange[];
      nextCursor?: number;
      hasMore?: boolean;
      seq?: number;
    };
    if (res.status !== 200 || !data.ok) throw new Error(data.error || `服务器返回错误（${res.status}）`);
    const list = Array.isArray(data.changes) ? data.changes : [];
    if (!list.length) {
      const next = Number(data.nextCursor);
      if (Number.isFinite(next) && next > cursor) {
        cursor = next;
        runNoPersist('INSERT OR REPLACE INTO local_state (key, value) VALUES (?, ?)', [LS.cursor, String(cursor)]);
      }
      break;
    }
    const r = applyRemoteChanges(list, opts);
    pulled += r.applied;
    conflicts += r.conflicts;
    skipped += r.skipped;
    const lastSeq = Number(list[list.length - 1].seq) || Number(data.nextCursor) || cursor;
    if (lastSeq > cursor) cursor = lastSeq;
    runNoPersist('INSERT OR REPLACE INTO local_state (key, value) VALUES (?, ?)', [LS.cursor, String(cursor)]);
    if (!data.hasMore) break;
  }
  return { pulled, conflicts, skipped, cursor };
}

function writeSyncMeta(lastError: string, result: Omit<SyncResult, 'finishedAt'>): void {
  try {
    runNoPersist('INSERT OR REPLACE INTO local_state (key, value) VALUES (?, ?)', [LS.lastAt, nowIso()]);
    runNoPersist('INSERT OR REPLACE INTO local_state (key, value) VALUES (?, ?)', [LS.lastError, lastError || '']);
    runNoPersist('INSERT OR REPLACE INTO local_state (key, value) VALUES (?, ?)', [
      LS.lastResult,
      JSON.stringify({ pushed: result.pushed, pulled: result.pulled, conflicts: result.conflicts, skipped: result.skipped, cursor: result.cursor }),
    ]);
  } catch {
    /* ignore */
  }
}

let running: Promise<SyncResult> | null = null;

async function doSync(opts: { pushOnly?: boolean; pullOnly?: boolean } = {}): Promise<SyncResult> {
  const cfg = getSyncConfig();
  const finishedAt = nowIso();
  if (!cfg.serverUrl || !cfg.token) {
    const res: SyncResult = {
      ok: false,
      pushed: 0,
      pulled: 0,
      conflicts: 0,
      skipped: 0,
      cursor: getSyncStatus().cursor,
      error: '请先配置同步服务器地址和同步令牌',
      finishedAt,
    };
    return res;
  }
  let pushed = 0;
  let pulled = 0;
  let conflicts = 0;
  let skipped = 0;
  try {
    // 先拉后推：新电脑 / 首次连接先把服务器数据拉下来，避免本机默认数据或旧数据先盖掉服务器
    const st0 = getSyncStatus();
    const firstSync = !st0.lastAt && st0.cursor === 0;
    if (!opts.pushOnly) {
      const r = await pullRemote(cfg, { preferRemote: firstSync });
      pulled = r.pulled;
      conflicts = r.conflicts;
      skipped = r.skipped;
    }
    if (!opts.pullOnly) pushed = await pushOutbox(cfg);
    const cursor = getSyncStatus().cursor;
    const res: SyncResult = { ok: true, pushed, pulled, conflicts, skipped, cursor, finishedAt: nowIso() };
    writeSyncMeta('', res);
    await persistNow();
    return res;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const res: SyncResult = { ok: false, pushed, pulled, conflicts, skipped, cursor: getSyncStatus().cursor, error: msg, finishedAt: nowIso() };
    writeSyncMeta(msg, res);
    await persistNow();
    return res;
  }
}

/** 执行一次同步（并发调用复用同一个任务） */
export function syncNow(opts: { pushOnly?: boolean; pullOnly?: boolean } = {}): Promise<SyncResult> {
  if (running) return running;
  running = doSync(opts).finally(() => {
    running = null;
  });
  return running;
}

export function isSyncing(): boolean {
  return !!running;
}

export interface RecentChange {
  seq: number;
  tbl: string;
  rowId: string;
  deviceId: string;
  deviceName: string;
  changedAt: string;
  title: string;
}

/** 最近同步进来的变更（本机记录，按时间倒序） */
export function listRecentChanges(limit = 50): RecentChange[] {
  const n = Math.max(1, Math.min(500, Math.floor(Number(limit) || 50)));
  try {
    const rows = all<{
      seq: number;
      tbl: string;
      row_id: string;
      device_id: string;
      device_name: string;
      changed_at: string;
      title: string;
    }>(
      'SELECT seq, tbl, row_id, device_id, device_name, changed_at, title FROM sync_recent_changes ORDER BY changed_at DESC, seq DESC LIMIT ?',
      [n],
    );
    return rows.map((r) => ({
      seq: Number(r.seq) || 0,
      tbl: String(r.tbl || ''),
      rowId: String(r.row_id || ''),
      deviceId: String(r.device_id || ''),
      deviceName: String(r.device_name || ''),
      changedAt: String(r.changed_at || ''),
      title: String(r.title || ''),
    }));
  } catch {
    return [];
  }
}

/** 清空本机的「最近变更」记录 */
export function clearRecentChanges(): void {
  try {
    run('DELETE FROM sync_recent_changes');
  } catch {
    /* ignore */
  }
}
