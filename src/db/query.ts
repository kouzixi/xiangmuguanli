// 轻量查询封装：sql.js 是同步 API，业务仓库（repo）直接用这些函数。
import { getDb, persistSoon } from './database';

type Param = string | number | null | Uint8Array;

export function all<T = Record<string, unknown>>(sql: string, params: Param[] = []): T[] {
  const stmt = getDb().prepare(sql);
  try {
    if (params.length) stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

export function get<T = Record<string, unknown>>(sql: string, params: Param[] = []): T | undefined {
  return all<T>(sql, params)[0];
}

/** 写操作：执行后触发防抖落盘（不需要业务代码到处调 persist） */
export function run(sql: string, params: Param[] = []): void {
  getDb().run(sql, params);
  persistSoon();
}

/** 写操作（不触发落盘）：用于批量写入（如文件全文索引），由调用方在批量结束后统一 persistNow */
export function runNoPersist(sql: string, params: Param[] = []): void {
  getDb().run(sql, params);
}

/** 返回受影响行数（或 last_insert_rowid 不适用，因为主键是 TEXT） */
export function count(sql: string, params: Param[] = []): number {
  const row = get<{ c: number }>(sql, params);
  return row ? Number(row.c) : 0;
}

export type { Param };
