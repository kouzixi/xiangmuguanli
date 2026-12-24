import { useMemo, useState } from 'react';
import {
  App,
  Avatar,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Empty,
  Input,
  InputNumber,
  Modal,
  Progress,
  Row,
  Select,
  Space,
  Tag,
} from 'antd';
import { DeleteOutlined, EnvironmentOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useApp } from '../../app-context';
import {
  getProjectFieldDefs,
  getTiandituKey,
  listTodos,
  memberList,
  parseProjectExtra,
  saveProjectExtra,
  setProjectFieldDefs,
  toggleTodo,
} from '../../db/repo';
import type { ProjectFieldDef, ProjectView } from '../../types';
import { cn, formatDate, formatDateTime, uid } from '../../utils';
import { geometryLabel, parseGeometry } from '../../utils/map';
import DueTag from '../../components/DueTag';
import MapCanvas from '../../components/MapCanvas';
import LocationPickerModal from '../../components/LocationPickerModal';

interface Props {
  project: ProjectView;
  onGoTab: (tab: string) => void;
}

export default function OverviewTab({ project, onGoTab }: Props) {
  const { rev, bump, navigate } = useApp();
  const openTodos = useMemo(
    () => listTodos({ projectId: project.id, done: 0 }).slice(0, 5),
    [project.id, rev],
  );
  const members = useMemo(() => memberList(project.id), [project.id, rev]);
  const [locOpen, setLocOpen] = useState(false);
  const { message } = App.useApp();

  // ---- 项目自定义字段 ----
  const fieldDefs = useMemo(() => getProjectFieldDefs(), [rev]);
  const extra = useMemo(() => parseProjectExtra(project.extra), [project.extra]);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [defsDraft, setDefsDraft] = useState<ProjectFieldDef[]>([]);

  const openFieldsModal = () => {
    setDefsDraft(fieldDefs.map((d) => ({ ...d, options: [...(d.options ?? [])] })));
    setFieldsOpen(true);
  };
  const saveDefs = () => {
    const clean = defsDraft
      .filter((d) => d.name.trim())
      .map((d) => ({
        ...d,
        name: d.name.trim(),
        options: d.kind === 'select' ? (d.options ?? []).map((x) => x.trim()).filter(Boolean) : [],
      }));
    setProjectFieldDefs(clean);
    setFieldsOpen(false);
    bump();
    message.success('自定义字段已保存');
  };
  const setExtraValue = (id: string, val: string) => {
    const next = { ...extra, [id]: val };
    saveProjectExtra(project.id, next);
    bump();
  };

  const geo = parseGeometry(project.geometry);
  const hasLoc = project.lng != null && project.lat != null;
  const tdtKey = getTiandituKey();

  const fields: Array<[string, React.ReactNode]> = [
    ['当前阶段', project.stage_name ?? '未设阶段'],
    ['项目单位', project.owner_unit ?? '—'],
    ['负责人', project.owner_name ?? '未指定'],
    ['客户 / 业主单位', project.client ?? '—'],
    ['项目编号', project.code ?? '—'],
    ['成员', `${project.member_count ?? 0} 人`],
    ['子项目', `${project.child_count ?? 0} 个`],
    ['创建时间', formatDate(project.created_at)],
    ['最近更新', formatDateTime(project.updated_at)],
  ];

  return (
    <div className="tab-scroll">
      <Row gutter={[14, 14]}>
        <Col xs={24}>
          <Card size="small">
            <div className="ov-grid">
              {fields.map(([k, v]) => (
                <div key={k} className="ov-field">
                  <span>{k}</span>
                  <b>
                    {k === '子项目' && project.parent_id ? (
                      <a onClick={() => navigate(`/projects/${project.parent_id}`)}>请到主项目查看</a>
                    ) : (
                      v
                    )}
                  </b>
                </div>
              ))}
            </div>
            <div className="ov-progress">
              <span>项目进度</span>
              <Progress percent={project.progress} strokeColor={project.color ?? '#2563eb'} />
            </div>
            {project.note ? <div className="ov-note">{project.note}</div> : null}

            {/* 项目位置（天地图 + GeoJSON） */}
            <div className="ov-loc">
              <div className="ov-loc-head">
                <div className="ov-loc-title">
                  <EnvironmentOutlined /> 项目位置
                  {geo ? ` · ${geometryLabel(geo)}` : hasLoc ? ' · 点' : ''}
                  {project.address ? ` · ${project.address}` : ''}
                </div>
                <Space>
                  <Button size="small" onClick={() => setLocOpen(true)}>
                    {hasLoc ? '查看 / 修改位置' : '在地图上设置位置'}
                  </Button>
                  {hasLoc && (
                    <Button size="small" onClick={() => navigate(`/map?project=${project.id}`)}>
                      地图中查看
                    </Button>
                  )}
                </Space>
              </div>
              {hasLoc || geo ? (
                <div className="ov-map-preview">
                  <MapCanvas
                    baseLayer="tdt-vec"
                    tdtKey={tdtKey}
                    markers={
                      hasLoc
                        ? [
                            {
                              id: 'p',
                              lng: project.lng as number,
                              lat: project.lat as number,
                              title: project.name,
                              color: project.color ?? '#2563eb',
                            },
                          ]
                        : []
                    }
                    geometry={geo}
                    fitKey={`${project.id}:${project.lng}:${project.lat}:${project.geometry}`}
                  />
                </div>
              ) : (
                <div className="ov-loc-empty">
                  尚未设置位置。可以在地图上选点，或画线（道路 / 管线等）、画面（规划范围 / 地块等），保存为 GeoJSON 几何。
                </div>
              )}
            </div>

            {/* 项目自定义字段 */}
            <div className="ov-loc">
              <div className="ov-loc-head">
                <div className="ov-loc-title">项目自定义字段</div>
                <Button size="small" onClick={openFieldsModal}>
                  管理字段
                </Button>
              </div>
              {fieldDefs.length === 0 ? (
                <div className="ov-loc-empty">
                  还没有自定义字段。可以添加「监理单位」「合同金额」「项目类型」等字段；字段定义保存在应用设置，值保存在项目上。
                </div>
              ) : (
                <div className="ov-grid">
                  {fieldDefs.map((def) => (
                    <div key={def.id} className="ov-field ov-custom-field">
                      <span>{def.name}</span>
                      {def.kind === 'select' ? (
                        <Select
                          size="small"
                          allowClear
                          style={{ width: '100%' }}
                          value={extra[def.id] || undefined}
                          onChange={(v) => setExtraValue(def.id, v ?? '')}
                          options={(def.options ?? []).map((o) => ({ value: o, label: o }))}
                        />
                      ) : def.kind === 'date' ? (
                        <DatePicker
                          size="small"
                          style={{ width: '100%' }}
                          value={extra[def.id] ? dayjs(extra[def.id]) : null}
                          onChange={(d) => setExtraValue(def.id, d ? dayjs(d).format('YYYY-MM-DD') : '')}
                        />
                      ) : def.kind === 'number' ? (
                        <InputNumber
                          size="small"
                          style={{ width: '100%' }}
                          value={extra[def.id] === '' || extra[def.id] == null ? null : Number(extra[def.id])}
                          onChange={(v) => setExtraValue(def.id, v == null ? '' : String(v))}
                        />
                      ) : (
                        <Input
                          key={`${def.id}:${extra[def.id] ?? ''}`}
                          size="small"
                          defaultValue={extra[def.id] ?? ''}
                          placeholder={`填写${def.name}`}
                          onBlur={(e) => {
                            const v = e.target.value;
                            if ((extra[def.id] ?? '') !== v) setExtraValue(def.id, v);
                          }}
                          onPressEnter={(e) => (e.target as HTMLInputElement).blur()}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </Col>

        <Col xs={24} lg={14}>
          <Card
            size="small"
            title="待处理待办"
            extra={<a onClick={() => onGoTab('todos')}>查看全部</a>}
          >
            {openTodos.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无未完成待办" />
            ) : (
              <div className="mini-todo-list">
                {openTodos.map((t) => (
                  <div key={t.id} className="mini-todo-item">
                    <Checkbox
                      checked={!!t.done}
                      onChange={(e) => {
                        toggleTodo(t.id, e.target.checked);
                        bump();
                      }}
                    />
                    <div className="mini-todo-main">
                      <div className={cn('mini-todo-title', !!t.done && 'is-done')}>{t.title}</div>
                      {t.assignee_name ? <div className="mini-todo-meta">负责人：{t.assignee_name}</div> : null}
                    </div>
                    <DueTag date={t.due_date} done={!!t.done} />
                  </div>
                ))}
              </div>
            )}
          </Card>
        </Col>

        <Col xs={24} lg={10}>
          <Card
            size="small"
            title="项目成员"
            extra={<a onClick={() => onGoTab('members')}>管理</a>}
          >
            {members.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有项目成员" />
            ) : (
              <div className="member-mini-list">
                {members.map((m) => (
                  <div key={m.id} className="member-mini-item">
                    <Avatar size={28} style={{ background: '#e0e7ff', color: '#3730a3' }}>
                      {m.name.slice(0, 1)}
                    </Avatar>
                    <div className="member-mini-main">
                      <div>{m.name}</div>
                      <div className="member-mini-role">{m.role ?? '成员'}</div>
                    </div>
                    {m.phone ? <Tag>{m.phone}</Tag> : null}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </Col>
      </Row>

      <LocationPickerModal
        open={locOpen}
        project={project}
        onClose={() => setLocOpen(false)}
        onSaved={bump}
      />

      <Modal
        open={fieldsOpen}
        title="管理项目自定义字段"
        okText="保存"
        cancelText="取消"
        width={680}
        onCancel={() => setFieldsOpen(false)}
        onOk={saveDefs}
      >
        {defsDraft.map((d, i) => (
          <div key={d.id} className="cf-row">
            <Input
              placeholder="字段名称，如：监理单位"
              value={d.name}
              onChange={(e) =>
                setDefsDraft((list) => list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
              }
              style={{ width: 170 }}
            />
            <Select
              value={d.kind}
              style={{ width: 110 }}
              onChange={(v) =>
                setDefsDraft((list) =>
                  list.map((x, j) => (j === i ? { ...x, kind: v as ProjectFieldDef['kind'] } : x)),
                )
              }
              options={[
                { value: 'text', label: '文本' },
                { value: 'number', label: '数字' },
                { value: 'date', label: '日期' },
                { value: 'select', label: '下拉选择' },
              ]}
            />
            {d.kind === 'select' ? (
              <Input
                placeholder="选项用逗号分隔，如：新建,改扩建"
                value={(d.options ?? []).join(',')}
                onChange={(e) =>
                  setDefsDraft((list) =>
                    list.map((x, j) =>
                      j === i ? { ...x, options: e.target.value.split(/[,，]/) } : x,
                    ),
                  )
                }
                style={{ flex: 1 }}
              />
            ) : (
              <span style={{ flex: 1 }} />
            )}
            <Button
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => setDefsDraft((list) => list.filter((_, j) => j !== i))}
            />
          </div>
        ))}
        <Button
          icon={<PlusOutlined />}
          onClick={() => setDefsDraft((list) => [...list, { id: uid(), name: '', kind: 'text', options: [] }])}
        >
          添加字段
        </Button>
        <div className="cv-muted" style={{ marginTop: 8 }}>
          字段定义保存在应用设置 app_settings.projectFields（参与同步）；每个项目的值保存在 projects.extra。删除字段定义后已填写的值仍保留在项目数据里。
        </div>
      </Modal>
    </div>
  );
}
