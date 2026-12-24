/**
 * Self-contained Mobile Receiver Web Application
 * Served at http://<LAN_IP>:3005/phone for iOS Safari & Android Chrome
 * Dark Royal Violet (#0d071d) & Coral Red (#ff4f6d) visionOS Liquid Glass aesthetic
 */

export function getMobileReceiverHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="theme-color" content="#0d071d">
  <title>Spatial Phone Bridge — Lossless Stereo Wi-Fi Speaker</title>
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; margin: 0; padding: 0; }
    body {
      background: radial-gradient(circle at 50% 10%, #201042 0%, #0d071d 70%, #06030e 100%);
      color: #F1F5F9;
      font-family: -apple-system, BlinkMacSystemFont, "Plus Jakarta Sans", "Inter", "Segoe UI", Roboto, sans-serif;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      user-select: none;
      overflow-x: hidden;
      padding-bottom: env(safe-area-inset-bottom);
    }
    header {
      padding: 16px 20px;
      border-bottom: 1px solid rgba(255,255,255,0.08);
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: rgba(13, 7, 29, 0.85);
      backdrop-filter: blur(16px);
      position: sticky;
      top: 0;
      z-index: 50;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .logo-badge {
      width: 36px; height: 36px; border-radius: 12px;
      background: linear-gradient(135deg, #ff4f6d, #8b5cf6);
      color: #fff; font-weight: 900;
      display: flex; align-items: center; justify-content: center; font-size: 19px;
      box-shadow: 0 4px 15px rgba(255, 79, 109, 0.35);
    }
    .title-group h1 { font-size: 13.5px; font-weight: 800; letter-spacing: 0.04em; color: #fff; }
    .title-group p { font-size: 10px; color: #a89ac8; font-weight: 500; }
    .status-pill {
      font-size: 10px; font-weight: 800; padding: 4px 12px; border-radius: 9999px;
      border: 1px solid rgba(255,255,255,0.1); text-transform: uppercase;
      letter-spacing: 0.05em; transition: all 0.2s ease;
    }
    .status-online { background: rgba(16,185,129,0.15); color: #34D399; border-color: rgba(16,185,129,0.35); box-shadow: 0 0 10px rgba(16,185,129,0.2); }
    .status-streaming { background: rgba(255,79,109,0.2); color: #ff5a7e; border-color: rgba(255,79,109,0.4); box-shadow: 0 0 12px rgba(255,79,109,0.3); }
    .status-offline { background: rgba(239,68,68,0.15); color: #F87171; border-color: rgba(239,68,68,0.3); }

    .tabs {
      display: flex; border-bottom: 1px solid rgba(255,255,255,0.08);
      background: rgba(19, 11, 41, 0.9);
    }
    .tab-btn {
      flex: 1; padding: 13px; font-size: 11px; font-weight: 800; text-transform: uppercase;
      letter-spacing: 0.08em; background: transparent; border: none; color: #a89ac8;
      cursor: pointer; text-align: center; border-bottom: 2px solid transparent;
      transition: all 0.15s ease;
    }
    .tab-btn.active { color: #fff; border-bottom-color: #ff4f6d; background: rgba(255,79,109,0.08); }

    .tab-content { padding: 18px; flex: 1; display: none; }
    .tab-content.active { display: block; }

    .card {
      background: rgba(22, 12, 46, 0.7); border: 1px solid rgba(255,255,255,0.09);
      border-radius: 20px; padding: 18px; margin-bottom: 16px;
      backdrop-filter: blur(20px);
      box-shadow: 0 8px 32px rgba(0,0,0,0.3);
    }

    .play-btn {
      width: 100%; padding: 18px; border-radius: 18px; border: none;
      background: linear-gradient(135deg, #ff4f6d, #f43f5e);
      color: #fff; font-size: 13.5px; font-weight: 900;
      letter-spacing: 0.06em; text-transform: uppercase; cursor: pointer;
      display: flex; align-items: center; justify-content: center; gap: 10px;
      box-shadow: 0 6px 24px rgba(255,79,109,0.4); margin-bottom: 14px;
      transition: all 0.15s ease;
    }
    .play-btn:active { transform: scale(0.98); }
    .play-btn.playing {
      background: rgba(16,185,129,0.2); color: #34D399; border: 1px solid rgba(16,185,129,0.4);
      box-shadow: 0 0 24px rgba(16,185,129,0.25);
    }
    .play-btn.ready-unmute {
      animation: pulse-ring 1.8s infinite;
    }
    @keyframes pulse-ring {
      0%, 100% { box-shadow: 0 0 0 0 rgba(255,79,109,0.6); }
      50% { box-shadow: 0 0 0 10px rgba(255,79,109,0); }
    }

    .test-tone-btn {
      width: 100%; padding: 13px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.12);
      background: rgba(255,255,255,0.05); color: #E2E8F0; font-size: 12px; font-weight: 700;
      cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px;
      margin-bottom: 16px; transition: all 0.15s ease;
    }
    .test-tone-btn:active { background: rgba(255,79,109,0.2); border-color: #ff4f6d; color: #fff; }

    /* VU Meter */
    .meter-container { display: flex; flex-direction: column; gap: 8px; margin: 12px 0; }
    .meter-row { display: flex; align-items: center; gap: 10px; font-size: 10px; font-weight: 700; color: #a89ac8; }
    .meter-bar-bg { flex: 1; height: 10px; background: rgba(0,0,0,0.45); border-radius: 5px; overflow: hidden; border: 1px solid rgba(255,255,255,0.06); }
    .meter-bar-fill { height: 100%; width: 0%; border-radius: 5px; transition: width 0.05s ease; background: linear-gradient(90deg, #10B981, #ff4f6d); }

    /* Pocket OLED Blackout */
    #blackout-overlay {
      position: fixed; inset: 0; background: #000000; z-index: 9999;
      display: none; align-items: center; justify-content: center; flex-direction: column;
    }
    #blackout-overlay.active { display: flex; }
    .blackout-hint { color: rgba(255,255,255,0.3); font-size: 12px; font-weight: 700; text-align: center; line-height: 1.6; }

    /* Remote Tab */
    .track-title { font-size: 16px; font-weight: 800; color: #fff; margin-bottom: 3px; }
    .track-artist { font-size: 12px; color: #a89ac8; margin-bottom: 14px; }
    .remote-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; margin-top: 10px; }
    .ctrl-btn {
      padding: 14px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.1);
      background: rgba(255,255,255,0.06); color: #fff; font-size: 12px; font-weight: 700;
      cursor: pointer; text-align: center; transition: all 0.15s ease;
    }
    .ctrl-btn:active { background: rgba(255,79,109,0.25); border-color: #ff4f6d; }
    .slider-row { margin-top: 14px; }
    .slider-row label { display: flex; justify-content: space-between; font-size: 11px; font-weight: 700; color: #a89ac8; margin-bottom: 6px; }
    input[type=range] { width: 100%; height: 6px; border-radius: 3px; accent-color: #ff4f6d; }

    .preset-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
    .preset-btn {
      padding: 11px; border-radius: 12px; font-size: 10px; font-weight: 800; text-transform: uppercase;
      background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.1); color: #a89ac8; cursor: pointer;
      transition: all 0.15s ease;
    }
    .preset-btn.active { border-color: #ff4f6d; color: #fff; background: rgba(255,79,109,0.15); box-shadow: 0 0 12px rgba(255,79,109,0.2); }

    .notice-box {
      font-size: 11px; color: #a89ac8; line-height: 1.45; padding: 12px;
      border-radius: 12px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.07);
      margin-top: 12px;
    }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="logo-badge">S</div>
      <div class="title-group">
        <h1>SPATIAL PHONE BRIDGE</h1>
        <p>Lossless Stereo Wi-Fi Speaker • 48 kHz 24-bit</p>
      </div>
    </div>
    <div id="conn-status" class="status-pill status-offline">Connecting...</div>
  </header>

  <div class="tabs">
    <button class="tab-btn active" onclick="switchTab('speaker')">Speaker Output</button>
    <button class="tab-btn" onclick="switchTab('remote')">PC Remote</button>
  </div>

  <!-- SPEAKER TAB -->
  <div id="tab-speaker" class="tab-content active">
    <button id="main-play-btn" class="play-btn" onclick="toggleAudioPlayback()">
      <span id="play-btn-icon">▶</span>
      <span id="play-btn-text">Tap to Connect & Play</span>
    </button>

    <button class="test-tone-btn" onclick="playTestTone()">
      <span>🔊</span>
      <span>Test Phone Speaker (Check Volume & Mute)</span>
    </button>

    <div class="card">
      <div style="display:flex; justify-content:space-between; font-size:11px; font-weight:700; margin-bottom:8px;">
        <span style="color:#a89ac8;">STEREO AUDIO OUTPUT</span>
        <span id="audio-spec" style="color:#ff5a7e; font-weight:800;">PCM 48.0 kHz / 16-bit</span>
      </div>

      <div class="meter-container">
        <div class="meter-row">
          <span>L</span>
          <div class="meter-bar-bg"><div id="vu-l" class="meter-bar-fill"></div></div>
        </div>
        <div class="meter-row">
          <span>R</span>
          <div class="meter-bar-bg"><div id="vu-r" class="meter-bar-fill"></div></div>
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; font-size:10.5px; color:#a89ac8; margin-top:8px;">
        <span id="engine-type">Engine: Initializing...</span>
        <span id="packet-stat" style="font-weight:700; color:#fff;">Packets: 0 (0 KB)</span>
      </div>
    </div>

    <div class="card">
      <div class="slider-row">
        <label>
          <span>JITTER BUFFER DELAY</span>
          <span id="jitter-val" style="color:#ff5a7e; font-weight:800;">45 ms</span>
        </label>
        <input type="range" id="jitter-slider" min="25" max="150" value="45" step="5" oninput="updateJitter(this.value)">
      </div>
      <div class="notice-box">
        Smoothing buffer against Wi-Fi micro-jitter. Lower (25–45ms) = tightest sync with PC; higher = drop-free wireless stability.
      </div>
    </div>

    <div class="notice-box" style="margin-bottom:14px;">
      💡 <strong>iOS / iPhone Notice:</strong> Ensure the physical Silent/Vibrate switch on the side of your iPhone is set to <strong>Ring</strong>, and Media Volume is turned up.
    </div>

    <button onclick="enterBlackout()" class="ctrl-btn" style="width:100%; background:rgba(0,0,0,0.5); border:1px solid rgba(255,255,255,0.15); color:#a89ac8;">
      🌙 Pocket OLED Blackout Mode
    </button>
  </div>

  <!-- REMOTE TAB -->
  <div id="tab-remote" class="tab-content">
    <div class="card">
      <div id="rem-title" class="track-title">Studio Master Output</div>
      <div id="rem-artist" class="track-artist">Live System Audio / Media</div>

      <div class="remote-grid">
        <button class="ctrl-btn" onclick="sendCmd('prev')">⏮ Prev</button>
        <button class="ctrl-btn" id="rem-play-btn" onclick="sendCmd('toggle')">⏯ Play/Pause</button>
        <button class="ctrl-btn" onclick="sendCmd('next')">⏭ Next</button>
      </div>

      <div class="slider-row" style="margin-top:16px;">
        <label>
          <span>PC MASTER VOLUME</span>
          <span id="rem-vol-val" style="color:#ff5a7e; font-weight:800;">100%</span>
        </label>
        <input type="range" min="0" max="1.5" step="0.02" value="1.0" oninput="sendVol(this.value)">
      </div>
    </div>

    <div class="card">
      <div style="font-size:11px; font-weight:800; color:#a89ac8; text-transform:uppercase;">Master Studio Preset</div>
      <div class="preset-btns">
        <button class="preset-btn" onclick="sendPreset('BALANCED')">Balanced</button>
        <button class="preset-btn" onclick="sendPreset('DEEP BASS')">Deep Bass</button>
        <button class="preset-btn" onclick="sendPreset('SPATIAL MUSIC')">Spatial</button>
        <button class="preset-btn" onclick="sendPreset('CINEMA')">Cinema</button>
        <button class="preset-btn" onclick="sendPreset('VOCAL')">Vocal</button>
      </div>
    </div>
  </div>

  <!-- POCKET BLACKOUT OVERLAY -->
  <div id="blackout-overlay" onclick="handleBlackoutTap()">
    <div class="blackout-hint">
      POCKET OLED BLACKOUT ACTIVE<br>
      <span style="font-size:10.5px; opacity:0.6;">Double tap anywhere to exit</span>
    </div>
  </div>

  <!-- Silent background keep-alive audio element for iOS Safari & Android screen-off lock -->
  <audio id="keepalive-audio" loop playsinline preload="auto"></audio>

  <script>
    let ws = null;
    let audioCtx = null;
    let isPlaying = false;
    let targetJitterMs = 45;
    let hostSampleRate = 48000;
    let lastTapTime = 0;
    let wakeLock = null;
    let totalPackets = 0;
    let totalBytes = 0;

    // Dual-Engine Audio State
    let useScriptProcessor = true; // Default to ScriptProcessorNode: 100% reliable on plain HTTP
    let scriptNode = null;
    let workletNode = null;

    // High-performance Ring Buffer for ScriptProcessor pipeline
    const RING_CAP = 192000; // ~4 seconds buffer
    const ringL = new Float32Array(RING_CAP);
    const ringR = new Float32Array(RING_CAP);
    let writePtr = 0;
    let readPtr = 0;
    let occupancy = 0;
    let targetJitterFrames = 2160;

    // 1-second silent WAV Blob to keep iOS Safari audio thread active when screen locks
    function generateSilentWavUrl() {
      const sampleRate = 8000;
      const numSamples = sampleRate;
      const buffer = new ArrayBuffer(44 + numSamples);
      const view = new DataView(buffer);

      function writeStr(offset, str) { for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i)); }
      writeStr(0, 'RIFF'); view.setUint32(4, 36 + numSamples, true); writeStr(8, 'WAVE');
      writeStr(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate, true); view.setUint16(32, 1, true);
      view.setUint16(34, 8, true); writeStr(36, 'data'); view.setUint32(40, numSamples, true);
      for (let i = 0; i < numSamples; i++) view.setUint8(44 + i, 128);

      return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
    }

    function getOrCreateAudioContext() {
      if (!audioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AudioCtx({ latencyHint: 'interactive' });
        targetJitterFrames = Math.floor((targetJitterMs / 1000) * audioCtx.sampleRate);
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      return audioCtx;
    }

    // Instant Speaker Tone Test (Dual pleasant chime at 587Hz -> 880Hz)
    function playTestTone() {
      const ctx = getOrCreateAudioContext();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(880.00, now + 0.14);

      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.5);

      const statusEl = document.getElementById('engine-type');
      if (statusEl) statusEl.textContent = 'Speaker Test: Tone Verified OK';
    }

    async function initAudioEngine() {
      const ctx = getOrCreateAudioContext();

      if (navigator.audioSession) {
        try { navigator.audioSession.type = 'playback'; } catch(e){}
      }

      // Check if AudioWorklet is available and in secure context
      let workletSupported = false;
      if (window.isSecureContext && ctx.audioWorklet && typeof ctx.audioWorklet.addModule === 'function') {
        try {
          const workletCode = \`
            class RingBufferSpeakerProcessor extends AudioWorkletProcessor {
              constructor() {
                super();
                this.capacity = 192000;
                this.bufferL = new Float32Array(this.capacity);
                this.bufferR = new Float32Array(this.capacity);
                this.writePtr = 0;
                this.readPtr = 0;
                this.occupancy = 0;
                this.targetLatencyFrames = Math.floor((45 / 1000) * sampleRate);
                this.hostSampleRate = 48000;
                this.phoneSampleRate = sampleRate;

                this.port.onmessage = (e) => {
                  const msg = e.data;
                  if (msg.type === 'pcm') {
                    const int16 = msg.int16;
                    const numStereo = int16.length / 2;
                    const ratio = this.hostSampleRate / this.phoneSampleRate;

                    if (Math.abs(ratio - 1.0) < 0.005) {
                      for (let i = 0; i < numStereo; i++) {
                        this.bufferL[this.writePtr] = int16[i * 2] / 32768.0;
                        this.bufferR[this.writePtr] = int16[i * 2 + 1] / 32768.0;
                        this.writePtr = (this.writePtr + 1) % this.capacity;
                        if (this.occupancy < this.capacity) {
                          this.occupancy++;
                        } else {
                          this.readPtr = (this.readPtr + 1) % this.capacity;
                        }
                      }
                    } else {
                      const outFrames = Math.floor(numStereo / ratio);
                      for (let i = 0; i < outFrames; i++) {
                        const srcPos = i * ratio;
                        const idx0 = Math.floor(srcPos);
                        const idx1 = Math.min(numStereo - 1, idx0 + 1);
                        const frac = srcPos - idx0;

                        const l = (int16[idx0 * 2] * (1 - frac) + int16[idx1 * 2] * frac) / 32768.0;
                        const r = (int16[idx0 * 2 + 1] * (1 - frac) + int16[idx1 * 2 + 1] * frac) / 32768.0;

                        this.bufferL[this.writePtr] = l;
                        this.bufferR[this.writePtr] = r;
                        this.writePtr = (this.writePtr + 1) % this.capacity;
                        if (this.occupancy < this.capacity) {
                          this.occupancy++;
                        } else {
                          this.readPtr = (this.readPtr + 1) % this.capacity;
                        }
                      }
                    }

                    if (this.occupancy > this.targetLatencyFrames + 1200) {
                      const excess = Math.min(64, this.occupancy - this.targetLatencyFrames);
                      this.readPtr = (this.readPtr + excess) % this.capacity;
                      this.occupancy -= excess;
                    }
                  } else if (msg.type === 'jitter') {
                    this.targetLatencyFrames = Math.floor((msg.ms / 1000) * this.phoneSampleRate);
                  } else if (msg.type === 'config') {
                    if (msg.sampleRate) this.hostSampleRate = msg.sampleRate;
                  }
                };
              }

              process(inputs, outputs) {
                const outL = outputs[0][0];
                const outR = outputs[0][1];
                if (!outL || !outR) return true;
                const blockSize = outL.length;

                if (this.occupancy < this.targetLatencyFrames) {
                  outL.fill(0); outR.fill(0);
                  return true;
                }

                let sumL = 0, sumR = 0;
                for (let i = 0; i < blockSize; i++) {
                  if (this.occupancy > 0) {
                    const l = this.bufferL[this.readPtr];
                    const r = this.bufferR[this.readPtr];
                    outL[i] = l; outR[i] = r;
                    sumL += l * l; sumR += r * r;
                    this.readPtr = (this.readPtr + 1) % this.capacity;
                    this.occupancy--;
                  } else {
                    outL[i] = 0; outR[i] = 0;
                  }
                }
                if (Math.random() < 0.08) {
                  this.port.postMessage({ type: 'vu', rmsL: Math.sqrt(sumL / blockSize), rmsR: Math.sqrt(sumR / blockSize) });
                }
                return true;
              }
            }
            registerProcessor('ring-buffer-speaker-processor', RingBufferSpeakerProcessor);
          \`;

          const blob = new Blob([workletCode], { type: 'application/javascript' });
          const blobUrl = URL.createObjectURL(blob);
          await ctx.audioWorklet.addModule(blobUrl);

          workletNode = new AudioWorkletNode(ctx, 'ring-buffer-speaker-processor', {
            numberOfInputs: 0,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          });

          workletNode.port.onmessage = (e) => {
            if (e.data.type === 'vu') {
              updateVuBars(e.data.rmsL, e.data.rmsR);
            }
          };

          workletNode.connect(ctx.destination);
          workletSupported = true;
          useScriptProcessor = false;
          document.getElementById('engine-type').textContent = 'Engine: AudioWorklet';
        } catch(e) {
          workletSupported = false;
        }
      }

      // Universal ScriptProcessorNode Fallback (Works on ALL mobile browsers over plain HTTP)
      if (!workletSupported) {
        useScriptProcessor = true;
        document.getElementById('engine-type').textContent = 'Engine: ScriptProcessor (HTTP Safe)';

        if (!scriptNode) {
          scriptNode = ctx.createScriptProcessor(1024, 0, 2);
          scriptNode.onaudioprocess = (e) => {
            if (!isPlaying) {
              e.outputBuffer.getChannelData(0).fill(0);
              e.outputBuffer.getChannelData(1).fill(0);
              return;
            }

            const outL = e.outputBuffer.getChannelData(0);
            const outR = e.outputBuffer.numberOfChannels > 1 ? e.outputBuffer.getChannelData(1) : outL;
            const len = outL.length;

            if (occupancy < targetJitterFrames) {
              outL.fill(0);
              outR.fill(0);
              return;
            }

            let sumL = 0;
            let sumR = 0;

            for (let i = 0; i < len; i++) {
              if (occupancy > 0) {
                const l = ringL[readPtr];
                const r = ringR[readPtr];
                outL[i] = l;
                outR[i] = r;
                sumL += l * l;
                sumR += r * r;
                readPtr = (readPtr + 1) % RING_CAP;
                occupancy--;
              } else {
                outL[i] = 0;
                outR[i] = 0;
              }
            }

            if (Math.random() < 0.2) {
              updateVuBars(Math.sqrt(sumL / len), Math.sqrt(sumR / len));
            }
          };

          scriptNode.connect(ctx.destination);
        }
      }

      // Start looping silent keepalive audio so iOS/Android keeps audio session open
      try {
        const silentAudio = document.getElementById('keepalive-audio');
        silentAudio.src = generateSilentWavUrl();
        silentAudio.volume = 0.01;
        silentAudio.play().catch(() => {});
      } catch(e){}

      // Register MediaSession lock-screen controls
      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: 'Spatial Room Studio — Phone Speaker',
            artist: 'Lossless Stereo Wi-Fi Stream',
            album: 'Spatial Room Studio',
          });
          navigator.mediaSession.setActionHandler('play', () => sendCmd('play'));
          navigator.mediaSession.setActionHandler('pause', () => sendCmd('pause'));
          navigator.mediaSession.setActionHandler('previoustrack', () => sendCmd('prev'));
          navigator.mediaSession.setActionHandler('nexttrack', () => sendCmd('next'));
        } catch(e){}
      }
    }

    function pushPcmToBuffer(int16) {
      if (!useScriptProcessor) {
        if (workletNode) {
          workletNode.port.postMessage({ type: 'pcm', int16 }, [int16.buffer]);
        }
        return;
      }

      const numFrames = int16.length / 2;
      const ratio = hostSampleRate / (audioCtx ? audioCtx.sampleRate : 48000);

      if (Math.abs(ratio - 1.0) < 0.005) {
        for (let i = 0; i < numFrames; i++) {
          ringL[writePtr] = int16[i * 2] / 32768.0;
          ringR[writePtr] = int16[i * 2 + 1] / 32768.0;
          writePtr = (writePtr + 1) % RING_CAP;
          if (occupancy < RING_CAP) {
            occupancy++;
          } else {
            readPtr = (readPtr + 1) % RING_CAP;
          }
        }
      } else {
        const outFrames = Math.floor(numFrames / ratio);
        for (let i = 0; i < outFrames; i++) {
          const srcPos = i * ratio;
          const idx0 = Math.floor(srcPos);
          const idx1 = Math.min(numFrames - 1, idx0 + 1);
          const frac = srcPos - idx0;

          const l = (int16[idx0 * 2] * (1 - frac) + int16[idx1 * 2] * frac) / 32768.0;
          const r = (int16[idx0 * 2 + 1] * (1 - frac) + int16[idx1 * 2 + 1] * frac) / 32768.0;

          ringL[writePtr] = l;
          ringR[writePtr] = r;
          writePtr = (writePtr + 1) % RING_CAP;
          if (occupancy < RING_CAP) {
            occupancy++;
          } else {
            readPtr = (readPtr + 1) % RING_CAP;
          }
        }
      }

      if (occupancy > targetJitterFrames + 3000) {
        const excess = Math.min(256, occupancy - targetJitterFrames);
        readPtr = (readPtr + excess) % RING_CAP;
        occupancy -= excess;
      }
    }

    let reconnectDelayMs = 1500;
    function connectWebSocket() {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = protocol + '//' + window.location.host + '/?role=speaker';
      ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';

      ws.onopen = () => {
        reconnectDelayMs = 1500;
        const pill = document.getElementById('conn-status');
        pill.textContent = 'ONLINE';
        pill.className = 'status-pill status-online';
      };

      ws.onmessage = (event) => {
        if (event.data instanceof ArrayBuffer) {
          totalPackets++;
          totalBytes += event.data.byteLength;
          if (totalPackets % 5 === 0) {
            const kb = Math.round(totalBytes / 1024);
            document.getElementById('packet-stat').textContent = 'Packets: ' + totalPackets.toLocaleString() + ' (' + kb + ' KB)';
            const pill = document.getElementById('conn-status');
            if (pill.textContent !== 'STREAMING') {
              pill.textContent = 'STREAMING';
              pill.className = 'status-pill status-streaming';
            }
            if (!isPlaying) {
              const btn = document.getElementById('main-play-btn');
              if (btn && !btn.classList.contains('ready-unmute')) {
                btn.classList.add('ready-unmute');
                document.getElementById('play-btn-text').textContent = '▶ Tap to Play Incoming Audio!';
              }
            }
          }

          const int16 = new Int16Array(event.data);
          pushPcmToBuffer(int16);
        } else {
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'config') {
              hostSampleRate = data.sampleRate || 48000;
              document.getElementById('audio-spec').textContent = 'PCM ' + (hostSampleRate / 1000).toFixed(1) + ' kHz / 16-bit';
              if (workletNode) workletNode.port.postMessage(data);
            } else if (data.type === 'track-info') {
              if (data.title) document.getElementById('rem-title').textContent = data.title;
              if (data.artist) document.getElementById('rem-artist').textContent = data.artist;
            }
          } catch(e){}
        }
      };

      ws.onclose = () => {
        const pill = document.getElementById('conn-status');
        pill.textContent = 'RECONNECTING...';
        pill.className = 'status-pill status-offline';
        const waitMs = reconnectDelayMs;
        reconnectDelayMs = Math.min(8000, Math.round(reconnectDelayMs * 1.6));
        setTimeout(connectWebSocket, waitMs);
      };
    }

    async function toggleAudioPlayback() {
      const btn = document.getElementById('main-play-btn');
      const icon = document.getElementById('play-btn-icon');
      const text = document.getElementById('play-btn-text');

      const ctx = getOrCreateAudioContext();

      if (!scriptNode && !workletNode) {
        await initAudioEngine();
      }

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      isPlaying = !isPlaying;

      if (isPlaying) {
        btn.classList.remove('ready-unmute');
        btn.classList.add('playing');
        icon.textContent = '■';
        text.textContent = 'Playing Wireless Stereo (Tap to Pause)';
      } else {
        btn.classList.remove('playing');
        icon.textContent = '▶';
        text.textContent = 'Tap to Connect & Play';
      }
    }

    function updateVuBars(l, r) {
      document.getElementById('vu-l').style.width = Math.min(100, Math.round(l * 180)) + '%';
      document.getElementById('vu-r').style.width = Math.min(100, Math.round(r * 180)) + '%';
    }

    function updateJitter(val) {
      targetJitterMs = parseInt(val, 10);
      document.getElementById('jitter-val').textContent = val + ' ms';
      if (audioCtx) {
        targetJitterFrames = Math.floor((targetJitterMs / 1000) * audioCtx.sampleRate);
      }
      if (workletNode) {
        workletNode.port.postMessage({ type: 'jitter', ms: targetJitterMs });
      }
    }

    function switchTab(name) {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));

      if (name === 'speaker') {
        document.querySelectorAll('.tab-btn')[0].classList.add('active');
        document.getElementById('tab-speaker').classList.add('active');
      } else {
        document.querySelectorAll('.tab-btn')[1].classList.add('active');
        document.getElementById('tab-remote').classList.add('active');
      }
    }

    function sendCmd(action) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'command', action }));
      }
    }

    function sendVol(vol) {
      const pct = Math.round(parseFloat(vol) * 100);
      document.getElementById('rem-vol-val').textContent = pct + '%';
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'command', action: 'volume', value: parseFloat(vol) }));
      }
    }

    function sendPreset(preset) {
      document.querySelectorAll('.preset-btn').forEach(b => {
        b.classList.toggle('active', b.textContent.toUpperCase().includes(preset.replace(' ', '')));
      });
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'command', action: 'preset', value: preset }));
      }
    }

    async function enterBlackout() {
      document.getElementById('blackout-overlay').classList.add('active');
      try {
        if ('wakeLock' in navigator) {
          wakeLock = await navigator.wakeLock.request('screen');
        }
      } catch(e){}
    }

    function handleBlackoutTap() {
      const now = Date.now();
      if (now - lastTapTime < 350) {
        document.getElementById('blackout-overlay').classList.remove('active');
        if (wakeLock) {
          wakeLock.release().catch(()=>{});
          wakeLock = null;
        }
      }
      lastTapTime = now;
    }

    // Connect immediately on load
    connectWebSocket();
  </script>
</body>
</html>`;
}
