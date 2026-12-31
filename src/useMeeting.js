import { useCallback, useEffect, useRef, useState } from 'react';
import { createMediaPeer } from './peerMedia';

const iceServers = __ICE_SERVERS__;
const stopStream = stream => stream?.getTracks().forEach(track => track.stop());

export function useMeeting() {
  const [stream, setStream] = useState(null);
  const [screen, setScreen] = useState(null);
  const [mic, setMic] = useState(false);
  const [camera, setCamera] = useState(false);
  const [phase, setPhase] = useState('lobby');
  const [selfId, setSelfId] = useState('');
  const [isHost, setIsHost] = useState(false);
  const [participants, setParticipants] = useState([]);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [mediaStatus, setMediaStatus] = useState({});
  const [messages, setMessages] = useState([]);
  const [error, setError] = useState('');
  const socket = useRef(null);
  const peers = useRef(new Map());
  const media = useRef(null);
  const display = useRef(null);
  const id = useRef('');
  const flags = useRef({ mic: false, camera: false });
  const reconnectTimer = useRef(null);
  const joinAgain = useRef(null);
  const send = useCallback(data => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(data));
  }, []);

  const getTrack = useCallback(kind => kind === 'video' && display.current
    ? display.current.getVideoTracks()[0]
    : media.current?.getTracks().find(t => t.kind === kind && t.readyState === 'live'), []);
  const updateMedia = useCallback(async () => {
    try { await Promise.all([...peers.current.values()].map(peer => peer.syncTracks())); }
    catch (error) { setError('Could not update meeting media: ' + error.message); }
  }, []);
  const toggle = useCallback(async kind => {
    setError('');
    const enabled = !flags.current[kind];
    if (enabled && !media.current?.getTracks().some(t => t.kind === (kind === 'mic' ? 'audio' : 'video') && t.readyState === 'live')) {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Media devices require HTTPS or localhost.');
        const acquired = await navigator.mediaDevices.getUserMedia(kind === 'mic' ? { audio: true } : { video: { width: 1280, height: 720, frameRate: 24 } });
        if (!media.current) media.current = new MediaStream();
        acquired.getTracks().forEach(t => media.current.addTrack(t));
        setStream(new MediaStream(media.current.getTracks()));
      } catch (e) {
        setError(e.name === 'NotAllowedError'
          ? 'Device access was denied. Allow microphone or camera access in your browser and try again.'
          : e.message || 'Could not access your device.');
        return;
      }
    }
    const trackKind = kind === 'mic' ? 'audio' : 'video';
    media.current?.getTracks().filter(t => t.kind === trackKind).forEach(t => { t.enabled = enabled; });
    flags.current[kind] = enabled;
    (kind === 'mic' ? setMic : setCamera)(enabled);
    await updateMedia();
    send({ type: 'state', ...flags.current });
  }, [send, updateMedia]);

  const stopSharing = useCallback(async () => {
    stopStream(display.current);
    display.current = null;
    setScreen(null);
    await updateMedia();
    send({ type: 'state', sharing: false });
  }, [send, updateMedia]);
  const share = useCallback(async () => {
    if (display.current) return stopSharing();
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Screen sharing is unavailable in this browser.');
      const capture = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      display.current = capture;
      setScreen(capture);
      capture.getVideoTracks()[0].onended = stopSharing;
      await updateMedia();
      send({ type: 'state', sharing: true });
    } catch (e) { setError(e.message || 'Screen sharing was cancelled.'); }
  }, [send, stopSharing, updateMedia]);

  const createPeer = useCallback((remoteId, initiator = false) => {
    if (peers.current.has(remoteId)) return peers.current.get(remoteId);
    const entry = createMediaPeer({
      initiator, getTrack, iceServers,
      sendSignal: data => send({ type: 'signal', to: remoteId, data }),
      onStream: stream => setRemoteStreams(prev => ({ ...prev, [remoteId]: stream })),
      onStatus: status => setMediaStatus(prev => ({ ...prev, [remoteId]: status })),
      onError: setError
    });
    peers.current.set(remoteId, entry);
    if (initiator) void entry.start();
    return entry;
  }, [send, getTrack]);

  const closePeers = useCallback(() => {
    for (const peer of peers.current.values()) peer.close();
    peers.current.clear();
    setRemoteStreams({});
    setMediaStatus({});
  }, []);
  const leave = useCallback(() => {
    clearTimeout(reconnectTimer.current);
    send({ type: 'leave' });
    const ws = socket.current;
    socket.current = null;
    ws?.close();
    closePeers();
    if (display.current) { stopStream(display.current); display.current = null; setScreen(null); }
    setParticipants([]); setMessages([]); setPhase('lobby'); setSelfId(''); setIsHost(false); id.current = '';
  }, [closePeers, send]);

  const join = useCallback((room, name) => {
    setError(''); setPhase('connecting');
    const endpoint = __VERCEL_HOSTED__ ? '/api/signal' : '/signal';
    const ws = new WebSocket(__SIGNAL_URL__ || `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${endpoint}`);
    let joined = false;
    socket.current = ws;
    ws.onopen = () => send({ type: 'join', room, name, ...flags.current, sharing: !!display.current });
    ws.onmessage = async event => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.type === 'joined') {
        joined = true;
        id.current = msg.id; setSelfId(msg.id); setIsHost(!!msg.host); setParticipants(msg.participants); setMessages(msg.messages); setPhase('meeting');
        for (const p of msg.participants) createPeer(p.id);
      } else if (msg.type === 'peer') {
        setParticipants(prev => [...prev.filter(p => p.id !== msg.participant.id), msg.participant]);
        createPeer(msg.participant.id, true);
      } else if (msg.type === 'state') {
        if (msg.participant.id === id.current) setIsHost(!!msg.participant.host);
        setParticipants(prev => prev.map(p => p.id === msg.participant.id ? msg.participant : p));
      } else if (msg.type === 'left') {
        peers.current.get(msg.id)?.close(); peers.current.delete(msg.id);
        setParticipants(prev => prev.filter(p => p.id !== msg.id));
        setRemoteStreams(prev => { const next = { ...prev }; delete next[msg.id]; return next; });
        setMediaStatus(prev => { const next = { ...prev }; delete next[msg.id]; return next; });
      } else if (msg.type === 'chat') setMessages(prev => [...prev, msg.message]);
      else if (msg.type === 'signal') {
        const entry = createPeer(msg.from);
        await entry.receive(msg.data);
      } else if (msg.type === 'error') { setError(msg.message); leave(); }
    };
    ws.onclose = () => {
      if (socket.current !== ws) return;
      socket.current = null; closePeers(); setPhase('lobby'); setParticipants([]);
      id.current = ''; setSelfId(''); setIsHost(false);
      if (joined) {
        setPhase('connecting');
        setError('Meeting connection lost. Reconnecting…');
        reconnectTimer.current = setTimeout(() => joinAgain.current?.(room, name), 1500);
      } else setError('Could not connect to the meeting server. Please try again.');
    };
    ws.onerror = () => {};
  }, [send, createPeer, leave, closePeers]);
  joinAgain.current = join;

  useEffect(() => () => {
    clearTimeout(reconnectTimer.current);
    socket.current?.close(); stopStream(media.current); stopStream(display.current);
    for (const peer of peers.current.values()) peer.close();
  }, []);
  return { stream, screen, mic, camera, phase, selfId, isHost, participants, remoteStreams, mediaStatus, messages, error, setError,
    toggle, share, join, leave, send };
}
