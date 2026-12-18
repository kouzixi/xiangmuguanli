// 开发启动脚本：先起 Vite dev server，再拉起 Electron。
// 这样不需要 concurrently / wait-on 等额外依赖。
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import electronPath from 'electron';

const server = await createServer({
  server: { port: 5173, strictPort: true },
});
await server.listen();
server.printUrls();

const url = 'http://localhost:5173';
const child = spawn(electronPath, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url },
});

child.on('close', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});

process.on('SIGINT', () => {
  child.kill();
});
