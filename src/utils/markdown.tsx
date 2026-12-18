// 轻量 Markdown 渲染（标题 / 段落 / 列表 / 引用 / 代码块 / 行内样式 / 链接），全部用 React 节点输出，不注入 HTML。
import React from 'react';

function inline(text: string, keyPrefix: string, onOpenLink?: (url: string) => void): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let idx = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyPrefix}-${idx++}`;
    if (tok.startsWith('**')) {
      parts.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('`')) {
      parts.push(<code key={key}>{tok.slice(1, -1)}</code>);
    } else if (tok.startsWith('*')) {
      parts.push(<em key={key}>{tok.slice(1, -1)}</em>);
    } else {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      if (mm) {
        const url = mm[2];
        parts.push(
          <a
            key={key}
            href={url}
            onClick={(e) => {
              e.preventDefault();
              onOpenLink?.(url);
            }}
          >
            {mm[1]}
          </a>,
        );
      } else {
        parts.push(tok);
      }
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** 把 Markdown 渲染为 React 节点数组（安全：无 dangerouslySetInnerHTML） */
export function renderMarkdown(md: string, onOpenLink?: (url: string) => void): React.ReactNode {
  if (!md) return <p className="md-empty">空文档</p>;
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 代码块
    if (/^```/.test(line)) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      i++; // 跳过结束 ```
      out.push(
        <pre key={`pre-${key++}`} className="md-pre">
          <code>{buf.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    // 标题
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = Math.min(h[1].length, 4);
      const content = inline(h[2], `h-${key++}`, onOpenLink);
      if (level === 1) out.push(<h1 key={`h-${key++}`}>{content}</h1>);
      else if (level === 2) out.push(<h2 key={`h-${key++}`}>{content}</h2>);
      else if (level === 3) out.push(<h3 key={`h-${key++}`}>{content}</h3>);
      else out.push(<h4 key={`h-${key++}`}>{content}</h4>);
      i++;
      continue;
    }

    // 分隔线
    if (/^(\-{3,}|\*{3,})$/.test(line.trim())) {
      out.push(<hr key={`hr-${key++}`} />);
      i++;
      continue;
    }

    // 引用
    if (/^>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      out.push(<blockquote key={`bq-${key++}`}>{inline(buf.join('\n'), `bq-${key}`, onOpenLink)}</blockquote>);
      continue;
    }

    // 无序列表
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i++;
      }
      out.push(
        <ul key={`ul-${key++}`}>
          {items.map((it, n) => (
            <li key={n}>{inline(it, `li-${key}-${n}`, onOpenLink)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // 有序列表
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      out.push(
        <ol key={`ol-${key++}`}>
          {items.map((it, n) => (
            <li key={n}>{inline(it, `oli-${key}-${n}`, onOpenLink)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // 空行
    if (!line.trim()) {
      i++;
      continue;
    }

    // 段落（连续非空行合并）
    const para: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !/^```/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^(\-{3,}|\*{3,})$/.test(lines[i].trim())
    ) {
      para.push(lines[i]);
      i++;
    }
    out.push(<p key={`p-${key++}`}>{inline(para.join(' '), `p-${key}`, onOpenLink)}</p>);
  }

  return out;
}
