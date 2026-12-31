// Record the visible meeting layout and mixed participant audio in the browser.
export function startRecording(streams, getVideos) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw new Error('Recording is unavailable in this browser.');
  const canvas = document.createElement('canvas');
  canvas.width = 1280; canvas.height = 720;
  const ctx = canvas.getContext('2d');
  const audio = new AudioContext();
  const destination = audio.createMediaStreamDestination();
  for (const stream of streams.filter(Boolean)) {
    if (stream.getAudioTracks().length) audio.createMediaStreamSource(stream).connect(destination);
  }
  const draw = () => {
    ctx.fillStyle = '#10172b'; ctx.fillRect(0, 0, 1280, 720);
    const videos = getVideos().filter(v => v.readyState >= 2 && v.videoWidth);
    const cols = Math.max(1, Math.ceil(Math.sqrt(videos.length)));
    const rows = Math.max(1, Math.ceil(videos.length / cols));
    const w = 1280 / cols, h = 720 / rows;
    videos.forEach((v, i) => {
      const scale = Math.min(w / v.videoWidth, h / v.videoHeight);
      const vw = v.videoWidth * scale, vh = v.videoHeight * scale;
      ctx.drawImage(v, (i % cols) * w + (w - vw) / 2, Math.floor(i / cols) * h + (h - vh) / 2, vw, vh);
    });
  };
  draw();
  const timer = setInterval(draw, 1000 / 24);
  const output = canvas.captureStream(24);
  destination.stream.getAudioTracks().forEach(t => output.addTrack(t));
  const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
  let recorder;
  try { recorder = new MediaRecorder(output, mimeType ? { mimeType } : undefined); }
  catch (e) { clearInterval(timer); output.getTracks().forEach(t => t.stop()); audio.close(); throw e; }
  const chunks = [];
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = () => {
    clearInterval(timer); output.getTracks().forEach(t => t.stop()); audio.close();
    const blob = new Blob(chunks, { type: recorder.mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = `vertex-meeting-${Date.now()}.${recorder.mimeType.includes('mp4') ? 'mp4' : 'webm'}`;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  };
  recorder.start(1000);
  return () => { if (recorder.state !== 'inactive') recorder.stop(); };
}
