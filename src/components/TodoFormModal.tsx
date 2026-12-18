import { useEffect, useState } from 'react';
import { App, Checkbox, DatePicker, Form, Input, InputNumber, Modal, Select } from 'antd';
import dayjs from 'dayjs';
import { createTodo, listPeople, listProjects, listStages, updateTodo } from '../db/repo';
import type { Person, ProjectView, Stage, TodoView } from '../types';

interface Props {
  open: boolean;
  todo?: TodoView | null;
  defaultProjectId?: string | null;
  onClose: () => void;
  onSaved?: () => void;
}

export default function TodoFormModal({ open, todo, defaultProjectId, onClose, onSaved }: Props) {
  const [form] = Form.useForm();
  const { message } = App.useApp();
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProjects(listProjects());
    setPeople(listPeople());
    setStages(listStages());
    form.setFieldsValue({
      title: todo?.title ?? '',
      project_id: todo ? todo.project_id ?? undefined : defaultProjectId ?? undefined,
      due_date: todo?.due_date ? dayjs(todo.due_date) : undefined,
      assignee_id: todo?.assignee_id ?? undefined,
      important: !!todo?.important,
      note: todo?.note ?? '',
      start_date: todo?.start_date ? dayjs(todo.start_date) : undefined,
      progress: todo?.progress ?? undefined,
      stage_id: todo?.stage_id ?? undefined,
    });
  }, [open, todo, defaultProjectId, form]);

  const handleOk = async () => {
    let v: Record<string, any>;
    try {
      v = await form.validateFields();
    } catch {
      return;
    }
    setSaving(true);
    try {
      const input = {
        title: String(v.title).trim(),
        project_id: v.project_id ?? null,
        due_date: v.due_date ? dayjs(v.due_date).format('YYYY-MM-DD') : null,
        assignee_id: v.assignee_id ?? null,
        important: v.important ? 1 : 0,
        note: v.note?.trim() || null,
        start_date: v.start_date ? dayjs(v.start_date).format('YYYY-MM-DD') : null,
        progress: typeof v.progress === 'number' ? Math.max(0, Math.min(100, Math.round(v.progress))) : null,
        stage_id: v.stage_id ?? null,
      };
      if (todo) {
        updateTodo(todo.id, input);
        message.success('待办已更新');
      } else {
        createTodo(input);
        message.success('待办已创建');
      }
      onSaved?.();
      onClose();
    } catch (e) {
      message.error('保存失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={todo ? '编辑待办' : '新建待办'}
      okText={todo ? '保存' : '创建'}
      cancelText="取消"
      onCancel={onClose}
      onOk={handleOk}
      confirmLoading={saving}
      width={560}
      forceRender
      destroyOnClose={false}
    >
      <Form form={form} layout="vertical">
        <Form.Item name="title" label="待办内容" rules={[{ required: true, message: '请填写待办内容' }]}>
          <Input placeholder="要做什么？" />
        </Form.Item>
        <div className="form-row-2">
          <Form.Item name="project_id" label="所属项目">
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="留空 = 个人待办"
              options={projects.map((p) => ({ value: p.id, label: p.name }))}
            />
          </Form.Item>
          <Form.Item name="assignee_id" label="负责人">
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="选择负责人"
              options={people.map((p) => ({ value: p.id, label: p.name }))}
            />
          </Form.Item>
        </div>
        <div className="form-row-2">
          <Form.Item name="due_date" label="截止日期">
            <DatePicker style={{ width: '100%' }} placeholder="选择日期" />
          </Form.Item>
          <Form.Item name="important" label="标记" valuePropName="checked">
            <Checkbox>重要事项</Checkbox>
          </Form.Item>
        </div>
        <div className="form-row-3">
          <Form.Item name="start_date" label="开始日期">
            <DatePicker style={{ width: '100%' }} placeholder="任务开始日期" />
          </Form.Item>
          <Form.Item name="progress" label="进度（填写即作为任务）">
            <InputNumber style={{ width: '100%' }} min={0} max={100} placeholder="留空 = 普通待办" />
          </Form.Item>
          <Form.Item name="stage_id" label="所属阶段">
            <Select allowClear placeholder="任务所属阶段" options={stages.map((st) => ({ value: st.id, label: st.name }))} />
          </Form.Item>
        </div>
        <Form.Item name="note" label="备注">
          <Input.TextArea rows={2} placeholder="补充说明（可选）" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
