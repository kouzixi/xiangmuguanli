// 轻量 DXF 解析器：把常见 CAD 实体（直线 / 多段线 / 圆 / 圆弧 / 椭圆 / 样条 / 文字 / 点 / 块引用）
// 解析为可在 Canvas 上绘制的折线、点与文字。覆盖 R12～R2018 的 ASCII DXF 常见图纸。
//
// 性能要点：
//  - parseDxfAsync 分片解析并把控制权交还浏览器（大图纸不会卡死界面）；
//  - 单独提取 POINT 实体（测绘点/放样点），避免退化成零长度线段看不见；
//  - 对超大图纸设置点数 / 文字 / 实体上限，防止内存爆掉。
export type Pt = [number, number];

export interface DxfPoint {
  x: number;
  y: number;
}

export interface DxfText {
  x: number;
  y: number;
  text: string;
  height: number;
  rotation: number;
  layer: string;
}

export interface DxfDrawing {
  polylines: Pt[][];
  points: DxfPoint[];
  texts: DxfText[];
  entityCount: number;
  layers: string[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  /** 图纸超出安全上限、部分内容被跳过 */
  truncated: boolean;
  /** 解析耗时（毫秒） */
  parseMs: number;
}

interface Pair {
  code: number;
  value: string;
}

interface RawEntity {
  type: string;
  pairs: Pair[];
}

const IGNORED = new Set([
  'DIMENSION',
  'LEADER',
  'MLEADER',
  'HATCH',
  'SOLID',
  '3DFACE',
  'IMAGE',
  'WIPEOUT',
  'XLINE',
  'RAY',
  'VIEWPORT',
  'ATTDEF',
  'ATTRIB',
]);

// 安全上限：防止异常巨大的文件把界面/内存卡死
const MAX_POLYLINE_POINTS = 1_500_000;
const MAX_POINTS = 150_000;
const MAX_TEXTS = 30_000;
const MAX_ENTITIES = 300_000;

const nextTick = () => new Promise<void>((r) => setTimeout(r, 0));

function num(pairs: Pair[], code: number, def = 0): number {
  for (const p of pairs) {
    if (p.code === code) {
      const n = Number(p.value);
      return Number.isFinite(n) ? n : def;
    }
  }
  return def;
}

function str(pairs: Pair[], code: number, def = ''): string {
  for (const p of pairs) {
    if (p.code === code) return p.value;
  }
  return def;
}

function layerOf(pairs: Pair[]): string {
  return str(pairs, 8, '0') || '0';
}

function sampleArc(cx: number, cy: number, r: number, a0: number, a1: number, segments = 24): Pt[] {
  let start = a0;
  let end = a1;
  // DXF 角度以度为单位、逆时针；保证从 start 逆时针到 end
  while (end < start) end += 360;
  const sweep = end - start;
  const n = Math.max(3, Math.ceil((segments * sweep) / 360));
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((start + (sweep * i) / n) * Math.PI) / 180;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

function sampleEllipse(pairs: Pair[]): Pt[] {
  const cx = num(pairs, 10);
  const cy = num(pairs, 20);
  const mx = num(pairs, 11);
  const my = num(pairs, 21);
  const ratio = num(pairs, 40, 1) || 1;
  const t0 = num(pairs, 41, 0);
  const t1 = num(pairs, 42, Math.PI * 2);
  const major = Math.hypot(mx, my);
  if (major <= 0) return [];
  const minor = major * ratio;
  const rot = Math.atan2(my, mx);
  let start = t0;
  let end = t1;
  while (end <= start) end += Math.PI * 2;
  const n = 48;
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = start + ((end - start) * i) / n;
    const lx = major * Math.cos(t);
    const ly = minor * Math.sin(t);
    pts.push([cx + lx * Math.cos(rot) - ly * Math.sin(rot), cy + lx * Math.sin(rot) + ly * Math.cos(rot)]);
  }
  return pts;
}

function transformPt(p: Pt, tx: number, ty: number, sx: number, sy: number, rotDeg: number): Pt {
  const r = (rotDeg * Math.PI) / 180;
  const x = p[0] * sx;
  const y = p[1] * sy;
  return [tx + x * Math.cos(r) - y * Math.sin(r), ty + x * Math.sin(r) + y * Math.cos(r)];
}

interface GeoOut {
  polylines: Pt[][];
  points: Pt[];
}

/** 把一个实体转成折线 / 点（块引用递归展开） */
function collectGeometry(e: RawEntity, blocks: Map<string, RawEntity[]>, depth: number, out: GeoOut): void {
  if (depth > 4) return;
  const { type, pairs } = e;
  if (type === 'LINE') {
    out.polylines.push([
      [num(pairs, 10), num(pairs, 20)],
      [num(pairs, 11), num(pairs, 21)],
    ]);
    return;
  }
  if (type === 'LWPOLYLINE') {
    const pts: Pt[] = [];
    let curX: number | null = null;
    for (const p of pairs) {
      if (p.code === 10) curX = Number(p.value);
      else if (p.code === 20 && curX !== null) {
        pts.push([curX, Number(p.value)]);
        curX = null;
      }
    }
    if (pts.length < 2) return;
    const closed = (num(pairs, 70) & 1) === 1;
    if (closed) pts.push(pts[0]);
    out.polylines.push(pts);
    return;
  }
  if (type === 'CIRCLE') {
    out.polylines.push(sampleArc(num(pairs, 10), num(pairs, 20), num(pairs, 40), 0, 360, 48));
    return;
  }
  if (type === 'ARC') {
    out.polylines.push(sampleArc(num(pairs, 10), num(pairs, 20), num(pairs, 40), num(pairs, 50), num(pairs, 51), 32));
    return;
  }
  if (type === 'ELLIPSE') {
    const pts = sampleEllipse(pairs);
    if (pts.length) out.polylines.push(pts);
    return;
  }
  if (type === 'SPLINE') {
    const fit: Pt[] = [];
    const ctrl: Pt[] = [];
    let cx: number | null = null;
    let fx: number | null = null;
    for (const p of pairs) {
      if (p.code === 10) cx = Number(p.value);
      else if (p.code === 20 && cx !== null) {
        ctrl.push([cx, Number(p.value)]);
        cx = null;
      } else if (p.code === 11) fx = Number(p.value);
      else if (p.code === 21 && fx !== null) {
        fit.push([fx, Number(p.value)]);
        fx = null;
      }
    }
    const pts = fit.length >= 2 ? fit : ctrl;
    if (pts.length >= 2) out.polylines.push(pts);
    return;
  }
  if (type === 'POINT') {
    out.points.push([num(pairs, 10), num(pairs, 20)]);
    return;
  }
  if (type === 'INSERT') {
    const name = str(pairs, 2);
    const block = blocks.get(name);
    if (!block || !block.length) return;
    const tx = num(pairs, 10);
    const ty = num(pairs, 20);
    const sx = num(pairs, 41, 1) || 1;
    const sy = num(pairs, 42, 1) || 1;
    const rot = num(pairs, 50, 0);
    const sub: GeoOut = { polylines: [], points: [] };
    for (const part of block) collectGeometry(part, blocks, depth + 1, sub);
    for (const shape of sub.polylines) {
      let same = shape.length === 2 && shape[0][0] === shape[1][0] && shape[0][1] === shape[1][1];
      if (!same) out.polylines.push(shape.map((p) => transformPt(p, tx, ty, sx, sy, rot)));
    }
    for (const p of sub.points) out.points.push(transformPt(p, tx, ty, sx, sy, rot));
  }
}

function parseEntities(tokens: Pair[], start: number, end: number): RawEntity[] {
  const out: RawEntity[] = [];
  let cur: RawEntity | null = null;
  for (let i = start; i < end; i++) {
    const { code, value } = tokens[i];
    if (code === 0) {
      if (cur) out.push(cur);
      const t = value.trim().toUpperCase();
      if (t === 'ENDSEC' || t === 'ENDBLK' || t === 'EOF') {
        cur = null;
        continue;
      }
      cur = { type: t, pairs: [] };
    } else if (cur) {
      cur.pairs.push({ code, value: value.trim() });
    }
  }
  if (cur) out.push(cur);
  return out;
}

export async function parseDxfAsync(
  text: string,
  onProgress?: (ratio: number) => void,
): Promise<DxfDrawing> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  // ---- 1) 词法：行 → (code, value) 对（分片，避免大文件卡死） ----
  const lines = text.split(/\r?\n/);
  const tokens: Pair[] = [];
  const pairCount = Math.floor(lines.length / 2);
  for (let pi = 0; pi < pairCount; pi++) {
    const i = pi * 2;
    const code = Number(lines[i].trim());
    if (Number.isFinite(code)) tokens.push({ code, value: lines[i + 1] ?? '' });
    if (pi > 0 && pi % 100000 === 0) {
      onProgress?.(0.1 * (pi / Math.max(1, pairCount)));
      await nextTick();
    }
  }

