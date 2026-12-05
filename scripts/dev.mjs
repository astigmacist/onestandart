import { spawn } from 'node:child_process';
const children = [
  spawn(process.execPath, ['--import', 'tsx', 'apps/api/src/server.ts'], { stdio: 'inherit', env: process.env }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'apps/web/vite.config.ts', '--host', '127.0.0.1'], { stdio: 'inherit', env: process.env })
];
let stopping = false;
function stop(code = 0) { if (stopping) return; stopping = true; children.forEach(child => child.kill('SIGTERM')); setTimeout(() => process.exit(code), 300).unref(); }
children.forEach(child => child.on('exit', code => { if (!stopping) stop(code || 0); }));
process.on('SIGINT', () => stop()); process.on('SIGTERM', () => stop());
