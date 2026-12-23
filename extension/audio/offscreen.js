// PodVocab AI Offscreen Audio Processor
// Captures permitted tab audio via chrome.tabCapture streamId,
// preserves original playback via AudioContext, and sends chunks to /api/transcribe.

let mediaStream = null;
let audioContext = null;
let recorder = null;
let chunkTimer = null;
let isPaused = false;
let isMutedProcessing = false;
let config = {
  backendUrl: 'http://127.0.0.1:8000',
  backendToken: '',
  chunkIntervalMs: 7000
};

async function sendAudioChunk(blob) {
  if (!blob || blob.size < 7000 || isPaused || isMutedProcessing) return;
  try {
    const form = new FormData();
    form.append('file', blob, 'tab-audio.webm');
    form.append('timestamp', new Date().toISOString());

    const headers = {};
    if (config.backendToken) {
      headers['X-PodVocab-Token'] = config.backendToken;
    }

    const res = await fetch(`${config.backendUrl.replace(/\/+$/, '')}/api/transcribe`, {
      method: 'POST',
      headers,
      body: form
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      chrome.runtime.sendMessage({
        type: 'AUDIO_CAPTURE_ERROR',
        error: errBody.detail || `Transcription failed (HTTP ${res.status})`
      }).catch(() => { });
      return;
    }

    const data = await res.json();
    if (data?.text) {
      chrome.runtime.sendMessage({
        type: 'TRANSCRIPT_FROM_AUDIO',
        text: data.text,
        timestamp: data.timestamp || ''
      }).catch(() => { });
    }
  } catch (err) {
    chrome.runtime.sendMessage({
      type: 'AUDIO_CAPTURE_ERROR',
      error: err?.message || 'Network error sending audio chunk'
    }).catch(() => { });
  }
}

function startRecorderLoop() {
  if (!mediaStream) return;
  const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : 'audio/webm';

  const startSlice = () => {
    if (!mediaStream) return;
    const chunks = [];
    recorder = new MediaRecorder(mediaStream, { mimeType });
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType });
      sendAudioChunk(blob);
    };
    recorder.start();
    chunkTimer = setTimeout(() => {
      if (recorder && recorder.state === 'recording') {
        recorder.stop();
      }
      if (mediaStream) startSlice();
    }, config.chunkIntervalMs || 7000);
  };

  startSlice();
}

async function startCapture(msg) {
  stopCapture();
  config = {
    backendUrl: msg.backendUrl || 'http://127.0.0.1:8000',
    backendToken: msg.backendToken || '',
    chunkIntervalMs: msg.chunkIntervalMs || 7000
  };
  isPaused = false;
  isMutedProcessing = false;

  mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: msg.streamId
      }
    },
    video: false
  });

  // Preserve original tab audio playback to user's speakers
  audioContext = new AudioContext();
  const source = audioContext.createMediaStreamSource(mediaStream);
  source.connect(audioContext.destination);

  startRecorderLoop();
}

function stopCapture() {
  if (chunkTimer) {
    clearTimeout(chunkTimer);
    chunkTimer = null;
  }
  if (recorder && recorder.state === 'recording') {
    try {
      recorder.stop();
    } catch { }
  }
  recorder = null;
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
  if (audioContext) {
    audioContext.close().catch(() => { });
    audioContext = null;
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === 'OFFSCREEN_START_CAPTURE') {
        await startCapture(msg);
        sendResponse({ ok: true });
      } else if (msg.type === 'OFFSCREEN_PAUSE_CAPTURE') {
        isPaused = true;
        sendResponse({ ok: true });
      } else if (msg.type === 'OFFSCREEN_RESUME_CAPTURE') {
        isPaused = false;
        sendResponse({ ok: true });
      } else if (msg.type === 'OFFSCREEN_MUTE_PROCESSING') {
        isMutedProcessing = Boolean(msg.muted);
        sendResponse({ ok: true });
      } else if (msg.type === 'OFFSCREEN_STOP_CAPTURE') {
        stopCapture();
        sendResponse({ ok: true });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || 'Offscreen audio error' });
    }
  })();
  return true;
});
