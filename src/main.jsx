import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Video, VideoOff, Mic, MicOff, ArrowRight, Copy, Check, CircleHelp, Users, MessageSquare, MonitorUp, Settings2, Radio, LogOut, Send, Square, Circle, X, Sparkles, Headphones, LayoutGrid, UserRoundPlus, RefreshCw } from 'lucide-react';
import { useMeeting } from './useMeeting';
import { startRecording } from './recording';
import './style.css';

function BrandMark() {
  return <svg className="brand-mark" viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <path d="M3 9 13 9 23 30 18 37 3 9Z" fill="#7868F5"/>
    <path d="M17 9 27 9 37 9 22 37 18 29 28 9 17 9Z" fill="#A99EFF"/>
    <path d="m13 9 10 21-5 7L3 9h10Z" fill="url(#mark)"/>
    <defs><linearGradient id="mark" x1="3" y1="9" x2="24" y2="36"><stop stopColor="#9C8CFF"/><stop offset="1" stopColor="#5946DF"/></linearGradient></defs>
  </svg>;
}
function OrbitArt() {
  return <svg className="orbit-art" viewBox="0 0 560 300" fill="none" aria-hidden="true">
    <defs>
      <radialGradient id="glow"><stop stopColor="#8975FF" stopOpacity=".55"/><stop offset="1" stopColor="#6655DE" stopOpacity="0"/></radialGradient>
      <linearGradient id="tile" x1="218" y1="83" x2="340" y2="208" gradientUnits="userSpaceOnUse"><stop stopColor="#9B8CFF"/><stop offset=".48" stopColor="#6656D9"/><stop offset="1" stopColor="#3B328B"/></linearGradient>
      <linearGradient id="rim" x1="220" y1="90" x2="330" y2="210"><stop stopColor="#D0C8FF"/><stop offset="1" stopColor="#6F60DD"/></linearGradient>
    </defs>
    <ellipse cx="280" cy="152" rx="190" ry="140" fill="url(#glow)"/>
    {[72,98,124,150,178,207,238].map((r,i) => <ellipse key={r} cx="280" cy="151" rx={r} ry={r*.43} transform="rotate(-16 280 151)" stroke="#A99DFF" strokeOpacity={.29-i*.025} strokeWidth="1"/>)}
    <circle cx="114" cy="173" r="3" fill="#BAAFFF"/><circle cx="420" cy="101" r="2.5" fill="#B7AAFF"/>
    <circle cx="177" cy="82" r="2" fill="#8070EF"/><circle cx="382" cy="214" r="2" fill="#A092FF"/>
    <rect x="227" y="100" width="106" height="106" rx="27" transform="rotate(-10 227 100)" fill="#30276D"/>
    <rect x="224" y="93" width="106" height="106" rx="27" transform="rotate(-10 224 93)" fill="url(#tile)" stroke="url(#rim)" strokeWidth="1.5"/>
    <g transform="rotate(-10 276 145)" stroke="#E8E3FF" strokeWidth="4" strokeLinejoin="round">
      <rect x="249" y="130" width="38" height="30" rx="7"/><path d="m287 140 15-8v26l-15-8z" fill="#E8E3FF" strokeWidth="2"/>
    </g>
  </svg>;
}
function VideoView({ stream, muted = false, className = '' }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.srcObject = stream || null; }, [stream]);
  return <video className={className} ref={ref} autoPlay playsInline muted={muted}/>;
}
function RemoteAudio({ stream }) {
  const ref = useRef(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    let active = true;
    const tracks = stream?.getAudioTracks() || [];
    audio.srcObject = tracks.length ? new MediaStream(tracks) : null;
    if (tracks.length) audio.play().then(() => { if (active) setBlocked(false); })
      .catch(() => { if (active) setBlocked(true); });
    return () => { active = false; audio.srcObject = null; };
  }, [stream]);
  function enableAudio() {
    ref.current?.play().then(() => setBlocked(false)).catch(() => setBlocked(true));
  }
  return <><audio ref={ref} autoPlay/>{blocked && <button className="enable-audio" onClick={enableAudio}>Enable audio</button>}</>;
}
function RelayPlayback({ url, visible }) {
  const ref = useRef(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let active = true;
    video.play().then(() => { if (active) setBlocked(false); })
      .catch(() => { if (active) setBlocked(true); });
    const catchUp = () => {
      if (video.buffered.length && video.buffered.end(video.buffered.length - 1) - video.currentTime > 3) {
        video.currentTime = Math.max(0, video.buffered.end(video.buffered.length - 1) - 0.6);
      }
    };
    video.addEventListener('timeupdate', catchUp);
    return () => { active = false; video.removeEventListener('timeupdate', catchUp); };
  }, [url]);
  return <>
    <video ref={ref} src={url} autoPlay playsInline className={visible ? '' : 'relay-audio-only'}/>
    {blocked && <button className="enable-audio" onClick={() => ref.current?.play().then(() => setBlocked(false)).catch(() => setBlocked(true))}>Enable audio</button>}
  </>;
}
const newCode = () => 'vertex-' + Math.random().toString(36).slice(2, 8);
const initials = name => name.trim().split(/\s+/).slice(0, 2).map(s => s[0]?.toUpperCase()).join('') || 'G';
function App() {
  const m = useMeeting();
  const [name, setName] = useState(() => localStorage.getItem('vertex-name') || '');
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('room') || newCode());
  const [mode, setMode] = useState(() => new URLSearchParams(location.search).has('room') ? 'join' : 'host');
  const [copied, setCopied] = useState(false);
  const [help, setHelp] = useState(false);
  const [panel, setPanel] = useState('chat');
  const [chat, setChat] = useState('');
  const [recording, setRecording] = useState(false);
  const stopRecorder = useRef(null);
  const messageEnd = useRef(null);
  const meeting = m.phase === 'meeting';
  const me = name.trim() || 'Guest';
  function changeMode(next) {
    if (next === mode) return;
    setMode(next); setCode(next === 'host' ? newCode() : '');
    setCopied(false); m.setError('');
  }
  const invite = async () => {
    const url = new URL(location.href); url.search = ''; url.searchParams.set('room', code.trim().toLowerCase());
    try { await navigator.clipboard.writeText(url.toString()); setCopied(true); setTimeout(() => setCopied(false), 2200); }
    catch { m.setError('Could not copy the meeting link. Copy the code from the meeting field.'); }
  };
  useEffect(() => { messageEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [m.messages]);
  useEffect(() => () => { stopRecorder.current?.(); }, []);
  function record() {
    if (recording) {
      stopRecorder.current?.(); stopRecorder.current = null; setRecording(false);
      m.send({ type: 'state', recording: false });
    } else {
      try {
        stopRecorder.current = startRecording([m.stream, ...Object.values(m.remoteStreams)], () => [...document.querySelectorAll('.meeting-grid video')]);
        setRecording(true); m.send({ type: 'state', recording: true });
      } catch (e) { m.setError(e.message); }
    }
  }
  function leave() {
    if (stopRecorder.current) { stopRecorder.current(); stopRecorder.current = null; setRecording(false); }
    m.leave();
    if (mode === 'host') setCode(newCode());
  }
  function join(e) {
    e.preventDefault();
    const room = code.trim().toLowerCase();
    if (!name.trim() || !/^[a-z0-9-]{3,48}$/.test(room)) { m.setError('Enter your name and a valid meeting code.'); return; }
    localStorage.setItem('vertex-name', name.trim()); setCode(room); m.join(room, name.trim());
  }
  function sendChat(e) {
    e.preventDefault();
    if (chat.trim()) { m.send({ type: 'chat', body: chat.trim() }); setChat(''); }
  }
  return <div className="app">
    <header className="topbar">
      <div className="top-inner">
        <div className="brand"><BrandMark/><span>Vertex <b>Meet</b></span></div>
        <div className="top-divider"/>
        <div className="nav-current"><LayoutGrid size={16}/> Meeting studio</div>
        <div className="top-actions">
          <span className="workspace-label"><span className="status-dot"/> Workspace</span>
          <button className="icon-btn help-btn" onClick={() => setHelp(true)} aria-label="Meeting help"><CircleHelp size={20}/></button>
        </div>
      </div>
    </header>
    {!meeting ? <main className="lobby">
      <div className="intro">
        <div className="eyebrow"><span className="eyebrow-line"/> MEETING WORKSPACE</div>
        <h1>Meeting studio</h1>
        <p>Get ready for your next conversation.</p>
      </div>
      <div className="studio">
        <section className="preview-panel">
          <div className="preview">
            <div className="preview-top"><span className="preview-tag"><span/> DEVICE PREVIEW</span><span className="preview-index">VERTEX / STUDIO</span></div>
            {m.camera ? <VideoView stream={m.stream} muted className="preview-video"/> : <div className="art-wrap"><OrbitArt/></div>}
            <div className="preview-caption"><span className="caption-dot"/>{m.camera ? 'Camera preview' : 'Camera is off'}</div>
          </div>
          <div className="device-bar">
            <div className="device-controls">
              <button className={'device-btn ' + (m.mic ? 'enabled' : '')} onClick={() => m.toggle('mic')}>{m.mic ? <Mic size={18}/> : <MicOff size={18}/>}<span>Microphone <b>{m.mic ? 'on' : 'off'}</b></span></button>
              <button className={'device-btn ' + (m.camera ? 'enabled' : '')} onClick={() => m.toggle('camera')}>{m.camera ? <Video size={18}/> : <VideoOff size={18}/>}<span>Camera <b>{m.camera ? 'on' : 'off'}</b></span></button>
            </div>
            <span className="device-hint"><Settings2 size={16}/> Device controls</span>
          </div>
        </section>
        <section className="join-panel">
          <div className="mode-tabs" aria-label="Meeting mode">
            <button type="button" className={mode === 'host' ? 'selected' : ''} onClick={() => changeMode('host')}><UserRoundPlus size={16}/> Host</button>
            <button type="button" className={mode === 'join' ? 'selected' : ''} onClick={() => changeMode('join')}><Users size={16}/> Join</button>
          </div>
          <div className="panel-icon">{mode === 'host' ? <Radio size={21}/> : <Users size={21}/>}</div>
          <h2>{mode === 'host' ? 'Host a meeting' : 'Join a meeting'}</h2>
          <p>{mode === 'host' ? 'Start a room and invite your students.' : 'Enter the code shared by your host.'}</p>
          <form onSubmit={join}>
            <label htmlFor="name">Your name</label>
            <input id="name" value={name} onChange={e => setName(e.target.value)} placeholder="Enter your name" maxLength={60} required/>
            <label htmlFor="code">Meeting code</label>
            <div className="code-field"><input id="code" value={code} onChange={e => setCode(e.target.value)} readOnly={mode === 'host'} placeholder="Enter meeting code" maxLength={48} required/>
              {mode === 'host' && <button type="button" onClick={() => setCode(newCode())} aria-label="Generate new meeting code" title="Generate new code"><RefreshCw size={17}/></button>}
            </div>
            <button className="join-btn" disabled={m.phase === 'connecting'}>{m.phase === 'connecting' ? 'Connecting…' : mode === 'host' ? 'Start meeting' : 'Join meeting'} <ArrowRight size={19}/></button>
          </form>
          <div className="join-note"><span className="tiny-dot"/> {mode === 'host' ? 'Invite students after starting the room' : 'Use the link or code from your host'}</div>
        </section>
      </div>
      <section className="ready-section">
        <div className="section-heading"><h2>Meeting essentials</h2><span>Everything you need in one room</span></div>
        <div className="essentials">
          {[[Headphones,'Audio & video','Check your devices before joining.'],[MonitorUp,'Screen sharing','Present your screen to the room.'],[MessageSquare,'Live chat','Keep the conversation moving.']].map(([Icon,title,desc]) =>
            <article className="essential" key={title}><div className="essential-icon"><Icon size={20}/></div><div><h3>{title}</h3><p>{desc}</p></div></article>)}
        </div>
      </section>
    </main> : <main className="meeting-page">
      <div className="meeting-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> LIVE MEETING</div><h1>{code}</h1></div>
        <button className="secondary" onClick={invite}>{copied ? <Check size={16}/> : <Copy size={16}/>} {copied ? 'Copied' : 'Copy invite'}</button></div>
      <div className="meeting-layout">
        <div className="meeting-main">
          <div className="meeting-grid">
            {[{ id: m.selfId, name: me, mic: m.mic, camera: m.camera, sharing: !!m.screen, recording, host: m.isHost }, ...m.participants].map((p,i) => {
              const local = i === 0;
              const stream = local ? m.screen || m.stream : m.remoteStreams[p.id];
              const relay = !local && m.relayStreams[p.id];
              return <div className={'participant-tile ' + (p.sharing ? 'screen-tile' : '')} key={p.id}>
                {relay ? <><RelayPlayback url={relay} visible={p.camera || p.sharing}/>{!(p.camera || p.sharing) && <div className="avatar">{initials(p.name)}</div>}</>
                  : (p.camera || p.sharing) && stream ? <VideoView stream={stream} muted/> : <div className="avatar">{initials(p.name)}</div>}
                {!local && stream && !relay && m.mediaStatus[p.id] !== 'Server relay' && <RemoteAudio stream={stream}/>}
                {!local && m.mediaStatus[p.id] && m.mediaStatus[p.id] !== 'Connected' && <span className="connection-badge">{m.mediaStatus[p.id]}</span>}
                <div className="tile-label">{p.name}{local ? ' (you)' : ''} {p.host && <span className="host-tag">Host</span>} {p.mic ? <Mic size={14}/> : <MicOff size={14}/>}</div>
                {p.recording && <span className="rec-badge"><Circle size={10} fill="currentColor"/> REC</span>}
              </div>;
            })}
          </div>
          <div className="meeting-controls">
            <button className={'control ' + (m.mic ? 'active' : '')} aria-pressed={m.mic} onClick={() => m.toggle('mic')}>{m.mic ? <Mic size={19}/> : <MicOff size={19}/>}<span>Mic {m.mic ? 'on' : 'off'}</span></button>
            <button className={'control ' + (m.camera ? 'active' : '')} aria-pressed={m.camera} onClick={() => m.toggle('camera')}>{m.camera ? <Video size={19}/> : <VideoOff size={19}/>}<span>Camera {m.camera ? 'on' : 'off'}</span></button>
            <button className={'control ' + (m.screen ? 'active' : '')} onClick={m.share}><MonitorUp size={19}/><span>{m.screen ? 'Stop sharing' : 'Share screen'}</span></button>
            {m.participants.some(p => m.mediaStatus[p.id] !== 'Server relay') && <button className="control" onClick={m.useRelay}><Radio size={19}/><span>Use server relay</span></button>}
            <button className={'control ' + (recording ? 'active' : '')} onClick={record}>{recording ? <Square size={18}/> : <Circle size={18}/>}<span>{recording ? 'Stop' : 'Record'}</span></button>
            <button className="leave" onClick={leave}><LogOut size={18}/> Leave</button>
          </div>
        </div>
        <aside className="room-panel">
          {m.isHost && <div className="invite-box">
            <div className="invite-title"><UserRoundPlus size={18}/> Invite students</div>
            <p>Share this code or copy the link to add students.</p>
            <div className="invite-code"><code>{code}</code><button onClick={invite}>{copied ? <Check size={15}/> : <Copy size={15}/>} {copied ? 'Copied' : 'Copy link'}</button></div>
          </div>}
          <div className="panel-tabs"><button className={panel === 'chat' ? 'selected' : ''} onClick={() => setPanel('chat')}><MessageSquare size={16}/> Chat</button><button className={panel === 'people' ? 'selected' : ''} onClick={() => setPanel('people')}><Users size={16}/> People {m.participants.length + 1}</button></div>
          {panel === 'chat' ? <><div className="chat-log">{m.messages.length ? m.messages.map(msg => <div className="chat-message" key={msg.id}><b>{msg.name}</b><p>{msg.body}</p></div>) : <div className="empty-chat"><MessageSquare size={24}/><p>No messages yet</p></div>}<div ref={messageEnd}/></div>
            <form className="chat-form" onSubmit={sendChat}><input value={chat} onChange={e => setChat(e.target.value)} placeholder="Type a message…" maxLength={2000}/><button aria-label="Send message"><Send size={17}/></button></form></> :
            <div className="people-list">{[{ id: m.selfId, name: me, mic: m.mic, host: m.isHost }, ...m.participants].map((p,i) => <div className="person" key={p.id}><span className="mini-avatar">{initials(p.name)}</span><b>{p.name}{i === 0 ? ' (you)' : ''}</b>{p.host && <span className="host-tag">Host</span>}{p.mic ? <Mic size={15}/> : <MicOff size={15}/>}</div>)}</div>}
        </aside>
      </div>
    </main>}
    {m.error && <div className="toast" role="alert">{m.error}<button onClick={() => m.setError('')} aria-label="Dismiss"><X size={16}/></button></div>}
    {help && <div className="modal-backdrop" onClick={() => setHelp(false)}><div className="modal" role="dialog" aria-modal="true" aria-label="Meeting help" onClick={e => e.stopPropagation()}>
      <button className="modal-close" onClick={() => setHelp(false)} aria-label="Close"><X size={20}/></button><div className="panel-icon"><Sparkles size={20}/></div>
      <h2>Meeting help</h2><p>Share the invite link or meeting code with your participants. Enable your microphone and camera using the device controls.</p><p>During a meeting, use Share to present a screen and Record to save a local recording. Let everyone know before recording.</p>
    </div></div>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
