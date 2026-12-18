import { useEffect, useMemo, useState } from 'react';
import { App, Button, Empty, Input, Popconfirm, Tooltip } from 'antd';
import {
  DeleteOutlined,
  PlusOutlined,
  PushpinFilled,
  PushpinOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import {
  createQuickNote,
  deleteQuickNote,
  listQuickNotes,
  toggleQuickNotePin,
  updateQuickNote,
} from '../db/repo';
import type { QuickNote } from '../types';
import { PRESET_COLORS, cn, formatDateTime } from '../utils';

function NoteCard({ note }: { note: QuickNote }) {
  const { bump } = useApp();
  const { message } = App.useApp();
  const [text, setText] = useState(note.content);
  const [showColors, setShowColors] = useState(false);

  useEffect(() => {
    setText(note.content);
  }, [note.id, note.content]);

  const save = () => {
    if (text !== note.content) {
      updateQuickNote(note.id, { content: text });
      bump();
    }
  };

  return (
    <div
      id={`note-${note.id}`}
      className={cn('note-card', !!note.pinned_at && 'is-pinned')}
      style={{ borderTopColor: note.color ?? 'var(--accent)' }}
    >
      <div className="note-card-head">
        <span className="note-time">
          {formatDateTime(note.updated_at)}
          {note.pinned_at ? ' · 已置顶' : ''}
        </span>
        <div className="note-card-actions">
          <Tooltip title={note.pinned_at ? '取消置顶' : '置顶'}>
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                toggleQuickNotePin(note.id, !note.pinned_at);
                bump();
              }}
            >
              {note.pinned_at ? <PushpinFilled style={{ color: '#f59e0b' }} /> : <PushpinOutlined />}
            </button>
          </Tooltip>
          <Tooltip title="便签颜色">
            <button type="button" className="icon-btn" onClick={() => setShowColors((v) => !v)}>
              <span className="note-color-dot" style={{ background: note.color ?? 'var(--accent)' }} />
            </button>
          </Tooltip>
          <Popconfirm
            title="删除这条随手记？"
            okText="删除"
            cancelText="取消"
            onConfirm={() => {
              deleteQuickNote(note.id);
              bump();
              message.success('随手记已删除');
            }}
          >
            <Tooltip title="删除">
              <button type="button" className="icon-btn icon-danger">
                <DeleteOutlined />
              </button>
            </Tooltip>
          </Popconfirm>
        </div>
      </div>
      {showColors && (
        <div className="note-colors">
          <button
            type="button"
            className={cn('swatch swatch-default', !note.color && 'is-active')}
            onClick={() => {
              updateQuickNote(note.id, { color: null });
              setShowColors(false);
              bump();
            }}
          >
            默认
          </button>
          {PRESET_COLORS.map((c) => (
            <button
              type="button"
              key={c}
              className={cn('swatch', note.color === c && 'is-active')}
              style={{ background: c }}
              onClick={() => {
                updateQuickNote(note.id, { color: c });
                setShowColors(false);
                bump();
              }}
            />
          ))}
        </div>
      )}
      <Input.TextArea
        className="note-textarea"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        placeholder="临时想到的事先记下来…"
        autoSize={{ minRows: 3, maxRows: 12 }}
        variant="borderless"
      />
    </div>
  );
}

export default function NotesPage({ initialNoteId }: { initialNoteId?: string }) {
  const { rev, bump } = useApp();
  const { message } = App.useApp();
  const notes = useMemo(() => listQuickNotes(), [rev]);
  const [q, setQ] = useState('');

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return notes;
    return notes.filter((n) => n.content.toLowerCase().includes(s));
  }, [notes, q]);

  useEffect(() => {
    if (!initialNoteId) return;
    const timer = setTimeout(() => {
      const el = document.getElementById(`note-${initialNoteId}`);
      if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 150);
    return () => clearTimeout(timer);
  }, [initialNoteId, notes.length]);

  const add = () => {
    createQuickNote('');
    bump();
    message.success('已新建一条随手记');
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2 className="page-title">随手记</h2>
          <div className="page-sub">
            临时想到的事先记下来 · 纯文字、可置顶、可着色；内容会进入全局搜索（Ctrl+K）
          </div>
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={add}>
          新建随手记
        </Button>
      </div>

      <div className="filter-bar">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="搜索随手记内容"
          style={{ width: 280 }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="section-caption-inline">
          共 {notes.length} 条{notes.length > 0 ? `，显示 ${filtered.length} 条` : ''}
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-wrap">
          <Empty description={notes.length === 0 ? '还没有随手记，点右上角「新建随手记」' : '没有匹配的随手记'}>
            {notes.length === 0 && (
              <Button type="primary" icon={<PlusOutlined />} onClick={add}>
                新建随手记
              </Button>
            )}
          </Empty>
        </div>
      ) : (
        <div className="notes-grid">
          {filtered.map((n) => (
            <NoteCard key={n.id} note={n} />
          ))}
        </div>
      )}
    </div>
  );
}
