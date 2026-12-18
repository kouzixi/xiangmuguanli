import { useMemo, useState } from 'react';
import { App, Avatar, Button, Empty, Input, Popconfirm, Select, Space, Tag } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import { useApp } from '../../app-context';
import { addMember, listPeople, memberList, removeMember, updateMemberRole } from '../../db/repo';

export default function MembersTab({ projectId }: { projectId: string }) {
  const { rev, bump, navigate } = useApp();
  const { message } = App.useApp();
  const members = useMemo(() => memberList(projectId), [projectId, rev]);
  const people = useMemo(() => listPeople(), [rev]);
  const [personId, setPersonId] = useState<string | undefined>();
  const [role, setRole] = useState('');

  const existing = new Set(members.map((m) => m.person_id));
  const options = people.filter((p) => !existing.has(p.id)).map((p) => ({ value: p.id, label: p.name }));

  const add = () => {
    if (!personId) {
      message.warning('请选择要添加的人员');
      return;
    }
    addMember(projectId, personId, role.trim() || null);
    setPersonId(undefined);
    setRole('');
    bump();
    message.success('成员已添加');
  };

  return (
    <div className="tab-scroll">
      <div className="todo-add-row">
        <Select
          placeholder="选择人员"
          style={{ width: 180 }}
          value={personId}
          onChange={(v) => setPersonId(v)}
          allowClear
          options={options}
          notFoundContent={people.length === 0 ? '还没有人员，请先到「人员」页面添加' : '所有人都已加入'}
        />
        <Input
          style={{ width: 200 }}
          placeholder="项目角色，如：规划设计 / 校核"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          onPressEnter={add}
        />
        <Button type="primary" onClick={add}>
          添加成员
        </Button>
        <span className="section-caption-inline">
          还没有合适的人？<a onClick={() => navigate('/people')}>去人员管理</a>
        </span>
      </div>

      {members.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有项目成员" />
      ) : (
        <div className="member-list">
          {members.map((m) => (
            <div key={m.id} className="member-row">
              <Avatar style={{ background: '#e0e7ff', color: '#3730a3' }}>{m.name.slice(0, 1)}</Avatar>
              <div className="member-main">
                <div className="member-name">{m.name}</div>
                <div className="member-contact">
                  {[m.phone, m.email].filter(Boolean).join(' · ') || '未填写联系方式'}
                </div>
              </div>
              <Space size={6}>
                <Tag color="blue">{m.role ?? '成员'}</Tag>
                <Input
                  key={`${m.id}-${m.role ?? ''}`}
                  size="small"
                  style={{ width: 150 }}
                  defaultValue={m.role ?? ''}
                  placeholder="修改角色，失焦保存"
                  onBlur={(e) => {
                    const v = e.target.value.trim() || null;
                    if (v !== (m.role ?? null)) {
                      updateMemberRole(m.id, v);
                      bump();
                      message.success('角色已更新');
                    }
                  }}
                />
                <Popconfirm
                  title="移出该项目？"
                  okText="移出"
                  cancelText="取消"
                  onConfirm={() => {
                    removeMember(m.id);
                    bump();
                  }}
                >
                  <Button type="text" danger size="small" icon={<DeleteOutlined />} />
                </Popconfirm>
              </Space>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