  // ---- 2) 按 SECTION 划分 ----
  const sections: { name: string; start: number; end: number }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].code === 0 && tokens[i].value.trim().toUpperCase() === 'SECTION') {
      const next = tokens[i + 1];
      const name = next && next.code === 2 ? next.value.trim().toUpperCase() : '';
      let end = tokens.length;
      for (let j = i + 1; j < tokens.length; j++) {
        if (tokens[j].code === 0 && tokens[j].value.trim().toUpperCase() === 'ENDSEC') {
          end = j;
          break;
        }
      }
      sections.push({ name, start: i + 2, end });
      i = end;
    }
  }
  onProgress?.(0.12);
  await nextTick();

  // ---- 3) 解析 BLOCKS ----
  const blocks = new Map<string, RawEntity[]>();
  const blocksSec = sections.find((s) => s.name === 'BLOCKS');
  if (blocksSec) {
    let i = blocksSec.start;
    while (i < blocksSec.end) {
      const t = tokens[i];
      if (t.code === 0 && t.value.trim().toUpperCase() === 'BLOCK') {
        const j = i + 1;
        let name = '';
        let k = j;
        while (k < blocksSec.end) {
          if (tokens[k].code === 0) break;
          if (tokens[k].code === 2) name = tokens[k].value.trim();
          k++;
        }
        let e = k;
        while (e < blocksSec.end) {
          if (tokens[e].code === 0 && tokens[e].value.trim().toUpperCase() === 'ENDBLK') break;
          e++;
        }
        if (name) blocks.set(name, parseEntities(tokens, k, e));
        i = e + 1;
      } else {
        i++;
      }
    }
  }
  onProgress?.(0.15);

  // ---- 4) 解析 ENTITIES ----
  const entsSec = sections.find((s) => s.name === 'ENTITIES');
  const entities = entsSec ? parseEntities(tokens, entsSec.start, entsSec.end) : [];

  const polylines: Pt[][] = [];
  const points: DxfPoint[] = [];
  const texts: DxfText[] = [];
  const layers = new Set<string>();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let entityCount = 0;
  let totalPolyPoints = 0;
  let truncated = false;

  const track = (p: Pt) => {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return;
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  };

  for (let i = 0; i < entities.length; i++) {
    const e = entities[i];
    if (IGNORED.has(e.type)) continue;
    entityCount++;
    if (layers.size < 200) layers.add(layerOf(e.pairs));
    if (entityCount > MAX_ENTITIES) {
      truncated = true;
      break;
    }

    if (e.type === 'POLYLINE') {
      const pts: Pt[] = [];
      let j = i + 1;
      while (j < entities.length) {
        const sub = entities[j];
        if (sub.type === 'VERTEX') {
          const p: Pt = [num(sub.pairs, 10), num(sub.pairs, 20)];
          pts.push(p);
          track(p);
          j++;
        } else if (sub.type === 'SEQEND') {
          j++;
          break;
        } else {
          break;
        }
      }
      i = j - 1;
      if (pts.length >= 2) {
        const closed = (num(e.pairs, 70) & 1) === 1;
        if (closed) pts.push(pts[0]);
        if (totalPolyPoints + pts.length > MAX_POLYLINE_POINTS) {
          truncated = true;
        } else {
          polylines.push(pts);
          totalPolyPoints += pts.length;
        }
      }
    } else if (e.type === 'TEXT' || e.type === 'MTEXT') {
      let content = '';
      if (e.type === 'MTEXT') {
        for (const p of e.pairs) if (p.code === 3 || p.code === 1) content += p.value;
        content = content
          .replace(/\\P/g, '\n')
          .replace(/\\[A-Za-z][^;]*;/g, '')
          .replace(/[{}]/g, '');
      } else {
        content = str(e.pairs, 1);
      }
      if (content.trim()) {
        if (texts.length >= MAX_TEXTS) {
          truncated = true;
        } else {
          const x = num(e.pairs, 10);
          const y = num(e.pairs, 20);
          const height = num(e.pairs, 40, 2.5) || 2.5;
          const rotation = num(e.pairs, 50, 0);
          texts.push({ x, y, text: content.trim(), height, rotation, layer: layerOf(e.pairs) });
          track([x, y]);
          track([x + height * Math.max(1, content.length * 0.6), y + height]);
        }
      }
    } else if (!IGNORED.has(e.type)) {
      if (totalPolyPoints >= MAX_POLYLINE_POINTS && points.length >= MAX_POINTS) {
        truncated = true;
      } else {
        const geo: GeoOut = { polylines: [], points: [] };
        collectGeometry(e, blocks, 0, geo);
        for (const shape of geo.polylines) {
          if (shape.length < 2) continue;
          if (totalPolyPoints + shape.length > MAX_POLYLINE_POINTS) {
            truncated = true;
            continue;
          }
          polylines.push(shape);
          totalPolyPoints += shape.length;
          for (const p of shape) track(p);
        }
        for (const p of geo.points) {
          if (points.length >= MAX_POINTS) {
            truncated = true;
            break;
          }
          if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
          points.push({ x: p[0], y: p[1] });
          track(p);
        }
      }
    }

    if (entityCount % 400 === 0) {
      onProgress?.(0.15 + 0.83 * (i / Math.max(1, entities.length)));
      await nextTick();
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    minX = 0;
    minY = 0;
    maxX = 100;
    maxY = 100;
  }

  onProgress?.(1);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    polylines,
    points,
    texts,
    entityCount,
    layers: [...layers].slice(0, 40),
    bounds: { minX, minY, maxX, maxY },
    truncated,
    parseMs: Math.round(t1 - t0),
  };
}
