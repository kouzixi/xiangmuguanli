import { useMemo, useState } from 'react';
import {
  App,
  Avatar,
  Button,
  Col,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Row,
  Select,
  Space,
  Table,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  ContactsOutlined,
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import {
  createContact,
  createOrganization,
  deleteContact,
  deleteOrganization,
  listContacts,
  listOrganizations,
  updateContact,
  updateOrganization,
} from '../db/repo';
import type { ContactView, OrganizationView } from '../types';

export default function ContactsPage() {
  const { rev, bump } = useApp();
  const { message } = App.useApp();

  const [q, setQ] = useState('');
  const [orgFilter, setOrgFilter] = useState<string>('all');

  const organizations = useMemo(() => listOrganizations(), [rev]);
  const allContacts = useMemo(() => listContacts(), [rev]);
  const contacts = useMemo(
    () => listContacts({ search: q, orgId: orgFilter }),
    [rev, q, orgFilter],
  );

  // ---------------- 单位弹窗 ----------------
  const [orgModal, setOrgModal] = useState<{ open: boolean; editing: OrganizationView | null }>({
    open: false,
    editing: null,
  });
  const [orgForm] = Form.useForm();

  const openCreateOrg = () => {
    orgForm.resetFields();
    setOrgModal({ open: true, editing: null });
  };
  const openEditOrg = (o: OrganizationView) => {
    orgForm.setFieldsValue({ name: o.name, note: o.note ?? '' });
    setOrgModal({ open: true, editing: o });
  };
  const saveOrg = async () => {
    let v: Record<string, string>;
    try {
      v = await orgForm.validateFields();
    } catch {
      return;
    }
    const input = { name: v.name.trim(), note: v.note?.trim() || null };
    if (orgModal.editing) {
      updateOrganization(orgModal.editing.id, input);
      message.success('单位已更新');
    } else {
      createOrganization(input.name, input.note);
      message.success('单位已添加');
    }
    setOrgModal({ open: false, editing: null });
    bump();
  };

  // ---------------- 联系人弹窗 ----------------
  const [ctModal, setCtModal] = useState<{ open: boolean; editing: ContactView | null }>({
    open: false,
    editing: null,
  });
  const [ctForm] = Form.useForm();

  const openCreateContact = () => {
    ctForm.resetFields();
    ctForm.setFieldsValue({ org_id: orgFilter !== 'all' && orgFilter !== 'none' ? orgFilter : undefined });
    setCtModal({ open: true, editing: null });
  };
  const openEditContact = (c: ContactView) => {
    ctForm.setFieldsValue({
      name: c.name,
      org_id: c.org_id ?? undefined,
      title: c.title ?? '',
      phone: c.phone ?? '',
      tel: c.tel ?? '',
      email: c.email ?? '',
      wechat: c.wechat ?? '',
      note: c.note ?? '',
    });
    setCtModal({ open: true, editing: c });
  };
  const saveContact = async () => {
    let v: Record<string, any>;
    try {
      v = await ctForm.validateFields();
    } catch {
      return;
    }
    const input = {
      name: String(v.name).trim(),
      org_id: v.org_id ?? null,
      title: v.title?.trim() || null,
      phone: v.phone?.trim() || null,
      tel: v.tel?.trim() || null,
      email: v.email?.trim() || null,
      wechat: v.wechat?.trim() || null,
      note: v.note?.trim() || null,
    };
    if (ctModal.editing) {
      updateContact(ctModal.editing.id, input);
      message.success('联系人已更新');
    } else {
      createContact(input);
      message.success('联系人已添加');
    }
    setCtModal({ open: false, editing: null });
    bump();
  };

  const columns: ColumnsType<ContactView> = [
    {
      title: '姓名',
      width: 140,
      render: (_, c) => (
        <Space>
          <Avatar size={26} style={{ background: '#e0e7ff', color: '#3730a3' }}>
            {c.name.slice(0, 1)}
          </Avatar>
          <b>{c.name}</b>
        </Space>
      ),
    },
    { title: '单位', width: 170, render: (_, c) => c.org_name ?? <span className="cv-muted">未归单位</span> },
    { title: '职务 / 部门', width: 130, render: (_, c) => c.title || '—' },
    { title: '手机', width: 130, render: (_, c) => c.phone || '—' },
    { title: '座机', width: 130, render: (_, c) => c.tel || '—' },
    {
      title: '邮箱 / 微信',
      width: 190,
      render: (_, c) => (
        <Typography.Text ellipsis={{ tooltip: [c.email, c.wechat].filter(Boolean).join(' / ') }} style={{ maxWidth: 180 }}>
          {[c.email, c.wechat].filter(Boolean).join(' / ') || '—'}
        </Typography.Text>
      ),
    },
    {
      title: '备注',
      render: (_, c) => (
        <Typography.Text ellipsis={{ tooltip: c.note }} style={{ maxWidth: 180 }}>
          {c.note || '—'}
        </Typography.Text>
      ),
    },
    {
      title: '操作',
      width: 96,
      render: (_, c) => (
        <Space size={0}>
          <Tooltip title="编辑">
            <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openEditContact(c)} />
          </Tooltip>
          <Popconfirm
            title="删除该联系人？"
            description="项目中已关联的联系人也会一并移除（软删除）。"
            okText="删除"
            cancelText="取消"
            onConfirm={() => {
              deleteContact(c.id);
              bump();
              message.success('联系人已删除');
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

  const orgNoneCount = useMemo(
    () => listContacts({ orgId: 'none' }).length,
    [rev],
  );

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2 className="page-title">
            <ContactsOutlined /> 通讯录
          </h2>
          <div className="page-sub">
            外部人员：业主经办人、评审专家、合作单位等 · 按单位归类，可关联到多个项目
          </div>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreateContact}>
          添加联系人
        </Button>
      </div>

      <Row gutter={[14, 14]}>
        <Col xs={24} md={6}>
          <div className="org-panel">
            <div className="org-panel-head">
              <span>单位</span>
              <Button size="small" type="link" icon={<PlusOutlined />} onClick={openCreateOrg}>
                新建单位
              </Button>
            </div>
            <div className="org-list">
              <button
                type="button"
                className={`org-item ${orgFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setOrgFilter('all')}
              >
                <span className="org-item-name">全部联系人</span>
                <span className="org-item-count">{allContacts.length}</span>
              </button>
              <button
                type="button"
                className={`org-item ${orgFilter === 'none' ? 'is-active' : ''}`}
                onClick={() => setOrgFilter('none')}
              >
                <span className="org-item-name">未归单位</span>
                <span className="org-item-count">{orgNoneCount}</span>
              </button>
              {organizations.map((o) => (
                <div key={o.id} className={`org-item-wrap ${orgFilter === o.id ? 'is-active' : ''}`}>
                  <button
                    type="button"
                    className="org-item"
                    onClick={() => setOrgFilter(o.id)}
                    title={o.note ?? o.name}
                  >
                    <span className="org-item-name">{o.name}</span>
                    <span className="org-item-count">{o.contact_count}</span>
                  </button>
                  <span className="org-item-actions">
                    <Tooltip title="编辑单位">
                      <button type="button" className="icon-btn" onClick={() => openEditOrg(o)}>
                        <EditOutlined />
                      </button>
                    </Tooltip>
                    <Popconfirm
                      title="删除这个单位？"
                      description="该单位下的联系人会变成「未归单位」，不会删除联系人。"
                      okText="删除"
                      cancelText="取消"
                      onConfirm={() => {
                        deleteOrganization(o.id);
                        if (orgFilter === o.id) setOrgFilter('all');
                        bump();
                        message.success('单位已删除');
                      }}
                    >
                      <Tooltip title="删除单位">
                        <button type="button" className="icon-btn icon-danger">
                          <DeleteOutlined />
                        </button>
                      </Tooltip>
                    </Popconfirm>
                  </span>
                </div>
              ))}
              {organizations.length === 0 && (
                <div className="org-empty">还没有单位，点右上角「新建单位」</div>
              )}
            </div>
          </div>
        </Col>

        <Col xs={24} md={18}>
          <div className="filter-bar">
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder="搜索姓名 / 单位 / 电话 / 邮箱 / 微信 / 职务 / 备注"
              style={{ width: 340 }}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <span className="section-caption-inline">
              共 {allContacts.length} 人{contacts.length !== allContacts.length ? `，显示 ${contacts.length} 人` : ''}
            </span>
          </div>
          {allContacts.length === 0 ? (
            <div className="empty-wrap">
              <Empty description="通讯录还是空的，添加第一位外部联系人（业主经办人、评审专家…）">
                <Button type="primary" icon={<PlusOutlined />} onClick={openCreateContact}>
                  添加联系人
                </Button>
              </Empty>
            </div>
          ) : (
            <Table<ContactView>
              rowKey="id"
              size="middle"
              columns={columns}
              dataSource={contacts}
              pagination={{ pageSize: 12, hideOnSinglePage: true, showTotal: (n) => `共 ${n} 人` }}
              locale={{ emptyText: '没有匹配的联系人' }}
              scroll={{ x: 1080 }}
            />
          )}
        </Col>
      </Row>

      {/* 单位弹窗 */}
      <Modal
        open={orgModal.open}
        title={orgModal.editing ? '编辑单位' : '新建单位'}
        okText={orgModal.editing ? '保存' : '新建'}
        cancelText="取消"
        onCancel={() => setOrgModal({ open: false, editing: null })}
        onOk={saveOrg}
        forceRender
        destroyOnClose={false}
      >
        <Form form={orgForm} layout="vertical">
          <Form.Item name="name" label="单位名称" rules={[{ required: true, message: '请填写单位名称' }]}>
            <Input placeholder="例如：滨江区自然资源和规划局" />
          </Form.Item>
          <Form.Item name="note" label="备注">
            <Input.TextArea rows={2} placeholder="部门、地址、说明…" />
          </Form.Item>
        </Form>
      </Modal>

      {/* 联系人弹窗 */}
      <Modal
        open={ctModal.open}
        title={ctModal.editing ? '编辑联系人' : '添加联系人'}
        okText={ctModal.editing ? '保存' : '添加'}
        cancelText="取消"
        onCancel={() => setCtModal({ open: false, editing: null })}
        onOk={saveContact}
        width={640}
        forceRender
        destroyOnClose={false}
      >
        <Form form={ctForm} layout="vertical">
          <div className="form-row-2">
            <Form.Item name="name" label="姓名" rules={[{ required: true, message: '请填写姓名' }]}>
              <Input placeholder="例如：陈主任" />
            </Form.Item>
            <Form.Item name="org_id" label="所在单位">
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder="留空 = 未归单位（可先在左侧新建单位）"
                options={organizations.map((o) => ({ value: o.id, label: o.name }))}
              />
            </Form.Item>
          </div>
          <div className="form-row-2">
            <Form.Item name="title" label="职务 / 部门">
              <Input placeholder="例如：前期科科长" />
            </Form.Item>
            <Form.Item name="phone" label="手机">
              <Input placeholder="手机号码" />
            </Form.Item>
          </div>
          <div className="form-row-2">
            <Form.Item name="tel" label="座机">
              <Input placeholder="区号-电话" />
            </Form.Item>
            <Form.Item name="email" label="邮箱">
              <Input placeholder="name@example.com" />
            </Form.Item>
          </div>
          <Form.Item name="wechat" label="微信">
            <Input placeholder="微信号（可选）" />
          </Form.Item>
          <Form.Item name="note" label="备注">
            <Input.TextArea rows={2} placeholder="备注" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
