// The original offerer also handles ICE restarts. Device changes replace tracks.
export function createMediaPeer({
  initiator, getTrack, sendSignal, onStream, onError, onStatus = () => {}, onFallback = () => false, iceServers,
  recoveryDelayMs = 12000,
  PeerConnection = RTCPeerConnection, Stream = MediaStream
}) {
  const pc = new PeerConnection({ iceServers });
  const remoteTracks = new Map();
  const pendingCandidates = [];
  let queue = Promise.resolve();
  let closed = false;
  let recoveryTimer;
  let attempts = 0;
  let recovering = false;
  let offering = false;
  function scheduleRecovery(delay = recoveryDelayMs) {
    if (closed || recoveryTimer || attempts >= 3) return;
    recoveryTimer = setTimeout(async () => {
      recoveryTimer = null;
      if (closed || pc.connectionState === 'connected') return;
      attempts++;
      recovering = true;
      onStatus('Reconnecting');
      try {
        if (initiator) {
          if (!offering && pc.signalingState === 'stable') {
            offering = true;
            const offer = await pc.createOffer({ iceRestart: true });
            await pc.setLocalDescription(offer);
            if (!closed) sendSignal({ description: pc.localDescription });
          } else if (pc.signalingState === 'have-local-offer' && pc.localDescription) {
            sendSignal({ description: pc.localDescription });
          }
        } else sendSignal({ restart: true });
      } catch {
        // A later attempt can recover a transient negotiation failure.
      } finally { offering = false; }
      if (closed || pc.connectionState === 'connected') return;
      if (attempts < 3) scheduleRecovery();
      else {
        recoveryTimer = setTimeout(() => {
          recoveryTimer = null;
          if (!closed && pc.connectionState !== 'connected') {
            if (onFallback()) return;
            onStatus('Connection failed');
            onError('Media could not connect after retries. This network may require a TURN relay.');
          }
        }, recoveryDelayMs);
      }
    }, delay);
  }
  const kindOf = transceiver => transceiver.receiver.track.kind;
  async function syncTracks() {
    if (closed) return;
    await Promise.all(pc.getTransceivers().map(async transceiver => {
      const kind = kindOf(transceiver);
      if (kind !== 'audio' && kind !== 'video') return;
      const track = getTrack(kind) || null;
      if (transceiver.sender.track !== track) await transceiver.sender.replaceTrack(track);
    }));
  }
  pc.onicecandidate = event => {
    if (!closed && event.candidate) sendSignal({ candidate: event.candidate });
  };
  pc.ontrack = event => {
    remoteTracks.set(event.track.kind, event.track);
    onStream(new Stream([...remoteTracks.values()]));
  };
  pc.onconnectionstatechange = () => {
    if (closed) return;
    if (pc.connectionState === 'connected') {
      clearTimeout(recoveryTimer); recoveryTimer = null;
      attempts = 0; recovering = false; onStatus('Connected');
    } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
      onStatus('Reconnecting');
      clearTimeout(recoveryTimer); recoveryTimer = null;
      scheduleRecovery(pc.connectionState === 'failed' ? 0 : Math.min(3000, recoveryDelayMs));
    } else if (pc.connectionState === 'connecting' || pc.connectionState === 'new') {
      onStatus(recovering ? 'Reconnecting' : 'Connecting');
      scheduleRecovery();
    }
  };
  async function start() {
    if (!initiator || closed) return;
    try {
      pc.addTransceiver('audio', { direction: 'sendrecv' });
      pc.addTransceiver('video', { direction: 'sendrecv' });
      await syncTracks();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (!closed) sendSignal({ description: pc.localDescription });
      scheduleRecovery();
    } catch (error) {
      if (!closed) onError('Could not start media: ' + error.message);
    }
  }
  async function applySignal({ description, candidate, restart }) {
    if (closed) return;
    if (restart && initiator) {
      clearTimeout(recoveryTimer); recoveryTimer = null;
      scheduleRecovery(0);
      return;
    }
    if (description) {
      if (description.type === 'answer' && pc.signalingState === 'stable') return;
      await pc.setRemoteDescription(description);
      if (description.type === 'offer') {
        for (const transceiver of pc.getTransceivers()) transceiver.direction = 'sendrecv';
        await syncTracks();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal({ description: pc.localDescription });
        scheduleRecovery();
      }
      for (const item of pendingCandidates.splice(0)) await pc.addIceCandidate(item).catch(() => {});
    } else if (candidate) {
      if (pc.remoteDescription) {
        try { await pc.addIceCandidate(candidate); }
        catch { pendingCandidates.push(candidate); }
      } else pendingCandidates.push(candidate);
    }
  }
  function receive(signal) {
    queue = queue.then(() => applySignal(signal)).catch(error => {
      if (!closed) onError('Could not connect media: ' + error.message);
    });
    return queue;
  }
  function close() { closed = true; clearTimeout(recoveryTimer); pc.close(); }
  return { pc, start, receive, syncTracks, close };
}
