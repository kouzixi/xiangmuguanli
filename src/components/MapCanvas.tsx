import { useEffect, useRef } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { GeoJSONGeometry, MapMarker } from '../types';
import { cn } from '../utils';

export type BaseMapKind = 'tdt-vec' | 'tdt-img' | 'osm';

export interface MapFocus {
  lat: number;
  lng: number;
  zoom?: number;
  nonce: number;
}

interface Props {
  center?: [number, number]; // [lat, lng]
  zoom?: number;
  markers?: MapMarker[];
  geometry?: GeoJSONGeometry | null;
  draftGeometry?: GeoJSONGeometry | null;
  vertices?: Array<{ lng: number; lat: number }>;
  baseLayer: BaseMapKind;
  tdtKey: string;
  onMapClick?: (lng: number, lat: number) => void;
  onMarkerClick?: (id: string) => void;
  /** 变化时自动缩放到 markers / geometry 的范围 */
  fitKey?: string;
  focus?: MapFocus | null;
  className?: string;
}

function tdtUrl(layer: string, key: string): string {
  return (
    `https://t{s}.tianditu.gov.cn/${layer}_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0` +
    `&LAYER=${layer}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles` +
    `&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${encodeURIComponent(key)}`
  );
}

/**
 * Leaflet 地图容器：支持天地图矢量 / 天地图影像 / OpenStreetMap 三种底图，
 * 显示项目标记、GeoJSON 几何（线 / 面）、草稿图形与点击回调。
 */
export default function MapCanvas({
  center = [35.86, 104.19],
  zoom = 4,
  markers,
  geometry,
  draftGeometry,
  vertices,
  baseLayer,
  tdtKey,
  onMapClick,
  onMarkerClick,
  fitKey,
  focus,
  className,
}: Props) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseRef = useRef<{ base?: L.TileLayer; labels?: L.TileLayer }>({});
  const markerGroupRef = useRef<L.LayerGroup | null>(null);
  const geoGroupRef = useRef<L.LayerGroup | null>(null);
  const clickCb = useRef(onMapClick);
  clickCb.current = onMapClick;
  const markerCb = useRef(onMarkerClick);
  markerCb.current = onMarkerClick;

  // 初始化地图（只做一次）
  useEffect(() => {
    const el = elRef.current;
    if (!el || mapRef.current) return;
    const map = L.map(el, {
      center,
      zoom,
      zoomControl: true,
      attributionControl: true,
      preferCanvas: true,
      minZoom: 3,
      maxZoom: 18,
    });
    mapRef.current = map;
    markerGroupRef.current = L.layerGroup().addTo(map);
    geoGroupRef.current = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => {
      clickCb.current?.(e.latlng.lng, e.latlng.lat);
    });
    let ro: ResizeObserver | null = null;
    try {
      ro = new ResizeObserver(() => map.invalidateSize());
      ro.observe(el);
    } catch {
      /* ignore */
    }
    const timer = setTimeout(() => map.invalidateSize(), 120);
    return () => {
      clearTimeout(timer);
      ro?.disconnect();
      map.remove();
      mapRef.current = null;
      markerGroupRef.current = null;
      geoGroupRef.current = null;
      baseRef.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 底图切换
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (baseRef.current.base) map.removeLayer(baseRef.current.base);
    if (baseRef.current.labels) map.removeLayer(baseRef.current.labels);
    baseRef.current = {};
    if (baseLayer === 'osm') {
      const base = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map);
      baseRef.current = { base };
    } else {
      const vec = baseLayer === 'tdt-vec';
      const base = L.tileLayer(tdtUrl(vec ? 'vec' : 'img', tdtKey), {
        subdomains: '01234567',
        maxZoom: 18,
        attribution: '&copy; 天地图',
      }).addTo(map);
      const labels = L.tileLayer(tdtUrl(vec ? 'cva' : 'cia', tdtKey), {
        subdomains: '01234567',
        maxZoom: 18,
      }).addTo(map);
      baseRef.current = { base, labels };
    }
  }, [baseLayer, tdtKey]);

  // 标记
  useEffect(() => {
    const group = markerGroupRef.current;
    if (!group) return;
    group.clearLayers();
    for (const m of markers ?? []) {
      const cm = L.circleMarker([m.lat, m.lng], {
        radius: 9,
        weight: 2,
        color: '#ffffff',
        fillColor: m.color || '#2563eb',
        fillOpacity: 1,
        opacity: 1,
      });
      cm.bindTooltip(m.subtitle ? `${m.title} · ${m.subtitle}` : m.title, {
        direction: 'top',
        offset: [0, -6],
        className: 'map-tooltip',
      });
      cm.on('click', () => markerCb.current?.(m.id));
      cm.addTo(group);
    }
  }, [markers]);

  // 几何图形（正式 + 草稿）与草稿顶点
  useEffect(() => {
    const group = geoGroupRef.current;
    if (!group) return;
    group.clearLayers();
    const draw = (g: GeoJSONGeometry | null | undefined, draft: boolean) => {
      if (!g) return;
      try {
        const layer = L.geoJSON(g as never, {
          style: {
            color: draft ? '#f59e0b' : '#2563eb',
            weight: draft ? 2 : 3,
            dashArray: draft ? '6 5' : undefined,
            fillOpacity: draft ? 0.08 : 0.16,
          },
        });
        layer.addTo(group);
      } catch {
        /* 几何格式不对时忽略 */
      }
    };
    draw(geometry, false);
    draw(draftGeometry, true);
    for (const v of vertices ?? []) {
      L.circleMarker([v.lat, v.lng], {
        radius: 5,
        color: '#f59e0b',
        weight: 2,
        fillColor: '#ffffff',
        fillOpacity: 1,
      }).addTo(group);
    }
  }, [geometry, draftGeometry, vertices]);

  // 适应范围
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitKey) return;
    const bounds = L.latLngBounds([]);
    for (const m of markers ?? []) bounds.extend([m.lat, m.lng]);
    if (geometry) {
      try {
        bounds.extend(L.geoJSON(geometry as never).getBounds());
      } catch {
        /* ignore */
      }
    }
    if (bounds.isValid()) {
      map.fitBounds(bounds.pad(0.28), { maxZoom: 14, animate: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  // 飞到指定点
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    map.flyTo([focus.lat, focus.lng], focus.zoom ?? Math.max(map.getZoom(), 11), { duration: 0.6 });
  }, [focus]);

  return <div ref={elRef} className={cn('map-canvas', className)} />;
}
