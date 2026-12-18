import { createContext, useContext } from 'react';
import type { AppInfo, DesktopBridge } from './env';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface AppContextValue {
  /** 全局刷新计数：任何写操作后 bump()，依赖数据的组件会重新查询 */
  rev: number;
  bump: () => void;
  navigate: (to: string) => void;
  info: AppInfo | null;
  openNewProject: (parentId?: string | null) => void;
  openEditProject: (projectId: string) => void;
  desktop: DesktopBridge;
  isElectron: boolean;
  /** 用户选择的外观模式：浅色 / 深色 / 跟随系统 */
  themeMode: ThemeMode;
  /** 当前实际生效的外观（把 system 解析后的结果） */
  theme: 'light' | 'dark';
  setThemeMode: (mode: ThemeMode) => void;
}

export const AppCtx = createContext<AppContextValue>({
  rev: 0,
  bump: () => {},
  navigate: () => {},
  info: null,
  openNewProject: () => {},
  openEditProject: () => {},
  desktop: {} as DesktopBridge,
  isElectron: false,
  themeMode: 'light',
  theme: 'light',
  setThemeMode: () => {},
});

export function useApp(): AppContextValue {
  return useContext(AppCtx);
}
