import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Empty, Input, Modal } from 'antd';
import {
  ApartmentOutlined,
  BookOutlined,
  CheckSquareOutlined,
  ContactsOutlined,
  FileOutlined,
  FileTextOutlined,
  LinkOutlined,
  MessageOutlined,
  ProjectOutlined,
  ReadOutlined,
  SearchOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import { listProjects, searchAll } from '../db/repo';
import type { SearchGroup, SearchHit } from '../types';
import { cn } from '../utils';

const KIND_ICON: Record<SearchHit['kind'], React.ReactNode> = {
  project: <ProjectOutlined />,
  topic: <ApartmentOutlined />,
  ref: <FileOutlined />,
  todo: <CheckSquareOutlined />,
  person: <TeamOutlined />,
  quickNote: <FileTextOutlined />,
  canvasNote: <MessageOutlined />,
  contact: <ContactsOutlined />,
  library: <BookOutlined />,
  doc: <ReadOutlined />,
  link: <LinkOutlined />,
};

/** 把命中的关键词包上 <mark>（大小写不敏感，只高亮第一处） */
function highlight(text: string, q: string): React.ReactNode {
  const query = q.trim();
  if (!query) return text;
  const lower = text.toLowerCase();
  const idx = lower.indexOf(query.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="cmdk-mark">{text.slice(idx, idx + query.length)}</mark>
      {text.slice(idx + query.length)}
    </>
  );
}

interface Props {
  open: boolean;
  onClose: () => void;
}

/** 全局搜索 / 命令面板（Ctrl+K）：跨项目、主题、文件资料、待办、人员、随手记、画布备注 */
export default function CommandPalette({ open, onClose }: Props) {
  const { rev, navigate } = useApp();
  const [q, setQ] = useState('');
  // 输入框保持即时响应，数据库搜索用延迟值（打字很快时不会每次按键都卡一下）
  const dq = useDeferredValue(q);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
    }
  }, [open]);

  const groups = useMemo<SearchGroup[]>(() => {
    if (!open) return [];
    const query = dq.trim();
    if (!query) {
      const recent = listProjects().slice(0, 6);
      const hits: SearchHit[] = recent.map((p) => ({
        key: `project:${p.id}`,
        kind: 'project',
        title: p.name,
        subtitle: `${p.code ?? '未编号'} · ${p.stage_name ?? '未设阶段'} · 进度 ${p.progress}%`,
        projectId: p.id,
      }));
      return hits.length ? [{ label: '最近项目', hits }] : [];
    }
    return searchAll(query);
  }, [open, dq, rev]);

  const flat = useMemo(() => groups.flatMap((g) => g.hits), [groups]);

  useEffect(() => {
    setActive(0);
  }, [dq]);

  const openHit = (hit: SearchHit) => {
    onClose();
    if (hit.kind === 'project' && hit.projectId) {
      navigate(`/projects/${hit.projectId}`);
      return;
    }
    if ((hit.kind === 'topic' || hit.kind === 'ref' || hit.kind === 'canvasNote') && hit.projectId) {
      const nodeParam = hit.nodeKey ? `&node=${encodeURIComponent(hit.nodeKey)}` : '';
      navigate(`/projects/${hit.projectId}?tab=canvas${nodeParam}`);
      return;
    }
    if (hit.kind === 'todo') {
      navigate(`/todos${hit.todoId ? `?todo=${encodeURIComponent(hit.todoId)}` : ''}`);
      return;
    }
    if (hit.kind === 'person') {
      navigate('/people');
      return;
    }
    if (hit.kind === 'quickNote') {
      navigate(`/notes${hit.noteId ? `?note=${encodeURIComponent(hit.noteId)}` : ''}`);
      return;
    }
    if (hit.kind === 'contact') {
      navigate('/contacts');
      return;
    }
    if (hit.kind === 'library') {
      navigate(`/library${hit.libraryId ? `?item=${encodeURIComponent(hit.libraryId)}` : ''}`);
      return;
    }
    if (hit.kind === 'doc') {
      navigate(`/knowledge${hit.docId ? `?doc=${encodeURIComponent(hit.docId)}` : ''}`);
      return;
    }
    if (hit.kind === 'link' && hit.projectId) {
      navigate(`/projects/${hit.projectId}?tab=canvas${hit.nodeKey ? `&node=${encodeURIComponent(hit.nodeKey)}` : ''}`);
      return;
    }
    if (hit.projectId) navigate(`/projects/${hit.projectId}`);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (flat.length ? (a + 1) % flat.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (flat.length ? (a - 1 + flat.length) % flat.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = flat[active];
      if (hit) openHit(hit);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      closable={false}
      width={680}
      className="cmdk-modal"
      destroyOnClose
      styles={{ content: { padding: 0, overflow: 'hidden' } }}
    >
      <div className="cmdk">
        <div className="cmdk-input-row">
          <SearchOutlined className="cmdk-input-icon" />
          <Input
            autoFocus
            variant="borderless"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="搜索项目、主题、文件资料、待办、人员、随手记、画布备注…"
            className="cmdk-input"
            allowClear
          />
          <kbd>Esc</kbd>
        </div>
        <div className="cmdk-results">
          {flat.length === 0 ? (
            <div className="cmdk-empty">
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={q.trim() ? `没有找到与「${q.trim()}」相关的内容` : '输入关键词开始搜索'}
              />
            </div>
          ) : (
            groups.map((g) => (
              <div key={g.label} className="cmdk-group">
                <div className="cmdk-group-label">{g.label}</div>
                {g.hits.map((hit) => {
                  const idx = flat.indexOf(hit);
                  return (
                    <button
                      type="button"
                      key={hit.key}
                      className={cn('cmdk-item', idx === active && 'is-active')}
                      onMouseEnter={() => setActive(idx)}
                      onClick={() => openHit(hit)}
                    >
                      <span className="cmdk-item-icon">{KIND_ICON[hit.kind]}</span>
                      <span className="cmdk-item-text">
                        <span className="cmdk-item-title">{highlight(hit.title, q)}</span>
                        {hit.subtitle ? (
                          <span className="cmdk-item-sub">{highlight(hit.subtitle, q)}</span>
                        ) : null}
                      </span>
                      <span className="cmdk-item-kind">{g.label}</span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
        <div className="cmdk-foot">
          <span>↑↓ 选择</span>
          <span>Enter 打开</span>
          <span>Esc 关闭</span>
          <span className="cmdk-foot-right">{q.trim() ? `共 ${flat.length} 条结果` : '按 Ctrl+K 可随时呼出'}</span>
        </div>
      </div>
    </Modal>
  );
}
