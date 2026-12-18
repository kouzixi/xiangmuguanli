import { useMemo, useState } from 'react';
import { App, Button, Checkbox, DatePicker, Empty, Input, Popconfirm, Progress, Select, Space, Tag, Tooltip } from 'antd';
import { DeleteOutlined, EditOutlined, StarFilled, StarOutlined } from '@ant-design/icons';
import type { Dayjs } from 'dayjs';
import { useApp } from '../../app-context';
import {
  createTodo,
  deleteTodo,
  listPeople,
  listTodos,
  toggleTodo,
  updateTodo,
} from '../../db/repo';
import type { TodoView } from '../../types';
import { cn } from '../../utils';
import DueTag from '../../components/DueTag';
import TodoFormModal from '../../components/TodoFormModal';

export default function TodosTab({ projectId }: { projectId: string }) {
  const { rev, bump } = useApp();
  const { message } = App.useApp();
  const todos = useMemo(() => listTodos({ projectId }), [projectId, rev]);
  const people = useMemo(() => listPeople(), [rev]);

  const [title, setTitle] = useState('');
  const [due, setDue] = useState<Dayjs | null>(null);
  const [assignee, setAssignee] = useState<string | undefined>();
  const [important, setImportant] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editTodo, setEditTodo] = useState<TodoView | null>(null);

  const add = () => {
    const t = title.trim();
    if (!t) {
      message.warning('请填写待办内容');
      return;
    }
    createTodo({
      title: t,
      project_id: projectId,
      due_date: due ? due.format('YYYY-MM-DD') : null,
      assignee_id: assignee ?? null,
      important: important ? 1 : 0,
    });
    setTitle('');
    setDue(null);
    setAssignee(undefined);
    setImportant(false);
    bump();
  };

  const openTodos = todos.filter((t) => !t.done).length;

  return (
    <div className="tab-scroll">
      <div className="todo-add-row">
        <Input
          style={{ flex: 1, minWidth: 200 }}
          placeholder="添加项目待办，回车保存…"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onPressEnter={add}
        />
        <DatePicker value={due} onChange={(v) => setDue(v)} style={{ width: 140 }} placeholder="截止日期" />
        <Select
          allowClear
          placeholder="负责人"
          style={{ width: 120 }}
          value={assignee}
          onChange={(v) => setAssignee(v)}
          options={people.map((p) => ({ value: p.id, label: p.name }))}
        />
        <Checkbox checked={important} onChange={(e) => setImportant(e.target.checked)}>
          重要
        </Checkbox>
        <Button type="primary" onClick={add}>
          添加
        </Button>
      </div>

      <div className="section-caption">
        共 {todos.length} 条 · 未完成 {openTodos} 条
      </div>

      {todos.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="这个项目还没有待办" />
      ) : (
        <div className="todo-list">
          {todos.map((t) => (
            <div key={t.id} className={cn('todo-row', !!t.done && 'is-done')}>
              <Checkbox
                checked={!!t.done}
                onChange={(e) => {
                  toggleTodo(t.id, e.target.checked);
                  bump();
                }}
              />
              <div className="todo-main">
                <span
                  className={cn('todo-title', !!t.done && 'is-done')}
                  onClick={() => {
                    setEditTodo(t);
                    setEditOpen(true);
                  }}
                >
                  {t.title}
                </span>
                {t.note ? <span className="todo-note">{t.note}</span> : null}
                {t.progress != null ? (
                  <span className="todo-task-line">
                    <Tag color="purple">任务</Tag>
                    <Progress percent={t.progress} size="small" style={{ width: 110, margin: 0 }} />
                    <span className="cv-muted">{t.progress}%</span>
                    {t.stage_name ? <span className="cv-muted">· {t.stage_name}</span> : null}
                    {t.start_date ? <span className="cv-muted">· 开始 {t.start_date}</span> : null}
                  </span>
                ) : null}
              </div>
              <Space size={6}>
                {t.assignee_name ? <Tag>{t.assignee_name}</Tag> : null}
                <DueTag date={t.due_date} done={!!t.done} />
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
                <Tooltip title="编辑">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => {
                      setEditTodo(t);
                      setEditOpen(true);
                    }}
                  >
                    <EditOutlined />
                  </button>
                </Tooltip>
                <Popconfirm
                  title="删除这条待办？"
                  okText="删除"
                  cancelText="取消"
                  onConfirm={() => {
                    deleteTodo(t.id);
                    bump();
                  }}
                >
                  <Tooltip title="删除">
                    <button type="button" className="icon-btn icon-danger">
                      <DeleteOutlined />
                    </button>
                  </Tooltip>
                </Popconfirm>
              </Space>
            </div>
          ))}
        </div>
      )}

      <TodoFormModal
        open={editOpen}
        todo={editTodo}
        defaultProjectId={projectId}
        onClose={() => setEditOpen(false)}
        onSaved={bump}
      />
    </div>
  );
}
