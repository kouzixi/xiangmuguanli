import { useEffect, useMemo, useState } from 'react';
import { App, Button, InputNumber, Modal, Segmented } from 'antd';
import MapCanvas, { type BaseMapKind, type MapFocus } from './MapCanvas';
import { useApp } from '../app-context';
import { getTiandituKey, updateProject } from '../db/repo';
import type { GeoJSONGeometry, MapMarker, ProjectView } from '../types';
import { DEFAULT_MAP_CENTER, geometryLabel, parseGeometry, representativePoint, round6 } from '../utils/map';

interface Props {
  open: boolean;
  project: ProjectView | null;
  onClose: () => void;
  onSaved?: () => void;
}

type DrawMode = 'view' | 'pick' | 'line' | 'polygon';

/** 项目位置选择器：在地图上选点，或者逐点画线 / 画面（存 GeoJSON） */
export default function LocationPickerModal({ open, project, onClose, onSaved }: Props) {
  const { bump } = useApp();
  const { message } = App.useApp();

  const [tdtKey, setTdtKey] = useState('');
  const [baseLayer, setBaseLayer] = useState<BaseMapKind>('tdt-vec');
  const [lng, setLng] = useState<number | null>(null);
  const [lat, setLat] = useState<number | null>(null);
  const [geometry, setGeometry] = useState<GeoJSONGeometry | null>(null);
  const [mode, setMode] = useState<DrawMode>('view');
  const [draft, setDraft] = useState<Array<[number, number]>>([]); // [lng, lat]
  const [fitNonce, setFitNonce] = useState(0);
  const [focus, setFocus] = useState<MapFocus | null>(null);

  useEffect(() => {
    if (!open) return;
    setTdtKey(getTiandituKey());
    const p = project;
    const l = p?.lng ?? null;
    const a = p?.lat ?? null;
    setLng(l);
    setLat(a);
    setGeometry(parseGeometry(p?.geometry));
    setMode('view');
    setDraft([]);
    setFitNonce((n) => n + 1);
    setFocus(l != null && a != null ? { lat: a, lng: l, zoom: 12, nonce: Date.now() } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, project?.id]);

  const draftGeo = useMemo<GeoJSONGeometry | null>(() => {
    if (mode === 'line' && draft.length > 0) {
      return { type: 'LineString', coordinates: draft.map((p) => [...p]) };
    }
    if (mode === 'polygon' && draft.length > 0) {
      if (draft.length >= 3) return { type: 'Polygon', coordinates: [[...draft, draft[0]]] };
      return { type: 'LineString', coordinates: draft.map((p) => [...p]) };
    }
    return null;
  }, [mode, draft]);

  const markers = useMemo<MapMarker[]>(() => {
    if (lng == null || lat == null) return [];
    return [{ id: 'pick-point', lng, lat, title: project?.name ?? '项目位置', color: '#dc2626' }];
  }, [lng, lat, project?.name]);

  const vertices = useMemo(() => draft.map(([x, y]) => ({ lng: x, lat: y })), [draft]);

  const onMapClick = (clickLng: number, clickLat: number) => {
    if (mode === 'pick') {
      setLng(round6(clickLng));
      setLat(round6(clickLat));
    } else if (mode === 'line' || mode === 'polygon') {
      setDraft((d) => [...d, [round6(clickLng), round6(clickLat)]]);
    }
  };

  const finishDraft = () => {
    if (mode === 'line') {
      if (draft.length < 2) {
        message.warning('画线至少需要 2 个点');
        return;
      }
      const g: GeoJSONGeometry = { type: 'LineString', coordinates: draft.map((p) => [...p]) };
      setGeometry(g);
      const rp = representativePoint(g);
      if (rp) {
        setLng(round6(rp.lng));
        setLat(round6(rp.lat));
      }
      setMode('view');
      setDraft([]);
    } else if (mode === 'polygon') {
      if (draft.length < 3) {
        message.warning('画面至少需要 3 个顶点');
        return;
      }
      const g: GeoJSONGeometry = { type: 'Polygon', coordinates: [[...draft, draft[0]]] };
      setGeometry(g);
      const rp = representativePoint(g);
      if (rp) {
        setLng(round6(rp.lng));
        setLat(round6(rp.lat));
      }
      setMode('view');
      setDraft([]);
    }
  };

  const switchMode = (m: DrawMode) => {
    setMode(m);
    setDraft([]);
  };

  const clearAll = () => {
    setDraft([]);
    setGeometry(null);
    setMode('view');
    // 只清除几何；位置点保留，方便重新画。需要清点可直接点「选点」重选或清空坐标输入。
  };

  const clearPoint = () => {
    setLng(null);
    setLat(null);
    setDraft([]);
    setMode('view');
  };

  const save = () => {
    if (!project) return;
    if (lng == null || lat == null) {
      message.warning('请先在地图上选点，或画一条线 / 一个面（会自带头代表点）');
      return;
    }
    updateProject(project.id, {
      lng,
      lat,
      geometry: geometry ? JSON.stringify(geometry) : null,
    });
    bump();
    onSaved?.();
    message.success('项目位置已保存');
    onClose();
  };

  const hint =
    mode === 'view'
      ? '点「选点」后在地图上单击设置位置；或点「画线 / 画面」逐点单击，完成后点「完成绘制」'
      : mode === 'pick'
        ? '在地图上单击，设置项目的代表位置点'
        : mode === 'line'
          ? `依次单击添加线的拐点（已加 ${draft.length} 个，至少 2 个），完成后点「完成绘制」`
          : `依次单击添加面的顶点（已加 ${draft.length} 个，至少 3 个），完成后点「完成绘制」`;

  return (
    <Modal
      open={open}
      title={`设置项目位置 · ${project?.name ?? ''}`}
      width={1000}
      onCancel={onClose}
      onOk={save}
      okText="保存位置"
      cancelText="取消"
      destroyOnClose
      styles={{ body: { paddingTop: 8 } }}
    >
      <div className="loc-toolbar">
        <Segmented
          size="small"
          value={mode}
          onChange={(v) => switchMode(v as DrawMode)}
          options={[
            { value: 'view', label: '浏览' },
            { value: 'pick', label: '选点' },
            { value: 'line', label: '画线' },
            { value: 'polygon', label: '画面' },
          ]}
        />
        {(mode === 'line' || mode === 'polygon') && (
          <>
            <Button size="small" disabled={draft.length === 0} onClick={() => setDraft((d) => d.slice(0, -1))}>
              撤销上一点
            </Button>
            <Button size="small" type="primary" onClick={finishDraft}>
              完成绘制
            </Button>
          </>
        )}
        <Button size="small" onClick={clearAll}>
          清除几何
        </Button>
        <Button size="small" onClick={clearPoint}>
          清除位置点
        </Button>
        <span className="loc-hint">{hint}</span>
      </div>

      <div className="loc-map-wrap">
        <MapCanvas
          baseLayer={baseLayer}
          tdtKey={tdtKey}
          center={lat != null && lng != null ? [lat, lng] : DEFAULT_MAP_CENTER}
          zoom={lat != null ? 12 : 4}
          markers={markers}
          geometry={geometry}
          draftGeometry={draftGeo}
          vertices={vertices}
          onMapClick={onMapClick}
          fitKey={`loc:${project?.id ?? ''}:${fitNonce}`}
          focus={focus}
        />
      </div>

      <div className="loc-footer">
        <span className="loc-field">
          经度
          <InputNumber
            size="small"
            style={{ width: 130 }}
            value={lng}
            step={0.001}
            onChange={(v) => setLng(typeof v === 'number' ? v : null)}
          />
        </span>
        <span className="loc-field">
          纬度
          <InputNumber
            size="small"
            style={{ width: 130 }}
            value={lat}
            step={0.001}
            onChange={(v) => setLat(typeof v === 'number' ? v : null)}
          />
        </span>
        <Button
          size="small"
          disabled={lng == null || lat == null}
          onClick={() => {
            if (lng != null && lat != null) setFocus({ lat, lng, zoom: 12, nonce: Date.now() });
          }}
        >
          定位到坐标
        </Button>
        <span className="loc-geo-label">
          几何：{geometry ? geometryLabel(geometry) : '无'}
        </span>
        <span className="loc-spacer" />
        <Segmented
          size="small"
          value={baseLayer}
          onChange={(v) => setBaseLayer(v as BaseMapKind)}
          options={[
            { value: 'tdt-vec', label: '天地图矢量' },
            { value: 'tdt-img', label: '天地图影像' },
            { value: 'osm', label: 'OSM' },
          ]}
        />
      </div>
    </Modal>
  );
}
