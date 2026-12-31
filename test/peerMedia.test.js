import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaPeer } from '../src/peerMedia.js';

class MockStream {
  constructor(tracks) { this.tracks = tracks; }
}
class MockConnection {
  constructor() { this.transceivers = []; this.signalingState = 'stable'; this.connectionState = 'new'; }
  addTransceiver(kind, options) {
    const sender = { track: null, async replaceTrack(track) { this.track = track; } };
    const transceiver = { receiver: { track: { kind } }, sender, direction: options.direction };
    this.transceivers.push(transceiver);
    return transceiver;
  }
  getTransceivers() { return this.transceivers; }
  async createOffer(options) { this.lastOfferOptions = options; return { type: 'offer' }; }
  async createAnswer() { return { type: 'answer' }; }
  async setLocalDescription(description) {
    this.localDescription = description;
    this.signalingState = description.type === 'offer' ? 'have-local-offer' : 'stable';
  }
  async setRemoteDescription(description) {
    this.remoteDescription = description;
    this.signalingState = description.type === 'offer' ? 'have-remote-offer' : 'stable';
    if (description.type === 'offer' && !this.transceivers.length) {
      this.addTransceiver('audio', { direction: 'recvonly' });
      this.addTransceiver('video', { direction: 'recvonly' });
    }
  }
  async addIceCandidate(candidate) { (this.candidates ||= []).push(candidate); }
  close() {}
}
test('negotiates both channels and replaces late microphone, camera and screen tracks', async () => {
  const outgoing = {};
  const signals = [];
  const errors = [];
  const options = {
    getTrack: kind => outgoing[kind], sendSignal: data => signals.push(data),
    onStream: () => {}, onError: error => errors.push(error),
    PeerConnection: MockConnection, Stream: MockStream, iceServers: []
  };
  const initiator = createMediaPeer({ ...options, initiator: true });
  await initiator.start();
  assert.equal(signals[0].description.type, 'offer');
  outgoing.audio = { kind: 'audio' };
  outgoing.video = { kind: 'video', source: 'camera' };
  await initiator.syncTracks();
  assert.equal(initiator.pc.transceivers[0].sender.track, outgoing.audio);
  outgoing.video = { kind: 'video', source: 'screen' };
  await initiator.syncTracks();
  assert.equal(initiator.pc.transceivers[1].sender.track.source, 'screen');

  const receiver = createMediaPeer({ ...options, initiator: false });
  await receiver.receive({ candidate: { candidate: 'early' } });
  await receiver.receive(signals[0]);
  assert.equal(signals[1].description.type, 'answer');
  assert.equal(receiver.pc.transceivers[0].direction, 'sendrecv');
  assert.equal(receiver.pc.candidates.length, 1);
  assert.deepEqual(errors, []);
  initiator.close(); receiver.close();
});

test('failed connection requests an ICE restart', { timeout: 2000 }, async () => {
  let restarted;
  const restart = new Promise(resolve => { restarted = resolve; });
  let offers = 0;
  const peer = createMediaPeer({
    initiator: true, getTrack: () => null, onStream: () => {}, onError: () => {},
    sendSignal: signal => { if (signal.description?.type === 'offer' && ++offers === 2) restarted(); },
    iceServers: [], PeerConnection: MockConnection, Stream: MockStream, recoveryDelayMs: 50
  });
  try {
    await peer.start();
    await peer.receive({ description: { type: 'answer' } });
    peer.pc.connectionState = 'connected';
    peer.pc.onconnectionstatechange();
    peer.pc.connectionState = 'failed';
    peer.pc.onconnectionstatechange();
    await restart;
    assert.equal(peer.pc.lastOfferOptions.iceRestart, true);
  } finally { peer.close(); }
});
