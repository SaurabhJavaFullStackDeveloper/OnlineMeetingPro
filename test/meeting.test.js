import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import WebSocket from 'ws';

function inbox(socket) {
  const queue = [];
  const waiters = [];
  socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    const i = waiters.findIndex(w => w.type === message.type);
    if (i >= 0) { const [w] = waiters.splice(i, 1); clearTimeout(w.timer); w.resolve(message); }
    else queue.push(message);
  });
  return type => {
    const i = queue.findIndex(m => m.type === type);
    if (i >= 0) return Promise.resolve(queue.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = { type, resolve };
      waiter.timer = setTimeout(() => reject(new Error('Timed out waiting for ' + type)), 5000);
      waiters.push(waiter);
    });
  };
}
test('participants exchange room messages and leave', async t => {
  const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => server.kill());
  const [output] = await once(server.stdout, 'data');
  const port = Number(output.toString().match(/listening on (\d+)/)[1]);
  const a = new WebSocket(`ws://127.0.0.1:${port}/signal`);
  const b = new WebSocket(`ws://127.0.0.1:${port}/signal`);
  t.after(() => { a.close(); b.close(); });
  const receiveA = inbox(a), receiveB = inbox(b);
  await Promise.all([once(a, 'open'), once(b, 'open')]);
  const send = (s, msg) => s.send(JSON.stringify(msg));
  send(a, { type: 'join', room: 'class-101', name: 'Alex', mic: true });
  const joinedA = await receiveA('joined');
  assert.equal(joinedA.host, true);
  send(b, { type: 'join', room: 'class-101', name: 'Sam' });
  const joinedB = await receiveB('joined');
  assert.equal(joinedB.host, false);
  assert.equal(joinedB.participants[0].id, joinedA.id);
  assert.equal((await receiveA('peer')).participant.id, joinedB.id);
  const c = new WebSocket(`ws://127.0.0.1:${port}/signal`);
  t.after(() => c.close());
  const receiveC = inbox(c);
  await once(c, 'open');
  c.send(JSON.stringify({ type: 'join', room: 'class-101', name: 'Taylor' }));
  assert.equal((await receiveC('joined')).participants.length, 2);
  send(b, { type: 'chat', body: 'Hello class' });
  assert.equal((await receiveA('chat')).message.body, 'Hello class');
  await receiveB('chat');
  send(b, { type: 'state', camera: true });
  assert.equal((await receiveA('state')).participant.camera, true);
  send(a, { type: 'signal', to: joinedB.id, data: { description: { type: 'offer', sdp: 'test' } } });
  assert.equal((await receiveB('signal')).from, joinedA.id);
  send(a, { type: 'leave' });
  assert.equal((await receiveB('left')).id, joinedA.id);
  assert.equal((await receiveB('state')).participant.host, true);
  const health = await fetch(`http://127.0.0.1:${port}/health`).then(r => r.json());
  assert.equal(health.status, 'ok');
});

test('Vercel WebSocket entry point accepts room joins', async t => {
  const { default: server } = await import('../api/signal.js');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/api/signal`);
  t.after(() => { socket.terminate(); server.close(); });
  const receive = inbox(socket);
  await once(socket, 'open');
  socket.send(JSON.stringify({ type: 'join', room: 'vercel-test', name: 'Student' }));
  assert.ok((await receive('joined')).id);
});
