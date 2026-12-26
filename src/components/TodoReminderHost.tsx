import { useEffect, useRef } from 'react';
import { App, Button, Space } from 'antd';
import { useApp } from '../app-context';
import { getLocalState, listDueReminderTodos, setLocalState, toggleTodo } from '../db/repo';

const SNOOZE_KEY = 'todo_reminder_snooze';
const NOTIFIED_KEY = 'todo_reminder_notified';
const SNOOZE_MS = 2 * 60 * 60 * 1000;

function readMap(key: string): Record<string, any> {
  try {
    const raw = getLocalState(key);
    if (!raw) return {};
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

function writeMap(key: string, obj: Record<string, any>): void {
  try {
    setLocalState(key, JSON.stringify(obj));
  } catch {
    /* ignore */
  }
}

function todayStr(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 待办到期提醒：屏幕右下角弹窗，可直接「完成」或「稍后提醒」；已暂停 / 已完结项目的旧待办不提醒 */
export default function TodoReminderHost() {
  const { rev, bump } = useApp();
  const { notification } = App.useApp();
  const openIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    const tick = () => {
      try {
        const list = listDueReminderTodos();
        if (!list.length) return;
        const now = Date.now();
        const today = todayStr();
        const snooze = readMap(SNOOZE_KEY);
        const notified = readMap(NOTIFIED_KEY);
        let changed = false;
        let shown = 0;
        for (const t of list) {
          if (shown >= 3) break;
          const until = Number(snooze[t.id] || 0);
          if (until > now) continue;
          if (until && until <= now) {
            // 稍后提醒时间已到：清掉本次标记，允许再次提醒
            delete snooze[t.id];
            delete notified[t.id];
            changed = true;
          }
          if (notified[t.id] === today) continue;
          if (openIds.current.has(t.id)) continue;
          openIds.current.add(t.id);
          notified[t.id] = today;
          changed = true;
          shown++;
          const key = `todo-remind-${t.id}`;
          const overdue = t.due_date < today;
          const dueText = overdue ? `已逾期（截止 ${t.due_date}）` : '今天到期';
          notification.open({
            key,
            message: `待办提醒 · ${dueText}`,
            description: (
              <div>
                <div style={{ fontWeight: 600, wordBreak: 'break-word' }}>{t.title}</div>
                <div style={{ color: '#64748b', fontSize: 12, marginTop: 2 }}>
                  {t.project_name ? `项目：${t.project_name}` : '个人待办'} · 截止 {t.due_date}
                </div>
              </div>
            ),
            placement: 'bottomRight',
            duration: 0,
            btn: (
              <Space size={6}>
                <Button
                  type="primary"
                  size="small"
                  onClick={() => {
                    toggleTodo(t.id, true);
                    notification.destroy(key);
                    openIds.current.delete(t.id);
                    bump?.();
                  }}
                >
                  完成
                </Button>
                <Button
                  size="small"
                  onClick={() => {
                    const cur = readMap(SNOOZE_KEY);
                    cur[t.id] = Date.now() + SNOOZE_MS;
                    writeMap(SNOOZE_KEY, cur);
                    const nf = readMap(NOTIFIED_KEY);
                    delete nf[t.id];
                    writeMap(NOTIFIED_KEY, nf);
                    notification.destroy(key);
                    openIds.current.delete(t.id);
                  }}
                >
                  稍后提醒
                </Button>
              </Space>
            ),
            onClose: () => {
              openIds.current.delete(t.id);
            },
          });
        }
        if (changed) {
          writeMap(SNOOZE_KEY, snooze);
          writeMap(NOTIFIED_KEY, notified);
        }
      } catch {
        /* 提醒失败不影响主流程 */
      }
    };
    const first = setTimeout(tick, 4000);
    const timer = setInterval(tick, 30000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [notification, rev, bump]);

  return null;
}
