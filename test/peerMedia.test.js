import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaPeer } from '../src/peerMedia.js';

class MockStream {
  constructor(tracks) { this.tracks = tracks; }
}
class MockConnection {
  constructor() { this.transceivers = []; }
  addTransceiver(kind, options) {
    const sender = { track: null, async replaceTrack(track) { this.track = track; } };
    const transceiver = { receiver: { track: { kind } }, sender, direction: options.direction };
    this.transceivers.push(transceiver);
    return transceiver;
  }
  getTransceivers() { return this.transceivers; }
  async createOffer() { return { type: 'offer' }; }
  async createAnswer() { return { type: 'answer' }; }
  async setLocalDescription(description) { this.localDescription = description; }
  async setRemoteDescription(description) {
    this.remoteDescription = description;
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
