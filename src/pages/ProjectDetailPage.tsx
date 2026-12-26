import { useMemo, useState } from 'react';
import { App, Button, Result, Space, Tabs, Tag } from 'antd';
import {
  ApartmentOutlined,
  ArrowLeftOutlined,
  AuditOutlined,
  BookOutlined,
  ContainerOutlined,
  ContactsOutlined,
  DeleteOutlined,
  EditOutlined,
  HistoryOutlined,
  PushpinFilled,
  PushpinOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import { deleteProject, getProject, setProjectPinned } from '../db/repo';
import { DEAL_STATUS } from '../utils';
import CanvasView from '../components/CanvasView';
import OverviewTab from './project/OverviewTab';
import TodosTab from './project/TodosTab';
import MembersTab from './project/MembersTab';
import SubprojectsTab from './project/SubprojectsTab';
import MaterialsTab from './project/MaterialsTab';
import LibraryRefsTab from './project/LibraryRefsTab';
import ContactsTab from './project/ContactsTab';
import ReviewsTab from './project/ReviewsTab';
import DeliveriesTab from './project/DeliveriesTab';
import ProjectActivityDrawer from '../components/ProjectActivityDrawer';

interface Props {
  projectId: string;
  initialTab?: string;
  /** 从全局搜索 / 资料列表跳到画布时，定位到指定节点（node_key） */
  initialNodeKey?: string;
}

const TABS = ['overview', 'canvas', 'materials', 'library', 'reviews', 'deliveries', 'todos', 'members', 'contacts', 'subprojects'];

export default function ProjectDetailPage({ projectId, initialTab, initialNodeKey }: Props) {
  const { rev, bump, navigate, openEditProject } = useApp();
  const { message, modal } = App.useApp();
  const project = useMemo(() => getProject(projectId), [projectId, rev]);
  const [tab, setTab] = useState(initialTab && TABS.includes(initialTab) ? initialTab : 'overview');
  const [activityOpen, setActivityOpen] = useState(false);

  if (!project) {
    return (
      <Result
        status="404"
        title="项目不存在或已删除"
        extra={
          <Button type="primary" onClick={() => navigate('/projects')}>
            返回项目列表
          </Button>
        }
      />
    );
  }

  const confirmDelete = () => {
    modal.confirm({
      title: '删除项目',
      content: `确定删除「${project.name}」吗？项目下的主题、资料、待办等会一起从界面隐藏（电脑上的文件不受影响）。之后可在左侧「回收站」一键恢复。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => {
        deleteProject(project.id);
        bump();
        message.success('项目已删除');
        navigate('/projects');
      },
    });
  };

  const todoCount = project.open_todos ?? 0;

  return (
    <div className="detail-page">
      <div className="detail-head">
        <div className="detail-head-left">
          <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate('/projects')} />
          <div className="detail-title-wrap">
            <div className="detail-title-row">
              <h2>{project.name}</h2>
              <Tag color={DEAL_STATUS[project.deal_status].color}>{DEAL_STATUS[project.deal_status].label}</Tag>
              {project.stage_name && (
                <Tag style={{ color: project.stage_color ?? undefined, borderColor: project.stage_color ?? undefined }}>
                  {project.stage_name}
                </Tag>
              )}
              {project.pinned_at && <Tag color="gold">置顶</Tag>}
              {project.parent_name && <Tag color="purple">子项目 · {project.parent_name}</Tag>}
            </div>
            <div className="detail-sub">
              <div>
                {project.code ?? '未编号'} · 项目单位：{project.owner_unit ?? '未填写'} · 负责人 {project.owner_name ?? '未指定'}
              </div>
            </div>
          </div>
        </div>
        <Space>
          <Button
            icon={project.pinned_at ? <PushpinFilled style={{ color: '#f59e0b' }} /> : <PushpinOutlined />}
            onClick={() => {
              setProjectPinned(project.id, !project.pinned_at);
              bump();
            }}
          >
            {project.pinned_at ? '取消置顶' : '置顶'}
          </Button>
          <Button icon={<HistoryOutlined />} onClick={() => setActivityOpen(true)}>
            动态
          </Button>
          <Button icon={<EditOutlined />} onClick={() => openEditProject(project.id)}>
            编辑
          </Button>
          <Button danger icon={<DeleteOutlined />} onClick={confirmDelete}>
            删除
          </Button>
        </Space>
      </div>

      <ProjectActivityDrawer
        open={activityOpen}
        projectId={project.id}
        projectName={project.name}
        onClose={() => setActivityOpen(false)}
      />

      <Tabs
        className="detail-tabs"
        activeKey={tab}
        onChange={setTab}
        destroyInactiveTabPane
        items={[
          {
            key: 'overview',
            label: '概览',
            children: <OverviewTab project={project} onGoTab={setTab} />,
          },
          {
            key: 'canvas',
            label: (
              <span>
                <ApartmentOutlined /> 画布
              </span>
            ),
            children: <CanvasView project={project} initialNodeKey={initialNodeKey} />,
          },
          {
            key: 'materials',
            label: (
              <span>
                <ContainerOutlined /> 资料
              </span>
            ),
            children: <MaterialsTab project={project} />,
          },
          {
            key: 'library',
            label: (
              <span>
                <BookOutlined /> 依据
              </span>
            ),
            children: <LibraryRefsTab projectId={project.id} />,
          },
          {
            key: 'reviews',
            label: (
              <span>
                <AuditOutlined /> 审查
              </span>
            ),
            children: <ReviewsTab projectId={project.id} projectStageId={project.stage_id} />,
          },
          {
            key: 'deliveries',
            label: (
              <span>
                <SendOutlined /> 交付
              </span>
            ),
            children: <DeliveriesTab projectId={project.id} />,
          },
          {
            key: 'todos',
            label: `待办${todoCount > 0 ? ` (${todoCount})` : ''}`,
            children: <TodosTab projectId={project.id} />,
          },
          {
            key: 'members',
            label: `成员${project.member_count ? ` (${project.member_count})` : ''}`,
            children: <MembersTab projectId={project.id} />,
          },
          {
            key: 'contacts',
            label: (
              <span>
                <ContactsOutlined /> 联系人
              </span>
            ),
            children: <ContactsTab projectId={project.id} />,
          },
          {
            key: 'subprojects',
            label: `子项目${project.child_count ? ` (${project.child_count})` : ''}`,
            children: <SubprojectsTab project={project} />,
          },
        ]}
      />
    </div>
  );
}
