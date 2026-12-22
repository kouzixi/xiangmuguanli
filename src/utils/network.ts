// 网络相关默认值集中在这里，避免在页面里散落魔法数字。
// 主进程（electron/nearby.cjs、electron/sync.cjs）使用同样的默认值；用户均可在界面修改。
export const NEARBY_DEFAULT_UDP_PORT = 47810;
export const NEARBY_DEFAULT_HTTP_PORT = 47811;
export const SYNC_DEFAULT_PORT = 8787;
