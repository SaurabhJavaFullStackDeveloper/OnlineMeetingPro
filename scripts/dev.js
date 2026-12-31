import { spawn } from 'node:child_process';
import { buildApp } from './build.js';
const ctx = await buildApp(true);
const server = spawn(process.execPath, ['server/index.js'], { stdio: 'inherit', env: { ...process.env, VERTEX_DEV: '1' } });
async function close() { server.kill(); await ctx.dispose(); }
process.on('SIGINT', async () => { await close(); process.exit(0); });
process.on('SIGTERM', async () => { await close(); process.exit(0); });
server.on('exit', async code => { await ctx.dispose(); process.exit(code || 0); });
