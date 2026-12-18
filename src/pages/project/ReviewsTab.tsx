import { useEffect, useMemo, useState } from 'react';
import {
  App,
  AutoComplete,
  Button,
  DatePicker,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Tag,
} from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useApp } from '../../app-context';
import {
  addReviewParticipant,
  createReview,
  deleteReview,
  listContacts,
  listPeople,
  listReviews,
  listStages,
  removeReviewParticipant,
  updateReview,
  updateReviewParticipant,
} from '../../db/repo';
import type { ReviewParticipantView, ReviewView } from '../../types';
import { formatDate } from '../../utils';

const STATUS_META: Record<string, { label: string; color: string }> = {
  pending: { label: '待审', color: 'processing' },
  passed: { label: '通过', color: 'green' },
  conditional: { label: '修改后通过', color: 'orange' },
  failed: { label: '未通过', color: 'red' },
};

const LEVEL_OPTIONS = ['局审', '部审', '发改委审查', '县审', '市审', '专家评审会', '其他'].map((v) => ({ value: v }));

export default function ReviewsTab({ projectId, projectStageId }: { projectId: string; projectStageId: string | null }) {
  const { rev, bump } = useApp();
  const { message } = App.useApp();

  const reviews = useMemo(() => listReviews(projectId), [projectId, rev]);
  const people = useMemo(() => listPeople(), [rev]);
  const contacts = useMemo(() => listContacts(), [rev]);
  const stages = useMemo(() => listStages(), [rev]);

  const participantOptions = useMemo(
    () => [
      ...people.map((p) => ({ value: `p:${p.id}`, label: `本单位 · ${p.name}` })),
      ...contacts.map((c) => ({
        value: `c:${c.id}`,
        label: `通讯录 · ${c.name}${c.org_name ? `（${c.org_name}）` : ''}`,
      })),
    ],
    [people, contacts],
  );

  // ---------------- 新增 / 编辑审查 ----------------
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ReviewView | null>(null);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const openCreate = () => {
    setEditing(null);
    form.resetFields();
    form.setFieldsValue({
      level: '专家评审会',
      stage_id: projectStageId ?? undefined,
      status: 'pending',
      review_date: undefined,
      location: '',
      opinion: '',
    });
    setModalOpen(true);
  };

  const openEdit = (r: ReviewView) => {
    setEditing(r);
    form.setFieldsValue({
      level: r.level,
      stage_id: r.stage_id ?? undefined,
      status: r.status,
      review_date: r.review_date ? dayjs(r.review_date) : undefined,
      location: r.location ?? '',
      opinion: r.opinion ?? '',
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    let v: Record<string, any>;
    try {
      v = await form.validateFields();
    } catch {
      return;
    }
    setSaving(true);
    try {
      const input = {
        level: String(v.level).trim(),
        stage_id: v.stage_id ?? null,
        status: (v.status ?? 'pending') as ReviewView['status'],
        review_date: v.review_date ? dayjs(v.review_date).format('YYYY-MM-DD') : null,
        location: v.location?.trim() || null,
        opinion: v.opinion?.trim() || null,
      };
      if (editing) {
        updateReview(editing.id, input);
        message.success('审查记录已更新');
      } else {
        createReview(projectId, input);
        message.success('审查记录已添加');
      }
      setModalOpen(false);
      bump();
    } catch (e) {
      message.error('保存失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setSaving(false);
    }
  };

  // ---------------- 参会人员 ----------------
  const [addTarget, setAddTarget] = useState<Record<string, string | undefined>>({});
  const [addRoles, setAddRoles] = useState<Record<string, string[]>>({});

  const addParticipant = (r: ReviewView) => {
    const target = addTarget[r.id];
    if (!target) {
      message.warning('请选择要添加的参会人员');
      return;
    }
    const kind = target.startsWith('c:') ? 'contact' : 'person';
    const targetId = target.slice(2);
    const roles = (addRoles[r.id] ?? []).map((x) => x.trim()).filter(Boolean);
    addReviewParticipant(r.id, kind, targetId, roles, null);
    setAddTarget((m) => ({ ...m, [r.id]: undefined }));
    setAddRoles((m) => ({ ...m, [r.id]: [] }));
    bump();
    message.success('参会人员已添加');
  };

  const [editPart, setEditPart] = useState<{ reviewId: string; part: ReviewParticipantView } | null>(null);
  const [editPartRoles, setEditPartRoles] = useState<string[]>([]);
  const [editPartNote, setEditPartNote] = useState('');

  useEffect(() => {
    if (editPart) {
      setEditPartRoles(editPart.part.roles);
      setEditPartNote(editPart.part.note ?? '');
    }
  }, [editPart]);

  const saveParticipant = () => {
    if (!editPart) return;
    updateReviewParticipant(editPart.part.id, {
      roles: editPartRoles.map((x) => x.trim()).filter(Boolean),
      note: editPartNote.trim() || null,
    });
    setEditPart(null);
    bump();
    message.success('参会人员已更新');
  };

  return (
    <div className="tab-scroll">
      <div className="filter-bar">
        <span className="section-caption-inline">
          局审、部审、发改委审查、县审、市审、专家评审会……每次审查属于项目的某个阶段，参会专家 / 业主代表 / 本单位人员记在每次审查上。
        </span>
        <span className="loc-spacer" />
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          新建审查
        </Button>
      </div>

      {reviews.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有审查记录">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建审查
          </Button>
        </Empty>
      ) : (
        <div className="vg-list">
          {reviews.map((r) => {
            const meta = STATUS_META[r.status] ?? { label: r.status, color: 'default' };
            return (
              <div key={r.id} className="review-card">
                <div className="review-head">
                  <div className="review-title">
                    <b>{r.level}</b>
                    {r.stage_name ? <Tag>{r.stage_name}</Tag> : null}
                    <Tag color={meta.color}>{meta.label}</Tag>
                    {r.review_date ? <span className="review-date">{formatDate(r.review_date)}</span> : null}
                    {r.location ? <span className="review-date">· {r.location}</span> : null}
                  </div>
                  <Space size={4}>
                    <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(r)}>
                      编辑
                    </Button>
                    <Popconfirm
                      title="删除这次审查？"
                      description="参会人员记录会一起删除（软删除）。"
                      okText="删除"
                      cancelText="取消"
                      onConfirm={() => {
                        deleteReview(r.id);
                        bump();
                        message.success('审查记录已删除');
                      }}
                    >
                      <Button size="small" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  </Space>
                </div>

                {r.opinion ? <div className="review-opinion">{r.opinion}</div> : null}

                <div className="review-parts">
                  {r.participants.length === 0 ? (
                    <span className="cv-muted">还没有参会人员</span>
                  ) : (
                    r.participants.map((p) => (
                      <span key={p.id} className="review-part">
                        <b>{p.name}</b>
                        <span className="cv-muted">
                          {p.kind === 'contact' ? p.org_name ?? '外部' : '本单位'}
                          {p.title ? ` · ${p.title}` : ''}
                        </span>
                        {p.roles.map((role) => (
                          <Tag key={role} color="geekblue">
                            {role}
                          </Tag>
                        ))}
                        {p.note ? <span className="cv-muted">备注：{p.note}</span> : null}
                        <button
                          type="button"
                          className="icon-btn"
                          title="编辑角色"
                          onClick={() => setEditPart({ reviewId: r.id, part: p })}
                        >
                          <EditOutlined />
                        </button>
                        <Popconfirm
                          title="移除参会人员？"
                          okText="移除"
                          cancelText="取消"
                          onConfirm={() => {
                            removeReviewParticipant(p.id);
                            bump();
                          }}
                        >
                          <button type="button" className="icon-btn icon-danger" title="移除">
                            <DeleteOutlined />
                          </button>
                        </Popconfirm>
                      </span>
                    ))
                  )}
                </div>

                <div className="review-add">
                  <Select
                    size="small"
                    showSearch
                    allowClear
                    optionFilterProp="label"
                    placeholder="添加参会人员（通讯录联系人 / 本单位人员）"
                    style={{ width: 300 }}
                    value={addTarget[r.id]}
                    onChange={(v) => setAddTarget((m) => ({ ...m, [r.id]: v }))}
                    options={participantOptions}
                  />
                  <Select
                    size="small"
                    mode="tags"
                    open={false}
                    placeholder="角色：专家组长 / 评审专家 / 业主代表 / 汇报人…"
                    style={{ minWidth: 240, flex: 1 }}
                    value={addRoles[r.id] ?? []}
                    onChange={(v) => setAddRoles((m) => ({ ...m, [r.id]: v as string[] }))}
                    tokenSeparators={[',', '，']}
                  />
                  <Button size="small" type="primary" onClick={() => addParticipant(r)}>
                    添加
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editing ? '编辑审查记录' : '新建审查记录'}
        okText={editing ? '保存' : '创建'}
        cancelText="取消"
        onCancel={() => setModalOpen(false)}
        onOk={handleSave}
        confirmLoading={saving}
        width={620}
        forceRender
        destroyOnClose={false}
      >
        <Form form={form} layout="vertical">
          <div className="form-row-2">
            <Form.Item name="level" label="审查级别 / 名称" rules={[{ required: true, message: '请填写审查名称' }]}>
              <AutoComplete options={LEVEL_OPTIONS} placeholder="例如：专家评审会 / 局审 / 部审 / 发改委审查" filterOption={(input, option) => String(option?.value ?? '').includes(input)} />
            </Form.Item>
            <Form.Item name="stage_id" label="所属阶段">
              <Select allowClear placeholder="项目当前阶段" options={stages.map((s) => ({ value: s.id, label: s.name }))} />
            </Form.Item>
          </div>
          <div className="form-row-2">
            <Form.Item name="status" label="审查结果">
              <Select
                options={[
                  { value: 'pending', label: '待审' },
                  { value: 'passed', label: '通过' },
                  { value: 'conditional', label: '修改后通过' },
                  { value: 'failed', label: '未通过' },
                ]}
              />
            </Form.Item>
            <Form.Item name="review_date" label="会议日期">
              <DatePicker style={{ width: '100%' }} placeholder="选择日期" />
            </Form.Item>
          </div>
          <Form.Item name="location" label="会议地点">
            <Input placeholder="例如：市发改委三楼会议室（可选）" />
          </Form.Item>
          <Form.Item name="opinion" label="审查意见摘要 / 备注">
            <Input.TextArea rows={3} placeholder="审查意见要点、修改要求…" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={!!editPart}
        title={`编辑参会人员${editPart ? ' · ' + editPart.part.name : ''}`}
        okText="保存"
        cancelText="取消"
        onCancel={() => setEditPart(null)}
        onOk={saveParticipant}
        destroyOnClose
      >
        <div className="cv-field">
          <label>角色（可多个，回车添加）</label>
          <Select
            mode="tags"
            open={false}
            style={{ width: '100%' }}
            placeholder="例如：专家组长 / 评审专家 / 业主代表 / 汇报人"
            value={editPartRoles}
            onChange={(v) => setEditPartRoles(v as string[])}
            tokenSeparators={[',', '，']}
          />
        </div>
        <div className="cv-field" style={{ marginTop: 12 }}>
          <label>备注</label>
          <Input value={editPartNote} onChange={(e) => setEditPartNote(e.target.value)} placeholder="备注（可选）" />
        </div>
      </Modal>
    </div>
  );
}
