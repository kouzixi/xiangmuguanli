import { useEffect, useMemo, useState } from 'react';
import {
  App,
  Button,
  Checkbox,
  Input,
  Popconfirm,
  Progress,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, EditOutlined, PlusOutlined, StarFilled, StarOutlined } from '@ant-design/icons';
import { useApp } from '../app-context';
import {
  deleteTodo,
  listProjects,
  listTodos,
  todoSummary,
  toggleTodo,
  updateTodo,
  type TodoFilter,
} from '../db/repo';
import type { TodoView } from '../types';
import { cn, formatDate } from '../utils';
import DueTag from '../components/DueTag';
import TodoFormModal from '../components/TodoFormModal';

type Seg = 'all' | 'done' | 'open' | 'important';

export default function TodosPage({ initialTodoId }: { initialTodoId?: string }) {
  const { rev, bump, navigate } = useApp();
  const { message } = App.useApp();
  const [seg, setSeg] = useState<Seg>('all');
  const [projectF, setProjectF] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TodoView | null>(null);

  // 从全局搜索跳转过来时，自动打开对应待办的编辑框
  useEffect(() => {
    if (!initialTodoId) return;
    const t = listTodos().find((x) => x.id === initialTodoId);
    if (t) {
      setEditing(t);
      setModalOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTodoId]);

  const projects = useMemo(() => listProjects(), [rev]);
  const summary = useMemo(() => todoSummary(), [rev]);
  const total = summary.open + summary.done;

  const todos = useMemo(() => {
    const filter: TodoFilter = {};
    if (seg === 'open') filter.done = 0;
    if (seg === 'done') filter.done = 1;
    if (seg === 'important') filter.important = true;
    if (search.trim()) filter.search = search;
    if (projectF === '__personal') filter.personalOnly = true;
    else if (projectF !== 'all') filter.projectId = projectF;
    return listTodos(filter);
  }, [rev, seg, search, projectF]);

  const openCreate = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (t: TodoView) => {
    setEditing(t);
    setModalOpen(true);
  };

  const columns: ColumnsType<TodoView> = [
    {
      title: '',
      width: 44,
      render: (_, t) => (
        <Checkbox
          checked={!!t.done}
          onChange={(e) => {
            toggleTodo(t.id, e.target.checked);
            bump();
          }}
        />
      ),
    },
    {
      title: '待办内容',
      render: (_, t) => (
        <div className="todo-cell">
          <div className={cn('todo-title', !!t.done && 'is-done')} onClick={() => openEdit(t)}>
            {t.title}
          </div>
          {t.note ? <div className="todo-note">{t.note}</div> : null}
          {t.file_ref_id && t.project_id ? (
            <div className="todo-task-line">
              <Tag color="orange" style={{ cursor: 'pointer' }} onClick={() => navigate(`/projects/${t.project_id}?tab=canvas&node=${encodeURIComponent('ref:' + t.file_ref_id)}`)}>
                文件：{t.file_name ?? '已移除'}
              </Tag>
            </div>
          ) : null}
          {t.progress != null ? (
            <div className="todo-task-line">
              <Tag color="purple">任务</Tag>
              <Progress percent={t.progress} size="small" style={{ width: 110, margin: 0 }} />
              <span className="cv-muted">{t.progress}%</span>
              {t.stage_name ? <span className="cv-muted">· {t.stage_name}</span> : null}
              {t.start_date ? <span className="cv-muted">· 开始 {formatDate(t.start_date)}</span> : null}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      title: '所属项目',
      width: 220,
      render: (_, t) =>
        t.project_id && t.project_name ? (
          <a className="proj-link" onClick={() => navigate(`/projects/${t.project_id}`)}>
            <i style={{ background: t.project_color ?? '#94a3b8' }} />
            {t.project_name}
          </a>
        ) : (
          <Tag>个人待办</Tag>
        ),
    },
    {
      title: '负责人',
      width: 90,
      render: (_, t) => t.assignee_name ?? '—',
    },
    {
      title: '截止日期',
      width: 120,
      render: (_, t) => <DueTag date={t.due_date} done={!!t.done} />,
    },
    {
      title: '重要',
      width: 64,
      align: 'center',
      render: (_, t) => (
        <Tooltip title={t.important ? '取消重要' : '标为重要'}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              updateTodo(t.id, { important: t.important ? 0 : 1 });
              bump();
            }}
          >
            {t.important ? <StarFilled style={{ color: '#f59e0b' }} /> : <StarOutlined style={{ color: '#cbd5e1' }} />}
          </button>
        </Tooltip>
      ),
    },
    {
      title: '操作',
      width: 110,
      render: (_, t) => (
        <Space size={0}>
          <Tooltip title="编辑">
            <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openEdit(t)} />
          </Tooltip>
          <Popconfirm
            title="删除这条待办？"
            okText="删除"
            cancelText="取消"
            onConfirm={() => {
              deleteTodo(t.id);
              bump();
              message.success('待办已删除');
            }}
          >
            <Tooltip title="删除">
              <Button type="text" size="small" danger icon={<DeleteOutlined />} />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2 className="page-title">待办</h2>
          <div className="page-sub">
            项目待办与个人待办统一查看 · 未完成 {summary.open} 条，逾期 {summary.overdue} 条
          </div>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          新建待办
        </Button>
      </div>

      <div className="filter-bar">
        <Segmented
          value={seg}
          onChange={(v) => setSeg(v as Seg)}
          options={[
            { value: 'all', label: `全部 (${total})` },
            { value: 'open', label: `未完成 (${summary.open})` },
            { value: 'done', label: `已完成 (${summary.done})` },
            { value: 'important', label: `重要 (${summary.important})` },
          ]}
        />
        <Select
          style={{ width: 240 }}
          value={projectF}
          onChange={(v) => setProjectF(v)}
          options={[
            { value: 'all', label: '全部项目' },
            { value: '__personal', label: '个人待办（不归属项目）' },
            ...projects.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
        <Input.Search
          allowClear
          placeholder="搜索待办内容"
          style={{ width: 230 }}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <Table<TodoView>
        rowKey="id"
        size="middle"
        columns={columns}
        dataSource={todos}
        pagination={{ pageSize: 12, hideOnSinglePage: true, showTotal: (n) => `共 ${n} 条` }}
        scroll={{ x: 860 }}
      />

      <TodoFormModal
        open={modalOpen}
        todo={editing}
        onClose={() => setModalOpen(false)}
        onSaved={bump}
      />
    </div>
  );
}
