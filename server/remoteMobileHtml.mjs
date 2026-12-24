export function getRemoteMobileHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Spatial Room Studio • Phone Swarm</title>
  <style>
    :root {
      --bg: #0e131b;
      --card: rgba(24, 33, 47, 0.86);
      --border: rgba(255, 255, 255, 0.14);
      --cyan: #2ee6ff;
      --blue: #315efb;
      --text: #f1f5f9;
      --muted: #94a3b8;
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at 15% 10%, rgba(49, 94, 251, 0.25), transparent 55%), linear-gradient(180deg, #0e131b, #151e2c);
      color: var(--text);
      padding: 14px;
      transition: background-color 60ms linear;
    }
    .wrap { max-width: 460px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 22px;
      padding: 14px;
      box-shadow: 0 18px 36px rgba(0, 0, 0, 0.45);
    }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .badge {
      font-size: 10px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;
      padding: 4px 10px; border-radius: 999px; border: 1px solid rgba(46, 230, 255, 0.4);
      background: rgba(46, 230, 255, 0.14); color: var(--cyan);
    }
    .tabs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .tab-btn {
      border: 1px solid var(--border); background: rgba(255,255,255,0.05); color: var(--muted);
      padding: 10px 6px; border-radius: 14px; font-size: 11px; font-weight: 700; cursor: pointer;
    }
    .tab-btn.active {
      background: linear-gradient(135deg, #2d5bff, #1f44d8); color: #fff;
      border-color: rgba(46, 230, 255, 0.65); box-shadow: 0 0 16px rgba(46, 230, 255, 0.25);
    }
    .hidden { display: none !important; }
    button.pill {
      border: 1px solid var(--border); background: rgba(255,255,255,0.07); color: #fff;
      padding: 10px 14px; border-radius: 999px; font-size: 12px; font-weight: 700; cursor: pointer;
    }
    button.pill.primary { background: linear-gradient(135deg, #2d5bff, #1d4ed8); border-color: var(--cyan); }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      border: 1px solid var(--border); background: rgba(255,255,255,0.06); color: #e2e8f0;
      padding: 7px 11px; border-radius: 999px; font-size: 11px; font-weight: 700; cursor: pointer;
    }
    .chip.active { background: #315efb; border-color: var(--cyan); color: #fff; }
    input[type="range"] { width: 100%; accent-color: #2ee6ff; }
    input.pin-input {
      width: 140px; text-align: center; letter-spacing: 0.35em; font-size: 22px; font-weight: 800;
      padding: 10px; border-radius: 14px; border: 1px solid rgba(46,230,255,0.5);
      background: #0b1018; color: #2ee6ff; outline: none;
    }
    #strobeCanvas {
      width: 100%; height: 180px; border-radius: 18px; border: 1px solid var(--border);
      background: #080c12; display: flex; flex-direction: column; align-items: center; justify-content: center;
      transition: background-color 50ms linear, box-shadow 50ms linear;
    }
    .title { font-size: 15px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sub { font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card row">
      <div>
        <div style="font-size:13px;font-weight:900;letter-spacing:0.04em;">SPATIAL ROOM STUDIO</div>
        <div class="sub" id="connText">Enter 4-Digit Session PIN</div>
      </div>
      <span class="badge" id="statusBadge">OFFLINE</span>
    </div>

    <!-- PIN Auth Screen -->
    <div id="pinCard" class="card" style="text-align:center;display:flex;flex-direction:column;align-items:center;gap:12px;">
      <div style="font-size:13px;font-weight:700;">Security Session PIN</div>
      <div class="sub">Read the 4-digit PIN displayed in Phone Swarm (QR)</div>
      <input id="pinInput" class="pin-input" type="tel" maxlength="4" placeholder="0000" />
      <button id="connectBtn" class="pill primary" style="width:180px;">Connect Swarm</button>
      <div id="pinErr" style="font-size:11px;color:#fb7185;min-height:14px;"></div>
    </div>

    <!-- Main 3-Tab Swarm Console -->
    <div id="mainApp" class="hidden" style="display:flex;flex-direction:column;gap:12px;">
      <div class="tabs">
        <button class="tab-btn active" data-tab="remote">Studio Remote</button>
        <button class="tab-btn" data-tab="speaker">3rd Speaker</button>
        <button class="tab-btn" data-tab="strobe">Beat Strobe</button>
      </div>

      <!-- TAB 1: STUDIO REMOTE -->
      <div id="tab-remote" style="display:flex;flex-direction:column;gap:12px;">
        <div class="card" style="display:flex;flex-direction:column;gap:12px;">
          <div class="row">
            <img id="coverImg" src="" alt="" style="width:52px;height:52px;border-radius:12px;object-fit:cover;background:#1e293b;flex-shrink:0;" />
            <div style="min-width:0;flex:1;">
              <div class="title" id="trackTitle">Waiting for host track...</div>
              <div class="sub" id="trackArtist">Spatial Room Studio</div>
            </div>
          </div>
          <div class="row" style="justify-content:center;gap:14px;">
            <button class="pill" onclick="sendCmd({type:'prev'})">Prev</button>
            <button class="pill primary" id="playBtn" onclick="sendCmd({type:'play-pause'})" style="min-width:110px;">Play / Pause</button>
            <button class="pill" onclick="sendCmd({type:'next'})">Next</button>
          </div>
        </div>

        <div class="card" style="display:flex;flex-direction:column;gap:10px;">
          <div class="row"><span style="font-size:11px;font-weight:700;">AUX Volume</span><span id="auxVal" style="font-size:11px;color:#2ee6ff;">100%</span></div>
          <input id="auxSlider" type="range" min="0" max="150" value="100" oninput="onAuxVol(this.value)" />
          <div class="row"><span style="font-size:11px;font-weight:700;">Bluetooth Volume</span><span id="btVal" style="font-size:11px;color:#2ee6ff;">100%</span></div>
          <input id="btSlider" type="range" min="0" max="150" value="100" oninput="onBtVol(this.value)" />
        </div>

        <div class="card" style="display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#94a3b8;">EQ Presets</div>
          <div class="chips" id="eqChips"></div>
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#94a3b8;margin-top:6px;">Vibe Auto DJ</div>
          <div class="chips" id="vibeChips"></div>
        </div>
      </div>

      <!-- TAB 2: 3RD WIRELESS SPEAKER -->
      <div id="tab-speaker" class="hidden" style="display:flex;flex-direction:column;gap:12px;">
        <div class="card" style="display:flex;flex-direction:column;gap:12px;">
          <div class="row">
            <div>
              <div style="font-size:13px;font-weight:800;">3rd Wireless Speaker (Beta)</div>
              <div class="sub">24 kHz live LAN stream via Web Audio</div>
            </div>
            <button id="speakerToggleBtn" class="pill primary" onclick="togglePhoneAudio()">Start Speaker</button>
          </div>
          <div>
            <div class="row"><span style="font-size:11px;font-weight:700;">Sync Delay Offset</span><span id="offsetLbl" style="font-size:11px;color:#2ee6ff;">0 ms</span></div>
            <input id="offsetSlider" type="range" min="-300" max="300" step="5" value="0" oninput="setSyncOffset(this.value)" />
          </div>
          <div>
            <div style="font-size:11px;font-weight:700;margin-bottom:6px;">Stem Mode</div>
            <div class="chips">
              <button class="chip active" data-stem="full" onclick="setStemMode('full', this)">Full Mix</button>
              <button class="chip" data-stem="vocals" onclick="setStemMode('vocals', this)">Vocals Only</button>
              <button class="chip" data-stem="ambient" onclick="setStemMode('ambient', this)">Ambient Only</button>
            </div>
          </div>
        </div>
      </div>

      <!-- TAB 3: BEAT STROBE SYNC -->
      <div id="tab-strobe" class="hidden" style="display:flex;flex-direction:column;gap:12px;">
        <div class="card" style="display:flex;flex-direction:column;gap:12px;">
          <div class="row">
            <div>
              <div style="font-size:13px;font-weight:800;">20 Hz Beat Strobe Sync</div>
              <div class="sub">Pulses display + optional camera torch on bass</div>
            </div>
            <button id="strobeBtn" class="pill primary" onclick="toggleStrobe()">Enable Strobe</button>
          </div>
          <div id="strobeCanvas">
            <div style="font-size:16px;font-weight:900;letter-spacing:0.08em;" id="strobeLabel">STANDBY</div>
            <div class="sub">Sub-bass locked pulse</div>
          </div>
          <button id="torchBtn" class="pill" onclick="toggleTorch()">Flashlight Torch: Off</button>
        </div>
      </div>
    </div>
  </div>

  <script>
    const EQ_LIST = ['Flat', 'Bass Boost', 'Deep Bass', 'Vocal', 'Electronic', 'Cinematic'];
    const VIBES = [
      { id: 'gym-hard-bass', label: 'Gym Hard Bass' },
      { id: 'late-night-drive', label: 'Late Night Drive' },
      { id: 'deep-study-focus', label: 'Deep Study Focus' },
      { id: 'party-dual-bass', label: 'Party Dual Bass' },
      { id: 'cinema-8d-chill', label: 'Cinema 8D Chill' }
    ];

    let ws = null;
    let audioCtx = null;
    let audioEnabled = false;
    let strobeEnabled = false;
    let syncOffsetMs = 0;
    let nextPlayTime = 0;
    let torchTrack = null;
    let torchOn = false;

    const eqChips = document.getElementById('eqChips');
    EQ_LIST.forEach((name) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.textContent = name;
      b.onclick = () => sendCmd({ type: 'set-eq', preset: name });
      eqChips.appendChild(b);
    });

    const vibeChips = document.getElementById('vibeChips');
    VIBES.forEach((v) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.textContent = v.label;
      b.onclick = () => sendCmd({ type: 'set-vibe', moodId: v.id });
      vibeChips.appendChild(b);
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll('.tab-btn').forEach((x) => x.classList.remove('active'));
        btn.classList.add('active');
        ['remote', 'speaker', 'strobe'].forEach((id) => {
          document.getElementById('tab-' + id).classList.toggle('hidden', id !== btn.dataset.tab);
        });
      };
    });

    function sendCmd(cmd) {
      if (ws && ws.readyState === 1) {
        const { type: action, ...rest } = cmd;
        ws.send(JSON.stringify({ type: 'cmd', action, ...rest }));
      }
    }
    function onAuxVol(v) {
      document.getElementById('auxVal').textContent = v + '%';
      sendCmd({ type: 'set-aux-vol', volume: Number(v) / 100 });
    }
    function onBtVol(v) {
      document.getElementById('btVal').textContent = v + '%';
      sendCmd({ type: 'set-bt-vol', volume: Number(v) / 100 });
    }
    function setSyncOffset(v) {
      syncOffsetMs = Number(v);
      document.getElementById('offsetLbl').textContent = (syncOffsetMs > 0 ? '+' : '') + syncOffsetMs + ' ms';
    }
    function setStemMode(mode, el) {
      document.querySelectorAll('[data-stem]').forEach((x) => x.classList.remove('active'));
      el.classList.add('active');
      sendCmd({ type: 'set-stem-mode', mode });
    }

    function togglePhoneAudio() {
      audioEnabled = !audioEnabled;
      if (audioEnabled) {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
        if (audioCtx.state === 'suspended') audioCtx.resume();
        nextPlayTime = audioCtx.currentTime + 0.09 + Math.max(0, syncOffsetMs) / 1000;
      }
      document.getElementById('speakerToggleBtn').textContent = audioEnabled ? 'Stop Speaker' : 'Start Speaker';
      sendCmd({ type: 'phone-caps', audio: audioEnabled, strobe: strobeEnabled });
    }

    function toggleStrobe() {
      strobeEnabled = !strobeEnabled;
      document.getElementById('strobeBtn').textContent = strobeEnabled ? 'Disable Strobe' : 'Enable Strobe';
      if (!strobeEnabled) {
        document.getElementById('strobeCanvas').style.backgroundColor = '#080c12';
        document.getElementById('strobeLabel').textContent = 'STANDBY';
      }
      sendCmd({ type: 'phone-caps', audio: audioEnabled, strobe: strobeEnabled });
    }

    async function toggleTorch() {
      const btn = document.getElementById('torchBtn');
      try {
        if (!torchOn) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
          torchTrack = stream.getVideoTracks()[0];
          await torchTrack.applyConstraints({ advanced: [{ torch: true }] });
          torchOn = true;
          btn.textContent = 'Flashlight Torch: ON';
        } else {
          if (torchTrack) { torchTrack.stop(); torchTrack = null; }
          torchOn = false;
          btn.textContent = 'Flashlight Torch: Off';
        }
      } catch {
        btn.textContent = 'Torch Not Supported';
      }
    }

    function handleAudioPacket(buf) {
      if (!audioEnabled || !audioCtx) return;
      const pcm = new Int16Array(buf, 2);
      const ab = audioCtx.createBuffer(1, pcm.length, 24000);
      const ch = ab.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 32768;
      const src = audioCtx.createBufferSource();
      src.buffer = ab;
      src.connect(audioCtx.destination);
      const minStart = audioCtx.currentTime + Math.max(0.02, 0.08 + syncOffsetMs / 1000);
      if (nextPlayTime < minStart - 0.12 || nextPlayTime > minStart + 0.45) {
        nextPlayTime = minStart;
      }
      src.start(nextPlayTime);
      nextPlayTime += ab.duration;
    }

    function handleStrobePacket(u8) {
      if (!strobeEnabled) return;
      const level = u8[1] / 255;
      const isDrop = u8[2] === 1;
      const box = document.getElementById('strobeCanvas');
      const alpha = Math.min(0.95, level * (isDrop ? 1.0 : 0.75));
      box.style.backgroundColor = isDrop
        ? 'rgba(46, 230, 255, ' + alpha.toFixed(2) + ')'
        : 'rgba(124, 77, 255, ' + alpha.toFixed(2) + ')';
      document.getElementById('strobeLabel').textContent = isDrop ? 'DROP HIT' : level > 0.35 ? 'BASS PULSE' : 'SYNCED';
    }

    function connectSwarm(pin) {
      document.getElementById('pinErr').textContent = '';
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(proto + '//' + location.host + '/api/remote/ws?role=phone&pin=' + encodeURIComponent(pin));
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => {
        sessionStorage.setItem('swarm_pin', pin);
      };
      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') {
          const u8 = new Uint8Array(ev.data);
          if (u8.length >= 4 && u8[0] === 0x53) handleStrobePacket(u8);
          else if (u8.length > 4 && u8[0] === 0x41) handleAudioPacket(ev.data);
          return;
        }
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'auth-ok') {
            document.getElementById('pinCard').classList.add('hidden');
            document.getElementById('mainApp').classList.remove('hidden');
            document.getElementById('statusBadge').textContent = 'CONNECTED';
            document.getElementById('connText').textContent = 'LAN Studio Link Active';
          } else if (msg.type === 'auth-error') {
            document.getElementById('pinErr').textContent = msg.message || 'Invalid PIN';
          } else if (msg.type === 'host-state') {
            if (msg.title) document.getElementById('trackTitle').textContent = msg.title;
            if (msg.artist) document.getElementById('trackArtist').textContent = msg.artist;
            if (msg.cover) document.getElementById('coverImg').src = msg.cover;
            if (typeof msg.auxVolume === 'number') {
              const v = Math.round(msg.auxVolume * 100);
              document.getElementById('auxSlider').value = v;
              document.getElementById('auxVal').textContent = v + '%';
            }
            if (typeof msg.btVolume === 'number') {
              const v = Math.round(msg.btVolume * 100);
              document.getElementById('btSlider').value = v;
              document.getElementById('btVal').textContent = v + '%';
            }
          }
        } catch {}
      };
      ws.onclose = () => {
        document.getElementById('statusBadge').textContent = 'DISCONNECTED';
      };
    }

    document.getElementById('connectBtn').onclick = () => {
      const pin = document.getElementById('pinInput').value.trim();
      if (pin.length !== 4) {
        document.getElementById('pinErr').textContent = 'Enter 4-digit numeric PIN.';
        return;
      }
      connectSwarm(pin);
    };

    const qPin = new URLSearchParams(location.search).get('pin') || sessionStorage.getItem('swarm_pin');
    if (qPin && qPin.length === 4) {
      document.getElementById('pinInput').value = qPin;
    }
  </script>
</body>
</html>`;
}
