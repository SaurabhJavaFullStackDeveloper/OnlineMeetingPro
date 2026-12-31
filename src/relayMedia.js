// Fallback for networks where direct WebRTC media cannot connect.
// MediaRecorder chunks travel through the room's existing signaling socket.
export function relaySupported() {
  return typeof MediaRecorder !== 'undefined' && typeof MediaSource !== 'undefined' &&
    typeof MediaSource.isTypeSupported === 'function';
}
export function createRelaySender({ getTracks, send, onError }) {
  const targets = new Set();
  let recorder = null;
  let generation = 0;
  let pending = Promise.resolve();
  function stopRecorder() {
    generation++;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder = null;
  }
  function refresh() {
    stopRecorder();
    if (!targets.size) return;
    const tracks = getTracks().filter(t => t && t.enabled && t.readyState === 'live');
    if (!tracks.length) {
      for (const id of targets) send(id, { relayStop: true });
      return;
    }
    const audio = tracks.some(t => t.kind === 'audio');
    const video = tracks.some(t => t.kind === 'video');
    const types = audio && video
      ? ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
      : audio ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
      : ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
    const mimeType = types.find(type => MediaRecorder.isTypeSupported(type) && MediaSource.isTypeSupported(type));
    if (!mimeType) { onError('This browser does not support the meeting media relay. Try a current desktop browser.'); return; }
    try {
      const current = generation;
      recorder = new MediaRecorder(new MediaStream(tracks), { mimeType, ...(video ? { videoBitsPerSecond: 350000 } : {}), ...(audio ? { audioBitsPerSecond: 64000 } : {}) });
      recorder.ondataavailable = event => {
        if (!event.data.size) return;
        pending = pending.then(async () => {
          const bytes = new Uint8Array(await event.data.arrayBuffer());
          if (current !== generation) return;
          // Keep each signaling message below the server's 64 KB payload limit.
          for (let offset = 0; offset < bytes.length; offset += 16000) {
            const chunk = bytes.subarray(offset, offset + 16000);
            const encoded = btoa(String.fromCharCode(...chunk));
            for (const id of targets) send(id, { relayChunk: encoded });
          }
        }).catch(() => onError('Could not send relayed media.'));
      };
      recorder.onerror = () => onError('The media relay recorder stopped unexpectedly.');
      for (const id of targets) send(id, { relayStart: recorder.mimeType || mimeType });
      recorder.start(300);
    } catch (error) { onError('Could not start media relay: ' + error.message); }
  }
  return {
    add(id) { if (!targets.has(id)) { targets.add(id); refresh(); } },
    remove(id) { targets.delete(id); if (!targets.size) stopRecorder(); },
    refresh,
    close() { targets.clear(); stopRecorder(); }
  };
}

export function createRelayReceiver(mime, onError) {
  if (!MediaSource.isTypeSupported(mime)) throw new Error('Unsupported relay format: ' + mime);
  const source = new MediaSource();
  const url = URL.createObjectURL(source);
  const queue = [];
  let buffer;
  let closed = false;
  function drain() {
    if (closed || !buffer || buffer.updating || !queue.length) return;
    try {
      // Discard old buffered media to keep long meetings bounded.
      if (buffer.buffered.length && buffer.buffered.end(0) - buffer.buffered.start(0) > 60) {
        buffer.remove(buffer.buffered.start(0), buffer.buffered.end(0) - 30);
      } else buffer.appendBuffer(queue.shift());
    } catch { onError('Could not play relayed media. Rejoin the meeting.'); }
  }
  source.addEventListener('sourceopen', () => {
    if (closed) return;
    try {
      buffer = source.addSourceBuffer(mime);
      buffer.addEventListener('updateend', drain);
      buffer.addEventListener('error', () => onError('Relayed media playback failed.'));
      drain();
    } catch { onError('Could not initialize relayed media playback.'); }
  }, { once: true });
  return {
    url,
    append(encoded) {
      if (closed) return;
      try {
        const text = atob(encoded);
        queue.push(Uint8Array.from(text, char => char.charCodeAt(0)));
        drain();
      } catch { onError('Received an unreadable media chunk.'); }
    },
    close() { closed = true; queue.length = 0; URL.revokeObjectURL(url); }
  };
}
