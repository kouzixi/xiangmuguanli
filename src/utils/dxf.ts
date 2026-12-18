// 轻量 DXF 解析器：把常见 CAD 实体（直线 / 多段线 / 圆 / 圆弧 / 椭圆 / 样条 / 文字 / 块引用）
// 解析为可在 SVG 中绘制的折线与文字。覆盖 R12～R2018 的 ASCII DXF 常见图纸。
export type Pt = [number, number];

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
  texts: DxfText[];
  entityCount: number;
  layers: string[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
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

function has(pairs: Pair[], code: number): boolean {
  for (const p of pairs) if (p.code === code) return true;
  return false;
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

function getEntityPolylines(e: RawEntity, blocks: Map<string, RawEntity[]>, depth: number): Pt[][] {
  if (depth > 3) return [];
  const { type, pairs } = e;
  if (type === 'LINE') {
    return [
      [
        [num(pairs, 10), num(pairs, 20)],
        [num(pairs, 11), num(pairs, 21)],
      ],
    ];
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
    if (pts.length < 2) return [];
    const closed = (num(pairs, 70) & 1) === 1;
    if (closed) pts.push(pts[0]);
    return [pts];
  }
  if (type === 'CIRCLE') {
    return [sampleArc(num(pairs, 10), num(pairs, 20), num(pairs, 40), 0, 360, 48)];
  }
  if (type === 'ARC') {
    return [sampleArc(num(pairs, 10), num(pairs, 20), num(pairs, 40), num(pairs, 50), num(pairs, 51), 32)];
  }
  if (type === 'ELLIPSE') {
    const pts = sampleEllipse(pairs);
    return pts.length ? [pts] : [];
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
    return pts.length >= 2 ? [pts] : [];
  }
  if (type === 'POINT') {
    const x = num(pairs, 10);
    const y = num(pairs, 20);
    return [
      [
        [x, y],
        [x, y],
      ],
    ];
  }
  if (type === 'INSERT') {
    const name = str(pairs, 2);
    const block = blocks.get(name);
    if (!block || !block.length) return [];
    const tx = num(pairs, 10);
    const ty = num(pairs, 20);
    const sx = num(pairs, 41, 1) || 1;
    const sy = num(pairs, 42, 1) || 1;
    const rot = num(pairs, 50, 0);
    const out: Pt[][] = [];
    for (const sub of block) {
      const shapes = getEntityPolylines(sub, blocks, depth + 1);
      for (const shape of shapes) {
        if (shape.length === 2 && shape[0][0] === shape[1][0] && shape[0][1] === shape[1][1]) continue;
        out.push(shape.map((p) => transformPt(p, tx, ty, sx, sy, rot)));
      }
    }
    return out;
  }
  return [];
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

export function parseDxf(text: string): DxfDrawing {
  const lines = text.split(/\r?\n/);
  const tokens: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim());
    if (!Number.isFinite(code)) continue;
    tokens.push({ code, value: lines[i + 1] ?? '' });
  }

  // 按 SECTION 划分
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

  // 解析 BLOCKS
  const blocks = new Map<string, RawEntity[]>();
  const blocksSec = sections.find((s) => s.name === 'BLOCKS');
  if (blocksSec) {
    let i = blocksSec.start;
    while (i < blocksSec.end) {
      const t = tokens[i];
      if (t.code === 0 && t.value.trim().toUpperCase() === 'BLOCK') {
        // 读取块名 (2)，随后收集到 ENDBLK
        let j = i + 1;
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

  // 解析 ENTITIES
  const entsSec = sections.find((s) => s.name === 'ENTITIES');
  const entities = entsSec ? parseEntities(tokens, entsSec.start, entsSec.end) : [];

  const polylines: Pt[][] = [];
  const texts: DxfText[] = [];
  const layers = new Set<string>();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let entityCount = 0;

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
    layers.add(layerOf(e.pairs));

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
        polylines.push(pts);
      }
      continue;
    }

    if (e.type === 'TEXT' || e.type === 'MTEXT') {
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
        const x = num(e.pairs, 10);
        const y = num(e.pairs, 20);
        const height = num(e.pairs, 40, 2.5) || 2.5;
        const rotation = num(e.pairs, 50, 0);
        texts.push({ x, y, text: content.trim(), height, rotation, layer: layerOf(e.pairs) });
        track([x, y]);
        track([x + height * Math.max(1, content.length * 0.6), y + height]);
      }
      continue;
    }

    // 块引用里可能包含文字：简化处理，仅渲染几何
    const shapes = getEntityPolylines(e, blocks, 0);
    for (const pts of shapes) {
      if (pts.length >= 2) {
        polylines.push(pts);
        for (const p of pts) track(p);
      }
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    minX = 0;
    minY = 0;
    maxX = 100;
    maxY = 100;
  }

  return {
    polylines,
    texts,
    entityCount,
    layers: [...layers].slice(0, 20),
    bounds: { minX, minY, maxX, maxY },
  };
}
