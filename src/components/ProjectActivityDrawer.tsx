import { useEffect, useMemo, useState } from 'react';
import { App, Button, Drawer, Empty, Input, Space, Tag, Timeline, Typography } from 'antd';
import { DownloadOutlined, HistoryOutlined } from '@ant-design/icons';
import { useApp } from '../app-context';
import { addProjectActivityNote, buildProjectActivitySummary, listProjectActivities } from '../db/repo';
import { formatDateTime } from '../utils';

interface Props {
  open: boolean;
  projectId: string;
  projectName: string;
  onClose: () => void;
}

const KIND_META: Record<string, { label: string; color: string }> = {
  project: { label: '项目', color: 'blue' },
  todo: { label: '待办', color: 'orange' },
  file: { label: '资料', color: 'cyan' },
  review: { label: '审查', color: 'purple' },
  delivery: { label: '交付', color: 'green' },
  manual: { label: '记录', color: 'gray' },
};

export default function ProjectActivityDrawer({ open, projectId, projectName, onClose }: Props) {
  const { rev, bump } = useApp();
  const { message } = App.useApp();
  const [text, setText] = useState('');

  const list = useMemo(() => (open ? listProjectActivities(projectId, 300) : []), [open, projectId, rev]);

  useEffect(() => {
    if (!open) setText('');
  }, [open]);

  const save = () => {
    const v = text.trim();
    if (!v) {
      message.warning('请先写点什么');
      return;
    }
    addProjectActivityNote(projectId, v);
    setText('');
    bump();
    message.success('已记入项目动态');
  };

  const exportSummary = () => {
    try {
      const content = buildProjectActivitySummary(projectId);
      const safeName = `${projectName || '项目'}-动态小结.txt`.replace(/[\\/:*?"<>|]/g, '_');
      const blob = new Blob(['\ufeff' + content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = safeName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      message.success('项目动态小结已导出');
    } catch (e) {
      message.error('导出失败：' + (e instanceof Error ? e.message : String(e)));
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={520}
      title={
        <span>
          <HistoryOutlined /> 项目动态 · {projectName}
        </span>
      }
      extra={
        <Button size="small" icon={<DownloadOutlined />} onClick={exportSummary} disabled={!list.length}>
          导出小结
        </Button>
      }
    >
      <div style={{ marginBottom: 14 }}>
        <Input.TextArea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="手动补记一条动态（例如：与业主沟通方案、现场踏勘、电话确认…），Ctrl+Enter 保存"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              save();
            }
          }}
        />
        <Space style={{ marginTop: 8 }}>
          <Button type="primary" size="small" onClick={save}>
            记一笔
          </Button>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            共 {list.length} 条动态
          </Typography.Text>
        </Space>
      </div>

      {!list.length ? (
        <Empty description="还没有动态记录。新增待办、资料、审查、交付时会自动记入，也可以手动补记。" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      ) : (
        <Timeline
          items={list.map((a) => {
            const meta = KIND_META[a.kind] || { label: a.kind, color: 'gray' };
            return {
              color: meta.color,
              children: (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Tag color={meta.color} style={{ marginInlineEnd: 0 }}>
                      {meta.label}
                    </Tag>
                    <b>{a.title}</b>
                  </div>
                  {a.detail ? (
                    <div style={{ color: 'var(--text-2, #64748b)', fontSize: 13, marginTop: 2 }}>{a.detail}</div>
                  ) : null}
                  <div style={{ color: 'var(--text-3, #94a3b8)', fontSize: 12, marginTop: 2 }}>
                    {formatDateTime(a.created_at)}
                    {a.actor ? ` · ${a.actor}` : ''}
                  </div>
                </div>
              ),
            };
          })}
        />
      )}
    </Drawer>
  );
}
