import { useEffect, useMemo, useState } from 'react';
import { Button, Card, Checkbox, Col, Empty, Progress, Row, Space, Tag } from 'antd';
import {
  ApartmentOutlined,
  BookOutlined,
  CheckSquareOutlined,
  CloudSyncOutlined,
  ContactsOutlined,
  EnvironmentOutlined,
  InboxOutlined,
  ProjectOutlined,
  PlusOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import { listProjects, listTodos, stageStats, todoSummary, toggleTodo } from '../db/repo';
import { DEAL_STATUS, cn } from '../utils';
import DueTag from '../components/DueTag';
import ContextMenu, { useContextMenu } from '../components/ContextMenu';
import { useProjectMenu } from '../components/ProjectContextMenu';
import { desktop } from '../desktop';

export default function DashboardPage() {
  const { rev, bump, navigate, openNewProject } = useApp();
  const menuFor = useProjectMenu();
  const { ctxState, show: showCtxMenu, hide: hideCtxMenu } = useContextMenu();
  const projects = useMemo(() => listProjects(), [rev]);
  const stats = useMemo(() => stageStats(), [rev]);
  const summary = useMemo(() => todoSummary(), [rev]);
  const openTodos = useMemo(() => listTodos({ done: 0 }).slice(0, 6), [rev]);

  const negotiating = projects.filter((p) => p.deal_status === 'negotiating').length;
  const won = projects.filter((p) => p.deal_status === 'won').length;
  const pinned = projects.filter((p) => p.pinned_at).length;
  const totalProjects = Math.max(1, projects.length);
  const recent = projects.slice(0, 6);

  const [deskCount, setDeskCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const s = await desktop.deskList();
        if (alive) setDeskCount(s.items?.length ?? 0);
      } catch {
        /* ignore */
      }
    };
    void load();
    const off = desktop.onDeskChanged(() => void load());
    return () => {
      alive = false;
      off();
    };
  }, []);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2 className="page-title">工作台</h2>
          <div className="page-sub">工程咨询项目全景：阶段、进度、待办与同步状态</div>
        </div>
        <Space wrap>
          <Button icon={<InboxOutlined />} onClick={() => navigate('/desk')}>
            案头{deskCount > 0 ? ` (${deskCount})` : ''}
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openNewProject()}>
            新建项目
          </Button>
        </Space>
      </div>

      <Row gutter={[14, 14]}>
        <Col xs={12} lg={6}>
          <div className="stat-card">
            <div className="stat-icon" style={{ background: '#eff6ff', color: '#2563eb' }}>
              <ProjectOutlined />
            </div>
            <div>
              <div className="stat-label">项目总数</div>
              <div className="stat-value">{projects.length}</div>
              <div className="stat-sub">置顶 {pinned} 个</div>
            </div>
          </div>
        </Col>
        <Col xs={12} lg={6}>
          <div className="stat-card">
            <div className="stat-icon" style={{ background: '#fef3c7', color: '#d97706' }}>
              <ApartmentOutlined />
            </div>
            <div>
              <div className="stat-label">跟踪中</div>
              <div className="stat-value">{negotiating}</div>
              <div className="stat-sub">跟踪中的项目</div>
            </div>
          </div>
        </Col>
        <Col xs={12} lg={6}>
          <div className="stat-card">
            <div className="stat-icon" style={{ background: '#dcfce7', color: '#16a34a' }}>
              <CheckSquareOutlined />
            </div>
            <div>
              <div className="stat-label">实施中</div>
              <div className="stat-value">{won}</div>
              <div className="stat-sub">已承接正在实施</div>
            </div>
          </div>
        </Col>
        <Col xs={12} lg={6}>
          <div className="stat-card">
            <div className="stat-icon" style={{ background: '#fee2e2', color: '#dc2626' }}>
              <CheckSquareOutlined />
            </div>
            <div>
              <div className="stat-label">未完成待办</div>
              <div className="stat-value">{summary.open}</div>
              <div className={cn('stat-sub', summary.overdue > 0 && 'is-danger')}>
                {summary.overdue > 0 ? `逾期 ${summary.overdue} 条` : `重要 ${summary.important} 条`}
              </div>
            </div>
          </div>
        </Col>

        <Col xs={24} lg={16}>
          <Card
            size="small"
            title="项目阶段分布"
            extra={<a onClick={() => navigate('/projects')}>全部项目</a>}
            className="dash-card"
          >
            {stats.length === 0 || projects.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有项目，先创建一个吧" />
            ) : (
              <div className="stage-bars">
                {stats.map((s) => (
                  <div className="stage-bar-row" key={s.stage_id}>
                    <span className="stage-bar-name">
                      <i style={{ background: s.color }} />
                      {s.name}
                    </span>
                    <Progress
                      percent={Math.round((s.count / totalProjects) * 100)}
                      showInfo={false}
                      strokeColor={s.color}
                      size="small"
                      className="stage-bar-progress"
                    />
                    <span className="stage-bar-count">{s.count}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </Col>

        <Col xs={24} lg={8}>
          <Card size="small" title="快捷操作" className="dash-card">
            <div className="quick-actions">
              <Button block icon={<PlusOutlined />} onClick={() => openNewProject()}>
                新建项目
              </Button>
              <Button block icon={<CheckSquareOutlined />} onClick={() => navigate('/todos')}>
                管理待办
              </Button>
              <Button block icon={<BookOutlined />} onClick={() => navigate('/library')}>
                资料库
              </Button>
              <Button block icon={<ContactsOutlined />} onClick={() => navigate('/contacts')}>
                通讯录
              </Button>
              <Button block icon={<EnvironmentOutlined />} onClick={() => navigate('/map')}>
                项目地图
              </Button>
              <Button block icon={<TeamOutlined />} onClick={() => navigate('/people')}>
                人员管理
              </Button>
              <Button block icon={<CloudSyncOutlined />} onClick={() => navigate('/sync')}>
                同步队列（预留）
              </Button>
            </div>
          </Card>
        </Col>

        <Col xs={24} lg={16}>
          <Card size="small" title="置顶与最近更新的项目" className="dash-card">
            {recent.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无项目" />
            ) : (
              <div className="recent-list">
                {recent.map((p) => {
                  const menu = menuFor(p);
                  return (
                  <div
                    key={p.id}
                    className="recent-item"
                    onClick={() => navigate(`/projects/${p.id}`)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      showCtxMenu(e, menu.items, menu.onClick);
                    }}
                  >
                    <span className="recent-dot" style={{ background: p.color ?? p.stage_color ?? '#94a3b8' }} />
                    <div className="recent-main">
                      <div className="proj-card-unit">{p.owner_unit ?? '未填写项目单位'}</div>
                      <div className="recent-name">
                        {p.name}
                        {p.pinned_at && <Tag color="gold" className="ml6">置顶</Tag>}
                        {p.parent_name && <Tag color="purple" className="ml6">子项目</Tag>}
                      </div>
                      <div className="recent-meta">
                        {p.code ?? '未编号'} · {p.stage_name ?? '未设阶段'} · 负责人 {p.owner_name ?? '未指定'}
                      </div>
                    </div>
                    <div className="recent-progress">
                      <Progress percent={p.progress} size="small" strokeColor={p.color ?? '#2563eb'} style={{ width: 120 }} />
                    </div>
                    <Tag color={DEAL_STATUS[p.deal_status].color}>{DEAL_STATUS[p.deal_status].label}</Tag>
                  </div>
                  );
                })}
              </div>
            )}
          </Card>
        </Col>

        <Col xs={24} lg={8}>
          <Card
            size="small"
            title="待处理待办"
            extra={<a onClick={() => navigate('/todos')}>全部</a>}
            className="dash-card"
          >
            {openTodos.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有未完成的待办" />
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
                      <div className="mini-todo-title">{t.title}</div>
                      <div className="mini-todo-meta">
                        {t.project_name ? <span>{t.project_name}</span> : <span>个人待办</span>}
                        {t.assignee_name ? <span> · {t.assignee_name}</span> : null}
                      </div>
                    </div>
                    <DueTag date={t.due_date} done={!!t.done} />
                  </div>
                ))}
              </div>
            )}
          </Card>
        </Col>
      </Row>

      <ContextMenu state={ctxState} onClose={hideCtxMenu} />
    </div>
  );
}
