import { useMemo, useState } from 'react';
import { App, Avatar, Button, Form, Input, Modal, Popconfirm, Space, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { useApp } from '../app-context';
import { createPerson, deletePerson, listPeople, updatePerson } from '../db/repo';
import type { Person } from '../types';

export default function PeoplePage() {
  const { rev, bump } = useApp();
  const { message } = App.useApp();
  const people = useMemo(() => listPeople(), [rev]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Person | null>(null);
  const [form] = Form.useForm();

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    setOpen(true);
  };

  const openEdit = (p: Person) => {
    setEditing(p);
    form.setFieldsValue({ name: p.name, phone: p.phone ?? '', email: p.email ?? '', note: p.note ?? '' });
    setOpen(true);
  };

  const handleOk = async () => {
    let v: Record<string, string>;
    try {
      v = await form.validateFields();
    } catch {
      return;
    }
    const input = {
      name: v.name.trim(),
      phone: v.phone?.trim() || null,
      email: v.email?.trim() || null,
      note: v.note?.trim() || null,
    };
    if (editing) {
      updatePerson(editing.id, input);
      message.success('人员信息已更新');
    } else {
      createPerson(input);
      message.success('人员已添加');
    }
    setOpen(false);
    bump();
  };

  const columns: ColumnsType<Person> = [
    {
      title: '姓名',
      width: 180,
      render: (_, p) => (
        <Space>
          <Avatar size={28} style={{ background: '#e0e7ff', color: '#3730a3' }}>
            {p.name.slice(0, 1)}
          </Avatar>
          <b>{p.name}</b>
        </Space>
      ),
    },
    { title: '电话', width: 160, render: (_, p) => p.phone || '—' },
    { title: '邮箱', width: 220, render: (_, p) => p.email || '—' },
    {
      title: '备注',
      render: (_, p) => (p.note ? <Tag color="processing">{p.note}</Tag> : '—'),
    },
    {
      title: '操作',
      width: 110,
      render: (_, p) => (
        <Space size={0}>
          <Tooltip title="编辑">
            <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openEdit(p)} />
          </Tooltip>
          <Popconfirm
            title="删除该人员？"
            description="历史项目、待办中的姓名仍会保留（软删除）。"
            okText="删除"
            cancelText="取消"
            onConfirm={() => {
              deletePerson(p.id);
              bump();
              message.success('人员已删除');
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
          <h2 className="page-title">人员</h2>
          <div className="page-sub">本单位成员，可被设为项目负责人、待办负责人、项目成员</div>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          添加人员
        </Button>
      </div>

      <Table<Person>
        rowKey="id"
        size="middle"
        columns={columns}
        dataSource={people}
        pagination={{ hideOnSinglePage: true }}
        locale={{ emptyText: '还没有人员，点右上角「添加人员」' }}
      />

      <Modal
        open={open}
        title={editing ? '编辑人员' : '添加人员'}
        okText={editing ? '保存' : '添加'}
        cancelText="取消"
        onCancel={() => setOpen(false)}
        onOk={handleOk}
        forceRender
        destroyOnClose={false}
      >
        <Form form={form} layout="vertical">
          <Form.Item name="name" label="姓名" rules={[{ required: true, message: '请填写姓名' }]}>
            <Input placeholder="例如：张工" />
          </Form.Item>
          <div className="form-row-2">
            <Form.Item name="phone" label="电话">
              <Input placeholder="手机 / 座机" />
            </Form.Item>
            <Form.Item name="email" label="邮箱">
              <Input placeholder="name@example.com" />
            </Form.Item>
          </div>
          <Form.Item name="note" label="备注 / 岗位">
            <Input.TextArea rows={2} placeholder="例如：注册规划师 / 市政配套" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
