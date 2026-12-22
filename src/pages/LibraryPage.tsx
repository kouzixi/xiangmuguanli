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
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  BookOutlined,
  DeleteOutlined,
  EditOutlined,
  FolderOpenOutlined,
  PaperClipOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useApp } from '../app-context';
import {
  createLibraryItem,
  deleteLibraryItem,
  listLibraryCategories,
  listLibraryItems,
  listLibrarySubCategories,
  updateLibraryItem,
} from '../db/repo';
import type { LibraryItemView } from '../types';
import { fingerprintOf, formatDate } from '../utils';
import { resolveLibraryItemPath } from '../db/fileSync';
import {
  DEFAULT_LIBRARY_CATEGORY,
  LIBRARY_CATEGORY_NAMES,
  LIBRARY_CATEGORY_TREE,
  categoryHintOf,
  subCategoriesOf,
} from '../utils/library';

const STATUS_META: Record<string, { label: string; color: string }> = {
  current: { label: '现行有效', color: 'green' },
  abolished: { label: '已废止', color: 'default' },
  replaced: { label: '被替代', color: 'orange' },
};

interface FileDraft {
  file_path: string;
  file_name: string;
  file_size: number;
  fingerprint: string | null;
}

export default function LibraryPage({ initialItemId }: { initialItemId?: string }) {
  const { rev, bump, desktop, isElectron, info } = useApp();
  const { message } = App.useApp();

  const [q, setQ] = useState('');
  const [category, setCategory] = useState('all');
  const [subCategory, setSubCategory] = useState('all');
  const [status, setStatus] = useState('all');

  const items = useMemo(
    () => listLibraryItems({ search: q, category, subCategory, status }),
    [rev, q, category, subCategory, status],
  );
  const allItems = useMemo(() => listLibraryItems(), [rev]);
  const categories = useMemo(
    () => Array.from(new Set([...LIBRARY_CATEGORY_NAMES, ...listLibraryCategories()])),
    [rev],
  );
  const subCategories = useMemo(() => {
    const preset = category === 'all'
      ? LIBRARY_CATEGORY_TREE.flatMap((c) => c.subs)
      : subCategoriesOf(category);
    const used = listLibrarySubCategories(category === 'all' ? undefined : category);
    return Array.from(new Set([...preset, ...used]));
  }, [rev, category]);

  // ---------------- 新增 / 编辑弹窗 ----------------
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LibraryItemView | null>(null);
  const [file, setFile] = useState<FileDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();
  const formCategory = Form.useWatch('category', form);
  const formSubOptions = useMemo(() => {
    const preset = subCategoriesOf(formCategory ?? '');
    const used = formCategory ? listLibrarySubCategories(String(formCategory)) : [];
    const cur = editing?.sub_category ? [editing.sub_category] : [];
    return Array.from(new Set([...preset, ...used, ...cur]));
  }, [formCategory, editing, rev]);

  const openCreate = () => {
    setEditing(null);
    setFile(null);
    form.resetFields();
    form.setFieldsValue({
      title: '',
      code: '',
      category: DEFAULT_LIBRARY_CATEGORY,
      sub_category: undefined,
      status: 'current',
      issuer: '',
      region: '',
      tags: [],
      note: '',
    });
    setModalOpen(true);
  };

  const openEdit = (item: LibraryItemView) => {
    setEditing(item);
    setFile(
      item.file_path
        ? {
            file_path: item.file_path,
            file_name: item.file_name ?? item.title,
            file_size: item.file_size ?? 0,
            fingerprint: item.fingerprint,
          }
        : null,
    );
    form.setFieldsValue({
      code: item.code ?? '',
      title: item.title,
      category: item.category,
      sub_category: item.sub_category ?? undefined,
      status: item.status,
      replaced_by: item.replaced_by ?? undefined,
      issuer: item.issuer ?? '',
      effective_date: item.effective_date ? dayjs(item.effective_date) : undefined,
      region: item.region ?? '',
      tags: item.tags_arr,
      note: item.note ?? '',
    });
    setModalOpen(true);
  };

  useEffect(() => {
    if (!initialItemId) return;
    const it = allItems.find((x) => x.id === initialItemId);
    if (it) openEdit(it);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialItemId]);

  const pickFile = async () => {
    if (!desktop.isElectron) {
      message.info('浏览器预览模式无法导入资料库文件（桌面版会把文件复制到应用数据目录 library/）');
      return;
    }
    const r = await desktop.importLibraryFile();
    if (!r) return;
    setFile({
      file_path: r.file_path,
      file_name: r.file_name,
      file_size: r.file_size,
      fingerprint: fingerprintOf(r.file_name, r.file_size, r.modified),
    });
    message.success('文件已复制到资料库：' + r.file_name);
  };

  const openFile = async (item: LibraryItemView) => {
    if (!item.file_path && !item.storage_path) {
      message.info('这条资料还没有关联文件');
      return;
    }
    if (!desktop.isElectron) {
      message.info('浏览器预览模式不支持打开资料库文件');
      return;
    }
    const resolved = await resolveLibraryItemPath(item);
    if (!resolved.ok || !resolved.path) {
      message.warning(resolved.error || '无法打开文件');
      return;
    }
    const r = await desktop.openPath(resolved.path);
    if (!r.ok) message.warning(r.error ?? '无法打开文件');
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
        code: v.code?.trim() || null,
        title: String(v.title).trim(),
        category: v.category?.trim() || '其他资料',
        sub_category: v.sub_category?.trim() || null,
        status: (v.status ?? 'current') as 'current' | 'abolished' | 'replaced',
        replaced_by: v.status === 'replaced' ? v.replaced_by ?? null : null,
        issuer: v.issuer?.trim() || null,
        effective_date: v.effective_date ? dayjs(v.effective_date).format('YYYY-MM-DD') : null,
        region: v.region?.trim() || null,
        tags: (v.tags ?? []).map((s: string) => String(s).trim()).filter(Boolean),
        note: v.note?.trim() || null,
        file_path: file?.file_path ?? null,
        file_name: file?.file_name ?? null,
        file_size: file?.file_size ?? null,
        fingerprint: file?.fingerprint ?? null,
      };
      if (editing) {
        updateLibraryItem(editing.id, input);
        message.success('资料已更新');
      } else {
        createLibraryItem(input);
        message.success('资料已添加到资料库');
      }
      setModalOpen(false);
      bump();
    } catch (e) {
      message.error('保存失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setSaving(false);
    }
  };

  const statusFilterOptions = [
    { value: 'all', label: '全部状态' },
    { value: 'current', label: '现行有效' },
    { value: 'abolished', label: '已废止' },
    { value: 'replaced', label: '被替代' },
  ];

  const columns: ColumnsType<LibraryItemView> = [
    {
      title: '编号',
      width: 160,
      render: (_, it) => (it.code ? <span className="lib-code">{it.code}</span> : <span className="cv-muted">—</span>),
    },
    {
      title: '名称',
      render: (_, it) => (
        <div className="lib-title-cell">
          <div className="lib-title" onClick={() => openEdit(it)}>
            {it.title}
          </div>
          <div className="lib-tags">
            {it.tags_arr.map((t) => (
              <Tag key={t}>{t}</Tag>
            ))}
            {it.file_name ? (
              <Tag color="blue" icon={<PaperClipOutlined />}>
                {it.file_name}
              </Tag>
            ) : null}
          </div>
          {it.note ? <div className="lib-note">{it.note}</div> : null}
        </div>
      ),
    },
    {
      title: '类别',
      width: 150,
      render: (_, it) => (
        <div className="lib-tags">
          <Tag color="geekblue">{it.category}</Tag>
          {it.sub_category ? <Tag>{it.sub_category}</Tag> : null}
        </div>
      ),
    },
    {
      title: '状态',
      width: 140,
      render: (_, it) => {
        const meta = STATUS_META[it.status] ?? { label: it.status, color: 'default' };
        return (
          <div>
            <Tag color={meta.color}>{meta.label}</Tag>
            {it.status === 'replaced' && it.replaced_by_title ? (
              <div className="lib-replaced">
                被 {it.replaced_by_code ? `${it.replaced_by_code} ` : ''}
                {it.replaced_by_title} 替代
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      title: '发布单位',
      width: 150,
      render: (_, it) => (
        <Typography.Text ellipsis={{ tooltip: it.issuer }} style={{ maxWidth: 140 }}>
          {it.issuer ?? '—'}
        </Typography.Text>
      ),
    },
    {
      title: '实施日期',
      width: 106,
      render: (_, it) => (it.effective_date ? formatDate(it.effective_date) : '—'),
    },
    {
      title: '适用地区',
      width: 100,
      render: (_, it) => it.region || '—',
    },
    {
      title: '项目引用',
      width: 84,
      align: 'center',
      render: (_, it) => it.project_count ?? 0,
    },
    {
      title: '操作',
      width: 132,
      render: (_, it) => (
        <Space size={0}>
          <Tooltip title="编辑">
            <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openEdit(it)} />
          </Tooltip>
          <Tooltip title={it.file_path ? '打开资料库文件' : '未关联文件'}>
            <Button
              type="text"
              size="small"
              icon={<FolderOpenOutlined />}
              disabled={!it.file_path}
              onClick={() => void openFile(it)}
            />
          </Tooltip>
          <Popconfirm
            title="删除这条资料？"
            description="只删除资料库记录，资料库文件夹里已复制的文件会保留。可在「回收站」恢复。"
            okText="删除"
            cancelText="取消"
            onConfirm={() => {
              deleteLibraryItem(it.id);
              bump();
              message.success('资料已删除');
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
          <h2 className="page-title">
            <BookOutlined /> 资料库
          </h2>
          <div className="page-sub">
            规范标准 / 报告模板 / 收集的数据 / 影像资料 / 地点与案例 / 其他资料 · 共 {allItems.length} 条 · 文件复制到资料库文件夹（可在「设置」里查看 / 更换位置）
          </div>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          添加资料
        </Button>
      </div>

      <div className="filter-bar">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="搜索编号 / 名称 / 类别 / 二级类型 / 发布单位 / 地区 / 标签 / 备注"
          style={{ width: 340 }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select
          style={{ width: 150 }}
          value={category}
          onChange={(v) => {
            setCategory(v);
            setSubCategory('all');
          }}
          options={[
            { value: 'all', label: '全部类别' },
            ...categories.map((c) => ({ value: c, label: c })),
          ]}
        />
        <Select
          style={{ width: 150 }}
          value={subCategory}
          onChange={(v) => setSubCategory(v)}
          options={[
            { value: 'all', label: '全部二级类型' },
            ...subCategories.map((c) => ({ value: c, label: c })),
          ]}
        />
        <Select
          style={{ width: 140 }}
          value={status}
          onChange={(v) => setStatus(v)}
          options={statusFilterOptions}
        />
        <span className="section-caption-inline">
          共 {allItems.length} 条{items.length !== allItems.length ? `，显示 ${items.length} 条` : ''}
        </span>
      </div>

      {allItems.length === 0 ? (
        <div className="empty-wrap">
          <Empty description="资料库还是空的，添加第一条资料">
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
              添加资料
            </Button>
          </Empty>
        </div>
      ) : (
        <Table<LibraryItemView>
          rowKey="id"
          size="middle"
          columns={columns}
          dataSource={items}
          pagination={{ pageSize: 12, hideOnSinglePage: true, showTotal: (n) => `共 ${n} 条` }}
          locale={{ emptyText: '没有匹配的资料' }}
          scroll={{ x: 1160 }}
        />
      )}

      <Modal
        open={modalOpen}
        title={editing ? '编辑资料' : '添加资料'}
        okText={editing ? '保存' : '添加'}
        cancelText="取消"
        onCancel={() => setModalOpen(false)}
        onOk={handleSave}
        confirmLoading={saving}
        width={660}
        forceRender
        destroyOnClose={false}
      >
        <Form form={form} layout="vertical">
          <div className="form-row-2">
            <Form.Item name="code" label="编号">
              <Input placeholder="例如：GB 50137-2011（可选）" />
            </Form.Item>
            <Form.Item name="category" label="类别" rules={[{ required: true, message: '请选择类别' }]}>
              <AutoComplete
                options={categories.map((c) => ({ value: c }))}
                placeholder="规范标准 / 报告模板 / 收集的数据…"
                filterOption={(input, option) => String(option?.value ?? '').includes(input)}
                onChange={() => form.setFieldValue('sub_category', undefined)}
              />
            </Form.Item>
          </div>
          <div className="form-row-2">
            <Form.Item name="sub_category" label="二级类型">
              <AutoComplete
                allowClear
                options={formSubOptions.map((c) => ({ value: c }))}
                placeholder={subCategoriesOf(formCategory ?? '').length ? '选择或输入二级类型' : '无二级类型（可留空）'}
                filterOption={(input, option) => String(option?.value ?? '').includes(input)}
              />
            </Form.Item>
            <Form.Item label="类别说明">
              <div className="cv-muted" style={{ paddingTop: 6, fontSize: 12 }}>
                {categoryHintOf(formCategory) || '可填写自定义类别；二级类型可留空'}
              </div>
            </Form.Item>
          </div>
          <Form.Item name="title" label="名称" rules={[{ required: true, message: '请填写资料名称' }]}>
            <Input placeholder="例如：城市用地分类与规划建设用地标准" />
          </Form.Item>
          <div className="form-row-2">
            <Form.Item name="status" label="状态">
              <Select
                options={[
                  { value: 'current', label: '现行有效' },
                  { value: 'abolished', label: '已废止' },
                  { value: 'replaced', label: '被替代' },
                ]}
              />
            </Form.Item>
            <Form.Item
              name="replaced_by"
              label="被哪一版替代（仅状态为「被替代」时生效）"
            >
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder="选择替代它的资料"
                options={allItems
                  .filter((x) => x.id !== editing?.id)
                  .map((x) => ({ value: x.id, label: `${x.code ? x.code + ' ' : ''}${x.title}` }))}
              />
            </Form.Item>
          </div>
          <div className="form-row-2">
            <Form.Item name="issuer" label="发布单位">
              <Input placeholder="例如：住房和城乡建设部" />
            </Form.Item>
            <Form.Item name="effective_date" label="实施日期">
              <DatePicker style={{ width: '100%' }} placeholder="选择日期" />
            </Form.Item>
          </div>
          <div className="form-row-2">
            <Form.Item name="region" label="适用地区">
              <Input placeholder="例如：全国 / 浙江省" />
            </Form.Item>
            <Form.Item name="tags" label="标签（回车添加多个）">
              <Select mode="tags" placeholder="例如：规划 用地 分类" open={false} />
            </Form.Item>
          </div>
          <Form.Item name="note" label="备注">
            <Input.TextArea rows={2} placeholder="备注说明" />
          </Form.Item>
          <Form.Item label="资料文件（复制到资料库文件夹）">
            <div className="lib-file-row">
              {file ? (
                <>
                  <PaperClipOutlined />
                  <span className="lib-file-name">{file.file_name}</span>
                  <span className="cv-muted">{file.file_path}</span>
                </>
              ) : (
                <span className="cv-muted">还没有关联文件</span>
              )}
              <span className="loc-spacer" />
              {file && (
                <Button size="small" onClick={() => setFile(null)}>
                  移除文件
                </Button>
              )}
              <Button size="small" icon={<PaperClipOutlined />} disabled={!isElectron} onClick={() => void pickFile()}>
                选择文件
              </Button>
            </div>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
