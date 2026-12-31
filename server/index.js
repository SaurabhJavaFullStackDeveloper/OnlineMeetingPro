import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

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
const wss = new WebSocketServer({ server, path: '/signal', maxPayload: 65536 });
wss.on('error', error => {
  // The HTTP server handles listen errors below.
  if (error.code !== 'EADDRINUSE') console.error('WebSocket server:', error.message);
});
const rooms = new Map();
const send = (socket, data) => {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
};
const broadcast = (room, data, except) => {
  for (const member of room.members.values()) if (member.socket !== except) send(member.socket, data);
};
const describe = m => ({ id: m.id, name: m.name, mic: m.mic, camera: m.camera, sharing: m.sharing, recording: !!m.recording });
function leave(socket) {
  const m = socket.member;
  if (!m) return;
  const room = rooms.get(m.room);
  if (room) {
    room.members.delete(m.id);
    broadcast(room, { type: 'left', id: m.id });
    if (!room.members.size) rooms.delete(m.room);
  }
  socket.member = null;
}
wss.on('connection', socket => {
  socket.alive = true;
  socket.on('pong', () => { socket.alive = true; });
  socket.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'join' && !socket.member) {
      const code = String(msg.room || '').trim().toLowerCase();
      const name = String(msg.name || '').trim().slice(0, 60);
      if (!/^[a-z0-9-]{3,48}$/.test(code) || !name) return send(socket, { type: 'error', message: 'Enter a name and a valid meeting code.' });
      let room = rooms.get(code);
      if (!room) { room = { members: new Map(), messages: [] }; rooms.set(code, room); }
      if (room.members.size >= 12) return send(socket, { type: 'error', message: 'This meeting has reached its 12 participant limit.' });
      const m = { id: randomUUID(), room: code, socket, name, mic: !!msg.mic, camera: !!msg.camera, sharing: false };
      socket.member = m;
      send(socket, { type: 'joined', id: m.id, participants: [...room.members.values()].map(describe), messages: room.messages });
      room.members.set(m.id, m);
      broadcast(room, { type: 'peer', participant: describe(m) }, socket);
      return;
    }
    const m = socket.member;
    if (!m) return;
    const room = rooms.get(m.room);
    if (!room) return;
    if (msg.type === 'signal') {
      const target = room.members.get(msg.to);
      if (target) send(target.socket, { type: 'signal', from: m.id, data: msg.data });
    } else if (msg.type === 'state') {
      for (const key of ['mic', 'camera', 'sharing', 'recording']) if (typeof msg[key] === 'boolean') m[key] = msg[key];
      broadcast(room, { type: 'state', participant: describe(m) }, socket);
    } else if (msg.type === 'chat') {
      const body = String(msg.body || '').trim().slice(0, 2000);
      if (!body) return;
      const message = { id: randomUUID(), from: m.id, name: m.name, body, time: Date.now() };
      room.messages.push(message);
      if (room.messages.length > 200) room.messages.shift();
      broadcast(room, { type: 'chat', message });
    } else if (msg.type === 'leave') leave(socket);
  });
  socket.on('close', () => leave(socket));
  socket.on('error', () => leave(socket));
});
const heartbeat = setInterval(() => {
  for (const socket of wss.clients) {
    if (!socket.alive) { socket.terminate(); continue; }
    socket.alive = false;
    socket.ping();
  }
}, 30000);
heartbeat.unref();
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
