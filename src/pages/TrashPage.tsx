import { useMemo, useState } from 'react';
import { App, Button, Empty, Input, Popconfirm, Segmented, Space, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  DeleteOutlined,
  InboxOutlined,
  RedoOutlined,
  SearchOutlined,
  UndoOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import {
  emptyTrash,
  listTrash,
  purgeTrashItem,
  restoreTrashMany,
  restoreTrashItem,
  trashStats,
  trashTotal,
  type TrashItem,
} from '../db/trash';
import { formatDateTime } from '../utils';

const KIND_COLOR: Record<string, string> = {
  projects: 'geekblue',
  topics: 'blue',
  file_refs: 'cyan',
  version_groups: 'purple',
  todos: 'orange',
  quick_notes: 'gold',
  knowledge_docs: 'green',
  library_items: 'lime',
  project_library: 'lime',
  contacts: 'magenta',
  organizations: 'purple',
  project_reviews: 'volcano',
  deliveries: 'orange',
  web_links: 'blue',
  people: 'purple',
};

export default function TrashPage() {
  const { rev, bump, navigate } = useApp();
  const { message, modal } = App.useApp();
  const [kind, setKind] = useState<string>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string[]>([]);

  const stats = useMemo(() => trashStats(), [rev]);
  const total = useMemo(() => trashTotal(), [rev]);
  const items = useMemo<TrashItem[]>(() => listTrash({ kind, search: q }), [rev, kind, q]);

  const restore = (list: TrashItem[]) => {
    const projects = list.filter((x) => x.kind === 'projects');
    const doRestore = () => {
      const n = restoreTrashMany(list.map((x) => ({ kind: x.kind, id: x.id })));
      setSelected([]);
      bump();
      message.success(`已恢复 ${n} 条记录${n > list.length ? '（含被连带删除的子记录）' : ''}`);
    };
    if (projects.length) {
      modal.confirm({
        title: `恢复 ${projects.length} 个项目？`,
        content: '恢复项目时，会把它被删除时一并删除的主题、资料、待办等子记录一起恢复。',
        okText: '恢复',
        cancelText: '取消',
        onOk: doRestore,
      });
      return;
    }
    doRestore();
  };

  const purge = (list: TrashItem[]) => {
    modal.confirm({
      title: `彻底删除 ${list.length} 条记录？`,
      icon: <WarningOutlined style={{ color: '#dc2626' }} />,
      content:
        '彻底删除后无法再恢复（资料文件本身的电脑文件不会被删除，只删除软件里的记录）。' +
        '如果删除的是项目，它下面的主题、资料、待办等记录会一并清理。建议先确认这些记录确实不再需要。',
      okText: '彻底删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => {
        for (const x of list) purgeTrashItem(x.kind, x.id);
        setSelected([]);
        bump();
        message.success('已彻底删除');
      },
    });
  };

  const emptyAll = () => {
    modal.confirm({
      title: `清空回收站（${total} 条）？`,
      icon: <WarningOutlined style={{ color: '#dc2626' }} />,
      content:
        '清空后所有已删除记录都无法再恢复。资料文件本身的电脑文件不会被删除；' +
        '被删除的项目会连同其下已隐藏的主题、资料、待办一并清理。',
      okText: '清空回收站',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => {
        const n = emptyTrash();
        setSelected([]);
        bump();
        message.success(`已清空，共删除 ${n} 条记录`);
      },
    });
  };

  const columns: ColumnsType<TrashItem> = [
    {
      title: '名称',
      render: (_, it) => (
        <div className="trash-name-cell">
          <div className="trash-title" title={it.title}>
            {it.title}
          </div>
          {it.subtitle ? (
            <div className="trash-sub" title={it.subtitle}>
              {it.subtitle}
            </div>
          ) : null}
        </div>
      ),
    },
    {
      title: '类型',
      width: 110,
      render: (_, it) => <Tag color={KIND_COLOR[it.kind] ?? 'default'}>{it.kindLabel}</Tag>,
    },
    {
      title: '所属项目',
      width: 200,
      render: (_, it) =>
        it.projectId ? (
          <a
            className="proj-link"
            onClick={() => {
              const active = stats; // 项目若已删除，点击跳转会提示不存在
              void active;
              navigate(`/projects/${it.projectId}`);
            }}
          >
            {it.projectName}
          </a>
        ) : (
          <span className="cv-muted">—</span>
        ),
    },
    {
      title: '删除时间',
      width: 160,
      render: (_, it) => formatDateTime(it.deletedAt),
    },
    {
      title: '操作',
      width: 150,
      render: (_, it) => (
        <Space size={0}>
          <Tooltip title="恢复（含被连带删除的子记录）">
            <Button
              type="link"
              size="small"
              icon={<UndoOutlined />}
              onClick={() => {
                const n = restoreTrashItem(it.kind, it.id);
                bump();
                message.success(`已恢复${n > 1 ? `（共 ${n} 条）` : ''}`);
              }}
            >
              恢复
            </Button>
          </Tooltip>
          <Popconfirm
            title="彻底删除这条记录？"
            description="删除后无法恢复；电脑上的文件本身不会被删除。"
            okText="彻底删除"
            okButtonProps={{ danger: true }}
            cancelText="取消"
            onConfirm={() => {
              purgeTrashItem(it.kind, it.id);
              bump();
              message.success('已彻底删除');
            }}
          >
            <Button type="link" size="small" danger icon={<DeleteOutlined />}>
              彻底删除
            </Button>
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
            <InboxOutlined /> 回收站
          </h2>
          <div className="page-sub">
            项目、资料、通讯录等删除后都会先放在这里，随时可以恢复；彻底删除后才真正移除（电脑上的文件本身不会被删除）
          </div>
        </div>
        <Space>
          <Button
            icon={<UndoOutlined />}
            disabled={!selected.length}
            onClick={() => restore(items.filter((x) => selected.includes(x.key)))}
          >
            恢复选中 ({selected.length})
          </Button>
          <Button danger disabled={!total} onClick={emptyAll}>
            清空回收站
          </Button>
        </Space>
      </div>

      <div className="filter-bar">
        <Segmented
          value={kind}
          onChange={(v) => {
            setKind(v as string);
            setSelected([]);
          }}
          options={[
            { value: 'all', label: `全部 (${total})` },
            ...stats.map((s) => ({ value: s.kind, label: `${s.label} (${s.count})` })),
          ]}
        />
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="搜索已删除的名称 / 路径 / 电话…"
          style={{ width: 280 }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Button
          danger
          disabled={!selected.length}
          onClick={() => purge(items.filter((x) => selected.includes(x.key)))}
        >
          彻底删除选中
        </Button>
        <span className="section-caption-inline">共 {total} 条{items.length !== total ? `，显示 ${items.length} 条` : ''}</span>
      </div>

      {items.length === 0 ? (
        <div className="empty-wrap">
          <Empty description={total === 0 ? '回收站是空的，删除的记录会出现在这里' : '没有匹配的已删除记录'}>
            {total === 0 ? null : (
              <Button icon={<RedoOutlined />} onClick={() => { setQ(''); setKind('all'); }}>
                清除筛选
              </Button>
            )}
          </Empty>
        </div>
      ) : (
        <Table<TrashItem>
          rowKey="key"
          size="small"
          columns={columns}
          dataSource={items}
          pagination={{ pageSize: 20, hideOnSinglePage: true, showTotal: (n) => `共 ${n} 条` }}
          rowSelection={{
            selectedRowKeys: selected,
            onChange: (keys) => setSelected(keys.map(String)),
            preserveSelectedRowKeys: true,
          }}
          locale={{ emptyText: '没有匹配的记录' }}
        />
      )}

      <div className="cv-muted" style={{ fontSize: 12, marginTop: 10 }}>
        说明：恢复项目会连同它被删除时一起删掉的主题、资料、待办、审查、交付等一并恢复；恢复资料文件只恢复软件里的记录，
        如果电脑上的原文件已经被删掉，需要到「资料」里重新关联位置。删除的记录也会随同步一起同步到其他电脑（其他电脑同样可在回收站恢复）。
      </div>
    </div>
  );
}
