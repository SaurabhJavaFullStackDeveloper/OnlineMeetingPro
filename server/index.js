import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachSignaling } from './signaling.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ status: 'ok', rooms: rooms.size }));
  }
  const file = path.resolve(root, '.' + decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(root + path.sep)) { res.writeHead(404); return res.end(); }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('Not found'); }
});
const { rooms } = attachSignaling(server);
let port = Number(process.env.PORT || 3001);
let retries = 0;
server.on('error', error => {
  if (error.code === 'EADDRINUSE' && process.env.VERTEX_DEV === '1' && !process.env.PORT && retries < 10) {
    console.warn(`Port ${port} is already in use. Trying ${port + 1}.`);
    port++; retries++;
    server.listen(port, '0.0.0.0');
    return;
  }
  console.error(error.code === 'EADDRINUSE'
    ? `Port ${port} is already in use. Choose another port with the PORT environment variable.`
    : `Server could not start: ${error.message}`);
  process.exitCode = 1;
});
server.listen(port, '0.0.0.0', () => console.log(`Vertex Meet listening on ${server.address().port}`));
