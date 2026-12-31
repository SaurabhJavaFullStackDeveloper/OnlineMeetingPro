// Each pair negotiates audio and video once. Device and screen changes then
// replace tracks on the existing senders without creating competing offers.
export function createMediaPeer({
  initiator, getTrack, sendSignal, onStream, onError, iceServers,
  PeerConnection = RTCPeerConnection, Stream = MediaStream
}) {
  const pc = new PeerConnection({ iceServers });
  const remoteTracks = new Map();
  const pendingCandidates = [];
  let queue = Promise.resolve();
  let closed = false;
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
    if (!closed && pc.connectionState === 'failed') {
      onError('A media connection failed. Check your connection or rejoin the meeting.');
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
    } catch (error) {
      if (!closed) onError('Could not start media: ' + error.message);
    }
  }
  async function applySignal({ description, candidate }) {
    if (closed) return;
    if (description) {
      await pc.setRemoteDescription(description);
      if (description.type === 'offer') {
        for (const transceiver of pc.getTransceivers()) transceiver.direction = 'sendrecv';
        await syncTracks();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal({ description: pc.localDescription });
      }
      for (const item of pendingCandidates.splice(0)) await pc.addIceCandidate(item);
    } else if (candidate) {
      if (pc.remoteDescription) await pc.addIceCandidate(candidate);
      else pendingCandidates.push(candidate);
    }
  }
  function receive(signal) {
    queue = queue.then(() => applySignal(signal)).catch(error => {
      if (!closed) onError('Could not connect media: ' + error.message);
    });
    return queue;
  }
  function close() { closed = true; pc.close(); }
  return { pc, start, receive, syncTracks, close };
}
