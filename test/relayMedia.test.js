import test from 'node:test';
import assert from 'node:assert/strict';
import { createRelaySender } from '../src/relayMedia.js';

test('relay sends initialization and splits media into socket-sized chunks', { timeout: 2000 }, async t => {
  const original = { MediaRecorder: globalThis.MediaRecorder, MediaSource: globalThis.MediaSource, MediaStream: globalThis.MediaStream };
  t.after(() => Object.assign(globalThis, original));
  let recorder;
  globalThis.MediaRecorder = class {
    static isTypeSupported() { return true; }
    constructor(stream, options) { recorder = this; this.mimeType = options.mimeType; this.state = 'inactive'; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; }
  };
  globalThis.MediaSource = { isTypeSupported: () => true };
  globalThis.MediaStream = class { constructor(tracks) { this.tracks = tracks; } };
  const messages = [];
  let complete;
  const sent = new Promise(resolve => { complete = resolve; });
  const relay = createRelaySender({
    getTracks: () => [{ kind: 'audio', enabled: true, readyState: 'live' }],
    send: (id, data) => {
      messages.push({ id, data });
      if (messages.filter(m => m.data.relayChunk).length === 2) complete();
    },
    onError: error => assert.fail(error)
  });
  relay.add('student');
  assert.ok(messages[0].data.relayStart);
  recorder.ondataavailable({ data: new Blob([new Uint8Array(20000).fill(42)]) });
  await sent;
  const bytes = messages.filter(m => m.data.relayChunk).flatMap(m => [...Buffer.from(m.data.relayChunk, 'base64')]);
  assert.equal(bytes.length, 20000);
  assert.ok(bytes.every(byte => byte === 42));
  relay.close();
  assert.equal(recorder.state, 'inactive');
});
