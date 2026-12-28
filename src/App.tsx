import { useCallback, useEffect, useMemo, useState } from 'react';
import { App as AntApp, Button, ConfigProvider, Layout, Menu, Result, Segmented, Spin, Tooltip, theme as antdTheme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import {
  BookOutlined,
  CheckSquareOutlined,
  CloudSyncOutlined,
  ContactsOutlined,
  DashboardOutlined,
  DesktopOutlined,
  EnvironmentOutlined,
  FileTextOutlined,
  MoonOutlined,
  ProjectOutlined,
  ReadOutlined,
  SearchOutlined,
  SettingOutlined,
  SunOutlined,
  TeamOutlined,
  WifiOutlined,
  InboxOutlined,
} from '@ant-design/icons';
import { AppCtx, type AppContextValue, type ThemeMode } from './app-context';
import { desktop, isElectron } from './desktop';
import { openDatabase, persistNow } from './db/database';
import { indexAllFiles } from './db/fileIndex';
import { autoBackupIfNeeded } from './db/autoBackup';
import { seedDemoExtrasIfNeeded, seedDemoExtrasV4IfNeeded, seedDemoExtrasV5IfNeeded, seedDemoIfNeeded } from './db/seed';
import { getLocalState, getProject, listLocalState, listProjects, setLocalState, startNearbyTransfer, finishNearbyTransfer } from './db/repo';
import { getSyncConfig, isSyncConfigured, syncNow } from './db/syncEngine';
import { initFileSyncEvents, setFileSyncNotifier, enqueuePendingUploads } from './db/fileSync';
import type { AppInfo } from './env';
import DashboardPage from './pages/DashboardPage';
import ProjectsPage from './pages/ProjectsPage';
import ProjectDetailPage from './pages/ProjectDetailPage';
import TodosPage from './pages/TodosPage';
import PeoplePage from './pages/PeoplePage';
import SyncPage from './pages/SyncPage';
import NotesPage from './pages/NotesPage';
import LibraryPage from './pages/LibraryPage';
import ContactsPage from './pages/ContactsPage';
import MapPage from './pages/MapPage';
import KnowledgePage from './pages/KnowledgePage';
import SettingsPage from './pages/SettingsPage';
import NearbyPage from './pages/NearbyPage';
import TrashPage from './pages/TrashPage';
import DeskPage from './pages/DeskPage';
import { trashTotal } from './db/trash';
import ProjectFormModal from './components/ProjectFormModal';
import CommandPalette from './components/CommandPalette';
import TodoReminderHost from './components/TodoReminderHost';
import WelcomeWizard, { type WelcomeChoiceKind } from './components/WelcomeWizard';
import { nowIso } from './utils';
import appIcon from './assets/app-icon.png';

const { Sider, Content } = Layout;

function useHashRoute() {
  const [hash, setHash] = useState(() => window.location.hash.replace(/^#/, '') || '/');
  useEffect(() => {
    const onChange = () => setHash(window.location.hash.replace(/^#/, '') || '/');
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  const navigate = useCallback((to: string) => {
    const cur = window.location.hash.replace(/^#/, '') || '/';
    if (cur === to) return;
    window.location.hash = to;
  }, []);
  return { hash, navigate };
}

function getSystemDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

export default function App() {
  const { hash, navigate } = useHashRoute();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [rev, setRev] = useState(0);
  const bump = useCallback(() => setRev((r) => r + 1), []);
  const [showWelcome, setShowWelcome] = useState(false);
  const finishWelcome = useCallback(
    (kind: WelcomeChoiceKind) => {
      try {
        setLocalState('welcome_done', nowIso());
        setLocalState('welcome_choice', kind);
      } catch {
        /* ignore */
      }
      bump();
      setShowWelcome(false);
    },
    [bump],
  );

  // ---- 外观：浅色 / 深色 / 跟随系统（存入 local_state，只属于本机） ----
  const [themeMode, setThemeModeState] = useState<ThemeMode>('light');
  const [systemDark, setSystemDark] = useState<boolean>(getSystemDark);
  const effectiveTheme: 'light' | 'dark' =
    themeMode === 'system' ? (systemDark ? 'dark' : 'light') : themeMode;
  const changeThemeMode = useCallback((mode: ThemeMode) => {
    setThemeModeState(mode);
    try {
      setLocalState('ui_theme', mode);
    } catch {
      /* 数据库未就绪时忽略 */
    }
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = effectiveTheme;
  }, [effectiveTheme]);
  useEffect(() => {
    let mq: MediaQueryList | null = null;
    const onMq = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    try {
      mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', onMq);
    } catch {
      /* ignore */
    }
    return () => {
      try {
        mq?.removeEventListener('change', onMq);
      } catch {
        /* ignore */
      }
    };
  }, []);

  // ---- 配了局域网同步服务器时，启动后自动检查内网更新（有新版本自动下载，完成后到同步队列点重启安装）----
  useEffect(() => {
    if (!ready || !isElectron) return;
    const timer = setTimeout(() => {
      try {
        if (!isSyncConfigured()) return;
        const cfg = getSyncConfig();
        if (!cfg.serverUrl) return;
        void desktop.checkForUpdates({ lanUrl: cfg.serverUrl }).catch(() => {
          /* ignore */
        });
      } catch {
        /* ignore */
      }
    }, 9000);
    return () => clearTimeout(timer);
  }, [ready, isElectron]);

  // ---- 同步：启动时 / 每 60 秒自动同步（仅当已配置且开启自动同步）----
  useEffect(() => {
    if (!ready) return;
    let stopped = false;
    const tick = async () => {
      try {
        if (!isSyncConfigured()) return;
        const cfg = getSyncConfig();
        if (!cfg.autoSync) return;
        const r = await syncNow();
        if (r.ok) void enqueuePendingUploads();
        if (!stopped && r.ok && (r.pulled > 0 || r.conflicts > 0)) setRev((v) => v + 1);
      } catch {
        /* 自动同步失败不弹窗，可在同步队列页查看 */
      }
    };
    const first = setTimeout(() => void tick(), 5000);
    const timer = setInterval(() => void tick(), 60000);
    return () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [ready]);

  // ---- 本机有写入后 4 秒尝试自动同步（只有配置了服务器且开启自动同步才生效）----
  useEffect(() => {
    if (!ready || rev === 0) return;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          if (!isSyncConfigured()) return;
          const cfg = getSyncConfig();
          if (!cfg.autoSync) return;
          const r = await syncNow();
          if (r.ok) void enqueuePendingUploads();
          if (r.ok && (r.pulled > 0 || r.conflicts > 0)) bump();
        } catch {
          /* ignore */
        }
      })();
    }, 4000);
    return () => clearTimeout(timer);
  }, [rev, ready, bump]);

  // ---- 全局搜索面板 ----
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const [projectModal, setProjectModal] = useState<{
    open: boolean;
    projectId?: string;
    parentId?: string | null;
  }>({ open: false });

  const openNewProject = useCallback((parentId?: string | null) => {
    setProjectModal({ open: true, parentId: parentId ?? null });
  }, []);
  const openEditProject = useCallback((projectId: string) => {
    setProjectModal({ open: true, projectId });
  }, []);

  useEffect(() => {
    let cancelled = false;
    let offNearby: (() => void) | null = null;
    (async () => {
      try {
        await openDatabase();
        // 首次启动判断：未写过欢迎向导标记且本机没有任何未删除项目 → 弹欢迎向导，不自动建骨架项目。
        // 已有项目的老用户升级后不会看到向导（seedDemoIfNeeded 对已有项目的库也是空操作）。
        let welcomeDone = false;
        let hasAnyProject = false;
        try {
          welcomeDone = !!getLocalState('welcome_done');
        } catch {
          welcomeDone = false;
        }
        try {
          hasAnyProject = listProjects().length > 0;
        } catch {
          hasAnyProject = false;
        }
        const isFirstRun = !welcomeDone && !hasAnyProject;
        // 冒烟测试：自动完成向导（选「从空白项目开始」），等价于已完成首次设置的普通用户
        const smokeAuto = !!(await desktop.appInfo()).smoke;
        if (isFirstRun && smokeAuto) {
          try {
            setLocalState('welcome_done', new Date().toISOString());
            setLocalState('welcome_choice', 'blank');
          } catch {
            /* ignore */
          }
          seedDemoIfNeeded();
        } else if (isFirstRun) {
          if (!cancelled) setShowWelcome(true);
        } else {
          seedDemoIfNeeded();
        }
        seedDemoExtrasIfNeeded();
        seedDemoExtrasV4IfNeeded();
        seedDemoExtrasV5IfNeeded();
        await persistNow();
        const ai = await desktop.appInfo();
        if (cancelled) return;
        // 订阅附近同事的传输历史事件，写入本机数据库
        if (desktop.isElectron) {
          initFileSyncEvents();
          setFileSyncNotifier(() => {
            bump();
            if (isSyncConfigured()) {
              void syncNow().then((r) => {
                if (r.ok && (r.pulled > 0 || r.conflicts > 0)) setRev((v) => v + 1);
              });
            }
          });
          offNearby = desktop.onNearbyEvent((ev) => {
            try {
              if (ev.type === 'transfer-start' && ev.item) {
                const it = ev.item as Record<string, unknown>;
                startNearbyTransfer({
                  id: String(it.id || ''),
                  direction: it.direction === 'send' ? 'send' : 'receive',
                  peer_name: String(it.peer_name || ''),
                  peer_id: (it.peer_id as string | null) ?? null,
                  name: String(it.name || ''),
                  file_count: Number(it.file_count || 0),
                  total_bytes: Number(it.total_bytes || 0),
                  save_path: (it.save_path as string | null) ?? null,
                  paths_json: (it.paths_json as string | null) ?? null,
                  created_at: typeof it.created_at === 'string' ? it.created_at : undefined,
                });
                setRev((r) => r + 1);
              } else if (ev.type === 'transfer-end' && ev.id) {
                finishNearbyTransfer(ev.id, {
                  status: ev.status || 'done',
                  error: ev.error ?? null,
                  save_path: ev.save_path ?? null,
                  finished_at: ev.finished_at,
                });
                setRev((r) => r + 1);
              }
            } catch (e) {
              console.error('[nearby] history event failed', e);
            }
          });
        }
        // 读取上次选择的外观模式
        try {
          const saved = listLocalState().find((r) => r.key === 'ui_theme')?.value;
          if (saved === 'light' || saved === 'dark' || saved === 'system') setThemeModeState(saved);
        } catch {
          /* ignore */
        }
        setInfo(ai);
        setReady(true);
        setRev((r) => r + 1);
        // 后台给所有项目的文件建立 / 更新全文索引（首次启动或文件改动后），不阻塞界面
        setTimeout(() => {
          void indexAllFiles()
            .then((s) => {
              if (s.indexed > 0) setRev((r) => r + 1);
            })
            .catch(() => {
              /* 索引失败不影响使用 */
            });
        }, 1200);
        // 启动时检查自动备份（开启后每天首次启动自动备份一份）
        setTimeout(() => {
          void autoBackupIfNeeded().catch(() => {
            /* 自动备份失败不影响使用 */
          });
        }, 2600);
      } catch (e) {
        console.error(e);
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    const onUnload = () => {
      void persistNow();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void persistNow();
    };
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      offNearby?.();
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pagehide', onUnload);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // 路由解析
  const [pathPart, queryPart] = hash.split('?');
  const query = useMemo(() => new URLSearchParams(queryPart ?? ''), [queryPart]);
  const projectsMatch = pathPart.match(/^\/projects\/([^/]+)$/);

  let page: React.ReactNode;
  let menuKey = 'dashboard';
  let pageKey = pathPart;
  if (pathPart === '/' || pathPart === '') {
    page = <DashboardPage />;
    menuKey = 'dashboard';
  } else if (pathPart === '/projects') {
    page = <ProjectsPage />;
    menuKey = 'projects';
  } else if (projectsMatch) {
    const id = projectsMatch[1];
    const tab = query.get('tab') ?? '';
    const node = query.get('node') ?? '';
    page = <ProjectDetailPage key={id} projectId={id} initialTab={tab || undefined} initialNodeKey={node || undefined} />;
    menuKey = 'projects';
    pageKey = `detail:${id}:${tab}:${node}`;
  } else if (pathPart === '/todos') {
    page = <TodosPage initialTodoId={query.get('todo') ?? undefined} />;
    menuKey = 'todos';
    pageKey = `todos:${query.get('todo') ?? ''}`;
  } else if (pathPart === '/notes') {
    page = <NotesPage initialNoteId={query.get('note') ?? undefined} />;
    menuKey = 'notes';
    pageKey = `notes:${query.get('note') ?? ''}`;
  } else if (pathPart === '/knowledge') {
    const doc = query.get('doc') ?? '';
    page = <KnowledgePage initialDocId={doc || undefined} />;
    menuKey = 'knowledge';
    pageKey = `knowledge:${doc}`;
  } else if (pathPart === '/library') {
    const item = query.get('item') ?? '';
    page = <LibraryPage initialItemId={item || undefined} />;
    menuKey = 'library';
    pageKey = `library:${item}`;
  } else if (pathPart === '/contacts') {
    page = <ContactsPage />;
    menuKey = 'contacts';
  } else if (pathPart === '/map') {
    const project = query.get('project') ?? '';
    page = <MapPage initialProjectId={project || undefined} />;
    menuKey = 'map';
    pageKey = `map:${project}`;
  } else if (pathPart === '/people') {
    page = <PeoplePage />;
    menuKey = 'people';
  } else if (pathPart === '/sync') {
    page = <SyncPage />;
    menuKey = 'sync';
  } else if (pathPart === '/settings') {
    page = <SettingsPage />;
    menuKey = 'settings';
  } else if (pathPart === '/nearby') {
    page = <NearbyPage />;
    menuKey = 'nearby';
  } else if (pathPart === '/trash') {
    page = <TrashPage />;
    menuKey = 'trash';
  } else if (pathPart === '/desk') {
    page = <DeskPage />;
    menuKey = 'dashboard';
    pageKey = 'desk';
  } else {
    page = <DashboardPage />;
    menuKey = 'dashboard';
  }

  const editingProject = useMemo(
    () => (projectModal.open && projectModal.projectId ? getProject(projectModal.projectId) ?? null : null),
    [projectModal.open, projectModal.projectId, rev],
  );

  const ctxValue = useMemo<AppContextValue>(
    () => ({
      rev,
      bump,
      navigate,
      info,
      openNewProject,
      openEditProject,
      desktop,
      isElectron,
      themeMode,
      theme: effectiveTheme,
      setThemeMode: changeThemeMode,
    }),
    [rev, bump, navigate, info, openNewProject, openEditProject, themeMode, effectiveTheme, changeThemeMode],
  );

  const themeConfig = useMemo(
    () => ({
      algorithm: effectiveTheme === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
      token: {
        colorPrimary: '#2563eb',
        borderRadius: 8,
        fontFamily: `-apple-system, 'Segoe UI', 'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', sans-serif`,
      },
    }),
    [effectiveTheme],
  );

  let body: React.ReactNode;
  if (error) {
    body = (
      <div className="boot-screen">
        <Result
          status="error"
          title="打开本地数据库失败"
          subTitle={error}
          extra={
            <Button type="primary" onClick={() => window.location.reload()}>
              重试
            </Button>
          }
        />
      </div>
    );
  } else if (!ready) {
    body = (
      <div className="boot-screen">
        <Spin size="large" />
        <div className="boot-text">正在打开本地数据库…</div>
      </div>
    );
  } else {
    let trashCount = 0;
    try {
      trashCount = trashTotal();
    } catch {
      trashCount = 0;
    }
    const menuItems = [
      { key: 'dashboard', icon: <DashboardOutlined />, label: '工作台' },
      { key: 'projects', icon: <ProjectOutlined />, label: '项目' },
      { key: 'todos', icon: <CheckSquareOutlined />, label: '待办' },
      { key: 'notes', icon: <FileTextOutlined />, label: '随手记' },
      { key: 'knowledge', icon: <ReadOutlined />, label: '知识库' },
      { key: 'library', icon: <BookOutlined />, label: '资料库' },
      { key: 'contacts', icon: <ContactsOutlined />, label: '通讯录' },
      { key: 'people', icon: <TeamOutlined />, label: '人员' },
      { key: 'map', icon: <EnvironmentOutlined />, label: '地图' },
      { key: 'nearby', icon: <WifiOutlined />, label: '附近同事' },
      { key: 'sync', icon: <CloudSyncOutlined />, label: '同步队列' },
      { key: 'trash', icon: <InboxOutlined />, label: `回收站${trashCount > 0 ? ` (${trashCount})` : ''}` },
      { key: 'settings', icon: <SettingOutlined />, label: '设置' },
    ];
    body = (
      <Layout className="app-layout">
        <Sider width={212} theme="light" className="app-sider">
          <div className="app-brand" onClick={() => navigate('/')}>
            <div className="app-brand-mark">
              <img src={appIcon} alt="厦金大桥测控中心" />
            </div>
            <div>
              <div className="app-brand-name">
                厦金大桥测控中心
                <br />
                项目管理
              </div>
              <div className="app-brand-sub">测控中心 · XJJT</div>
            </div>
          </div>
          <div className="app-search-wrap">
            <button type="button" className="app-search-trigger" onClick={() => setPaletteOpen(true)}>
              <SearchOutlined />
              <span className="app-search-text">搜索资料 / 项目…</span>
              <kbd>Ctrl K</kbd>
            </button>
          </div>
          <Menu
            mode="inline"
            selectedKeys={[menuKey]}
            items={menuItems}
            onClick={({ key }) => {
              if (key === 'dashboard') navigate('/');
              else navigate(`/${key}`);
            }}
            className="app-menu"
          />
          <div className="app-sider-foot">
            <div className="app-theme-row">
              <span>外观</span>
              <Segmented
                size="small"
                value={themeMode}
                onChange={(v) => changeThemeMode(v as ThemeMode)}
                options={[
                  { value: 'light', label: <Tooltip title="浅色模式"><SunOutlined /></Tooltip> },
                  { value: 'dark', label: <Tooltip title="深色模式"><MoonOutlined /></Tooltip> },
                  { value: 'system', label: <Tooltip title="跟随系统"><DesktopOutlined /></Tooltip> },
                ]}
              />
            </div>
            <div className="app-sider-version">
              v{info?.version ?? '0.1.0'} · {isElectron ? '桌面版 · 本地 SQLite' : '浏览器预览'}
            </div>
          </div>
        </Sider>
        <Content className="app-content">
          <div key={pageKey} className="page-wrap">
            {page}
          </div>
        </Content>
      </Layout>
    );
  }

  return (
    <ConfigProvider locale={zhCN} theme={themeConfig}>
      <AntApp>
        <AppCtx.Provider value={ctxValue}>
          {body}
          <TodoReminderHost />
          <ProjectFormModal
            open={projectModal.open}
            project={editingProject}
            defaultParentId={projectModal.parentId ?? null}
            onClose={() => setProjectModal({ open: false })}
            onSaved={() => bump()}
          />
          <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
          <WelcomeWizard
            open={showWelcome && ready && !error}
            onClose={() => setShowWelcome(false)}
            onDone={finishWelcome}
          />
        </AppCtx.Provider>
      </AntApp>
    </ConfigProvider>
  );
}
