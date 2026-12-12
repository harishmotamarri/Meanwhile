import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vite = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const children = [];
let stopping = false;
let exitCode = 0;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  exitCode = code;
  for (const child of children) {
    if (child.exitCode === null) child.kill();
  }
}

function start(label, command, args) {
  const child = spawn(command, args, {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
  });
  children.push(child);
  child.on('error', (error) => {
    console.error(`${label} failed to start: ${error.message}`);
    stop(1);
  });
  child.on('close', (code, signal) => {
    if (stopping) {
      if (children.every((process) => process.exitCode !== null)) process.exit(exitCode);
      return;
    }
    console.error(`${label} exited${signal ? ` after ${signal}` : ` with code ${code}`}.`);
    stop(code ?? 1);
  });
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

start('FastAPI', 'uv', [
  'run',
  '--project',
  path.join(root, 'apps', 'api'),
  'uvicorn',
  'app.main:app',
  '--reload',
  '--port',
  '8000',
]);
start('Vite', process.execPath, [vite, '--port', '5173']);
