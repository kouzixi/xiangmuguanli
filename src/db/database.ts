// SQLite（sql.js / WASM）初始化、迁移与持久化。
// 数据库整体跑在渲染进程里（内存中的 SQLite），每次写入后导出字节流，
// 通过 desktop.dbWrite 原子写回磁盘（Electron 下是 userData/data/projectkeeper.sqlite）。
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { MIGRATIONS } from './schema';
import { desktop } from '../desktop';

let SQL: SqlJsStatic | null = null;
let db: Database | null = null;
let initPromise: Promise<Database> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistChain: Promise<unknown> = Promise.resolve();

async function loadSqlJs(): Promise<SqlJsStatic> {
  if (SQL) return SQL;
  if (desktop.isElectron) {
    const bytes = await desktop.getSqlWasm();
    if (bytes && bytes.length) {
      const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      SQL = await initSqlJs({ wasmBinary: buf as ArrayBuffer });
      return SQL;
    }
  }
  SQL = await initSqlJs({ locateFile: () => wasmUrl });
  return SQL;
}

function getUserVersion(database: Database): number {
  try {
    const res = database.exec('PRAGMA user_version');
    const v = res[0]?.values?.[0]?.[0];
    return typeof v === 'number' ? v : 0;
  } catch {
    return 0;
  }
}

function runMigrations(database: Database): void {
  const cur = getUserVersion(database);
  for (let v = cur; v < MIGRATIONS.length; v++) {
    const sql = MIGRATIONS[v];
    database.run('BEGIN');
    try {
      database.run(sql);
      database.run(`PRAGMA user_version = ${v + 1}`);
      database.run('COMMIT');
    } catch (e) {
      try {
        database.run('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw new Error(`数据库迁移 v${v + 1} 失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

async function doOpen(): Promise<Database> {
  const sql = await loadSqlJs();
  const bytes = await desktop.dbRead();
  const database = bytes && bytes.length ? new sql.Database(bytes) : new sql.Database();
  database.run('PRAGMA foreign_keys = ON;');
  runMigrations(database);
  db = database;
  return database;
}

/** 打开（或首次创建）本地数据库；重复调用返回同一个 Promise */
export function openDatabase(): Promise<Database> {
  if (!initPromise) initPromise = doOpen();
  return initPromise;
}

export function getDb(): Database {
  if (!db) throw new Error('数据库尚未初始化');
  return db;
}

export function isDbReady(): boolean {
  return !!db;
}

/** 导出当前数据库字节（备份/同步用） */
export function exportBytes(): Uint8Array {
  return getDb().export();
}

/** 立即把当前数据库写到磁盘（串行化，避免并发写乱序） */
export function persistNow(): Promise<void> {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (!db) return Promise.resolve();
  const bytes = db.export();
  persistChain = persistChain.then(async () => {
    try {
      await desktop.dbWrite(bytes);
    } catch (e) {
      console.error('[db] persist failed', e);
    }
  });
  return persistChain.then(() => undefined);
}

/** 防抖持久化：一次交互里的多次写入合并成一次落盘 */
export function persistSoon(delay = 120): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistNow();
  }, delay);
}

/** 导出一份备份文件（Electron 会弹保存对话框） */
export async function exportBackup(): Promise<{ ok: boolean; canceled?: boolean; path?: string }> {
  return desktop.dbExport(exportBytes());
}

/** 用备份字节流替换当前数据库（校验 + 迁移 + 落盘） */
export async function replaceWithBackupBytes(
  bytes: Uint8Array,
): Promise<{ ok: boolean; error?: string }> {
  if (!bytes || !bytes.length) return { ok: false, error: '备份文件为空' };
  const sql = await loadSqlJs();
  let next: Database;
  try {
    next = new sql.Database(bytes);
  } catch {
    return { ok: false, error: '不是有效的 SQLite 数据库文件' };
  }
  try {
    next.run('PRAGMA foreign_keys = ON;');
    runMigrations(next);
    const hasProjects = next.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='projects'");
    if (!hasProjects.length) {
      try { next.close(); } catch { /* ignore */ }
      return { ok: false, error: '这不是厦金大桥测控中心项目管理的数据库备份（缺少 projects 表）' };
    }
  } catch (e) {
    try { next.close(); } catch { /* ignore */ }
    return { ok: false, error: '导入失败：' + (e instanceof Error ? e.message : String(e)) };
  }
  const old = db;
  db = next;
  try { old?.close(); } catch { /* ignore */ }
  await persistNow();
  return { ok: true };
}

/** 从备份文件导入并替换当前数据库（Electron 会弹打开对话框） */
export async function importBackup(): Promise<{ ok: boolean; canceled?: boolean; path?: string; error?: string }> {
  const picked = await desktop.dbImport();
  if (!picked.ok) return picked;
  const r = await replaceWithBackupBytes(picked.bytes ?? new Uint8Array());
  return r.ok ? { ok: true, path: picked.path } : { ok: false, path: picked.path, error: r.error };
}

export function schemaVersion(): number {
  return getUserVersion(getDb());
}
