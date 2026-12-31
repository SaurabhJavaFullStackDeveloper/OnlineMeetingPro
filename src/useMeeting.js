import { useCallback, useEffect, useRef, useState } from 'react';

const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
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

  const updateMedia = useCallback(async () => {
    for (const { pc } of peers.current.values()) {
      for (const kind of ['audio', 'video']) {
        const track = kind === 'video' && display.current
          ? display.current.getVideoTracks()[0] : media.current?.getTracks().find(t => t.kind === kind);
        const sender = pc.getSenders().find(s => s.track?.kind === kind || s._kind === kind);
        if (sender) await sender.replaceTrack(track || null).catch(() => {});
        else if (track) {
          const added = pc.addTrack(track, kind === 'video' && display.current ? display.current : media.current);
          added._kind = kind;
        }
      }
    }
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
      } catch (e) { setError(e.message || 'Could not access your device.'); return; }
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
      const capture = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      display.current = capture;
      setScreen(capture);
      capture.getVideoTracks()[0].onended = stopSharing;
      await updateMedia();
      send({ type: 'state', sharing: true });
    } catch (e) { setError(e.message || 'Screen sharing was cancelled.'); }
  }, [send, stopSharing, updateMedia]);

  const createPeer = useCallback(remoteId => {
    if (peers.current.has(remoteId)) return peers.current.get(remoteId);
    const pc = new RTCPeerConnection({ iceServers });
    const entry = { pc, makingOffer: false, ignoreOffer: false, pending: [], polite: id.current.localeCompare(remoteId) > 0 };
    peers.current.set(remoteId, entry);
    const outgoing = display.current || media.current;
    const tracks = [...(media.current?.getAudioTracks() || []), ...(outgoing?.getVideoTracks() || [])];
    for (const track of tracks) {
      const sender = pc.addTrack(track, track.kind === 'video' && display.current ? display.current : media.current);
      sender._kind = track.kind;
    }
    pc.onicecandidate = e => { if (e.candidate) send({ type: 'signal', to: remoteId, data: { candidate: e.candidate } }); };
    pc.onnegotiationneeded = async () => {
      try {
        entry.makingOffer = true;
        await pc.setLocalDescription();
        send({ type: 'signal', to: remoteId, data: { description: pc.localDescription } });
      } catch (e) { if (pc.signalingState !== 'closed') setError('A peer connection could not be negotiated.'); }
      finally { entry.makingOffer = false; }
    };
    pc.ontrack = e => {
      if (!entry.remote) entry.remote = new MediaStream();
      if (!entry.remote.getTracks().some(t => t.id === e.track.id)) entry.remote.addTrack(e.track);
      setRemoteStreams(prev => ({ ...prev, [remoteId]: entry.remote }));
    };
    return entry;
  }, [send]);

  const closePeers = useCallback(() => {
    for (const { pc } of peers.current.values()) pc.close();
    peers.current.clear();
    setRemoteStreams({});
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
    ws.onopen = () => send({ type: 'join', room, name, ...flags.current });
    ws.onmessage = async event => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.type === 'joined') {
        joined = true;
        id.current = msg.id; setSelfId(msg.id); setIsHost(!!msg.host); setParticipants(msg.participants); setMessages(msg.messages); setPhase('meeting');
        for (const p of msg.participants) createPeer(p.id);
      } else if (msg.type === 'peer') {
        setParticipants(prev => [...prev.filter(p => p.id !== msg.participant.id), msg.participant]);
        createPeer(msg.participant.id);
      } else if (msg.type === 'state') {
        if (msg.participant.id === id.current) setIsHost(!!msg.participant.host);
        setParticipants(prev => prev.map(p => p.id === msg.participant.id ? msg.participant : p));
      } else if (msg.type === 'left') {
        peers.current.get(msg.id)?.pc.close(); peers.current.delete(msg.id);
        setParticipants(prev => prev.filter(p => p.id !== msg.id));
        setRemoteStreams(prev => { const next = { ...prev }; delete next[msg.id]; return next; });
      } else if (msg.type === 'chat') setMessages(prev => [...prev, msg.message]);
      else if (msg.type === 'signal') {
        const entry = createPeer(msg.from);
        const { pc } = entry;
        const { description, candidate } = msg.data;
        try {
          if (description) {
            const collision = description.type === 'offer' && (entry.makingOffer || pc.signalingState !== 'stable');
            entry.ignoreOffer = !entry.polite && collision;
            if (entry.ignoreOffer) return;
            await pc.setRemoteDescription(description);
            for (const c of entry.pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
            if (description.type === 'offer') {
              await pc.setLocalDescription();
              send({ type: 'signal', to: msg.from, data: { description: pc.localDescription } });
            }
          } else if (candidate && !entry.ignoreOffer) {
            if (pc.remoteDescription) await pc.addIceCandidate(candidate);
            else entry.pending.push(candidate);
          }
        } catch { if (!entry.ignoreOffer && pc.signalingState !== 'closed') setError('A participant connection needs to be re-established.'); }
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
    for (const { pc } of peers.current.values()) pc.close();
  }, []);
  return { stream, screen, mic, camera, phase, selfId, isHost, participants, remoteStreams, messages, error, setError,
    toggle, share, join, leave, send };
}
