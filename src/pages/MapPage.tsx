import { useEffect, useMemo, useState } from 'react';
import { App, Button, Empty, Input, Modal, Progress, Segmented, Space, Tag } from 'antd';
import {
  AimOutlined,
  EnvironmentOutlined,
  SearchOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import { getAppSetting, getTiandituKey, listProjects, setAppSetting } from '../db/repo';
import type { MapMarker, ProjectView } from '../types';
import { DEAL_STATUS } from '../utils';
import { geometryLabel, parseGeometry } from '../utils/map';
import MapCanvas, { type BaseMapKind, type MapFocus } from '../components/MapCanvas';
import LocationPickerModal from '../components/LocationPickerModal';

export default function MapPage({ initialProjectId }: { initialProjectId?: string }) {
  const { rev, bump, navigate } = useApp();
  const { message } = App.useApp();
  const projects = useMemo(() => listProjects(), [rev]);

  const [tdtKey, setTdtKey] = useState(() => getTiandituKey());
  const [baseLayer, setBaseLayer] = useState<BaseMapKind>('tdt-vec');
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(initialProjectId ?? null);
  const [pickerProject, setPickerProject] = useState<ProjectView | null>(null);
  const [fitNonce, setFitNonce] = useState(1);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');

  useEffect(() => {
    setTdtKey(getTiandituKey());
  }, [rev]);

  useEffect(() => {
    // 从其它页面带着 project 参数跳进来时，定位到该项目
    if (!initialProjectId) return;
    const p = projects.find((x) => x.id === initialProjectId);
    if (p) {
      setSelectedId(p.id);
      if (p.lng != null && p.lat != null) {
        setFocus({ lat: p.lat, lng: p.lng, zoom: 13, nonce: Date.now() });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialProjectId]);

  const located = useMemo(() => projects.filter((p) => p.lng != null && p.lat != null), [projects]);
  const unlocated = useMemo(() => projects.filter((p) => p.lng == null || p.lat == null), [projects]);

  const markers = useMemo<MapMarker[]>(
    () =>
      located.map((p) => ({
        id: p.id,
        lng: p.lng as number,
        lat: p.lat as number,
        title: p.name,
        subtitle: p.stage_name ?? undefined,
        color: p.color ?? p.stage_color ?? '#2563eb',
      })),
    [located],
  );

  const selected = projects.find((p) => p.id === selectedId) ?? null;
  const selectedGeo = useMemo(() => parseGeometry(selected?.geometry), [selected?.geometry]);

  const filterText = (p: ProjectView) => {
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return (
      p.name.toLowerCase().includes(s) ||
      (p.code ?? '').toLowerCase().includes(s) ||
      (p.client ?? '').toLowerCase().includes(s)
    );
  };
  const shownLocated = located.filter(filterText);
  const shownUnlocated = unlocated.filter(filterText);

  const selectProject = (p: ProjectView, fly = true) => {
    setSelectedId(p.id);
    if (fly && p.lng != null && p.lat != null) {
      setFocus({ lat: p.lat, lng: p.lng, zoom: 13, nonce: Date.now() });
    }
  };

  const openSettings = () => {
    setKeyDraft(tdtKey);
    setSettingsOpen(true);
  };

  const saveSettings = () => {
    const k = keyDraft.trim();
    setAppSetting('tiandituKey', k);
    setTdtKey(k);
    bump();
    setSettingsOpen(false);
    message.success(k ? '天地图 Key 已保存' : '已清空天地图 Key');
  };

  return (
    <div className="map-page">
      <aside className="map-side">
        <div className="map-side-head">
          <div>
            <h2 className="page-title">地图</h2>
            <div className="page-sub">
              已定位 {located.length} 个项目 · 未定位 {unlocated.length} 个
            </div>
          </div>
        </div>
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="搜索项目名称 / 编号 / 项目单位 / 客户"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />

        <div className="map-side-list">
          {shownLocated.length === 0 && shownUnlocated.length === 0 && (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的项目" />
          )}
          {shownLocated.length > 0 && (
            <>
              <div className="map-group-label">已定位的项目</div>
              {shownLocated.map((p) => (
                <div
                  key={p.id}
                  className={`map-item ${selectedId === p.id ? 'is-active' : ''}`}
                  onClick={() => selectProject(p)}
                >
                  <span className="map-dot" style={{ background: p.color ?? p.stage_color ?? '#2563eb' }} />
                  <div className="map-item-main">
                    <div className="map-item-name">{p.name}</div>
                    <div className="map-item-meta">
                      {p.code ?? '未编号'} · {p.stage_name ?? '未设阶段'}
                    </div>
                  </div>
                  <Tag className="map-item-tag" color={DEAL_STATUS[p.deal_status].color}>
                    {DEAL_STATUS[p.deal_status].label}
                  </Tag>
                </div>
              ))}
            </>
          )}
          {shownUnlocated.length > 0 && (
            <>
              <div className="map-group-label">未定位的项目（点右侧按钮设置位置）</div>
              {shownUnlocated.map((p) => (
                <div key={p.id} className="map-item is-unlocated">
                  <span className="map-dot" style={{ background: p.color ?? p.stage_color ?? '#94a3b8' }} />
                  <div className="map-item-main">
                    <div className="map-item-name">{p.name}</div>
                    <div className="map-item-meta">{p.code ?? '未编号'} · 未设置位置</div>
                  </div>
                  <Button
                    size="small"
                    type="link"
                    icon={<EnvironmentOutlined />}
                    onClick={() => setPickerProject(p)}
                  >
                    设置位置
                  </Button>
                </div>
              ))}
            </>
          )}
        </div>
      </aside>

      <div className="map-main">
        <div className="map-toolbar">
          <Space size={8} wrap>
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
            <Button
              size="small"
              icon={<AimOutlined />}
              onClick={() => setFitNonce((n) => n + 1)}
            >
              适应全部项目
            </Button>
            <Button size="small" icon={<SettingOutlined />} onClick={openSettings}>
              地图设置
            </Button>
          </Space>
          <span className="map-key-hint">
            {tdtKey ? `天地图 Key 已配置（${tdtKey.slice(0, 4)}…${tdtKey.slice(-4)}）` : '未配置天地图 Key'}
          </span>
        </div>

        <div className="map-wrap">
          <MapCanvas
            baseLayer={baseLayer}
            tdtKey={tdtKey}
            markers={markers}
            geometry={selectedGeo}
            onMarkerClick={(id) => {
              const p = projects.find((x) => x.id === id);
              if (p) selectProject(p, false);
            }}
            fitKey={`all:${fitNonce}:${located.length}`}
            focus={focus}
          />

          {located.length === 0 && unlocated.length > 0 && (
            <div className="map-empty-hint">
              <EnvironmentOutlined /> 还没有设置位置的项目。在左侧「未定位的项目」里点「设置位置」，或进入项目详情的「概览」设置。
            </div>
          )}

          {selected && (
            <div className="map-card">
              <div className="map-card-head">
                <span className="map-dot" style={{ background: selected.color ?? selected.stage_color ?? '#2563eb' }} />
                <div className="map-card-title">{selected.name}</div>
              </div>
              <div className="map-card-meta">
                {selected.code ?? '未编号'} · {selected.stage_name ?? '未设阶段'} · 负责人 {selected.owner_name ?? '未指定'}
              </div>
              {selected.geometry && (
                <div className="map-card-meta">几何：{geometryLabel(selectedGeo)}</div>
              )}
              <Progress percent={selected.progress} size="small" strokeColor={selected.color ?? '#2563eb'} />
              <div className="map-card-actions">
                <Button size="small" type="primary" onClick={() => navigate(`/projects/${selected.id}`)}>
                  打开项目
                </Button>
                <Button size="small" icon={<EnvironmentOutlined />} onClick={() => setPickerProject(selected)}>
                  {selected.lng != null ? '修改位置' : '设置位置'}
                </Button>
                {selected.lng != null && selected.lat != null && (
                  <Button
                    size="small"
                    icon={<AimOutlined />}
                    onClick={() =>
                      setFocus({ lat: selected.lat as number, lng: selected.lng as number, zoom: 13, nonce: Date.now() })
                    }
                  >
                    定位
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <LocationPickerModal
        open={!!pickerProject}
        project={pickerProject}
        onClose={() => setPickerProject(null)}
        onSaved={() => {
          // 保存后刷新项目列表，并在左侧选中该项目
          if (pickerProject) setSelectedId(pickerProject.id);
          bump();
        }}
      />

      <Modal
        open={settingsOpen}
        title="地图设置"
        okText="保存"
        cancelText="取消"
        onCancel={() => setSettingsOpen(false)}
        onOk={saveSettings}
        width={540}
      >
        <div className="cv-field">
          <label>天地图 Key（浏览器端类型）</label>
          <Input
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            placeholder="在 https://console.tianditu.gov.cn 申请「浏览器端」Key"
            allowClear
          />
        </div>
        <div className="cv-muted" style={{ marginTop: 10 }}>
          Key 保存在应用设置 <code>app_settings.tiandituKey</code>，会在「同步队列」里登记变更。
          天地图底图需要联网；如果网络不通，可切换到 OSM（OpenStreetMap）。
        </div>
        <div className="cv-muted" style={{ marginTop: 6 }}>
          当前 Key：{tdtKey ? tdtKey : '（未配置）'}
          {' '}
          {getAppSetting('tiandituKey') ? '' : ''}
        </div>
      </Modal>
    </div>
  );
}
