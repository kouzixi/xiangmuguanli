import { useMemo, useState } from 'react';
import {
  App,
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
import { DeleteOutlined, FileOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { useApp } from '../../app-context';
import {
  addDeliveryItem,
  createDelivery,
  deleteDelivery,
  listDeliveries,
  listFileRefs,
  removeDeliveryItem,
} from '../../db/repo';
import type { Delivery, FileRef } from '../../types';
import { formatBytes, formatDate } from '../../utils';

const METHODS = ['电子交付', '纸质交付', '现场拷贝', '网盘 / 邮件', '其他'].map((v) => ({ value: v }));

export default function DeliveriesTab({ projectId }: { projectId: string }) {
  const { rev, bump } = useApp();
  const { message } = App.useApp();

  const deliveries = useMemo(() => listDeliveries(projectId), [projectId, rev]);
  const refs = useMemo(() => listFileRefs(projectId), [projectId, rev]);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const openCreate = () => {
    form.resetFields();
    form.setFieldsValue({
      title: '',
      delivered_at: dayjs(),
      recipients: [],
      method: '电子交付',
      note: '',
      fileIds: [],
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
      const dlId = createDelivery(projectId, {
        title: String(v.title).trim(),
        delivered_at: v.delivered_at ? dayjs(v.delivered_at).format('YYYY-MM-DD') : null,
        recipients: (v.recipients ?? []).map((s: string) => String(s).trim()).filter(Boolean),
        method: v.method ?? '其他',
        note: v.note?.trim() || null,
      });
      const picked = new Set<string>(v.fileIds ?? []);
      for (const r of refs) {
        if (!picked.has(r.id)) continue;
        addDeliveryItem(dlId, projectId, {
          refId: r.id,
          sourcePath: r.path,
          name: r.name,
          sentName: r.name,
          size: r.size,
          modified: r.modified,
          fingerprint: r.fingerprint,
        });
      }
      setModalOpen(false);
      bump();
      message.success('交付记录已创建');
    } catch (e) {
      message.error('保存失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setSaving(false);
    }
  };

  const [addPick, setAddPick] = useState<Record<string, string | undefined>>({});

  const addItemFromRef = (deliveryId: string) => {
    const refId = addPick[deliveryId];
    if (!refId) {
      message.warning('请选择要添加的文件');
      return;
    }
    const ref = refs.find((r) => r.id === refId);
    if (!ref) return;
    addDeliveryItem(deliveryId, projectId, {
      refId: ref.id,
      sourcePath: ref.path,
      name: ref.name,
      sentName: ref.name,
      size: ref.size,
      modified: ref.modified,
      fingerprint: ref.fingerprint,
    });
    setAddPick((m) => ({ ...m, [deliveryId]: undefined }));
    bump();
    message.success('已添加到交付清单');
  };

  const renderCard = (d: Delivery) => {
    const usedPaths = new Set(d.items.map((it) => it.source_path));
    const avail: FileRef[] = refs.filter((r) => !usedPaths.has(r.path));
    return (
      <div key={d.id} className="review-card">
        <div className="review-head">
          <div className="review-title">
            <b>{d.title}</b>
            <Tag color="purple">{d.method}</Tag>
            {d.delivered_at ? <span className="review-date">{formatDate(d.delivered_at)}</span> : null}
          </div>
          <Popconfirm
            title="删除这条交付记录？"
            description="只删除交付记录与文件快照信息，不删除电脑上的文件。"
            okText="删除"
            cancelText="取消"
            onConfirm={() => {
              deleteDelivery(d.id);
              bump();
              message.success('交付记录已删除');
            }}
          >
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </div>

        {d.recipients.length > 0 && (
          <div className="delivery-meta">
            交付给：{d.recipients.map((r) => <Tag key={r}>{r}</Tag>)}
          </div>
        )}
        {d.note ? <div className="cv-muted">{d.note}</div> : null}

        <div className="delivery-items">
          {d.items.length === 0 ? (
            <span className="cv-muted">这次交付还没有记录文件</span>
          ) : (
            d.items.map((it) => (
              <div key={it.id} className="delivery-item">
                <FileOutlined />
                <span className="delivery-item-name" title={it.source_path}>
                  {it.name}
                </span>
                <span className="cv-muted">{formatBytes(it.size)}</span>
                {it.fingerprint ? <span className="cv-muted cv-fp">指纹 {it.fingerprint.slice(0, 14)}…</span> : null}
                <Popconfirm
                  title="从交付清单移除？"
                  okText="移除"
                  cancelText="取消"
                  onConfirm={() => {
                    removeDeliveryItem(it.id);
                    bump();
                  }}
                >
                  <button type="button" className="icon-btn icon-danger" title="移除">
                    <DeleteOutlined />
                  </button>
                </Popconfirm>
              </div>
            ))
          )}
        </div>

        <div className="review-add">
          <Select
            size="small"
            showSearch
            allowClear
            optionFilterProp="label"
            placeholder="从项目资料中添加文件到这次交付…"
            style={{ width: 320 }}
            value={addPick[d.id]}
            onChange={(v) => setAddPick((m) => ({ ...m, [d.id]: v }))}
            options={avail.map((r) => ({ value: r.id, label: r.name }))}
            notFoundContent="没有可添加的文件引用"
          />
          <Button size="small" type="primary" onClick={() => addItemFromRef(d.id)}>
            添加
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="tab-scroll">
      <div className="filter-bar">
        <span className="section-caption-inline">
          记录每次交付：哪天、把哪些文件、交给了谁、做什么用。交付时记录每个文件的大小 / 修改时间 / 指纹快照，以后文件改了能对比出来。
        </span>
        <span className="loc-spacer" />
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          新建交付记录
        </Button>
      </div>

      {deliveries.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有交付记录">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            新建交付记录
          </Button>
        </Empty>
      ) : (
        <div className="vg-list">{deliveries.map(renderCard)}</div>
      )}

      <Modal
        open={modalOpen}
        title="新建交付记录"
        okText="创建"
        cancelText="取消"
        onCancel={() => setModalOpen(false)}
        onOk={handleSave}
        confirmLoading={saving}
        width={640}
        forceRender
        destroyOnClose={false}
      >
        <Form form={form} layout="vertical">
          <div className="form-row-2">
            <Form.Item name="title" label="交付名称" rules={[{ required: true, message: '请填写交付名称' }]}>
              <Input placeholder="例如：施工图成果交付 / 提资 / 报审" />
            </Form.Item>
            <Form.Item name="delivered_at" label="交付日期">
              <DatePicker style={{ width: '100%' }} />
            </Form.Item>
          </div>
          <div className="form-row-2">
            <Form.Item name="method" label="交付方式">
              <Select options={METHODS} />
            </Form.Item>
            <Form.Item name="recipients" label="交付给谁（回车添加多个）">
              <Select mode="tags" open={false} placeholder="例如：陈主任 / 滨江区自然资源和规划局" tokenSeparators={[',', '，']} />
            </Form.Item>
          </div>
          <Form.Item name="fileIds" label="本次交付包含的项目文件（可选）">
            <Select
              mode="multiple"
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="从项目资料中选择（之后也可以在卡片上继续添加）"
              options={refs.map((r) => ({ value: r.id, label: r.name }))}
              notFoundContent="项目还没有文件引用，可先在「资料」Tab 添加"
            />
          </Form.Item>
          <Form.Item name="note" label="备注">
            <Input.TextArea rows={2} placeholder="用途、签收情况等说明" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
