import { useCallback, useEffect, useRef, useState } from 'react';
import { Menu } from 'antd';
import type { MenuProps } from 'antd';

export type CtxMenuItems = NonNullable<MenuProps['items']>;

export interface CtxMenuState {
  x: number;
  y: number;
  items: CtxMenuItems;
  onClick: (key: string) => void;
}

/** 右键事件或坐标点：只要能拿到 clientX / clientY 即可 */
export interface CtxPoint {
  clientX: number;
  clientY: number;
}

/** 右键菜单统一配色（项目颜色 / 画布节点颜色共用） */
export const MENU_COLORS: Array<{ value: string; label: string }> = [
  { value: '#ef4444', label: '红' },
  { value: '#f97316', label: '橙' },
  { value: '#eab308', label: '黄' },
  { value: '#22c55e', label: '绿' },
  { value: '#06b6d4', label: '青' },
  { value: '#3b82f6', label: '蓝' },
  { value: '#8b5cf6', label: '紫' },
  { value: '#94a3b8', label: '灰' },
];

const MENU_MAX_W = 240;

function estimateHeight(items: CtxMenuItems): number {
  let h = 12;
  for (const it of items) {
    if (!it) continue;
    if ((it as { type?: string }).type === 'divider') h += 9;
    else h += 32;
  }
  return h;
}

/**
 * 右键菜单状态管理：
 * const { ctxState, show, hide } = useContextMenu();
 * onContextMenu={(e) => { e.preventDefault(); show(e, items, onClick); }}
 * 并在组件里渲染 <ContextMenu state={ctxState} onClose={hide} />
 */
export function useContextMenu() {
  const [state, setState] = useState<CtxMenuState | null>(null);

  const show = useCallback((e: CtxPoint, items: CtxMenuItems, onClick: (key: string) => void) => {
    if (!items || items.length === 0) return;
    const h = Math.min(estimateHeight(items), 420);
    const x = Math.max(4, Math.min(e.clientX, window.innerWidth - MENU_MAX_W));
    const y = Math.max(4, Math.min(e.clientY, window.innerHeight - h - 8));
    setState({ x, y, items, onClick });
  }, []);

  const hide = useCallback(() => setState(null), []);

  return { ctxState: state, show, hide };
}

/** 通用右键菜单浮层：点击空白处 / Esc / 滚动 / 尺寸变化时关闭 */
export default function ContextMenu({ state, onClose }: { state: CtxMenuState | null; onClose: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!state) return;
    const onDown = (ev: MouseEvent) => {
      const target = ev.target as Element | null;
      if (boxRef.current && target && boxRef.current.contains(target)) return;
      // antd 子菜单浮层挂在 body 上，点在子菜单里不算「空白处」
      if (target && target.closest && target.closest('.ant-menu-submenu-popup')) return;
      onClose();
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        onClose();
      }
    };
    const onScroll = (ev: Event) => {
      const target = ev.target as Element | null;
      if (target && target.closest && target.closest('.ctx-menu, .ant-menu-submenu-popup')) return;
      onClose();
    };
    const onResize = () => onClose();
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onResize);
    };
  }, [state, onClose]);

  if (!state) return null;

  return (
    <div
      ref={boxRef}
      className="ctx-menu"
      style={{ left: state.x, top: state.y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Menu
        mode="vertical"
        items={state.items}
        selectedKeys={[]}
        onClick={({ key }) => {
          const cb = state.onClick;
          onClose();
          cb(key);
        }}
      />
    </div>
  );
}
