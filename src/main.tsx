import React from 'react';
import ReactDOM from 'react-dom/client';
import '@xyflow/react/dist/style.css';
import './styles.css';
import App from './App';
import * as repoApi from './db/repo';
import * as fileIndexApi from './db/fileIndex';
import * as syncApi from './db/syncEngine';
import * as fileSyncApi from './db/fileSync';
import * as trashApi from './db/trash';
import * as projectPackageApi from './db/projectPackage';
import * as databaseApi from './db/database';
import { desktop as desktopApi } from './desktop';

// 调试/自动化冒烟用：在控制台或测试脚本里可直接访问数据仓库
(window as unknown as { __pk?: unknown }).__pk = {
  repo: repoApi,
  fileIndex: fileIndexApi,
  sync: syncApi,
  syncEngine: syncApi,
  fileSync: fileSyncApi,
  trash: trashApi,
  projectPackage: projectPackageApi,
  database: databaseApi,
  desktop: desktopApi,
};

// 收集未捕获的渲染错误，开发/冒烟测试时便于排查
const errs: string[] = [];
(window as unknown as { __errors: string[] }).__errors = errs;
// Electron 不支持 window.prompt：第三方库（如复制失败时的 fallback）调用它时不要让异常冒出来
try {
  (window as unknown as { prompt: (msg?: string, def?: string) => string | null }).prompt = () => null;
} catch {
  /* ignore */
}
window.addEventListener('error', (e) => {
  const msg = String(e.message || e.error);
  // ResizeObserver 循环提示是 Chromium 的良性告警（React Flow / antd 尺寸测量时常见）
  if (msg.includes('ResizeObserver loop')) return;
  errs.push(msg);
});
window.addEventListener('unhandledrejection', (e) => {
  errs.push('unhandledrejection: ' + String(e.reason));
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
