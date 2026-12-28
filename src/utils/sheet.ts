export interface SheetPreview {
  name: string;
  rows: string[][];
  totalRows: number;
  totalCols: number;
  truncated: boolean;
}

export interface WorkbookPreview {
  sheets: SheetPreview[];
}

const MAX_ROWS = 1000;
const MAX_COLS = 60;

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    const d = v;
    const pad = (n: number) => String(n).padStart(2, '0');
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const hasTime = d.getHours() || d.getMinutes() || d.getSeconds();
    return hasTime ? `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}` : date;
  }
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '';
    // 避免浮点误差展示很长的小数
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e10) / 1e10);
  }
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

/**
 * 解析 Excel / WPS 表格 / CSV / TSV 为可预览的二维表格。
 * 使用 SheetJS（xlsx）支持 xlsx / xls / xlsm / xlsb / ods / et / csv / tsv。
 */
export async function parseSheetPreview(
  bytes: Uint8Array,
  ext: string,
  text?: string,
): Promise<WorkbookPreview> {
  const XLSX = await import('xlsx');
  const lower = String(ext || '').toLowerCase();
  let wb: import('xlsx').WorkBook;
  if (lower === 'csv' || lower === 'tsv') {
    const raw = text ?? new TextDecoder('utf-8').decode(bytes);
    wb = XLSX.read(raw, {
      type: 'string',
      raw: false,
      FS: lower === 'tsv' ? '\t' : undefined,
    });
  } else {
    wb = XLSX.read(bytes, { type: 'array', cellDates: true, cellNF: false, cellHTML: false });
  }
  const sheets: SheetPreview[] = [];
  for (const name of wb.SheetNames || []) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    let rawRows: unknown[][];
    try {
      rawRows = XLSX.utils.sheet_to_json(ws, {
        header: 1,
        raw: false,
        defval: '',
        blankrows: false,
      }) as unknown[][];
    } catch {
      rawRows = [];
    }
    const totalRows = rawRows.length;
    let totalCols = 0;
    for (const r of rawRows) {
      if (Array.isArray(r) && r.length > totalCols) totalCols = r.length;
    }
    const rows = rawRows.slice(0, MAX_ROWS).map((r) => {
      const arr = Array.isArray(r) ? r : [];
      const row: string[] = [];
      const n = Math.min(arr.length, MAX_COLS);
      for (let i = 0; i < n; i++) row.push(cellText(arr[i]));
      return row;
    });
    sheets.push({
      name: String(name || `Sheet${sheets.length + 1}`),
      rows,
      totalRows,
      totalCols,
      truncated: totalRows > MAX_ROWS || totalCols > MAX_COLS,
    });
  }
  return { sheets };
}
