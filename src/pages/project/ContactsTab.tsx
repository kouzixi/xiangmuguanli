import { useMemo, useState } from 'react';
import { App, Avatar, Button, Empty, Input, Modal, Popconfirm, Select, Space, Tag, Tooltip } from 'antd';
import { DeleteOutlined, EditOutlined } from '@ant-design/icons';
import { useApp } from '../../app-context';
import {
  addProjectContact,
  listContacts,
  listProjectContacts,
  removeProjectContact,
  updateProjectContact,
} from '../../db/repo';
import type { ProjectContactView } from '../../types';

export default function ContactsTab({ projectId }: { projectId: string }) {
  const { rev, bump, navigate } = useApp();
  const { message } = App.useApp();
  const linked = useMemo(() => listProjectContacts(projectId), [projectId, rev]);
  const allContacts = useMemo(() => listContacts(), [rev]);
  const linkedIds = new Set(linked.map((x) => x.contact_id));
  const options = allContacts
    .filter((c) => !linkedIds.has(c.id))
    .map((c) => ({ value: c.id, label: `${c.name}${c.org_name ? ' · ' + c.org_name : ''}${c.title ? '（' + c.title + '）' : ''}` }));

  const [contactId, setContactId] = useState<string | undefined>();
  const [roles, setRoles] = useState<string[]>([]);
  const [note, setNote] = useState('');

  const add = () => {
    if (!contactId) {
      message.warning('请选择联系人');
      return;
    }
    addProjectContact(
      projectId,
      contactId,
      roles.map((r) => r.trim()).filter(Boolean),
      note.trim() || null,
    );
    setContactId(undefined);
    setRoles([]);
    setNote('');
    bump();
    message.success('项目联系人已添加');
  };

  const [editing, setEditing] = useState<ProjectContactView | null>(null);
  const [editRoles, setEditRoles] = useState<string[]>([]);
  const [editNote, setEditNote] = useState('');

  const openEdit = (pc: ProjectContactView) => {
    setEditing(pc);
    setEditRoles(pc.roles);
    setEditNote(pc.note ?? '');
  };

  const saveEdit = () => {
    if (!editing) return;
    updateProjectContact(editing.id, {
      roles: editRoles.map((r) => r.trim()).filter(Boolean),
      note: editNote.trim() || null,
    });
    setEditing(null);
    bump();
    message.success('项目联系人已更新');
  };

  return (
    <div className="tab-scroll">
      <div className="todo-add-row">
        <Select
          style={{ width: 280 }}
          showSearch
          optionFilterProp="label"
          placeholder="选择通讯录里的联系人"
          value={contactId}
          onChange={(v) => setContactId(v)}
          allowClear
          options={options}
          notFoundContent={allContacts.length === 0 ? '通讯录还没有联系人，请先到「通讯录」页面添加' : '所有联系人都已加入本项目'}
        />
        <Select
          mode="tags"
          style={{ minWidth: 220, flex: 1 }}
          placeholder="角色，回车添加：业主经办人 / 评审专家…"
          value={roles}
          onChange={(v) => setRoles(v as string[])}
          open={false}
          tokenSeparators={[',', '，']}
        />
        <Input
          style={{ width: 180 }}
          placeholder="备注（可选）"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onPressEnter={add}
        />
        <Button type="primary" onClick={add}>
          添加
        </Button>
        <span className="section-caption-inline">
          没有要找的人？<a onClick={() => navigate('/contacts')}>去通讯录添加</a>
        </span>
      </div>

      {linked.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="这个项目还没有关联外部联系人（业主经办人、评审专家等）" />
      ) : (
        <div className="member-list">
          {linked.map((pc) => (
            <div key={pc.id} className="member-row">
              <Avatar style={{ background: '#fef3c7', color: '#b45309' }}>{pc.name.slice(0, 1)}</Avatar>
              <div className="member-main">
                <div className="member-name">
                  {pc.name}
                  {pc.title ? <span className="pc-title"> · {pc.title}</span> : null}
                </div>
                <div className="member-contact">
                  {[pc.org_name ?? '未归单位', pc.phone, pc.email].filter(Boolean).join(' · ')}
                </div>
              </div>
              <Space size={4} wrap>
                {pc.roles.length === 0 ? (
                  <Tag>未设角色</Tag>
                ) : (
                  pc.roles.map((r) => (
                    <Tag key={r} color="geekblue">
                      {r}
                    </Tag>
                  ))
                )}
                {pc.note ? <span className="cv-muted">备注：{pc.note}</span> : null}
              </Space>
              <Space size={0}>
                <Tooltip title="编辑角色 / 备注">
                  <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openEdit(pc)} />
                </Tooltip>
                <Popconfirm
                  title="从项目中移除这个联系人？"
                  description="只是解除与本项目的关联，通讯录里的联系人还在。"
                  okText="移除"
                  cancelText="取消"
                  onConfirm={() => {
                    removeProjectContact(pc.id);
                    bump();
                    message.success('已从项目中移除');
                  }}
                >
                  <Tooltip title="移除">
                    <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                  </Tooltip>
                </Popconfirm>
              </Space>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={!!editing}
        title={`编辑项目联系人${editing ? ' · ' + editing.name : ''}`}
        okText="保存"
        cancelText="取消"
        onCancel={() => setEditing(null)}
        onOk={saveEdit}
        destroyOnClose
      >
        <div className="cv-field">
          <label>角色（可多个，回车添加）</label>
          <Select
            mode="tags"
            style={{ width: '100%' }}
            placeholder="例如：业主经办人 / 评审专家 / 合作单位"
            value={editRoles}
            onChange={(v) => setEditRoles(v as string[])}
            open={false}
            tokenSeparators={[',', '，']}
          />
        </div>
        <div className="cv-field" style={{ marginTop: 12 }}>
          <label>备注</label>
          <Input.TextArea rows={2} value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="备注" />
        </div>
      </Modal>
    </div>
  );
}
