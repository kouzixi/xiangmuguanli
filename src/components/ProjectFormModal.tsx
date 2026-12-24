import { useEffect, useState } from 'react';
import { App, Form, Input, Modal, Select, Slider } from 'antd';
import { createProject, listPeople, listProjects, listStages, updateProject } from '../db/repo';
import type { Person, ProjectView, Stage } from '../types';
import { DEAL_STATUS, type DealStatus } from '../utils';
import ColorSwatches from './ColorSwatches';

interface Props {
  open: boolean;
  project?: ProjectView | null;
  defaultParentId?: string | null;
  onClose: () => void;
  onSaved: (id: string) => void;
}

export default function ProjectFormModal({ open, project, defaultParentId, onClose, onSaved }: Props) {
  const [form] = Form.useForm();
  const { message } = App.useApp();
  const [stages, setStages] = useState<Stage[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [parents, setParents] = useState<ProjectView[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStages(listStages());
    setPeople(listPeople());
    setParents(listProjects({ parentId: null }).filter((p) => p.id !== project?.id));
    form.setFieldsValue({
      name: project?.name ?? '',
      owner_unit: project?.owner_unit ?? '',
      code: project?.code ?? '',
      client: project?.client ?? '',
      address: project?.address ?? '',
      stage_id: project?.stage_id ?? 'stage-01',
      owner_id: project?.owner_id ?? undefined,
      deal_status: project?.deal_status ?? 'negotiating',
      progress: project?.progress ?? 0,
      note: project?.note ?? '',
      color: project?.color ?? null,
      parent_id: project?.parent_id ?? defaultParentId ?? undefined,
    });
  }, [open, project, defaultParentId, form]);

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
        name: String(v.name).trim(),
        owner_unit: v.owner_unit?.trim() || null,
        code: v.code?.trim() || null,
        client: v.client?.trim() || null,
        address: v.address?.trim() || null,
        stage_id: v.stage_id ?? null,
        owner_id: v.owner_id ?? null,
        deal_status: (v.deal_status ?? 'negotiating') as DealStatus,
        progress: Math.max(0, Math.min(100, Math.round(Number(v.progress ?? 0)))),
        note: v.note?.trim() || null,
        color: v.color ?? null,
        parent_id: v.parent_id ?? null,
      };
      if (project) {
        updateProject(project.id, input);
        message.success('项目已更新');
        onSaved(project.id);
      } else {
        const id = createProject(input);
        message.success('项目已创建');
        onSaved(id);
      }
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
      title={project ? '编辑项目' : '新建项目'}
      okText={project ? '保存' : '创建'}
      cancelText="取消"
      onCancel={onClose}
      onOk={handleOk}
      confirmLoading={saving}
      width={640}
      forceRender
      destroyOnClose={false}
    >
      <Form form={form} layout="vertical" requiredMark="optional">
        <Form.Item name="owner_unit" label="项目单位（我自己的单位）">
          <Input placeholder="例如：中交公规院" />
        </Form.Item>
        <Form.Item name="name" label="项目名称" rules={[{ required: true, message: '请填写项目名称' }]}>
          <Input placeholder="例如：滨江片区控制性详细规划" />
        </Form.Item>
        <div className="form-row-2">
          <Form.Item name="code" label="项目编号">
            <Input placeholder="例如：XQ-2025-001" />
          </Form.Item>
          <Form.Item name="client" label="业主单位（客户）">
            <Input placeholder="业主单位名称（仅登记，不在标题上显示）" />
          </Form.Item>
        </div>
        <Form.Item name="address" label="项目地址">
          <Input placeholder="项目所在地 / 地址（可选，位置在地图里选点）" />
        </Form.Item>
        <div className="form-row-2">
          <Form.Item name="stage_id" label="当前阶段">
            <Select
              options={stages.map((s) => ({ value: s.id, label: s.name }))}
              placeholder="选择阶段"
              allowClear
            />
          </Form.Item>
          <Form.Item name="owner_id" label="负责人">
            <Select
              options={people.map((p) => ({ value: p.id, label: p.name }))}
              placeholder={people.length ? '选择负责人' : '还没有人员，请先到「人员」页面添加'}
              allowClear
              showSearch
              optionFilterProp="label"
            />
          </Form.Item>
        </div>
        <div className="form-row-2">
          <Form.Item name="deal_status" label="项目状态">
            <Select
              options={Object.entries(DEAL_STATUS).map(([value, v]) => ({ value, label: v.label }))}
            />
          </Form.Item>
          <Form.Item name="parent_id" label="所属主项目（做子项目时选）">
            <Select
              options={parents.map((p) => ({ value: p.id, label: `${p.name}${p.code ? `（${p.code}）` : ''}` }))}
              placeholder="留空 = 独立主项目"
              allowClear
              showSearch
              optionFilterProp="label"
            />
          </Form.Item>
        </div>
        <Form.Item name="progress" label="进度">
          <Slider min={0} max={100} marks={{ 0: '0%', 25: '25%', 50: '50%', 75: '75%', 100: '100%' }} />
        </Form.Item>
        <Form.Item name="color" label="项目颜色">
          <ColorSwatches />
        </Form.Item>
        <Form.Item name="note" label="项目说明">
          <Input.TextArea rows={3} placeholder="项目背景、范围、备注……" />
        </Form.Item>
      </Form>
    </Modal>
  );
}
