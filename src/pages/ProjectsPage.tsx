import { useMemo, useState } from 'react';
import { App, Button, Col, Dropdown, Empty, Input, Progress, Row, Select, Space, Tag, Tooltip } from 'antd';
import {
  ApartmentOutlined,
  DeleteOutlined,
  EditOutlined,
  EllipsisOutlined,
  PlusOutlined,
  PushpinFilled,
  PushpinOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import { deleteProject, listProjects, listStages, setProjectPinned } from '../db/repo';
import type { ProjectView } from '../types';
import { DEAL_STATUS } from '../utils';

export default function ProjectsPage() {
  const { rev, bump, navigate, openNewProject, openEditProject } = useApp();
  const { message, modal } = App.useApp();
  const [search, setSearch] = useState('');
  const [stageId, setStageId] = useState<string | undefined>();
  const [dealStatus, setDealStatus] = useState<string | undefined>();

  const stages = useMemo(() => listStages(), [rev]);
  const projects = useMemo(
    () => listProjects({ search, stageId, dealStatus }),
    [rev, search, stageId, dealStatus],
  );

  const onMenu = (key: string, p: ProjectView) => {
    if (key === 'edit') openEditProject(p.id);
    if (key === 'canvas') navigate(`/projects/${p.id}?tab=canvas`);
    if (key === 'sub') openNewProject(p.id);
    if (key === 'delete') {
      modal.confirm({
        title: '删除项目',
        content: `确定删除「${p.name}」吗？项目下的子项目也会一起删除（软删除，可在数据库层面恢复）。`,
        okText: '删除',
        okButtonProps: { danger: true },
        cancelText: '取消',
        onOk: () => {
          deleteProject(p.id);
          bump();
          message.success('项目已删除');
        },
      });
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2 className="page-title">项目</h2>
          <div className="page-sub">共 {projects.length} 个项目 · 阶段、进度、负责人一目了然</div>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => openNewProject()}>
          新建项目
        </Button>
      </div>

      <div className="filter-bar">
        <Input.Search
          allowClear
          placeholder="搜索项目名称 / 编号 / 客户"
          style={{ width: 280 }}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          allowClear
          placeholder="全部阶段"
          style={{ width: 150 }}
          value={stageId}
          onChange={(v) => setStageId(v)}
          options={stages.map((s) => ({ value: s.id, label: s.name }))}
        />
        <Select
          allowClear
          placeholder="全部状态"
          style={{ width: 130 }}
          value={dealStatus}
          onChange={(v) => setDealStatus(v)}
          options={Object.entries(DEAL_STATUS).map(([value, v]) => ({ value, label: v.label }))}
        />
      </div>

      {projects.length === 0 ? (
        <div className="empty-wrap">
          <Empty description={search || stageId || dealStatus ? '没有符合条件的项目' : '还没有项目'}>
            {!search && !stageId && !dealStatus && (
              <Button type="primary" icon={<PlusOutlined />} onClick={() => openNewProject()}>
                新建第一个项目
              </Button>
            )}
          </Empty>
        </div>
      ) : (
        <Row gutter={[14, 14]}>
          {projects.map((p) => (
            <Col xs={24} md={12} xl={8} key={p.id}>
              <div className="proj-card" onClick={() => navigate(`/projects/${p.id}`)}>
                <div className="proj-card-bar" style={{ background: p.color ?? p.stage_color ?? '#94a3b8' }} />
                <div className="proj-card-body">
                  <div className="proj-card-top">
                    <div className="proj-card-name" title={p.name}>
                      {p.name}
                    </div>
                    <Space size={0} onClick={(e) => e.stopPropagation()}>
                      <Tooltip title={p.pinned_at ? '取消置顶' : '置顶'}>
                        <Button
                          type="text"
                          size="small"
                          icon={p.pinned_at ? <PushpinFilled style={{ color: '#f59e0b' }} /> : <PushpinOutlined />}
                          onClick={() => {
                            setProjectPinned(p.id, !p.pinned_at);
                            bump();
                          }}
                        />
                      </Tooltip>
                      <Dropdown
                        trigger={['click']}
                        menu={{
                          items: [
                            { key: 'edit', label: '编辑项目', icon: <EditOutlined /> },
                            { key: 'canvas', label: '打开画布', icon: <ApartmentOutlined /> },
                            { key: 'sub', label: '新建子项目', icon: <PlusOutlined /> },
                            { type: 'divider' },
                            { key: 'delete', label: '删除项目', danger: true, icon: <DeleteOutlined /> },
                          ],
                          onClick: ({ key }) => onMenu(key, p),
                        }}
                      >
                        <Button type="text" size="small" icon={<EllipsisOutlined />} />
                      </Dropdown>
                    </Space>
                  </div>

                  <div className="proj-card-meta">
                    {p.code ?? '未编号'} · {p.client ?? '未填写客户'}
                  </div>

                  <div className="proj-card-tags">
                    {p.stage_name ? (
                      <Tag style={{ color: p.stage_color ?? undefined, borderColor: p.stage_color ?? undefined }}>
                        {p.stage_name}
                      </Tag>
                    ) : (
                      <Tag>未设阶段</Tag>
                    )}
                    <Tag color={DEAL_STATUS[p.deal_status].color}>{DEAL_STATUS[p.deal_status].label}</Tag>
                    {p.parent_name && <Tag color="purple">子项目 · {p.parent_name}</Tag>}
                    {p.pinned_at && <Tag color="gold">置顶</Tag>}
                  </div>

                  <div className="proj-card-progress">
                    <Progress percent={p.progress} size="small" strokeColor={p.color ?? '#2563eb'} />
                  </div>

                  <div className="proj-card-foot">
                    <span>负责人：{p.owner_name ?? '未指定'}</span>
                    <span>
                      待办 {p.open_todos ?? 0}/{p.total_todos ?? 0} · 成员 {p.member_count ?? 0}
                    </span>
                  </div>
                  {p.note ? <div className="proj-card-note">{p.note}</div> : null}
                </div>
              </div>
            </Col>
          ))}
        </Row>
      )}
    </div>
  );
}
