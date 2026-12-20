import { useMemo, useState } from 'react';
import { App, Button, Empty, Input, Popconfirm, Select, Space, Tag, Tooltip } from 'antd';
import { BookOutlined, DeleteOutlined, FolderOpenOutlined } from '@ant-design/icons';
import { useApp } from '../../app-context';
import { resolveLibraryItemPath } from '../../db/fileSync';
import {
  addProjectLibrary,
  listLibraryItems,
  listProjectLibrary,
  removeProjectLibrary,
  updateProjectLibraryNote,
} from '../../db/repo';
import { formatDate } from '../../utils';
import type { ProjectLibraryView } from '../../types';

const STATUS_LABEL: Record<string, string> = { current: '现行有效', abolished: '已废止', replaced: '被替代' };

export default function LibraryRefsTab({ projectId }: { projectId: string }) {
  const { rev, bump, navigate, desktop } = useApp();
  const { message } = App.useApp();

  const refs = useMemo(() => listProjectLibrary(projectId), [projectId, rev]);
  const allItems = useMemo(() => listLibraryItems(), [rev]);
  const linkedIds = new Set(refs.map((r) => r.item_id));
  const options = allItems
    .filter((i) => !linkedIds.has(i.id))
    .map((i) => ({ value: i.id, label: `${i.code ? i.code + ' ' : ''}${i.title}` }));

  const [itemId, setItemId] = useState<string | undefined>();
  const [note, setNote] = useState('');

  const add = () => {
    if (!itemId) {
      message.warning('请选择资料库条目');
      return;
    }
    addProjectLibrary(projectId, itemId, note.trim() || null);
    setItemId(undefined);
    setNote('');
    bump();
    message.success('已加入项目依据');
  };

  const openLibraryFile = async (item: ProjectLibraryView) => {
    if (!item.file_path && !item.storage_path) {
      message.info('这条资料还没有关联文件');
      return;
    }
    if (!desktop.isElectron) {
      message.info('浏览器预览模式不支持打开资料库文件');
      return;
    }
    const resolved = await resolveLibraryItemPath({
      id: item.item_id,
      file_path: item.file_path,
      file_name: item.file_name,
      storage_path: item.storage_path ?? null,
      sha256: item.sha256 ?? null,
      title: item.title,
    });
    if (!resolved.ok || !resolved.path) {
      message.warning(resolved.error || '无法打开文件');
      return;
    }
    const r = await desktop.openPath(resolved.path);
    if (!r.ok) message.warning(r.error ?? '无法打开文件');
  };

  return (
    <div className="tab-scroll">
      <div className="subproj-note">
        <BookOutlined /> 项目依据：列出本项目引用的规范、标准、数据文件（来自「资料库」）。同一个资料库条目可被多个项目引用；只记录关系与备注。
      </div>

      <div className="todo-add-row">
        <Select
          style={{ width: 380 }}
          showSearch
          optionFilterProp="label"
          placeholder="从资料库选择要加入项目依据的条目"
          value={itemId}
          onChange={(v) => setItemId(v)}
          allowClear
          options={options}
          notFoundContent={allItems.length === 0 ? '资料库还是空的，请先到「资料库」添加' : '资料库里的条目都已加入本项目'}
        />
        <Input
          style={{ width: 220 }}
          placeholder="引用说明（可选）"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onPressEnter={add}
        />
        <Button type="primary" onClick={add}>
          添加依据
        </Button>
        <span className="section-caption-inline">
          <a onClick={() => navigate('/library')}>打开资料库</a>
        </span>
      </div>

      {refs.length === 0 ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="这个项目还没有关联资料库依据（规范、标准、数据文件等）"
        />
      ) : (
        <div className="member-list">
          {refs.map((r) => (
            <div key={r.id} className="member-row lib-ref-row">
              <div className="member-main">
                <div className="member-name">
                  {r.code ? <span className="lib-code">{r.code}</span> : null} {r.title}
                  <Tag color="geekblue" className="ml6">
                    {r.category}
                  </Tag>
                  {r.sub_category ? <Tag className="ml6">{r.sub_category}</Tag> : null}
                  <Tag color={r.status === 'current' ? 'green' : r.status === 'replaced' ? 'orange' : 'default'} className="ml6">
                    {STATUS_LABEL[r.status] ?? r.status}
                  </Tag>
                </div>
                <div className="member-contact">
                  {[r.issuer, r.effective_date ? `实施 ${formatDate(r.effective_date)}` : null, r.region]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                  {r.file_name ? ` · 文件：${r.file_name}` : ''}
                </div>
              </div>
              <Input
                key={`${r.id}-${r.note ?? ''}`}
                size="small"
                style={{ width: 220 }}
                defaultValue={r.note ?? ''}
                placeholder="引用说明，失焦保存"
                onBlur={(e) => {
                  const v = e.target.value.trim() || null;
                  if (v !== (r.note ?? null)) {
                    updateProjectLibraryNote(r.id, v);
                    bump();
                    message.success('引用说明已更新');
                  }
                }}
              />
              <Space size={0}>
                <Tooltip title={r.file_path ? '打开资料库文件' : '未关联文件'}>
                  <Button
                    type="text"
                    size="small"
                    icon={<FolderOpenOutlined />}
                    disabled={!r.file_path && !r.storage_path}
                    onClick={() => void openLibraryFile(r)}
                  />
                </Tooltip>
                <Popconfirm
                  title="从项目依据中移除？"
                  description="只是解除引用，资料库条目不会删除。"
                  okText="移除"
                  cancelText="取消"
                  onConfirm={() => {
                    removeProjectLibrary(r.id);
                    bump();
                    message.success('已移除项目依据');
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
    </div>
  );
}
