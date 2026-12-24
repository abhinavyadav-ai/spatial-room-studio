# Spatial Room Studio

![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20%7C%20Android%20(Companion)-0078D4?style=flat-square)
![Stack](https://img.shields.io/badge/stack-Electron%20%7C%20React%20%7C%20TypeScript%20%7C%20Node.js%20%7C%20Python-7C4DFF?style=flat-square)
![License](https://img.shields.io/badge/license-MIT-10B981?style=flat-square)

Desktop high-fidelity spatial audio workstation, real-time Web Audio DSP engine, and Windows WASAPI Dual Speaker (Wired AUX + Wireless Bluetooth) router built with **Electron**, **React + TypeScript**, **Node.js**, and **Python**.

---

## Screenshots

| Home & Trending | Audio Studio (EQ & DSP) | Cinema Lounge |
| :---: | :---: | :---: |
| ![Home](docs/screenshots/home.jpg) | ![Audio Studio](docs/screenshots/studio.jpg) | ![Cinema Lounge](docs/screenshots/cinema-lounge.jpg) |

<p align="center">
  <img src="docs/screenshots/cinema-carousel.png" alt="Cinema Carousel" width="760" />
</p>

---

## Features

- **Real-Time Web Audio DSP Chain (`src/audio/AudioEngine.ts`)**:
  - 10-band Graphic EQ, Parametric EQ, Smart Bass, Treble Air, Vocal Clarity, Tube Warmth (`WaveShaperNode` soft saturation), Lossless Clarity mastering, and Ultra Fidelity X presets.
  - Adaptive digital headroom management with a transparent output limiter and instant **Pure Audio** / **Direct Safe Mode** DSP bypass.
- **Spatial Audio & 3D Room Acoustics**:
  - 120 Hz Linkwitz-Riley crossover, Virtual Surround, Convolution Reverb, 8D Binaural Panner, interactive Three.js speaker/room stage (`Room3DCanvas.tsx`), and acoustic calibration (`CalibrationPage.tsx`).
- **Windows WASAPI Dual Speaker Routing & Stem Matrix (`server/dual_audio_engine.py`, `server/stem_router_dsp.py`)**:
  - Simultaneous Wired AUX + Wireless Bluetooth output with per-device volume, independent delay/lip-sync offset tuning, drift compensation, and real-time Linkwitz-Riley + Mid/Side **Vocal / Instrument / Bass** per-speaker routing.
- **Local Lossless Playback, 4-Stem Mixer & System Loopback**:
  - Direct playback of local FLAC, WAV, MP3, and M4A files with header parsing (`src/utils/metadata/trackMetadata.ts`), real-time 4-Stem mixer (plus optional offline Demucs separation), and Windows WASAPI loopback capture via `PyAudioWPatch`.
- **Stream Resolver, LRU Cache & Live Telemetry (`server/api.mjs`, `server/yt_resolver_worker.py`)**:
  - Persistent Python `yt-dlp` resolver prioritizing highest-bitrate audio streams (`Opus 251` / `M4A 140`), `2 GB` LRU disk cache with `206 Partial Content` range streaming, `GET /api/yt/resolve` format telemetry, and live buffer/latency/source quality diagnostics in **Audio Health**.
- **Minimalist Cinema Lounge (`AmbientCinemaMode.tsx`)**:
  - Matte-dark 5-card carousel, optional synced lyrics overlay, up-next queue drawer, and ref-driven scrub bar.
- **LAN Phone Remote & Optional Android APK (`capacitor.config.ts`)**:
  - Control playback or stream over LAN via `/remote` & `/phone`, or build an Android Capacitor APK with configurable **PC Companion Server URL** in Settings.

---

## Tech Stack & Project Structure

- **Frontend / Renderer**: React 19, TypeScript, Tailwind CSS v4, Zustand, Three.js / `@react-three/fiber`
- **Desktop Runtime**: Electron + Vite (`vite-plugin-electron`)
- **Backend & Real-Time DSP**: Node.js (`server/api.mjs`), Python (`yt-dlp`, `numpy`, `scipy`, `sounddevice`, `PyAudioWPatch`), `ffmpeg`

```text
spatial-room-studio/
├── electron/                  # Electron main process, preload, tray & lyrics window
├── server/                    # Node streaming proxy, phone bridges & Python DSP/resolver workers
│   ├── api.mjs                # HTTP/WS media server, LRU cache & process supervisor
│   ├── dual_audio_engine.py   # WASAPI Dual Speaker engine & loopback server
│   ├── stem_router_dsp.py     # Real-time Float32 Vocal/Instrument/Bass DSP matrix
│   └── yt_resolver_worker.py  # Persistent warm yt-dlp resolver
├── backend/                   # Legacy/auxiliary calibration & separation modules
├── src/
│   ├── audio/                 # Web Audio DSP modules, PlaybackManager & UltraFidelity
│   ├── components/            # UI controls, visualizers, 3D canvas & layout shells
│   ├── pages/                 # App views (Home, Studio, Spatial, Room & Sync, Cinema, Settings)
│   ├── services/              # API, loopback, native dual & phone swarm clients
│   ├── stores/                # Zustand state stores
│   └── utils/                 # Metadata parser, backend URL resolver & perf helpers
├── scripts/                   # Server bundler, Android APK builder & setup/start helpers
├── tests/                     # Vitest & Python unittest suites
├── capacitor.config.ts        # Optional Capacitor Android configuration
├── requirements.txt           # Python dependencies
└── package.json               # Node dependencies & build scripts
```

---

## Prerequisites

- **Node.js** `v20+` (verified on `v25.6.0`) and **npm**
- **Python** `3.10+` (verified on `Python 3.14.3`) with `pip`
- **`ffmpeg`** installed and available on your system `PATH` (used by Dual Audio FFmpeg decode, local legacy-codec decode streaming, and 4-stem WAV prep)
- **Windows 10 / 11** (required for WASAPI Dual Speaker, System Audio WASAPI loopback, and Electron Windows installer packaging)
- *(Optional, Android APK builds only)* Android Studio / JDK 21 + Android SDK (`platforms/android-36`, `build-tools`)

---

## Quick Start (Run from Source)

### Option A — Automated Windows Setup
Double-click or run from PowerShell / Command Prompt:

```bat
scripts\setup.bat
scripts\start.bat
```

### Option B — Manual Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com/<GITHUB_USERNAME>/spatial-room-studio.git
   cd spatial-room-studio
   ```

2. **Install Node.js dependencies**
   ```bash
   npm install
   ```

3. **Create a Python virtual environment and install Python packages**
   ```bash
   python -m venv .venv
   # Windows PowerShell:
   .venv\Scripts\Activate.ps1
   # Windows CMD: .venv\Scripts\activate.bat
   pip install -r requirements.txt
   ```

4. ***(Optional)* Configure environment overrides**
   Copy `.env.example` to `.env` only if you want custom ports, Python path, or cache folders.

5. **Run in development mode** (starts Node API server + Vite + Electron):
   ```bash
   npm run dev
   ```

### Build & Packaging Scripts

```bash
npm run typecheck         # TypeScript check (tsc -b)
npm run lint              # Oxlint check
npm test                  # Vitest suite
npm run build             # Build frontend (dist/), Electron (dist-electron/), and server (build-server/api.cjs)
npm run electron:build    # Build Windows NSIS installer into release/
npm run android:apk       # (Optional) Sync & assemble Android debug APK into release/
```

Run Python DSP verification tests:
```bash
python -m py_compile server/dual_audio_engine.py server/stem_router_dsp.py server/yt_resolver_worker.py
python -m unittest tests/test_stem_router_dsp.py tests/test_fidelity_dsp.py tests/test_pcm_transport.py -v
```

---

## Download & Use (For Non-Developers)

Once binaries are published, download the latest Windows installer (`Spatial Room Studio Setup *.exe`) from the repository's **GitHub Releases** tab and run it cleanly.

---

## Troubleshooting

- **Python / Dual Audio unavailable**: Ensure Python (`3.10+`) is on `PATH` (or inside `.venv\`) and `pip install -r requirements.txt` succeeded (`numpy`, `scipy`, `sounddevice`, `yt-dlp`, and `PyAudioWPatch` on Windows).
- **`ffmpeg` missing**: Install FFmpeg (`winget install Gyan.FFmpeg` on Windows), restart your terminal/app, and verify `ffmpeg -version` works.
- **Bluetooth + AUX echo or latency mismatch**: Open **Room & Sync**, leave the wireless Bluetooth delay at `0 ms`, and adjust the wired AUX delay slider (`~120–220 ms` typical) using the sync click test until both speakers align.
- **Clearing temporary stream cache or logs**: Clear stream caches from **Settings** (`Clear Temporary Audio Cache`) or delete `%APPDATA%\SpatialRoomStudio\audio_cache` on Windows.

---

## Disclaimer

This software is provided for local audio processing, acoustic experimentation, and personal playback workflows. Users are solely responsible for complying with applicable copyright laws and the Terms of Service of any third-party media platforms accessed with their own tools or network connections.

---

## License

Licensed under the [MIT License](LICENSE).
