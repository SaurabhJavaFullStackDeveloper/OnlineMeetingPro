import { createServer } from 'node:http';
import { attachSignaling } from '../server/signaling.js';

// Vercel accepts an exported Node HTTP server for WebSocket functions.
const server = createServer((req, res) => {
  res.writeHead(426, { 'Content-Type': 'text/plain' });
  res.end('WebSocket connection required.');
});
attachSignaling(server, null);
export default server;
