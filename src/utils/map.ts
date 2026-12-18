// 地图几何工具：GeoJSON 解析、代表点计算、类型中文名
import type { GeoJSONGeometry } from '../types';

/** 中国全图默认中心（纬度, 经度 — Leaflet 顺序） */
export const DEFAULT_MAP_CENTER: [number, number] = [35.86, 104.19];

export function parseGeometry(s: string | null | undefined): GeoJSONGeometry | null {
  if (!s) return null;
  try {
    const g = JSON.parse(s) as GeoJSONGeometry;
    if (g && typeof g === 'object' && typeof g.type === 'string') return g;
  } catch {
    /* 非法 JSON 忽略 */
  }
  return null;
}

export function geometryLabel(g: GeoJSONGeometry | null | undefined): string {
  if (!g) return '无';
  switch (g.type) {
    case 'LineString':
    case 'MultiLineString':
      return '线状（道路 / 管线等）';
    case 'Polygon':
    case 'MultiPolygon':
      return '面状（范围 / 地块等）';
    case 'Point':
      return '点';
    default:
      return String(g.type);
  }
}

export function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

function lineMidpoint(coords: number[][]): { lng: number; lat: number } | null {
  if (!coords.length) return null;
  if (coords.length === 1) return { lng: coords[0][0], lat: coords[0][1] };
  let total = 0;
  const segs: Array<{ d: number; i: number }> = [];
  for (let i = 0; i < coords.length - 1; i++) {
    const dx = coords[i + 1][0] - coords[i][0];
    const dy = coords[i + 1][1] - coords[i][1];
    const d = Math.hypot(dx, dy);
    segs.push({ d, i });
    total += d;
  }
  if (total === 0) return { lng: coords[0][0], lat: coords[0][1] };
  const half = total / 2;
  let acc = 0;
  for (const s of segs) {
    if (acc + s.d >= half) {
      const t = s.d === 0 ? 0 : (half - acc) / s.d;
      const a = coords[s.i];
      const b = coords[s.i + 1];
      return { lng: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t };
    }
    acc += s.d;
  }
  const last = coords[coords.length - 1];
  return { lng: last[0], lat: last[1] };
}

function centroid(pts: number[][]): { lng: number; lat: number } | null {
  if (!pts.length) return null;
  let sx = 0;
  let sy = 0;
  for (const p of pts) {
    sx += p[0];
    sy += p[1];
  }
  return { lng: sx / pts.length, lat: sy / pts.length };
}

/** 代表点：线取全长中点，面取顶点平均中心（与坐标顺序无关的近似值） */
export function representativePoint(g: GeoJSONGeometry): { lng: number; lat: number } | null {
  try {
    if (g.type === 'LineString') return lineMidpoint(g.coordinates as number[][]);
    if (g.type === 'MultiLineString') {
      const lines = g.coordinates as number[][][];
      return lines.length ? lineMidpoint(lines[0]) : null;
    }
    if (g.type === 'Polygon') {
      const ring = (g.coordinates as number[][][])[0] ?? [];
      // 去掉闭合重复的最后一个点
      const open = ring.length > 1 ? ring.slice(0, ring.length - 1) : ring;
      return centroid(open);
    }
    if (g.type === 'MultiPolygon') {
      const ring = (g.coordinates as number[][][][])[0]?.[0] ?? [];
      const open = ring.length > 1 ? ring.slice(0, ring.length - 1) : ring;
      return centroid(open);
    }
    if (g.type === 'Point') {
      const c = g.coordinates as number[];
      return { lng: c[0], lat: c[1] };
    }
  } catch {
    /* ignore */
  }
  return null;
}
