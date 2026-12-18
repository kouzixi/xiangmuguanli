import { useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, Empty, Input, Popconfirm, Segmented, Tooltip } from 'antd';
import {
  DeleteOutlined,
  FileAddOutlined,
  PlusOutlined,
  SaveOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import {
  createKnowledgeDoc,
  deleteKnowledgeDoc,
  listKnowledgeDocs,
  updateKnowledgeDoc,
} from '../db/repo';
import type { KnowledgeDoc } from '../types';
import { cn, formatDateTime } from '../utils';
import { renderMarkdown } from '../utils/markdown';

type ViewMode = 'edit' | 'split' | 'preview';

export default function KnowledgePage({ initialDocId }: { initialDocId?: string }) {
  const { rev, bump, desktop } = useApp();
  const { message, modal } = App.useApp();

  const docs = useMemo(() => listKnowledgeDocs(), [rev]);
  const [selectedId, setSelectedId] = useState<string | null>(initialDocId ?? null);
  const [q, setQ] = useState('');
  const doc = docs.find((d) => d.id === selectedId) ?? null;

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState<ViewMode>('split');
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  // 切换文档 / 保存后同步草稿
  useEffect(() => {
    if (doc) {
      setTitle(doc.title);
      setContent(doc.content ?? '');
      setDirty(false);
    } else {
      setTitle('');
      setContent('');
      setDirty(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, doc?.updated_at]);

  useEffect(() => {
    if (initialDocId) setSelectedId(initialDocId);
  }, [initialDocId]);

  const save = () => {
    if (!doc) return;
    updateKnowledgeDoc(doc.id, { title: title.trim() || '未命名文档', content });
    setDirty(false);
    bump();
  };

  const createDoc = (parentId: string | null) => {
    const id = createKnowledgeDoc(parentId, '未命名文档');
    bump();
    setSelectedId(id);
  };

  const removeDoc = (d: KnowledgeDoc) => {
    modal.confirm({
      title: '删除文档',
      content: `确定删除「${d.title || '未命名文档'}」吗？它下面的子文档也会一起删除（软删除）。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => {
        deleteKnowledgeDoc(d.id);
        bump();
        setSelectedId(null);
        message.success('文档已删除');
      },
    });
  };

  const openLink = async (url: string) => {
    const r = await desktop.openExternal(url);
    if (!r.ok) message.warning(r.error ?? '无法打开链接');
  };

  const applySnippet = (before: string, after = '', placeholder = '') => {
    const el = taRef.current;
    if (!el) return;
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const sel = content.slice(start, end) || placeholder;
    const next = content.slice(0, start) + before + sel + after + content.slice(end);
    setContent(next);
    setDirty(true);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + before.length + sel.length + after.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const renderTree = (parentId: string | null, depth: number): React.ReactNode => {
    return docs
      .filter((d) => (d.parent_id ?? null) === parentId)
      .map((d) => (
        <div key={d.id}>
          <div
            className={cn('kb-doc-item', selectedId === d.id && 'is-active')}
            style={{ paddingLeft: 8 + depth * 14 }}
            onClick={() => setSelectedId(d.id)}
          >
            <span className="kb-doc-icon">{d.icon || '📄'}</span>
            <span className="kb-doc-name">{d.title || '未命名文档'}</span>
            <Tooltip title="新建子文档">
              <button
                type="button"
                className="icon-btn kb-doc-add"
                onClick={(e) => {
                  e.stopPropagation();
                  createDoc(d.id);
                }}
              >
                <PlusOutlined />
              </button>
            </Tooltip>
          </div>
          {renderTree(d.id, depth + 1)}
        </div>
      ));
  };

  const searchText = q.trim().toLowerCase();
  const matched = searchText
    ? docs.filter(
        (d) =>
          d.title.toLowerCase().includes(searchText) ||
          (d.content_text ?? '').toLowerCase().includes(searchText),
      )
    : [];

  return (
    <div className="kb-page">
      <aside className="kb-side">
        <div className="kb-side-head">
          <div>
            <div className="kb-side-title">知识库</div>
            <div className="kb-side-sub">共 {docs.length} 篇文档</div>
          </div>
          <Tooltip title="新建顶层文档">
            <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => createDoc(null)} />
          </Tooltip>
        </div>
        <Input
          size="small"
          allowClear
          prefix={<SearchOutlined />}
          placeholder="搜索标题 / 正文…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div className="kb-side-body">
          {searchText ? (
            <>
              <div className="cv-outline-section">匹配 {matched.length} 篇文档</div>
              {matched.map((d) => (
                <div
                  key={d.id}
                  className={cn('kb-doc-item', selectedId === d.id && 'is-active')}
                  onClick={() => setSelectedId(d.id)}
                >
                  <span className="kb-doc-icon">{d.icon || '📄'}</span>
                  <div className="kb-doc-text">
                    <div className="kb-doc-name">{d.title || '未命名文档'}</div>
                    <div className="kb-doc-snippet">{d.content_text.slice(0, 48) || '（空）'}</div>
                  </div>
                </div>
              ))}
              {matched.length === 0 && <div className="cv-outline-empty">没有匹配的文档</div>}
            </>
          ) : (
            <>
              {renderTree(null, 0)}
              {docs.length === 0 && (
                <div className="cv-outline-empty">还没有文档，点右上角 + 新建</div>
              )}
            </>
          )}
        </div>
      </aside>

      <div className="kb-main">
        {!doc ? (
          <div className="kb-empty">
            <Empty description="从左侧选择一篇文档，或新建一篇">
              <Button type="primary" icon={<FileAddOutlined />} onClick={() => createDoc(null)}>
                新建文档
              </Button>
            </Empty>
          </div>
        ) : (
          <>
            <div className="kb-head">
              <div className="kb-title-wrap">
                <span className="kb-title-icon">{doc.icon || '📄'}</span>
                <Input
                  variant="borderless"
                  className="kb-title-input"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="文档标题"
                  maxLength={120}
                />
              </div>
              <div className="kb-head-actions">
                <Segmented
                  size="small"
                  value={mode}
                  onChange={(v) => setMode(v as ViewMode)}
                  options={[
                    { value: 'edit', label: '编辑' },
                    { value: 'split', label: '分栏' },
                    { value: 'preview', label: '预览' },
                  ]}
                />
                <Button
                  size="small"
                  icon={<FileAddOutlined />}
                  onClick={() => createDoc(doc.id)}
                >
                  子文档
                </Button>
                <Button
                  size="small"
                  type={dirty ? 'primary' : 'default'}
                  icon={<SaveOutlined />}
                  onClick={save}
                >
                  保存
                </Button>
                <Popconfirm
                  title="删除这篇文档？"
                  description="子文档会一起删除（软删除）。"
                  okText="删除"
                  cancelText="取消"
                  onConfirm={() => removeDoc(doc)}
                >
                  <Button size="small" danger icon={<DeleteOutlined />} />
                </Popconfirm>
              </div>
            </div>

            <div className="kb-meta">
              <span>最近更新 {formatDateTime(doc.updated_at)}</span>
              <span>· {content.length} 字</span>
              <span className={cn('kb-dirty', dirty && 'is-dirty')}>{dirty ? '● 有未保存修改（Ctrl+S 保存）' : '已保存'}</span>
            </div>

            {mode !== 'preview' && (
              <div className="kb-toolbar">
                <button type="button" className="kb-tool" onClick={() => applySnippet('## ', '', '标题')}>
                  标题
                </button>
                <button type="button" className="kb-tool" onClick={() => applySnippet('**', '**', '粗体')}>
                  粗体
                </button>
                <button type="button" className="kb-tool" onClick={() => applySnippet('*', '*', '斜体')}>
                  斜体
                </button>
                <button type="button" className="kb-tool" onClick={() => applySnippet('- ', '', '列表项')}>
                  列表
                </button>
                <button type="button" className="kb-tool" onClick={() => applySnippet('> ', '', '引用')}>
                  引用
                </button>
                <button type="button" className="kb-tool" onClick={() => applySnippet('`', '`', '代码')}>
                  行内代码
                </button>
                <button type="button" className="kb-tool" onClick={() => applySnippet('```\n', '\n```', '代码块')}>
                  代码块
                </button>
                <button type="button" className="kb-tool" onClick={() => applySnippet('[', '](https://)', '链接文字')}>
                  链接
                </button>
              </div>
            )}

            <div className={cn('kb-body', `kb-mode-${mode}`)}>
              {mode !== 'preview' && (
                <textarea
                  ref={taRef}
                  className="kb-textarea"
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    setDirty(true);
                  }}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                      e.preventDefault();
                      save();
                    }
                  }}
                  placeholder="开始写文档… 支持 Markdown 语法（# 标题、**粗体**、- 列表、``` 代码块、[链接](url)）"
                  spellCheck={false}
                />
              )}
              {mode !== 'edit' && (
                <div className="kb-preview md-body">{renderMarkdown(content, openLink)}</div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
