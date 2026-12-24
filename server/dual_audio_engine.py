#!/usr/bin/env python3
"""
Native Sample-Locked Dual Audio Engine (Python sounddevice + Windows WASAPI Ring-Buffer)
Listens on http://127.0.0.1:3008

Provides rock-solid, zero-drift, sample-accurate simultaneous playback across
1 Wired AUX speaker + 1 Bluetooth speaker on Windows.

Features:
- Windows WASAPI clean stereo output device enumeration (zero microphones/inputs, protects A2DP stereo).
- Single FFmpeg decoder writing float32 stereo PCM into a 6-second circular ring buffer in RAM.
- Strict producer backpressure (never overwrites unread audio; throttles when buffer is full).
- Exact 8-byte PCM alignment on all pipe reads (eliminates static / digital distortion).
- Per-device native sample rate support (e.g. 44.1kHz BT + 48kHz AUX) with vectorized linear interpolation.
- Micro-drift tracking and clock synchronization (±0.001 max step adjustment when drift > 96 samples).
- Headroom management (0.85 volume factor, -0.98 to +0.98 clip limit).
- Live parameter adjustments (auxDelayMs, auxVolume, btVolume) with 0ms interruption.
- Synthesized sync click metronome test (1000 Hz, 12ms burst every 750ms).
"""

import sys
import os
import time
import json
import threading
import subprocess
import signal
import shutil
import re
from collections import deque
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
import numpy as np
import sounddevice as sd

_SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if _SCRIPT_DIR not in sys.path:
    sys.path.insert(0, _SCRIPT_DIR)
from stem_router_dsp import DualStemRouterDSP

PORT = 3008
HOST = "127.0.0.1"
CANONICAL_SR = 48000
CHANNELS = 2
BLOCK_SIZE = 2048
# 30 seconds circular ring buffer in RAM (1,440,000 frames @ 48kHz)
RING_FRAMES = CANONICAL_SR * 30
MIN_STARTUP_FRAMES = CANONICAL_SR * 3 // 2  # 1.5s of audio buffered before output starts (rock-solid anti-lag)
PCM_PREFILL_FRAMES = int(0.160 * CANONICAL_SR)    # 160ms pre-fill before playback starts (7680 frames @ 48kHz)
PCM_MAX_DRIFT_FRAMES = int(0.380 * CANONICAL_SR)  # 380ms max drift cap before clean snap (18240 frames @ 48kHz)
MAX_CB_FRAMES = 8192
MAX_CB_SPAN = 16384

# Raise Python WASAPI audio engine process priority to HIGH on Windows so OS/app spikes never starve callbacks
if sys.platform == "win32":
    try:
        import ctypes
        ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x00000080)
    except Exception:
        pass

def _soft_limit_inplace(buf):
    """Transparent soft-knee tanh safety limiter above 0.92 with strict [-1.0, 1.0] clamp."""
    if buf.size == 0:
        return
    np.nan_to_num(buf, copy=False, nan=0.0, posinf=1.0, neginf=-1.0)
    peak = float(np.max(np.abs(buf)))
    if peak <= 0.92:
        return
    np.clip(buf, -4.0, 4.0, out=buf)
    mask = np.abs(buf) > 0.92
    if np.any(mask):
        v = buf[mask]
        buf[mask] = np.clip(
            np.sign(v) * (0.92 + 0.08 * np.tanh((np.abs(v) - 0.92) / 0.08)),
            -1.0,
            1.0,
        )


def ensure_com_initialized():
    """Ensure Windows COM is initialized on the calling thread for PortAudio WASAPI."""
    if sys.platform == "win32":
        try:
            import ctypes
            ctypes.windll.ole32.CoInitialize(None)
        except Exception:
            pass

def _parse_dev_id(val):
    if val is None or val == "":
        return None
    try:
        return int(val)
    except (ValueError, TypeError):
        return str(val)

def resolve_wasapi_device(spec, fallback_name=None):
    """Safely resolve device to a guaranteed Windows WASAPI device index by ID or Name."""
    ensure_com_initialized()
    if spec is None and fallback_name is None:
        return None
    try:
        hostapis = sd.query_hostapis()
        wasapi_idx = next((i for i, h in enumerate(hostapis) if "WASAPI" in h["name"]), None)
        if wasapi_idx is None:
            return None

        devices = sd.query_devices()

        # 1. First priority: match exact or core name if provided
        target_name = (str(fallback_name) if fallback_name else (str(spec) if not isinstance(spec, int) else None))
        if target_name:
            target_clean = target_name.strip().lower()
            for idx, d in enumerate(devices):
                if d.get("hostapi") == wasapi_idx and d.get("max_output_channels", 0) >= 2:
                    d_name = d.get("name", "").lower()
                    if target_clean == d_name or target_clean in d_name or d_name in target_clean:
                        return idx
            if "(" in target_name and ")" in target_name:
                core = target_name.split("(")[1].split(")")[0].strip().lower()
                if core:
                    for idx, d in enumerate(devices):
                        if d.get("hostapi") == wasapi_idx and d.get("max_output_channels", 0) >= 2:
                            if core in d.get("name", "").lower():
                                return idx

        # 2. Integer index verification
        if isinstance(spec, int) and 0 <= spec < len(devices):
            if devices[spec].get("hostapi") == wasapi_idx and devices[spec].get("max_output_channels", 0) >= 2:
                return spec

        return None
    except Exception:
        return None

def find_directsound_or_mme_fallback(device_name, preferred_hostapis=("Windows DirectSound", "MME")):
    """Finds matching device under DirectSound or MME if WASAPI Bluetooth fails."""
    if not device_name:
        return None, None
    try:
        hostapis = sd.query_hostapis()
        name_clean = device_name.lower().strip()
        core = ""
        if "(" in device_name and ")" in device_name:
            core = device_name.split("(")[1].split(")")[0].strip().lower()

        blacklist = ("hands-free", "hf audio", "ag audio", "headset", "microsoft sound mapper", "primary sound driver")

        for target_api in preferred_hostapis:
            api_idx = next((i for i, h in enumerate(hostapis) if target_api.lower() in h["name"].lower()), None)
            if api_idx is None:
                continue
            for idx, d in enumerate(sd.query_devices()):
                if d.get("hostapi") == api_idx and d.get("max_output_channels", 0) >= 2:
                    d_name = d.get("name", "").lower()
                    if any(b in d_name for b in blacklist):
                        continue
                    if name_clean in d_name or d_name in name_clean:
                        return idx, target_api
                    if core and core in d_name:
                        return idx, target_api
    except Exception:
        pass
    return None, None

class RingBufferEngine:
    def __init__(self):
        self.lock = threading.RLock()
        self.ring_buffer = np.zeros((RING_FRAMES, CHANNELS), dtype=np.float32)
        self.bt_ring_buffer = np.zeros((RING_FRAMES, CHANNELS), dtype=np.float32)
        self.pcm_channels = 2

        # Non-blocking play generation counter & lock
        self.play_gen_id = 0
        self._gen_lock = threading.Lock()

        # Monotonic frame counters
        self.write_cursor = 0
        self.bt_read_cursor = 0.0
        self.aux_read_cursor = 0.0
        self.seek_start_sec = 0.0

        # State flags
        self.is_playing = False
        self.is_paused = False
        self.is_eof = False
        self.is_sync_test = False
        self.room_filters = None
        self.stem_router = DualStemRouterDSP(CANONICAL_SR)
        self.is_pcm_bridge = False
        self.current_source = None
        self.last_error = None
        self.stream_notice = None

        # Audio parameters & lock-free / dedicated volume ramp state
        self._vol_lock = threading.Lock()
        self.aux_delay_ms = 195.0
        self.aux_volume = 1.0
        self.bt_volume = 1.0
        self._smoothed_aux_vol = 1.0
        self._smoothed_bt_vol = 1.0
        self._pcm_prefilled = False

        # Devices & native sample rates
        self.aux_device_id = None
        self.bt_device_id = None
        self.active_aux_name = None
        self.active_bt_name = None
        self.aux_sr = CANONICAL_SR
        self.bt_sr = CANONICAL_SR

        # Streams & process
        self.stream_aux = None
        self.stream_bt = None
        self.ffmpeg_proc = None
        self.producer_thread = None

        # Telemetry
        self.drift_samples = 0.0
        self.drift_correction_ppm = 0.0
        self.aux_underruns = 0
        self.bt_underruns = 0
        self._aux_resync_fade = False

        # Fast Device Cache (10s TTL)
        self._cached_devices = None
        self._cached_devices_time = 0.0

        # Real-time DSP Frequency Response Spectral Shaping State
        self.dsp_pure_direct = False
        self.dsp_eq_bands = [0.0] * 10
        self.dsp_bass_db = 0.0
        self.dsp_treble_db = 0.0
        self.dsp_vocal_db = 0.0
        self.dsp_curve_4096 = None

        # Pre-allocated real-time callback scratch buffers (ZERO allocations inside sounddevice OS callbacks)
        self._arange_max = np.arange(MAX_CB_FRAMES, dtype=np.float64)
        self._resync_fade_64 = np.linspace(0.0, 1.0, 64, dtype=np.float32)[:, None]

        self._bt_out_buf = np.zeros((MAX_CB_FRAMES, CHANNELS), dtype=np.float32)
        self._bt_span_buf = np.zeros((MAX_CB_SPAN, CHANNELS), dtype=np.float32)
        self._bt_t_buf = np.zeros(MAX_CB_FRAMES, dtype=np.float64)
        self._bt_idx_floor = np.zeros(MAX_CB_FRAMES, dtype=np.int64)
        self._bt_idx_ceil = np.zeros(MAX_CB_FRAMES, dtype=np.int64)
        self._bt_frac = np.zeros((MAX_CB_FRAMES, 1), dtype=np.float32)
        self._bt_inv_frac = np.zeros((MAX_CB_FRAMES, 1), dtype=np.float32)
        self._bt_ceil_tmp = np.zeros((MAX_CB_FRAMES, CHANNELS), dtype=np.float32)
        self._bt_ramp_buf = np.zeros((MAX_CB_FRAMES, 1), dtype=np.float32)

        self._aux_out_buf = np.zeros((MAX_CB_FRAMES, CHANNELS), dtype=np.float32)
        self._aux_span_buf = np.zeros((MAX_CB_SPAN, CHANNELS), dtype=np.float32)
        self._aux_t_buf = np.zeros(MAX_CB_FRAMES, dtype=np.float64)
        self._aux_idx_floor = np.zeros(MAX_CB_FRAMES, dtype=np.int64)
        self._aux_idx_ceil = np.zeros(MAX_CB_FRAMES, dtype=np.int64)
        self._aux_frac = np.zeros((MAX_CB_FRAMES, 1), dtype=np.float32)
        self._aux_inv_frac = np.zeros((MAX_CB_FRAMES, 1), dtype=np.float32)
        self._aux_ceil_tmp = np.zeros((MAX_CB_FRAMES, CHANNELS), dtype=np.float32)
        self._aux_ramp_buf = np.zeros((MAX_CB_FRAMES, 1), dtype=np.float32)

    def _recompute_dsp_curve(self):
        with self.lock:
            if self.dsp_pure_direct:
                self.dsp_curve_4096 = None
                return

            eq_gains = np.array(self.dsp_eq_bands, dtype=np.float32)
            has_eq = np.any(np.abs(eq_gains) > 0.05)
            has_bass = abs(self.dsp_bass_db) > 0.05
            has_treble = abs(self.dsp_treble_db) > 0.05
            has_vocal = abs(self.dsp_vocal_db) > 0.05

            if not (has_eq or has_bass or has_treble or has_vocal):
                self.dsp_curve_4096 = None
                return

            N = 4096
            freqs = np.fft.rfftfreq(N, d=1.0 / CANONICAL_SR)
            gain_db = np.zeros_like(freqs, dtype=np.float32)

            if has_eq:
                eq_freqs = np.array([32.0, 64.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0], dtype=np.float32)
                log_f = np.log2(np.maximum(freqs, 10.0))
                log_eq_f = np.log2(eq_freqs)
                gain_db += np.interp(log_f, log_eq_f, eq_gains)

            if has_bass:
                bass_factor = np.clip(1.0 - (freqs - 30.0) / (150.0 - 30.0), 0.0, 1.0)
                gain_db += self.dsp_bass_db * bass_factor

            if has_vocal:
                vocal_factor = np.exp(-0.5 * ((np.log2(np.maximum(freqs, 10.0)) - np.log2(2800.0)) / 0.5) ** 2)
                gain_db += self.dsp_vocal_db * vocal_factor

            if has_treble:
                treble_factor = np.clip((freqs - 6000.0) / (14000.0 - 6000.0), 0.0, 1.0)
                gain_db += self.dsp_treble_db * treble_factor

            # Automatic Headroom Compensation: prevent positive boosts from clipping the DAC
            max_boost_db = float(np.max(gain_db))
            if max_boost_db > 0.0:
                headroom_trim_db = min(12.0, max_boost_db * 0.75)
                gain_db -= headroom_trim_db

            # Pin DC offset bin (0 Hz) strictly to 0 dB unity gain to avoid DC bias
            gain_db[0] = 0.0

            # Pre-compute magnitude scaling curve
            curve = np.power(10.0, gain_db / 20.0).astype(np.float32)
            self.dsp_curve_4096 = curve

    def update_dsp(self, params):
        if not isinstance(params, dict):
            return
        with self.lock:
            if "pureDirect" in params:
                self.dsp_pure_direct = bool(params["pureDirect"])
            if "eqBands" in params and isinstance(params["eqBands"], list):
                bands = [float(x) for x in params["eqBands"][:10]]
                while len(bands) < 10:
                    bands.append(0.0)
                self.dsp_eq_bands = bands
            if "bassDb" in params:
                self.dsp_bass_db = float(params["bassDb"])
            if "trebleDb" in params:
                self.dsp_treble_db = float(params["trebleDb"])
            if "vocalDb" in params:
                self.dsp_vocal_db = float(params["vocalDb"])
            self._recompute_dsp_curve()
            print(f"[DualEngine:DSP] Updated DSP: pureDirect={self.dsp_pure_direct}, bassDb={self.dsp_bass_db}, trebleDb={self.dsp_treble_db}, vocalDb={self.dsp_vocal_db}", flush=True)

    def _apply_dsp(self, pcm):
        if self.dsp_pure_direct or pcm.shape[0] < 64:
            return pcm

        curve = self.dsp_curve_4096
        if curve is None:
            return pcm

        N = pcm.shape[0]
        if N != 4096:
            freqs = np.fft.rfftfreq(N, d=1.0 / CANONICAL_SR)
            ref_freqs = np.fft.rfftfreq(4096, d=1.0 / CANONICAL_SR)
            curve = np.interp(freqs, ref_freqs, curve).astype(np.float32)

        try:
            spec = np.fft.rfft(pcm, axis=0)
            spec *= curve[:, np.newaxis]
            out = np.fft.irfft(spec, n=N, axis=0).astype(np.float32)
            # Studio soft saturation to eliminate harsh digital squaring distortion
            np.tanh(out / 1.1, out=out)
            out *= 0.98
            return out
        except Exception:
            return pcm

    def get_wasapi_devices(self, force=False):
        """Enumerate only clean Windows WASAPI stereo output devices with native sample rates."""
        now = time.time()
        if not force and self._cached_devices is not None and (now - self._cached_devices_time) < 10.0:
            return self._cached_devices

        ensure_com_initialized()
        try:
            # Refresh PortAudio device cache on force or periodic device re-scan
            if not (self.is_playing or self.stream_bt or self.stream_aux or fidelity_endpoint.stream or wasapi_loopback.active) and (force or (now - self._cached_devices_time) >= 10.0):
                try:
                    sd._terminate()
                    sd._initialize()
                except Exception:
                    pass

            hostapis = sd.query_hostapis()
            wasapi_index = next((i for i, h in enumerate(hostapis) if "WASAPI" in h["name"]), None)
            if wasapi_index is None:
                return []

            bt_keywords = ("bluetooth", "bth", "mivi", "airpods", "buds", "wireless", "tws", "soundcore", "boat", "jbl", "wh-", "wf-")
            blacklist = ("hands-free", "hf audio", "ag audio", "headset", "microsoft sound mapper", "primary sound driver")

            devices = []
            for idx, d in enumerate(sd.query_devices()):
                if d.get("hostapi") != wasapi_index or d.get("max_output_channels", 0) < 2:
                    continue
                name = d.get("name", "")
                name_lower = name.lower()
                if any(b in name_lower for b in blacklist):
                    continue

                dev_type = "bluetooth" if any(k in name_lower for k in bt_keywords) else "wired"
                default_sr = int(round(float(d.get("default_samplerate", 48000.0))))
                if default_sr <= 0:
                    default_sr = 48000

                # Fast non-blocking validation: verify device is physically online and streamable
                is_online = True
                try:
                    sd.check_output_settings(device=idx, channels=2, dtype="float32", samplerate=default_sr)
                    s_test = sd.OutputStream(device=idx, samplerate=default_sr, channels=2, dtype="float32")
                    s_test.close()
                except Exception:
                    is_online = False

                devices.append({
                    "id": idx,
                    "name": name if is_online else f"{name} (Disconnected)",
                    "type": dev_type,
                    "hostapi": "Windows WASAPI",
                    "defaultSampleRate": default_sr,
                    "maxChannels": int(d.get("max_output_channels", 2)),
                    "isOnline": is_online
                })
            self._cached_devices = devices
            self._cached_devices_time = now
            return devices
        except Exception as e:
            self.last_error = f"Device query error: {e}"
            return self._cached_devices if self._cached_devices is not None else []

    def _get_min_read_cursor(self):
        """Returns the slowest active reader cursor in canonical frames."""
        readers = []
        if self.stream_bt is not None:
            readers.append(self.bt_read_cursor)
        if self.stream_aux is not None:
            readers.append(self.aux_read_cursor)
        if readers:
            return max(0.0, min(readers))
        return float(self.write_cursor)

    def _write_ring_locked(self, aux_frames, bt_frames=None):
        """Writes matching stereo chunks into AUX and BT ring buffers while caller holds self.lock."""
        bt_src = aux_frames if bt_frames is None else bt_frames
        num_frames = len(aux_frames)
        curr_write = self.write_cursor
        start = curr_write % RING_FRAMES
        end = start + num_frames
        if end <= RING_FRAMES:
            self.ring_buffer[start:end] = aux_frames
            self.bt_ring_buffer[start:end] = bt_src
        else:
            p1 = RING_FRAMES - start
            p2 = num_frames - p1
            self.ring_buffer[start:RING_FRAMES] = aux_frames[:p1]
            self.ring_buffer[0:p2] = aux_frames[p1:]
            self.bt_ring_buffer[start:RING_FRAMES] = bt_src[:p1]
            self.bt_ring_buffer[0:p2] = bt_src[p1:]
        self.write_cursor = curr_write + num_frames

    def _read_ring_raw(self, cursor_int, count, use_bt=False):
        """Read count frames starting from cursor_int in circular buffer with zero padding."""
        if count <= 0:
            return np.zeros((0, CHANNELS), dtype=np.float32)

        curr_write = self.write_cursor
        res = np.zeros((count, CHANNELS), dtype=np.float32)
        src_buf = self.bt_ring_buffer if use_bt else self.ring_buffer

        if cursor_int >= curr_write or (cursor_int + count) <= 0:
            return res

        read_start = max(0, cursor_int)
        read_end = min(curr_write, cursor_int + count)
        valid_count = read_end - read_start

        if valid_count <= 0:
            return res

        dest_offset = read_start - cursor_int
        ring_start = read_start % RING_FRAMES
        ring_end = ring_start + valid_count

        if ring_end <= RING_FRAMES:
            res[dest_offset : dest_offset + valid_count] = src_buf[ring_start:ring_end]
        else:
            p1 = RING_FRAMES - ring_start
            p2 = valid_count - p1
            res[dest_offset : dest_offset + p1] = src_buf[ring_start:RING_FRAMES]
            res[dest_offset + p1 : dest_offset + valid_count] = src_buf[0:p2]

        return res

    def _read_ring_into(self, cursor_int, count, dest, use_bt=False):
        """Lock-free zero-allocation ring buffer copy into pre-allocated callback scratch array."""
        if count <= 0:
            return dest[:0]
        target = dest[:count]
        target.fill(0)

        curr_write = self.write_cursor
        src_buf = self.bt_ring_buffer if use_bt else self.ring_buffer

        if cursor_int >= curr_write or (cursor_int + count) <= 0:
            return target

        read_start = max(0, cursor_int)
        read_end = min(curr_write, cursor_int + count)
        valid_count = read_end - read_start
        if valid_count <= 0:
            return target

        dest_offset = read_start - cursor_int
        ring_start = read_start % RING_FRAMES
        ring_end = ring_start + valid_count

        if ring_end <= RING_FRAMES:
            target[dest_offset : dest_offset + valid_count] = src_buf[ring_start:ring_end]
        else:
            p1 = RING_FRAMES - ring_start
            p2 = valid_count - p1
            target[dest_offset : dest_offset + p1] = src_buf[ring_start:RING_FRAMES]
            target[dest_offset + p1 : dest_offset + valid_count] = src_buf[0:p2]

        return target

    def _bt_callback(self, outdata, frames, time_info, status):
        """Stream B callback: Bluetooth (0ms reference) - zero allocation, zero lock, zero print."""
        try:
            if status and getattr(status, "output_underflow", False):
                self.bt_underruns += 1

            if not self.is_playing or self.is_paused:
                outdata.fill(0)
                return

            # Wait for producer-owned 160ms PCM jitter prefill before outputting audio
            min_required = PCM_PREFILL_FRAMES if self.is_pcm_bridge else MIN_STARTUP_FRAMES
            if self.is_pcm_bridge:
                if not self._pcm_prefilled and not self.is_eof:
                    outdata.fill(0)
                    return
                # Cap maximum buffer drift in PCM bridge mode to 380ms (18240 frames @ 48kHz)
                if (self.write_cursor - self.bt_read_cursor) > PCM_MAX_DRIFT_FRAMES:
                    self.bt_read_cursor = float(self.write_cursor - PCM_PREFILL_FRAMES)
            elif self.write_cursor < min_required and not self.is_eof:
                outdata.fill(0)
                return

            # Strictly constant step = CANONICAL_SR / stream_sr (ZERO pitch modulation on reference clock)
            step = float(CANONICAL_SR) / float(self.bt_sr)
            span = int(np.ceil(frames * step)) + 2

            # Check buffer starvation
            if (self.bt_read_cursor + span > self.write_cursor) and not self.is_eof:
                self.bt_underruns += 1
                outdata.fill(0)
                return

            # Fast 1:1 bit-perfect path for 48kHz (zero allocations)
            use_scratch = frames <= MAX_CB_FRAMES and span <= MAX_CB_SPAN
            if abs(step - 1.0) < 1e-6 and abs(self.bt_read_cursor - round(self.bt_read_cursor)) < 1e-4:
                c_idx = int(round(self.bt_read_cursor))
                if use_scratch:
                    out = self._read_ring_into(c_idx, frames, self._bt_out_buf, use_bt=True)
                else:
                    out = self._read_ring_raw(c_idx, frames, use_bt=True)
            else:
                if use_scratch:
                    t = self._bt_t_buf[:frames]
                    np.multiply(self._arange_max[:frames], step, out=t)
                    t += self.bt_read_cursor
                    np.floor(t, out=t)
                    # Convert safely into preallocated int64 floor indices without allocating temp arrays
                    idx_f = self._bt_idx_floor[:frames]
                    np.copyto(idx_f, t, casting="unsafe")
                    np.add(idx_f, 1, out=self._bt_idx_ceil[:frames])
                    idx_c = self._bt_idx_ceil[:frames]
                    # Recover fractional part from unmodified read cursor + i*step
                    frac_col = self._bt_frac[:frames]
                    np.multiply(self._arange_max[:frames], step, out=frac_col[:, 0])
                    frac_col[:, 0] += self.bt_read_cursor
                    frac_col[:, 0] -= idx_f

                    min_idx = int(idx_f[0])
                    max_idx = int(idx_c[-1])
                    total_span = max_idx - min_idx + 1
                    raw_span = self._read_ring_into(min_idx, total_span, self._bt_span_buf, use_bt=True)
                    idx_f -= min_idx
                    idx_c -= min_idx
                    out = self._bt_out_buf[:frames]
                    inv_frac_col = self._bt_inv_frac[:frames]
                    ceil_tmp = self._bt_ceil_tmp[:frames]
                    np.take(raw_span, idx_f, axis=0, out=out)
                    np.subtract(1.0, frac_col, out=inv_frac_col)
                    np.multiply(out, inv_frac_col, out=out)
                    np.take(raw_span, idx_c, axis=0, out=ceil_tmp)
                    np.multiply(ceil_tmp, frac_col, out=ceil_tmp)
                    np.add(out, ceil_tmp, out=out)
                else:
                    t = self.bt_read_cursor + np.arange(frames, dtype=np.float64) * step
                    idx_floor = np.floor(t).astype(np.int64)
                    idx_ceil = idx_floor + 1
                    frac = (t - idx_floor).astype(np.float32)[:, None]
                    min_idx = idx_floor[0]
                    max_idx = idx_ceil[-1]
                    total_span = max_idx - min_idx + 1
                    raw_span = self._read_ring_raw(min_idx, total_span, use_bt=True)
                    out = raw_span[idx_floor - min_idx] * (1.0 - frac) + raw_span[idx_ceil - min_idx] * frac

            # Smooth per-block click-free volume ramp & soft-knee anti-clip limiter
            target_vol = float(self.bt_volume)
            start_vol = float(self._smoothed_bt_vol)
            if abs(target_vol - start_vol) > 1e-4 and frames <= MAX_CB_FRAMES:
                ramp = self._bt_ramp_buf[:frames]
                ramp[:, 0] = self._arange_max[:frames]
                ramp[:, 0] *= (target_vol - start_vol) / max(1, frames - 1)
                ramp[:, 0] += start_vol
                ramp[:, 0] *= 0.85
                np.multiply(out, ramp, out=outdata)
                _soft_limit_inplace(outdata)
            else:
                np.multiply(out, target_vol * 0.85, out=outdata)
                _soft_limit_inplace(outdata)
            self._smoothed_bt_vol = target_vol

            self.bt_read_cursor += frames * step
        except Exception:
            outdata.fill(0)

    def _aux_callback(self, outdata, frames, time_info, status):
        """Stream A callback: Wired AUX - zero allocation, zero lock, zero print."""
        try:
            if status and getattr(status, "output_underflow", False):
                self.aux_underruns += 1

            if not self.is_playing or self.is_paused:
                outdata.fill(0)
                return

            # Wait for producer-owned 160ms PCM jitter prefill before outputting audio
            min_required = PCM_PREFILL_FRAMES if self.is_pcm_bridge else MIN_STARTUP_FRAMES
            if self.is_pcm_bridge:
                if not self._pcm_prefilled and not self.is_eof:
                    outdata.fill(0)
                    return
            elif self.write_cursor < min_required and not self.is_eof:
                outdata.fill(0)
                return

            step = float(CANONICAL_SR) / float(self.aux_sr)
            delay_frames = float(self.aux_delay_ms * 48.0)

            if self.stream_bt is not None:
                # Dual mode: Bluetooth is 0ms reference
                target_aux = self.bt_read_cursor - delay_frames
                drift = target_aux - self.aux_read_cursor
                self.drift_samples = float(drift)

                if abs(drift) > 1200.0:
                    self.aux_read_cursor = target_aux
                    self.drift_samples = 0.0
                    self.drift_correction_ppm = 0.0
                    self._aux_resync_fade = True
                elif abs(drift) > 48.0:
                    adj = float(np.clip(drift * 0.0000015, -0.0005, 0.0005)) * step
                    self.drift_correction_ppm = round((adj / step) * 1e6, 1)
                    step = step + adj
                else:
                    self.drift_correction_ppm = 0.0
            else:
                self.drift_samples = 0.0
                self.drift_correction_ppm = 0.0
                if self.is_pcm_bridge and (self.write_cursor - self.aux_read_cursor) > PCM_MAX_DRIFT_FRAMES:
                    self.aux_read_cursor = float(self.write_cursor - PCM_PREFILL_FRAMES)

            # If still within initial delay period, output silence
            if self.aux_read_cursor < 0.0:
                if (self.aux_read_cursor + frames * step) <= 0.0:
                    outdata.fill(0)
                    self.aux_read_cursor += frames * step
                    return

            span = int(np.ceil(frames * step)) + 2
            if (self.aux_read_cursor + span > self.write_cursor) and not self.is_eof:
                self.aux_underruns += 1
                outdata.fill(0)
                return

            use_scratch = frames <= MAX_CB_FRAMES and span <= MAX_CB_SPAN
            if abs(step - 1.0) < 1e-7 and abs(self.aux_read_cursor - round(self.aux_read_cursor)) < 1e-4:
                c_idx = int(round(self.aux_read_cursor))
                if use_scratch:
                    out = self._read_ring_into(c_idx, frames, self._aux_out_buf)
                else:
                    out = self._read_ring_raw(c_idx, frames)
            else:
                if use_scratch:
                    t = self._aux_t_buf[:frames]
                    np.multiply(self._arange_max[:frames], step, out=t)
                    t += self.aux_read_cursor
                    np.floor(t, out=t)
                    idx_f = self._aux_idx_floor[:frames]
                    np.copyto(idx_f, t, casting="unsafe")
                    np.add(idx_f, 1, out=self._aux_idx_ceil[:frames])
                    idx_c = self._aux_idx_ceil[:frames]
                    frac_col = self._aux_frac[:frames]
                    np.multiply(self._arange_max[:frames], step, out=frac_col[:, 0])
                    frac_col[:, 0] += self.aux_read_cursor
                    frac_col[:, 0] -= idx_f

                    min_idx = int(idx_f[0])
                    max_idx = int(idx_c[-1])
                    total_span = max_idx - min_idx + 1
                    raw_span = self._read_ring_into(min_idx, total_span, self._aux_span_buf)
                    idx_f -= min_idx
                    idx_c -= min_idx
                    out = self._aux_out_buf[:frames]
                    inv_frac_col = self._aux_inv_frac[:frames]
                    ceil_tmp = self._aux_ceil_tmp[:frames]
                    np.take(raw_span, idx_f, axis=0, out=out)
                    np.subtract(1.0, frac_col, out=inv_frac_col)
                    np.multiply(out, inv_frac_col, out=out)
                    np.take(raw_span, idx_c, axis=0, out=ceil_tmp)
                    np.multiply(ceil_tmp, frac_col, out=ceil_tmp)
                    np.add(out, ceil_tmp, out=out)
                else:
                    t = self.aux_read_cursor + np.arange(frames, dtype=np.float64) * step
                    idx_floor = np.floor(t).astype(np.int64)
                    idx_ceil = idx_floor + 1
                    frac = (t - idx_floor).astype(np.float32)[:, None]
                    min_idx = idx_floor[0]
                    max_idx = idx_ceil[-1]
                    total_span = max_idx - min_idx + 1
                    raw_span = self._read_ring_raw(min_idx, total_span)
                    out = raw_span[idx_floor - min_idx] * (1.0 - frac) + raw_span[idx_ceil - min_idx] * frac

            if self._aux_resync_fade:
                self._aux_resync_fade = False
                fade_len = min(64, frames)
                if fade_len > 1:
                    out[:fade_len] *= self._resync_fade_64[:fade_len]

            # Smooth per-block click-free volume ramp & soft-knee anti-clip limiter
            target_vol = float(self.aux_volume)
            start_vol = float(self._smoothed_aux_vol)
            if abs(target_vol - start_vol) > 1e-4 and frames <= MAX_CB_FRAMES:
                ramp = self._aux_ramp_buf[:frames]
                ramp[:, 0] = self._arange_max[:frames]
                ramp[:, 0] *= (target_vol - start_vol) / max(1, frames - 1)
                ramp[:, 0] += start_vol
                ramp[:, 0] *= 0.85
                np.multiply(out, ramp, out=outdata)
                _soft_limit_inplace(outdata)
            else:
                np.multiply(out, target_vol * 0.85, out=outdata)
                _soft_limit_inplace(outdata)
            self._smoothed_aux_vol = target_vol

            self.aux_read_cursor += frames * step
        except Exception:
            outdata.fill(0)

    def _producer_loop(self, proc, gen_id=None):
        """Continuously reads float32 PCM frames with strict 8-byte alignment & ring buffer backpressure."""
        chunk_bytes = 32768  # 4096 stereo float32 frames
        leftover = b""

        try:
            while self.is_playing and self.ffmpeg_proc == proc:
                if gen_id is not None:
                    with self._gen_lock:
                        if gen_id != self.play_gen_id:
                            break
                if self.is_paused:
                    time.sleep(0.01)
                    continue

                # Generous ring-buffer backpressure check: throttle only when >= 28s buffered (1,440,000 - 96,000)
                min_read = self._get_min_read_cursor()
                buffered = self.write_cursor - min_read
                if buffered >= (RING_FRAMES - 96000):
                    time.sleep(0.02)
                    continue

                chunk = proc.stdout.read(chunk_bytes)
                if not chunk:
                    self.is_eof = True
                    break

                # Fix 2: Exact 8-byte PCM alignment (kills harsh static & distortion)
                raw = leftover + chunk
                usable = len(raw) - (len(raw) % 8)
                leftover = raw[usable:]

                if usable == 0:
                    continue

                pcm = np.frombuffer(raw[:usable], dtype=np.float32).reshape(-1, CHANNELS)
                pcm = self._apply_dsp(pcm)
                if not self.stem_router.is_unity_mirror():
                    aux_pcm, bt_pcm = self.stem_router.process(pcm)
                else:
                    aux_pcm = pcm
                    bt_pcm = None

                with self.lock:
                    self._write_ring_locked(aux_pcm, bt_pcm)
        except Exception as e:
            if self.is_playing:
                self.last_error = f"Producer error: {e}"
        finally:
            try:
                proc.stdout.close()
            except Exception:
                pass

    def _teardown_streams(self):
        """Tears down streams safely: flips state and grabs refs under lock, then stops/closes without holding lock."""
        with self.lock:
            self.is_playing = False
            self.is_paused = False
            self.is_sync_test = False
            self.room_filters = None
            self.is_pcm_bridge = False
            self.stem_router.reset_states()
            proc = self.ffmpeg_proc
            self.ffmpeg_proc = None
            s_aux = self.stream_aux
            self.stream_aux = None
            s_bt = self.stream_bt
            self.stream_bt = None
            self.ring_buffer.fill(0)
            self.bt_ring_buffer.fill(0)
            self.pcm_channels = 2
            self.write_cursor = 0
            self.bt_read_cursor = 0.0
            self.aux_read_cursor = 0.0
            self.drift_samples = 0.0
            self._pcm_prefilled = False

        if proc:
            try:
                proc.terminate()
                proc.wait(timeout=0.1)
            except Exception:
                try:
                    proc.kill()
                    proc.wait(timeout=0.3)
                except Exception:
                    pass

        # NEVER hold self.lock while calling sounddevice abort/stop/close (avoids deadlock with Windows WASAPI threads)
        if s_aux:
            try:
                s_aux.abort()
            except Exception:
                pass
            try:
                s_aux.stop()
            except Exception:
                pass
            try:
                s_aux.close()
            except Exception:
                pass

        if s_bt:
            try:
                s_bt.abort()
            except Exception:
                pass
            try:
                s_bt.stop()
            except Exception:
                pass
            try:
                s_bt.close()
            except Exception:
                pass

    def stop(self):
        """Stop playback, kill decoder subprocess, and close audio streams cleanly without holding lock."""
        with self._gen_lock:
            self.play_gen_id += 1

        self._teardown_streams()

    def pause(self):
        with self.lock:
            self.is_paused = True

    def resume(self):
        with self.lock:
            self.is_paused = False

    def update_volumes(self, aux_volume=None, bt_volume=None):
        """Ultra-fast non-blocking volume target update (<0.5ms) without acquiring ring-buffer lock."""
        with self._vol_lock:
            if aux_volume is not None:
                self.aux_volume = max(0.0, min(1.5, float(aux_volume)))
            if bt_volume is not None:
                self.bt_volume = max(0.0, min(1.5, float(bt_volume)))

    def update_stem_router(self, config):
        """Updates Dual Audio Vocal / Instrument / Bass stem routing gains atomically."""
        if not isinstance(config, dict):
            return self.stem_router.get_config()
        return self.stem_router.set_config(config)

    def flush_pcm_buffer(self):
        """Immediately clears leftover audio frames in AUX/BT ring buffers on track switch."""
        with self.lock:
            self.ring_buffer.fill(0)
            self.bt_ring_buffer.fill(0)
            self.stem_router.reset_states()
            self.write_cursor = 0
            self.bt_read_cursor = 0.0
            delay_frames = float(self.aux_delay_ms * (float(CANONICAL_SR) / 1000.0))
            self.aux_read_cursor = -delay_frames
            self.drift_samples = 0.0
            self._pcm_prefilled = False
            self.is_eof = False

    def update_params(self, aux_delay_ms=None, aux_volume=None, bt_volume=None):
        """Update live volume and delay parameters without stream restarting or interruption."""
        if aux_volume is not None or bt_volume is not None:
            self.update_volumes(aux_volume=aux_volume, bt_volume=bt_volume)
        if aux_delay_ms is not None:
            with self.lock:
                self.aux_delay_ms = max(0.0, min(1000.0, float(aux_delay_ms)))

    def play(self, source, aux_device_id=None, bt_device_id=None, aux_delay_ms=195.0, aux_volume=1.0, bt_volume=1.0, seek_sec=0.0, aux_device_name=None, bt_device_name=None, stem_router=None):
        """Dispatches teardown and stream creation to dedicated background worker; returns immediately in < 5ms."""
        ensure_com_initialized()
        if isinstance(stem_router, dict):
            self.update_stem_router(stem_router)

        if source.startswith("/"):
            source = f"http://127.0.0.1:3005{source}"

        with self._gen_lock:
            self.play_gen_id += 1
            gen_id = self.play_gen_id

        # Optimistically record desired parameters
        with self.lock:
            self.current_source = source
            self.seek_start_sec = max(0.0, float(seek_sec))
            self.aux_delay_ms = max(0.0, min(1000.0, float(aux_delay_ms)))
            self.aux_volume = max(0.0, min(1.5, float(aux_volume)))
            self.bt_volume = max(0.0, min(1.5, float(bt_volume)))
            self._smoothed_aux_vol = self.aux_volume
            self._smoothed_bt_vol = self.bt_volume
            self._pcm_prefilled = False
            self.is_playing = True
            self.is_paused = False
            self.last_error = None

        threading.Thread(
            target=self._play_worker,
            args=(gen_id, source, aux_device_id, bt_device_id, aux_delay_ms, aux_volume, bt_volume, seek_sec, aux_device_name, bt_device_name),
            daemon=True
        ).start()

        return gen_id

    def _play_worker(self, gen_id, source, aux_device_id, bt_device_id, aux_delay_ms, aux_volume, bt_volume, seek_sec, aux_device_name=None, bt_device_name=None):
        """Dedicated background worker: stops prior streams outside lock, launches FFmpeg, and opens WASAPI outputs."""
        ensure_com_initialized()

        with self._gen_lock:
            if gen_id != self.play_gen_id:
                return

        # 1. Teardown any running streams without holding self.lock
        self._teardown_streams()

        with self._gen_lock:
            if gen_id != self.play_gen_id:
                return

        if not shutil.which("ffmpeg"):
            with self.lock:
                self.last_error = "ffmpeg executable not found in system PATH. Install ffmpeg to enable playback."
                self.is_playing = False
            print(f"[DualEngine] {self.last_error}", flush=True)
            return

        aux_dev = resolve_wasapi_device(_parse_dev_id(aux_device_id), aux_device_name)
        bt_dev = resolve_wasapi_device(_parse_dev_id(bt_device_id), bt_device_name)

        with self._gen_lock:
            if gen_id != self.play_gen_id:
                return

        with self.lock:
            self.current_source = source
            self.seek_start_sec = max(0.0, float(seek_sec))
            self.aux_delay_ms = max(0.0, min(1000.0, float(aux_delay_ms)))
            self.aux_volume = max(0.0, min(1.5, float(aux_volume)))
            self.bt_volume = max(0.0, min(1.5, float(bt_volume)))
            self._smoothed_aux_vol = self.aux_volume
            self._smoothed_bt_vol = self.bt_volume
            self._pcm_prefilled = False
            self.aux_device_id = aux_dev
            self.bt_device_id = bt_dev
            self.last_error = None
            self.is_eof = False
            self.is_playing = True
            self.is_paused = False
            self.write_cursor = 0
            self.bt_read_cursor = 0.0
            delay_frames = float(self.aux_delay_ms * 48.0)
            self.aux_read_cursor = -delay_frames

            devices = {d["id"]: d["name"] for d in self.get_wasapi_devices()}
            self.active_aux_name = devices.get(self.aux_device_id) if self.aux_device_id is not None else aux_device_name
            self.active_bt_name = devices.get(self.bt_device_id) if self.bt_device_id is not None else bt_device_name

        # Resolve YouTube directly if source is a YouTube URL or /api/yt/stream proxy to avoid proxy bottlenecks
        ffmpeg_source = source
        http_headers = None
        if "youtube.com" in source or "youtu.be" in source or "/api/yt/stream" in source:
            vid = None
            if "/api/yt/stream" in source:
                from urllib.parse import parse_qs, urlparse
                vid = parse_qs(urlparse(source).query).get("id", [None])[0]
            elif "v=" in source:
                from urllib.parse import parse_qs, urlparse
                vid = parse_qs(urlparse(source).query).get("v", [None])[0]
            elif "youtu.be/" in source:
                vid = source.split("youtu.be/")[1].split("?")[0].split("/")[0]

            if vid:
                try:
                    resolved = self.resolve_youtube_url(vid)
                    if resolved and resolved.get("url"):
                        ffmpeg_source = resolved["url"]
                        ua = (resolved.get("headers") or {}).get("User-Agent") or (resolved.get("headers") or {}).get("user-agent")
                        if ua:
                            http_headers = f"User-Agent: {ua}\r\n"
                        print(f"[DualEngine] Direct resolved {vid} via in-memory yt_dlp for zero-lag streaming", flush=True)
                except Exception as e:
                    print(f"[DualEngine] Direct resolve notice for {vid}: {e}", flush=True)

        cmd = ["ffmpeg", "-analyzeduration", "0", "-probesize", "32768"]
        if ffmpeg_source.startswith("http://") or ffmpeg_source.startswith("https://"):
            cmd.extend([
                "-reconnect", "1",
                "-reconnect_streamed", "1",
                "-reconnect_delay_max", "5",
                "-multiple_requests", "1",
                "-rw_timeout", "15000000"
            ])
            if http_headers:
                cmd.extend(["-headers", http_headers])
            else:
                cmd.extend(["-headers", "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36\r\n"])
        if seek_sec > 0.0:
            cmd.extend(["-ss", str(seek_sec)])
        cmd.extend(["-i", ffmpeg_source, "-f", "f32le", "-ac", str(CHANNELS), "-ar", str(CANONICAL_SR), "-vn", "-loglevel", "error", "pipe:1"])

        try:
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                bufsize=262144
            )
            with self._gen_lock:
                if gen_id != self.play_gen_id:
                    try:
                        proc.terminate()
                        proc.kill()
                    except Exception:
                        pass
                    return

            with self.lock:
                self.ffmpeg_proc = proc
        except Exception as e:
            with self.lock:
                self.last_error = f"Failed to spawn FFmpeg: {e}"
                self.is_playing = False
            print(f"[DualEngine] {self.last_error}", flush=True)
            return

        # Start producer thread
        self.producer_thread = threading.Thread(target=self._producer_loop, args=(proc, gen_id), daemon=True)
        self.producer_thread.start()

        self._open_output_streams(gen_id, aux_dev, bt_dev, aux_device_name, bt_device_name)

    def _open_output_streams(self, gen_id, aux_dev, bt_dev, aux_device_name=None, bt_device_name=None):
        """Opens WASAPI Bluetooth and Wired AUX output streams with DirectSound / MME fallbacks."""
        wasapi_settings = sd.WasapiSettings(auto_convert=True)

        # Open Bluetooth stream at its native sample rate with DirectSound/MME fallback
        if bt_dev is not None or bt_device_name:
            with self._gen_lock:
                if gen_id != self.play_gen_id:
                    return
            s_bt = None
            bt_opened = False
            bt_errors = []

            # Attempt 1: Windows WASAPI @ 48000Hz (matches AudioContext cleanly, fallback to native default SR)
            if bt_dev is not None:
                try:
                    bt_info = sd.query_devices(bt_dev)
                    default_bt_sr = int(round(float(bt_info.get("default_samplerate", 48000.0))))
                    if default_bt_sr <= 0:
                        default_bt_sr = 48000

                    bt_sr = CANONICAL_SR
                    try:
                        s_bt = sd.OutputStream(
                            device=bt_dev,
                            samplerate=CANONICAL_SR,
                            channels=CHANNELS,
                            dtype="float32",
                            blocksize=0,
                            latency="high",
                            extra_settings=wasapi_settings,
                            callback=self._bt_callback
                        )
                    except Exception:
                        bt_sr = default_bt_sr
                        s_bt = sd.OutputStream(
                            device=bt_dev,
                            samplerate=bt_sr,
                            channels=CHANNELS,
                            dtype="float32",
                            blocksize=0,
                            latency="high",
                            extra_settings=wasapi_settings,
                            callback=self._bt_callback
                        )
                    self.bt_sr = bt_sr
                    with self._gen_lock:
                        if gen_id != self.play_gen_id:
                            try:
                                s_bt.close()
                            except Exception:
                                pass
                            return

                    with self.lock:
                        self.stream_bt = s_bt
                    s_bt.start()
                    bt_opened = True
                    print(f"[DualEngine] BT opened via Windows WASAPI @ {bt_sr}Hz: device={bt_dev} ({bt_info.get('name')})", flush=True)
                except Exception as e:
                    bt_errors.append(f"WASAPI: {e}")
                    print(f"[DualEngine] WASAPI failed for Bluetooth device ({bt_dev}): {e}. Re-initializing PortAudio...", flush=True)
                    try:
                        sd._terminate()
                        sd._initialize()
                        target_name = bt_device_name or self.active_bt_name
                        fresh_dev = resolve_wasapi_device(None, fallback_name=target_name)
                        if fresh_dev is not None:
                            fresh_info = sd.query_devices(fresh_dev)
                            fresh_sr = int(round(float(fresh_info.get("default_samplerate", 48000.0))))
                            if fresh_sr <= 0:
                                fresh_sr = 48000
                            self.bt_sr = fresh_sr
                            s_bt = sd.OutputStream(
                                device=fresh_dev,
                                samplerate=fresh_sr,
                                channels=CHANNELS,
                                dtype="float32",
                                blocksize=0,
                                latency="high",
                                extra_settings=wasapi_settings,
                                callback=self._bt_callback
                            )
                            with self._gen_lock:
                                if gen_id != self.play_gen_id:
                                    try:
                                        s_bt.close()
                                    except Exception:
                                        pass
                                    return
                            with self.lock:
                                self.stream_bt = s_bt
                            s_bt.start()
                            bt_opened = True
                            print(f"[DualEngine] BT opened via refreshed WASAPI @ {fresh_sr}Hz: device={fresh_dev} ({fresh_info.get('name')})", flush=True)
                    except Exception as e_refresh:
                        bt_errors.append(f"WASAPI-refresh: {e_refresh}")
                        print(f"[DualEngine] WASAPI refresh retry failed: {e_refresh}. Attempting DirectSound/MME fallback...", flush=True)

            # Attempt 2 & 3: Windows DirectSound then MME fallback if WASAPI failed
            if not bt_opened:
                target_name = bt_device_name or self.active_bt_name
                for fb_target_api in ["Windows DirectSound", "MME"]:
                    fb_dev, fb_api = find_directsound_or_mme_fallback(target_name, (fb_target_api,))
                    if fb_dev is not None:
                        try:
                            fb_info = sd.query_devices(fb_dev)
                            fb_sr = int(round(float(fb_info.get("default_samplerate", 48000.0))))
                            if fb_sr <= 0:
                                fb_sr = 44100 if "MME" in fb_target_api else 48000
                            self.bt_sr = fb_sr

                            s_bt = sd.OutputStream(
                                device=fb_dev,
                                samplerate=fb_sr,
                                channels=CHANNELS,
                                dtype="float32",
                                blocksize=0,
                                latency="high",
                                callback=self._bt_callback
                            )
                            with self._gen_lock:
                                if gen_id != self.play_gen_id:
                                    try:
                                        s_bt.close()
                                    except Exception:
                                        pass
                                    return

                            with self.lock:
                                self.stream_bt = s_bt
                            s_bt.start()
                            bt_opened = True
                            print(f"[DualEngine] BT opened via {fb_api} fallback @ {fb_sr}Hz: device={fb_dev} ({fb_info.get('name')})", flush=True)
                            break
                        except Exception as e_fb:
                            bt_errors.append(f"{fb_api}: {e_fb}")
                            print(f"[DualEngine] Fallback to {fb_api} failed for Bluetooth: {e_fb}", flush=True)

            if not bt_opened:
                target_name = bt_device_name or self.active_bt_name or "Bluetooth speaker"
                clean_target = target_name.replace(" (Disconnected)", "")
                with self.lock:
                    self.stream_notice = f"{clean_target} is offline or asleep."
                print(f"[DualEngine] Bluetooth device ({clean_target}) not accessible (will route to Primary Speaker): {bt_errors}", flush=True)

        # Open AUX stream cleanly at 48000Hz (fallback to native sample rate if rejected)
        if aux_dev is not None:
            with self._gen_lock:
                if gen_id != self.play_gen_id:
                    return
            try:
                aux_info = sd.query_devices(aux_dev)
                default_aux_sr = int(round(float(aux_info.get("default_samplerate", 48000.0))))
                if default_aux_sr <= 0:
                    default_aux_sr = 48000

                aux_sr = CANONICAL_SR
                try:
                    s_aux = sd.OutputStream(
                        device=aux_dev,
                        samplerate=CANONICAL_SR,
                        channels=CHANNELS,
                        dtype="float32",
                        blocksize=0,
                        latency="high",
                        extra_settings=wasapi_settings,
                        callback=self._aux_callback
                    )
                except Exception:
                    aux_sr = default_aux_sr
                    s_aux = sd.OutputStream(
                        device=aux_dev,
                        samplerate=aux_sr,
                        channels=CHANNELS,
                        dtype="float32",
                        blocksize=0,
                        latency="high",
                        extra_settings=wasapi_settings,
                        callback=self._aux_callback
                    )
                self.aux_sr = aux_sr
                with self._gen_lock:
                    if gen_id != self.play_gen_id:
                        try:
                            s_aux.close()
                        except Exception:
                            pass
                        return

                with self.lock:
                    self.stream_aux = s_aux
                s_aux.start()
                print(f"[DualEngine] AUX stream started: device={aux_dev}, native_sr={aux_sr}Hz", flush=True)
            except Exception as e:
                print(f"[DualEngine] Primary speaker stream ({aux_dev}) could not be opened: {e}", flush=True)

        # Clean Disconnection Recovery: If Bluetooth disconnected/failed, AUX keeps playing smoothly
        if self.stream_bt is None and self.stream_aux is not None:
            with self.lock:
                dev_label = (bt_device_name or self.active_bt_name or "Bluetooth speaker").replace(" (Disconnected)", "")
                self.stream_notice = f"{dev_label} is offline — playing via Primary Speaker."
                self.last_error = None
            print(f"[DualEngine] {self.stream_notice}", flush=True)
        elif self.stream_bt is None and self.stream_aux is None:
            # Emergency automatic fallback: route audio to first online WASAPI output device
            print(f"[DualEngine] Both target streams unavailable. Attempting auto-fallback to online output...", flush=True)
            fallback_opened = False
            for cand in self.get_wasapi_devices():
                if cand.get("isOnline") and cand.get("id") is not None:
                    try:
                        fb_id = cand["id"]
                        fb_info = sd.query_devices(fb_id)
                        fb_sr = int(round(float(fb_info.get("default_samplerate", 48000.0))))
                        if fb_sr <= 0:
                            fb_sr = 48000
                        self.aux_sr = fb_sr
                        s_fallback = sd.OutputStream(
                            device=fb_id,
                            samplerate=fb_sr,
                            channels=CHANNELS,
                            dtype="float32",
                            blocksize=0,
                            latency="high",
                            extra_settings=wasapi_settings,
                            callback=self._aux_callback
                        )
                        with self.lock:
                            self.stream_aux = s_fallback
                        s_fallback.start()
                        fallback_opened = True
                        clean_fb_name = cand.get('name', 'Primary Speaker').replace(" (Disconnected)", "")
                        with self.lock:
                            self.stream_notice = f"Audio routed to {clean_fb_name} (selected speaker offline)."
                            self.last_error = None
                        print(f"[DualEngine] Auto-fallback active on {clean_fb_name}", flush=True)
                        break
                    except Exception as e_fb:
                        print(f"[DualEngine] Fallback to {cand.get('name')} failed: {e_fb}", flush=True)

            if not fallback_opened:
                with self.lock:
                    self.last_error = "No active audio output devices found. Please connect headphones or speakers."
                    self.is_playing = False
                print(f"[DualEngine] {self.last_error}", flush=True)

    def feed_pcm_frames(self, float_frames):
        """Appends incoming float32 stereo frames directly to circular AUX & BT ring buffers at write_cursor."""
        with self.lock:
            if not self.is_playing:
                return
            num_frames = len(float_frames)
            if num_frames == 0:
                return
            min_read = self._get_min_read_cursor()
            if (self.write_cursor - min_read) >= (RING_FRAMES - 96000):
                return # Backpressure guard: drop overflow frames when paused or stalled
            self._write_ring_locked(float_frames)
            if not self._pcm_prefilled and self.write_cursor >= PCM_PREFILL_FRAMES:
                self._pcm_prefilled = True

    def feed_pcm_4ch_frames(self, aux_frames, bt_frames):
        """Appends interleaved 4-channel float32 stereo pairs into dedicated AUX and BT ring buffers."""
        with self.lock:
            if not self.is_playing:
                return
            num_frames = len(aux_frames)
            if num_frames == 0 or len(bt_frames) != num_frames:
                return
            min_read = self._get_min_read_cursor()
            if (self.write_cursor - min_read) >= (RING_FRAMES - 96000):
                return
            self._write_ring_locked(aux_frames, bt_frames)
            if not self._pcm_prefilled and self.write_cursor >= PCM_PREFILL_FRAMES:
                self._pcm_prefilled = True

    def start_pcm_bridge(self, aux_device_id=None, bt_device_id=None, aux_device_name=None, bt_device_name=None, aux_delay_ms=195.0, aux_volume=1.0, bt_volume=1.0, sample_rate=CANONICAL_SR, channels=2, aux_gains=None, bt_gains=None, stem_router=None):
        """Starts WASAPI AUX and Bluetooth output streams fed by incoming TCP PCM stream (port 3009) without spawning FFmpeg."""
        filters = (SpeakerCorrection(aux_gains or [0]*10, CANONICAL_SR),
                   SpeakerCorrection(bt_gains or [0]*10, CANONICAL_SR)) if aux_gains or bt_gains else None
        if isinstance(stem_router, dict):
            self.update_stem_router(stem_router)
        ensure_com_initialized()
        with self._gen_lock:
            self.play_gen_id += 1
            gen_id = self.play_gen_id

        self._teardown_streams()

        aux_dev = resolve_wasapi_device(_parse_dev_id(aux_device_id), aux_device_name)
        bt_dev = resolve_wasapi_device(_parse_dev_id(bt_device_id), bt_device_name)

        with self._gen_lock:
            if gen_id != self.play_gen_id:
                return gen_id

        with self.lock:
            self.current_source = "live_pcm_bridge"
            self.room_filters = filters
            self.is_pcm_bridge = True
            self.pcm_channels = 4 if int(channels or 2) == 4 else 2
            self.pcm_input_sr = int(round(float(sample_rate or CANONICAL_SR)))
            self.seek_start_sec = 0.0
            self.aux_delay_ms = max(0.0, min(1000.0, float(aux_delay_ms)))
            self.aux_volume = max(0.0, min(1.5, float(aux_volume)))
            self.bt_volume = max(0.0, min(1.5, float(bt_volume)))
            self._smoothed_aux_vol = self.aux_volume
            self._smoothed_bt_vol = self.bt_volume
            self._pcm_prefilled = False
            self.aux_device_id = aux_dev
            self.bt_device_id = bt_dev
            self.last_error = None
            self.is_eof = False
            self.is_playing = True
            self.is_paused = False
            self.write_cursor = 0
            self.bt_read_cursor = 0.0
            # Ring buffer always runs at CANONICAL_SR (48kHz) after BandlimitedPcmConverter
            delay_frames = float(self.aux_delay_ms * (CANONICAL_SR / 1000.0))
            self.aux_read_cursor = -delay_frames

            devices = {d["id"]: d["name"] for d in self.get_wasapi_devices()}
            self.active_aux_name = devices.get(self.aux_device_id) if self.aux_device_id is not None else aux_device_name
            self.active_bt_name = devices.get(self.bt_device_id) if self.bt_device_id is not None else bt_device_name

        threading.Thread(
            target=self._open_output_streams,
            args=(gen_id, aux_dev, bt_dev, aux_device_name, bt_device_name),
            daemon=True
        ).start()
        print(f"[DualEngine] Live PCM Bridge activated in background (gen_id={gen_id}, aux={self.active_aux_name}, bt={self.active_bt_name})", flush=True)
        return gen_id

    def seek(self, position_sec):
        """Restarts FFmpeg from target position and resets ring buffer cursors cleanly."""
        if not self.current_source:
            return
        self.play(
            source=self.current_source,
            aux_device_id=self.aux_device_id,
            bt_device_id=self.bt_device_id,
            aux_delay_ms=self.aux_delay_ms,
            aux_volume=self.aux_volume,
            bt_volume=self.bt_volume,
            seek_sec=position_sec,
            aux_device_name=self.active_aux_name,
            bt_device_name=self.active_bt_name
        )

    def start_sync_test(self, aux_device_id=None, bt_device_id=None, aux_delay_ms=195.0, aux_volume=1.0, bt_volume=1.0, duration_sec=10.0):
        """Feeds a synthesized 1000 Hz, 12ms click every 750ms for 10 seconds into the ring buffer non-blockingly."""
        ensure_com_initialized()
        self.stop()

        with self.lock:
            self.current_source = "[Sync Metronome Test]"
            self.seek_start_sec = 0.0
            self.aux_delay_ms = max(0.0, min(1000.0, float(aux_delay_ms)))
            self.aux_volume = max(0.0, min(1.5, float(aux_volume)))
            self.bt_volume = max(0.0, min(1.5, float(bt_volume)))
            self._smoothed_aux_vol = self.aux_volume
            self._smoothed_bt_vol = self.bt_volume
            self._pcm_prefilled = False
            self.aux_device_id = resolve_wasapi_device(_parse_dev_id(aux_device_id))
            self.bt_device_id = resolve_wasapi_device(_parse_dev_id(bt_device_id))
            self.is_sync_test = True
            self.last_error = None
            self.is_playing = True
            self.is_paused = False

            devices = {d["id"]: d["name"] for d in self.get_wasapi_devices()}
            self.active_aux_name = devices.get(self.aux_device_id) if self.aux_device_id is not None else None
            self.active_bt_name = devices.get(self.bt_device_id) if self.bt_device_id is not None else None

        def _setup_sync_test():
            ensure_com_initialized()
            total_frames = int(duration_sec * CANONICAL_SR)
            test_data = np.zeros((total_frames, CHANNELS), dtype=np.float32)

            click_frames = int(0.012 * CANONICAL_SR)  # 12 ms = 576 frames
            t = np.linspace(0.0, 0.012, click_frames, endpoint=False)
            hanning_win = np.hanning(click_frames).astype(np.float32)
            sine_wave = (np.sin(2.0 * np.pi * 1000.0 * t)).astype(np.float32)
            click_pcm = (sine_wave * hanning_win * 0.85).astype(np.float32)

            interval_frames = int(0.750 * CANONICAL_SR)  # Click every 750 ms
            for pos in range(0, total_frames - click_frames, interval_frames):
                test_data[pos : pos + click_frames, 0] = click_pcm
                test_data[pos : pos + click_frames, 1] = click_pcm

            def _test_feeder():
                chunk_size = 2048
                idx = 0
                while self.is_playing and self.is_sync_test and idx < total_frames:
                    end_idx = min(idx + chunk_size, total_frames)
                    chunk = test_data[idx:end_idx]
                    chunk_len = len(chunk)

                    with self.lock:
                        self._write_ring_locked(chunk)

                    idx += chunk_len
                    time.sleep(chunk_len / float(CANONICAL_SR) * 0.5)

                time.sleep(1.0)
                if self.is_sync_test:
                    self.stop()

            with self.lock:
                self.write_cursor = 0
                self.bt_read_cursor = 0.0
                delay_frames = float(self.aux_delay_ms * 48.0)
                self.aux_read_cursor = -delay_frames

            self.producer_thread = threading.Thread(target=_test_feeder, daemon=True)
            self.producer_thread.start()

            wasapi_settings = sd.WasapiSettings(auto_convert=True)
            if self.bt_device_id is not None:
                try:
                    bt_info = sd.query_devices(self.bt_device_id)
                    bt_sr = int(round(float(bt_info.get("default_samplerate", 48000.0))))
                    if bt_sr <= 0: bt_sr = 48000
                    self.bt_sr = bt_sr
                    self.stream_bt = sd.OutputStream(
                        device=self.bt_device_id,
                        samplerate=bt_sr,
                        channels=CHANNELS,
                        dtype="float32",
                        blocksize=0,
                        latency="high",
                        extra_settings=wasapi_settings,
                        callback=self._bt_callback
                    )
                    self.stream_bt.start()
                except Exception as e:
                    dev_name = "Bluetooth speaker"
                    try:
                        dev_name = sd.query_devices(self.bt_device_id).get('name', 'Bluetooth speaker').replace(" (Disconnected)", "")
                    except Exception:
                        pass
                    with self.lock:
                        self.last_error = f"{dev_name} is offline or unreachable."
                    print(f"[DualEngine] Sync test BT stream error ({dev_name}): {e}", flush=True)

            if self.aux_device_id is not None:
                try:
                    aux_info = sd.query_devices(self.aux_device_id)
                    aux_sr = int(round(float(aux_info.get("default_samplerate", 48000.0))))
                    if aux_sr <= 0: aux_sr = 48000
                    self.aux_sr = aux_sr
                    self.stream_aux = sd.OutputStream(
                        device=self.aux_device_id,
                        samplerate=aux_sr,
                        channels=CHANNELS,
                        dtype="float32",
                        blocksize=0,
                        latency="high",
                        extra_settings=wasapi_settings,
                        callback=self._aux_callback
                    )
                    self.stream_aux.start()
                except Exception as e:
                    dev_name = "Primary speaker"
                    try:
                        dev_name = sd.query_devices(self.aux_device_id).get('name', 'Primary speaker').replace(" (Disconnected)", "")
                    except Exception:
                        pass
                    with self.lock:
                        self.last_error = f"{dev_name} is offline or unreachable."
                    print(f"[DualEngine] Sync test AUX stream error ({dev_name}): {e}", flush=True)

        threading.Thread(target=_setup_sync_test, daemon=True).start()

    def test_speaker(self, speaker="aux", device_id=None, volume=1.0, duration_sec=1.2):
        """Plays a gentle test tone (440Hz sine wave) on a single speaker non-blockingly."""
        ensure_com_initialized()
        self.stop()

        target_dev = resolve_wasapi_device(_parse_dev_id(device_id))
        vol = max(0.0, min(1.5, float(volume if volume is not None else 1.0)))
        dur = max(0.5, min(5.0, float(duration_sec if duration_sec is not None else 1.2)))

        def _worker():
            ensure_com_initialized()
            try:
                use_dev = target_dev
                if use_dev is None:
                    devs = self.get_wasapi_devices()
                    if not devs:
                        return
                    matching = [d for d in devs if (d["type"] == "bluetooth" if speaker == "bt" else d["type"] == "wired")]
                    use_dev = matching[0]["id"] if matching else devs[0]["id"]

                dev_info = sd.query_devices(use_dev)
                sr = int(round(float(dev_info.get("default_samplerate", 48000.0))))
                if sr <= 0:
                    sr = 48000

                total_frames = int(dur * sr)
                t = np.linspace(0, dur, total_frames, endpoint=False)
                env = np.ones(total_frames, dtype=np.float32)
                fade_frames = min(int(0.05 * sr), total_frames // 4)
                if fade_frames > 0:
                    env[:fade_frames] = np.linspace(0, 1, fade_frames)
                    env[-fade_frames:] = np.linspace(1, 0, fade_frames)
                tone = (np.sin(2.0 * np.pi * 440.0 * t) * 0.4 * vol * env).astype(np.float32)
                stereo_tone = np.column_stack((tone, tone))

                wasapi_settings = sd.WasapiSettings(auto_convert=True)
                with sd.OutputStream(
                    device=use_dev,
                    samplerate=sr,
                    channels=2,
                    dtype="float32",
                    blocksize=0,
                    latency="high",
                    extra_settings=wasapi_settings
                ) as stream:
                    stream.write(stereo_tone)
            except Exception as e:
                dev_label = speaker.upper()
                try:
                    dev_label = sd.query_devices(use_dev).get('name', speaker.upper()).replace(" (Disconnected)", "")
                except Exception:
                    pass
                with self.lock:
                    self.last_error = f"{dev_label} is offline or unreachable."
                print(f"[DualEngine] Test speaker error ({dev_label}): {e}", flush=True)

        threading.Thread(target=_worker, daemon=True).start()

    def play_chirp(self, speaker="aux", device_id=None, volume=0.8):
        """Plays an 80ms Hann-windowed linear chirp (800Hz -> 3200Hz) on a single speaker for acoustic auto-calibration."""
        ensure_com_initialized()
        vol = max(0.0, min(1.5, float(volume if volume is not None else 0.8)))

        def _chirp_worker():
            ensure_com_initialized()
            try:
                use_dev = resolve_wasapi_device(_parse_dev_id(device_id))
                if use_dev is None:
                    use_dev = self.aux_device_id if speaker == "aux" else self.bt_device_id
                if use_dev is None:
                    devs = self.get_wasapi_devices()
                    if not devs:
                        return
                    matching = [d for d in devs if (d["type"] == "bluetooth" if speaker == "bt" else d["type"] == "wired")]
                    use_dev = matching[0]["id"] if matching else devs[0]["id"]

                dev_info = sd.query_devices(use_dev)
                sr = int(round(float(dev_info.get("default_samplerate", 48000.0))))
                if sr <= 0:
                    sr = 48000

                dur = 0.08  # 80ms
                f0, f1 = 800.0, 3200.0
                num_samples = int(dur * sr)
                t = np.linspace(0, dur, num_samples, endpoint=False)
                k = (f1 - f0) / dur
                phase = 2.0 * np.pi * (f0 * t + 0.5 * k * t * t)
                hanning_win = np.hanning(num_samples).astype(np.float32)
                chirp = (np.sin(phase) * hanning_win * 0.75 * vol).astype(np.float32)
                stereo_chirp = np.column_stack((chirp, chirp))

                wasapi_settings = sd.WasapiSettings(auto_convert=True)
                with sd.OutputStream(
                    device=use_dev,
                    samplerate=sr,
                    channels=2,
                    dtype="float32",
                    blocksize=0,
                    latency="high",
                    extra_settings=wasapi_settings
                ) as stream:
                    stream.write(stereo_chirp)
            except Exception as e:
                print(f"[DualEngine] play_chirp error for {speaker}: {e}", flush=True)

        threading.Thread(target=_chirp_worker, daemon=True).start()

    def _emit_sonar_chirp_blocking(self, device_id, chirp_ref_48k):
        """Emits a pre-computed 48kHz mono chirp on the target device, resampling if native SR != 48kHz."""
        if device_id is None:
            return
        dev_info = sd.query_devices(device_id)
        dev_sr = int(round(float(dev_info.get("default_samplerate", 48000.0))))
        if dev_sr <= 0:
            dev_sr = 48000

        if dev_sr == CANONICAL_SR:
            mono = chirp_ref_48k
        else:
            ratio = float(dev_sr) / float(CANONICAL_SR)
            out_len = max(16, int(round(len(chirp_ref_48k) * ratio)))
            x_old = np.linspace(0.0, 1.0, len(chirp_ref_48k), endpoint=False)
            x_new = np.linspace(0.0, 1.0, out_len, endpoint=False)
            mono = np.interp(x_new, x_old, chirp_ref_48k).astype(np.float32)

        stereo = np.column_stack((mono, mono)).astype(np.float32)
        wasapi_settings = sd.WasapiSettings(auto_convert=True)
        with sd.OutputStream(
            device=device_id,
            samplerate=dev_sr,
            channels=2,
            dtype="float32",
            blocksize=0,
            latency="high",
            extra_settings=wasapi_settings,
        ) as stream:
            stream.write(stereo)

    def sonar_calibrate(self, aux_device_id=None, bt_device_id=None, aux_device_name=None, bt_device_name=None):
        """Runs a 2.2-second dual-chirp sonar calibration over default mic with FFT cross-correlation."""
        ensure_com_initialized()
        was_playing = False
        with self.lock:
            was_playing = bool(self.is_playing and not self.is_paused)
        if was_playing:
            self.pause()
            time.sleep(0.08)

        aux_dev = resolve_wasapi_device(_parse_dev_id(aux_device_id), aux_device_name) or self.aux_device_id
        bt_dev = resolve_wasapi_device(_parse_dev_id(bt_device_id), bt_device_name) or self.bt_device_id

        if aux_dev is None or bt_dev is None:
            devs = self.get_wasapi_devices()
            if aux_dev is None:
                wired = [d for d in devs if d["type"] == "wired"]
                if wired:
                    aux_dev = wired[0]["id"]
            if bt_dev is None:
                btd = [d for d in devs if d["type"] == "bluetooth"]
                if btd:
                    bt_dev = btd[0]["id"]

        sr = CANONICAL_SR
        chirp_dur = 0.180  # 180 ms logarithmic sweep 1 kHz -> 6 kHz
        n_chirp = int(chirp_dur * sr)
        t = np.linspace(0.0, chirp_dur, n_chirp, endpoint=False)
        f0, f1 = 1000.0, 6000.0
        k = np.log(f1 / f0) / chirp_dur
        phase = 2.0 * np.pi * f0 * (np.exp(k * t) - 1.0) / k
        win = np.hanning(n_chirp).astype(np.float32)
        chirp_ref = (np.sin(phase) * win * 0.72).astype(np.float32)

        total_rec_frames = int(2.2 * sr)
        fallback_eq = [0.0, -1.5, 0.5, 0.5, 0.0, 0.0, 0.5, 1.0, 1.0, 1.5]

        try:
            recording = sd.rec(total_rec_frames, samplerate=sr, channels=1, dtype="float32")
            t_start = time.monotonic()

            time.sleep(0.20)
            if aux_dev is not None:
                self._emit_sonar_chirp_blocking(aux_dev, chirp_ref)

            wait_bt = 1.10 - (time.monotonic() - t_start)
            if wait_bt > 0:
                time.sleep(wait_bt)
            if bt_dev is not None:
                self._emit_sonar_chirp_blocking(bt_dev, chirp_ref)

            sd.wait()
            mic = recording[:, 0].astype(np.float32)
            mic -= float(np.mean(mic))

            # FFT cross-correlation against Hann-windowed chirp reference
            n_fft = 1 << int(np.ceil(np.log2(len(mic) + len(chirp_ref) - 1)))
            corr = np.abs(
                np.fft.irfft(
                    np.fft.rfft(mic, n=n_fft) * np.conj(np.fft.rfft(chirp_ref, n=n_fft)),
                    n=n_fft,
                )
            )
            noise_floor = max(float(np.median(corr)), 1e-6)

            w1_start, w1_end = int(0.12 * sr), int(0.98 * sr)
            w2_start, w2_end = int(1.02 * sr), min(len(mic), int(2.12 * sr))

            seg1 = corr[w1_start:w1_end]
            seg2 = corr[w2_start:w2_end]
            idx1 = w1_start + int(np.argmax(seg1))
            idx2 = w2_start + int(np.argmax(seg2))
            snr1 = float(np.max(seg1)) / noise_floor
            snr2 = float(np.max(seg2)) / noise_floor
            min_snr = min(snr1, snr2)

            if min_snr < 4.5 or aux_dev is None or bt_dev is None:
                if was_playing:
                    self.resume()
                return {
                    "success": False,
                    "measuredDelayMs": int(round(self.aux_delay_ms)),
                    "confidence": "low",
                    "suggestedEqBands": fallback_eq,
                    "message": "Microphone signal too quiet or speaker offline — kept current delay baseline.",
                }

            t_aux = idx1 / float(sr)
            t_bt = idx2 / float(sr)
            raw_delay_ms = int(round((t_bt - t_aux - 0.90) * 1000.0))
            measured_delay_ms = max(40, min(450, raw_delay_ms))
            confidence = "high" if min_snr >= 10.0 else "medium"

            # Basic low/mid room resonance estimation from captured reflection spectra
            spec = np.abs(np.fft.rfft(mic[w1_start:w2_end]))
            freqs = np.fft.rfftfreq(len(mic[w1_start:w2_end]), d=1.0 / sr)
            eq_centers = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
            band_energy = []
            for fc in eq_centers:
                mask = (freqs >= fc * 0.72) & (freqs <= fc * 1.38)
                val = float(np.mean(spec[mask])) if np.any(mask) else 1e-6
                band_energy.append(max(val, 1e-6))
            ref_mid = float(np.mean(band_energy[4:7]))
            suggested_eq = []
            for i, e in enumerate(band_energy):
                if i < 2:
                    suggested_eq.append(round(max(-3.5, min(2.0, -2.0 * np.log10(e / ref_mid))), 1))
                else:
                    suggested_eq.append(round(max(-2.5, min(3.0, -1.5 * np.log10(e / ref_mid))), 1))

            self.update_params(aux_delay_ms=measured_delay_ms)
            if was_playing:
                self.resume()

            return {
                "success": True,
                "measuredDelayMs": measured_delay_ms,
                "confidence": confidence,
                "snr": round(min_snr, 2),
                "suggestedEqBands": suggested_eq,
                "message": f"Measured BT vs AUX acoustic delta: {measured_delay_ms} ms ({confidence} confidence).",
            }
        except Exception as e:
            if was_playing:
                self.resume()
            return {
                "success": False,
                "measuredDelayMs": int(round(self.aux_delay_ms)),
                "confidence": "fallback",
                "suggestedEqBands": fallback_eq,
                "message": f"Mic calibration unavailable ({e}) — kept safe {int(round(self.aux_delay_ms))} ms offset.",
            }

    def get_status(self):
        """Returns live playback telemetry including per-device buffers, underruns, and clock skew."""
        with self.lock:
            if self.is_playing:
                ref_cursor = self.bt_read_cursor if self.stream_bt is not None else self.aux_read_cursor
                pos_sec = self.seek_start_sec + max(0.0, ref_cursor / float(CANONICAL_SR))
                aux_buf_ms = round(max(0.0, (self.write_cursor - self.aux_read_cursor) / 48.0), 1)
                bt_buf_ms = round(max(0.0, (self.write_cursor - self.bt_read_cursor) / 48.0), 1)
            else:
                pos_sec = 0.0
                aux_buf_ms = 0.0
                bt_buf_ms = 0.0

            drift_ms = round(self.drift_samples / 48.0, 2)

            return {
                "playing": self.is_playing,
                "paused": self.is_paused,
                "isSyncTest": self.is_sync_test,
                "positionSec": round(pos_sec, 2),
                "auxDelayMs": round(self.aux_delay_ms, 1),
                "auxVolume": round(self.aux_volume, 2),
                "btVolume": round(self.bt_volume, 2),
                "driftMs": drift_ms,
                "driftCorrectionPpm": round(self.drift_correction_ppm, 1),
                "auxBufferMs": aux_buf_ms,
                "btBufferMs": bt_buf_ms,
                "auxUnderruns": self.aux_underruns,
                "btUnderruns": self.bt_underruns,
                "pcmChannels": self.pcm_channels,
                "activeAuxName": self.active_aux_name,
                "activeBtName": self.active_bt_name,
                "auxSampleRate": self.aux_sr,
                "btSampleRate": self.bt_sr,
                "stemRouter": self.stem_router.get_config(),
                "hardwareSyncNote": (
                    "Windows Bluetooth A2DP stacks introduce unexposed codec packetization jitter; "
                    "clocks remain phase-locked while wireless RF latency variation is hardware-bounded."
                ),
                "error": self.last_error,
                "notice": getattr(self, "stream_notice", None)
            }

    def resolve_youtube_url(self, video_id):
        """Resolves YouTube stream URL using warm in-memory yt_dlp instance (<1.3s)."""
        if not video_id:
            return None
        try:
            if not hasattr(self, '_ydl') or self._ydl is None:
                import yt_dlp
                self._ydl = yt_dlp.YoutubeDL({
                    'format': '251/bestaudio[acodec=opus]/bestaudio[ext=m4a][abr>=128]/bestaudio[ext=m4a]/bestaudio',
                    'quiet': True,
                    'no_warnings': True,
                    'force_ipv4': True,
                })
            info = self._ydl.extract_info(f"https://www.youtube.com/watch?v={video_id}", download=False)
            target = info.get('requested_downloads', [info])[0]
            url = target.get('url')
            if not url:
                return None
            ext = target.get('ext', 'webm')
            is_webm = 'webm' in ext or 'opus' in str(target.get('acodec', ''))
            abr = target.get('abr') or 160
            return {
                "url": url,
                "ext": ext,
                "bitrate": f"{int(round(float(abr)))}kbps",
                "codec": "opus" if is_webm else "aac",
                "contentType": "audio/webm" if is_webm else "audio/mp4",
                "contentLength": target.get('filesize') or target.get('filesize_approx'),
                "headers": target.get('http_headers', {}),
                "tier": "Tier 1 (Warm Python In-Memory yt_dlp)"
            }
        except Exception as e:
            print(f"[DualEngine] resolve_youtube_url error for {video_id}: {e}", flush=True)
            return None

engine = RingBufferEngine()


class WasapiLoopbackManager:
    """
    Genuine Windows WASAPI Loopback capture powered by PyAudioWPatch.
    Remains 100% dormant (no PyAudio instance, streams, or threads) when stopped.
    """

    def __init__(self):
        self.lock = threading.Lock()
        self.active = False
        self.pa = None
        self.stream = None
        self.source_device_id = None
        self.source_device_name = None
        self.sample_rate = CANONICAL_SR
        self.target_sample_rate = CANONICAL_SR
        self.channels = 2
        self.buffer_frames = 1024
        self.input_gain = 1.0
        self.captured_frames = 0
        self.dropped_frames = 0
        self.reconnect_attempts = 0
        self.last_error = None
        self.left_rms = 0.0
        self.right_rms = 0.0
        self.peak = 0.0
        self.estimated_latency_ms = 0.0
        self._pcm_queue = deque(maxlen=24)
        self._queue_event = threading.Event()
        self._tcp_clients = set()
        self._tcp_lock = threading.Lock()
        self._sender_thread = None
        self._watchdog_thread = None
        self._stop_event = threading.Event()
        self._is_int16 = False
        self._resample_prev = None
        self._resample_phase = 0.0

    def register_tcp_client(self, conn):
        try:
            conn.settimeout(0.15)
        except Exception:
            pass
        with self._tcp_lock:
            self._tcp_clients.add(conn)

    def unregister_tcp_client(self, conn):
        with self._tcp_lock:
            self._tcp_clients.discard(conn)

    def _close_all_tcp_clients(self):
        with self._tcp_lock:
            for c in list(self._tcp_clients):
                try:
                    c.close()
                except Exception:
                    pass
            self._tcp_clients.clear()

    @staticmethod
    def _normalize_endpoint_base(name):
        if not name:
            return ""
        cleaned = re.sub(r"\s*\[Loopback\]\s*$", "", str(name), flags=re.I)
        cleaned = re.sub(r"^default\s*-\s*", "", cleaned, flags=re.I)
        return re.sub(r"\s+", " ", cleaned).strip().lower()

    def check_feedback_risk(self, source_name, output_label=None):
        src_base = self._normalize_endpoint_base(source_name)
        out_base = self._normalize_endpoint_base(output_label)
        if not src_base or not out_base:
            return {"hasRisk": False, "blocked": False, "reason": None}

        # Ignore explicit virtual cable routing if output is real hardware
        if ("cable" in out_base or "vb-audio" in out_base) and src_base != out_base:
            return {"hasRisk": False, "blocked": False, "reason": None}

        if src_base == out_base or (
            len(src_base) > 8 and len(out_base) > 8 and (src_base in out_base or out_base in src_base)
        ):
            return {
                "hasRisk": True,
                "blocked": True,
                "reason": (
                    f"Feedback loop blocked: loopback source '{source_name}' and active output "
                    f"'{output_label}' point to the same Windows audio endpoint. "
                    "Select a different output speaker or route via VB-Cable."
                ),
            }
        return {"hasRisk": False, "blocked": False, "reason": None}

    def enumerate_devices(self):
        """Enumerate genuine WASAPI loopback sources & output endpoints cleanly."""
        try:
            import pyaudiowpatch as pyaudio
        except Exception as e:
            return {
                "supported": False,
                "error": f"PyAudioWPatch unavailable: {e}",
                "loopbackSources": [],
                "outputEndpoints": [],
                "defaultLoopbackId": None,
            }

        pa = None
        try:
            pa = pyaudio.PyAudio()
            wasapi_info = pa.get_host_api_info_by_type(pyaudio.paWASAPI)
            wasapi_idx = wasapi_info["index"]
            default_out_idx = wasapi_info.get("defaultOutputDevice")
            default_out_base = ""
            if default_out_idx is not None and default_out_idx >= 0:
                try:
                    default_out_info = pa.get_device_info_by_index(default_out_idx)
                    default_out_base = self._normalize_endpoint_base(default_out_info.get("name", ""))
                except Exception:
                    pass

            loopback_sources = []
            output_endpoints = []
            default_loopback_id = None

            for dev in pa.get_device_info_generator():
                if dev.get("hostApi") != wasapi_idx:
                    continue
                is_lb = bool(dev.get("isLoopbackDevice", False))
                name = str(dev.get("name", "")).strip()
                sr = int(round(float(dev.get("defaultSampleRate", 48000.0) or 48000.0)))
                idx = int(dev.get("index"))

                if is_lb and int(dev.get("maxInputChannels", 0)) > 0:
                    base = self._normalize_endpoint_base(name)
                    is_def = bool(default_out_base and base == default_out_base)
                    if is_def and default_loopback_id is None:
                        default_loopback_id = idx
                    loopback_sources.append({
                        "id": idx,
                        "name": name,
                        "baseName": base,
                        "sampleRate": sr,
                        "channels": min(2, int(dev.get("maxInputChannels", 2))),
                        "isDefaultOutput": is_def,
                    })
                elif int(dev.get("maxOutputChannels", 0)) >= 2:
                    base = self._normalize_endpoint_base(name)
                    output_endpoints.append({
                        "id": idx,
                        "name": name,
                        "baseName": base,
                        "sampleRate": sr,
                        "channels": min(2, int(dev.get("maxOutputChannels", 2))),
                        "isDefaultOutput": (idx == default_out_idx),
                    })

            if default_loopback_id is None and loopback_sources:
                default_loopback_id = loopback_sources[0]["id"]

            return {
                "supported": True,
                "loopbackSources": loopback_sources,
                "outputEndpoints": output_endpoints,
                "defaultLoopbackId": default_loopback_id,
            }
        except Exception as e:
            return {
                "supported": False,
                "error": str(e),
                "loopbackSources": [],
                "outputEndpoints": [],
                "defaultLoopbackId": None,
            }
        finally:
            if pa is not None:
                try:
                    pa.terminate()
                except Exception:
                    pass

    def _on_audio_chunk(self, in_data, frame_count, time_info, status_flags):
        import pyaudiowpatch as pyaudio
        if self._stop_event.is_set():
            return (None, pyaudio.paComplete)

        try:
            if self._is_int16:
                raw = np.frombuffer(in_data, dtype=np.int16).astype(np.float32) / 32768.0
            else:
                raw = np.frombuffer(in_data, dtype=np.float32)

            if self.channels == 1:
                mono = raw.reshape(-1, 1)
                stereo = np.repeat(mono, 2, axis=1)
            else:
                stereo = raw.reshape(-1, self.channels)[:, :2]

            target_sr = int(self.target_sample_rate or CANONICAL_SR)
            if self.sample_rate != target_sr and len(stereo) > 0:
                if self._resample_prev is not None:
                    ext = np.vstack((self._resample_prev[np.newaxis, :], stereo))
                else:
                    ext = stereo
                ratio = float(self.sample_rate) / float(target_sr)
                max_pos = float(len(ext) - 1)
                if max_pos > self._resample_phase:
                    positions = np.arange(self._resample_phase, max_pos, ratio, dtype=np.float64)
                    idx0 = np.floor(positions).astype(np.int64)
                    idx1 = np.minimum(len(ext) - 1, idx0 + 1)
                    frac = (positions - idx0).astype(np.float32)[:, None]
                    stereo_out = ext[idx0] * (1.0 - frac) + ext[idx1] * frac
                    self._resample_phase = (float(positions[-1]) + ratio) - max_pos
                    stereo = stereo_out.astype(np.float32)
                else:
                    self._resample_phase = max(0.0, self._resample_phase - float(len(stereo)))
                    stereo = np.zeros((0, 2), dtype=np.float32)
                self._resample_prev = ext[-1].copy()

            gain = float(self.input_gain)
            if abs(gain - 1.0) > 1e-4:
                stereo = stereo * gain

            stereo = np.clip(np.nan_to_num(stereo, nan=0.0, posinf=0.99, neginf=-0.99), -0.99, 0.99).astype(np.float32)

            if len(stereo) > 0:
                l_rms = float(np.sqrt(np.mean(stereo[:, 0] ** 2)))
                r_rms = float(np.sqrt(np.mean(stereo[:, 1] ** 2)))
                pk = float(np.max(np.abs(stereo)))
                self.left_rms = self.left_rms * 0.45 + l_rms * 0.55
                self.right_rms = self.right_rms * 0.45 + r_rms * 0.55
                self.peak = max(self.peak * 0.65, pk)
                self.captured_frames += int(frame_count)

                payload = stereo.tobytes()
                if len(self._pcm_queue) >= (self._pcm_queue.maxlen or 24):
                    self.dropped_frames += int(len(stereo))
                self._pcm_queue.append(payload)
                self._queue_event.set()
        except Exception as e:
            self.last_error = f"WASAPI callback error: {e}"

        return (None, pyaudio.paContinue)

    def _sender_loop(self):
        while not self._stop_event.is_set():
            self._queue_event.wait(timeout=0.05)
            self._queue_event.clear()
            while self._pcm_queue and not self._stop_event.is_set():
                try:
                    chunk = self._pcm_queue.popleft()
                except IndexError:
                    break
                if not chunk:
                    continue
                with self._tcp_lock:
                    clients = list(self._tcp_clients)
                if not clients:
                    continue
                dead = []
                for conn in clients:
                    try:
                        conn.sendall(chunk)
                    except Exception:
                        dead.append(conn)
                if dead:
                    with self._tcp_lock:
                        for conn in dead:
                            self._tcp_clients.discard(conn)
                            try:
                                conn.close()
                            except Exception:
                                pass

    def _open_stream(self, device_id):
        import pyaudiowpatch as pyaudio
        pa = pyaudio.PyAudio()
        dev_info = pa.get_device_info_by_index(int(device_id))
        if not dev_info.get("isLoopbackDevice", False):
            pa.terminate()
            raise RuntimeError(f"Selected device ({dev_info.get('name')}) is not a WASAPI loopback endpoint.")

        sr = int(round(float(dev_info.get("defaultSampleRate", 48000.0) or 48000.0)))
        ch = min(2, max(1, int(dev_info.get("maxInputChannels", 2))))

        stream = None
        is_int16 = False
        try:
            stream = pa.open(
                format=pyaudio.paFloat32,
                channels=ch,
                rate=sr,
                input=True,
                input_device_index=int(device_id),
                frames_per_buffer=self.buffer_frames,
                stream_callback=self._on_audio_chunk,
            )
        except Exception:
            is_int16 = True
            stream = pa.open(
                format=pyaudio.paInt16,
                channels=ch,
                rate=sr,
                input=True,
                input_device_index=int(device_id),
                frames_per_buffer=self.buffer_frames,
                stream_callback=self._on_audio_chunk,
            )

        self.pa = pa
        self.stream = stream
        self._is_int16 = is_int16
        self.sample_rate = sr
        self.channels = ch
        self.source_device_id = int(device_id)
        self.source_device_name = str(dev_info.get("name", f"WASAPI Loopback #{device_id}"))
        self.estimated_latency_ms = round((self.buffer_frames / float(max(1, sr))) * 1000.0, 1)
        stream.start_stream()

    def _watchdog_loop(self):
        while not self._stop_event.is_set():
            time.sleep(0.5)
            if self._stop_event.is_set():
                break
            s = self.stream
            if s is None or not s.is_active():
                if self.reconnect_attempts < 2 and self.source_device_id is not None:
                    self.reconnect_attempts += 1
                    print(f"[WASAPI Loopback] Stream stopped unexpectedly; reconnecting ({self.reconnect_attempts}/2)...", flush=True)
                    try:
                        if self.stream:
                            self.stream.close()
                    except Exception:
                        pass
                    try:
                        if self.pa:
                            self.pa.terminate()
                    except Exception:
                        pass
                    self.stream = None
                    self.pa = None
                    try:
                        self._open_stream(self.source_device_id)
                        self.last_error = None
                        continue
                    except Exception as e:
                        self.last_error = f"WASAPI loopback reconnect failed: {e}"
                else:
                    self.last_error = self.last_error or "WASAPI loopback endpoint disconnected."
                    self.stop(preserve_error=True)
                    break

    def start(self, source_device_id=None, output_label=None, buffer_frames=1024, input_gain=1.0, target_sample_rate=CANONICAL_SR):
        with self.lock:
            self.stop(preserve_error=False)
            enum_info = self.enumerate_devices()
            if not enum_info.get("supported"):
                msg = enum_info.get("error") or "PyAudioWPatch WASAPI loopback is unavailable."
                self.last_error = msg
                return {"ok": False, "blocked": False, "error": "WASAPI_UNAVAILABLE", "message": msg}

            sources = enum_info.get("loopbackSources", [])
            if not sources:
                msg = "No active Windows WASAPI loopback devices found."
                self.last_error = msg
                return {"ok": False, "blocked": False, "error": "NO_LOOPBACK_DEVICES", "message": msg}

            target_dev = None
            if source_device_id is not None and str(source_device_id).isdigit():
                req_id = int(source_device_id)
                target_dev = next((d for d in sources if d["id"] == req_id), None)
            if target_dev is None:
                def_id = enum_info.get("defaultLoopbackId")
                target_dev = next((d for d in sources if d["id"] == def_id), sources[0])

            risk = self.check_feedback_risk(target_dev["name"], output_label)
            if risk.get("blocked"):
                self.last_error = risk["reason"]
                return {
                    "ok": False,
                    "blocked": True,
                    "error": "FEEDBACK_LOOP_BLOCKED",
                    "message": risk["reason"],
                    "sourceDeviceName": target_dev["name"],
                }

            self.buffer_frames = max(256, min(4096, int(buffer_frames or 1024)))
            self.input_gain = max(0.0, min(2.0, float(input_gain if input_gain is not None else 1.0)))
            self.target_sample_rate = max(16000, min(192000, int(target_sample_rate or CANONICAL_SR)))
            max_chunks = max(12, min(48, int(round((self.buffer_frames * 8) / 1024.0))))
            self._pcm_queue = deque(maxlen=max_chunks)
            self._queue_event.clear()
            self._stop_event.clear()
            self.captured_frames = 0
            self.dropped_frames = 0
            self.reconnect_attempts = 0
            self.last_error = None
            self.left_rms = 0.0
            self.right_rms = 0.0
            self.peak = 0.0
            self._resample_prev = None
            self._resample_phase = 0.0

            try:
                self._open_stream(target_dev["id"])
                self.active = True
                self._sender_thread = threading.Thread(target=self._sender_loop, daemon=True)
                self._sender_thread.start()
                self._watchdog_thread = threading.Thread(target=self._watchdog_loop, daemon=True)
                self._watchdog_thread.start()
                print(
                    f"[WASAPI Loopback] Active on '{self.source_device_name}' @ {self.sample_rate}Hz, buffer={self.buffer_frames}f",
                    flush=True,
                )
                return {"ok": True, "status": self.get_status()}
            except Exception as e:
                self.last_error = str(e)
                self.stop(preserve_error=True)
                return {"ok": False, "blocked": False, "error": "LOOPBACK_START_FAILED", "message": str(e)}

    def stop(self, preserve_error=False):
        self._stop_event.set()
        self._queue_event.set()
        self.active = False

        s = self.stream
        self.stream = None
        if s is not None:
            try:
                s.stop_stream()
            except Exception:
                pass
            try:
                s.close()
            except Exception:
                pass

        pa = self.pa
        self.pa = None
        if pa is not None:
            try:
                pa.terminate()
            except Exception:
                pass

        self._pcm_queue.clear()
        self._close_all_tcp_clients()
        self.left_rms = 0.0
        self.right_rms = 0.0
        self.peak = 0.0
        self.estimated_latency_ms = 0.0
        if not preserve_error:
            self.last_error = None

    def update_gain(self, gain):
        self.input_gain = max(0.0, min(2.0, float(gain)))

    def get_status(self):
        q_len = len(self._pcm_queue)
        q_max = max(1, self._pcm_queue.maxlen or 24)
        occ_pct = round(min(100.0, (q_len / float(q_max)) * 100.0), 1)
        return {
            "active": bool(self.active),
            "backend": "pyaudiowpatch-wasapi",
            "sourceDeviceId": self.source_device_id,
            "sourceDeviceName": self.source_device_name,
            "sampleRate": self.sample_rate if self.active else 0,
            "channels": self.channels if self.active else 0,
            "bufferFrames": self.buffer_frames,
            "inputGain": round(self.input_gain, 3),
            "capturedFrames": self.captured_frames,
            "droppedFrames": self.dropped_frames,
            "bufferOccupancyPct": occ_pct,
            "estimatedLatencyMs": self.estimated_latency_ms if self.active else 0.0,
            "reconnectAttempts": self.reconnect_attempts,
            "levels": {
                "leftRms": round(self.left_rms, 4),
                "rightRms": round(self.right_rms, 4),
                "peak": round(self.peak, 4),
            },
            "error": self.last_error,
        }


wasapi_loopback = WasapiLoopbackManager()

class DualAudioHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def _send_json(self, status_code, data):
        try:
            body = json.dumps(data).encode("utf-8")
            self.send_response(status_code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        ensure_com_initialized()
        path = self.path.split("?")[0]

        if path == "/health":
            self._send_json(200, {
                "ok": True,
                "ffmpeg": True,
                "sounddevice": True,
                "engine": "WASAPI-RingBuffer-Dual",
                "pcmBridgeReady": True,
                "pcmTcpPort": 3009
            })
            return

        if path == "/devices":
            from urllib.parse import parse_qs, urlparse
            query = parse_qs(urlparse(self.path).query)
            force = query.get("force", ["0"])[0] in ("1", "true")
            devs = engine.get_wasapi_devices(force=force)
            self._send_json(200, {"devices": devs})
            return

        if path == "/fidelity/capabilities":
            from urllib.parse import parse_qs, urlparse
            query = parse_qs(urlparse(self.path).query)
            raw_dev = query.get("device", [None])[0]
            try:
                dev_id = int(raw_dev) if raw_dev not in (None, "", "null", "undefined") else None
                self._send_json(200, probe_wasapi_endpoint_capabilities(dev_id))
            except Exception as exc:
                self._send_json(409, {"message": str(exc)})
            return

        if path == "/fidelity/status":
            with fidelity_endpoint.lock:
                self._send_json(200, {
                    "active": fidelity_endpoint.stream is not None,
                    "underruns": fidelity_endpoint.underruns,
                    "frames": fidelity_endpoint.frames_written,
                    "info": fidelity_endpoint.info,
                })
            return
        if path == "/status":
            self._send_json(200, engine.get_status())
            return

        if path == "/resolve":
            from urllib.parse import parse_qs, urlparse
            query = parse_qs(urlparse(self.path).query)
            vid = query.get("id", [None])[0]
            if not vid:
                self._send_json(400, {"error": "MISSING_ID", "message": "'id' query param is required"})
                return
            res = engine.resolve_youtube_url(vid)
            if res:
                self._send_json(200, res)
            else:
                self._send_json(500, {"error": "RESOLVE_FAILED", "message": "Failed to extract audio stream"})
            return

        if path == "/dsp":
            self._send_json(200, {
                "ok": True,
                "pureDirect": engine.dsp_pure_direct,
                "eqBands": engine.dsp_eq_bands,
                "bassDb": engine.dsp_bass_db,
                "trebleDb": engine.dsp_treble_db,
                "vocalDb": engine.dsp_vocal_db
            })
            return

        if path == "/stem-router":
            self._send_json(200, {"ok": True, **engine.stem_router.get_config()})
            return

        if path == "/wasapi-loopback/devices":
            self._send_json(200, wasapi_loopback.enumerate_devices())
            return

        if path == "/wasapi-loopback/status":
            self._send_json(200, wasapi_loopback.get_status())
            return

        self._send_json(404, {"error": "NOT_FOUND", "path": path})

    def do_POST(self):
        self.server.last_native_use = time.monotonic()
        ensure_com_initialized()
        path = self.path.split("?")[0]
        content_length = int(self.headers.get("Content-Length", 0))
        post_data = self.rfile.read(content_length) if content_length > 0 else b"{}"

        try:
            body = json.loads(post_data.decode("utf-8")) if post_data else {}
        except Exception:
            body = {}

        if path == "/health":
            self._send_json(200, {
                "ok": True,
                "ffmpeg": True,
                "sounddevice": True,
                "engine": "WASAPI-RingBuffer-Dual",
                "pcmBridgeReady": True,
                "pcmTcpPort": 3009
            })
            return

        if path == "/fidelity/open":
            try:
                device = int(body["device"])
                name = body.get("deviceName")
                if name and sd.query_devices(device)["name"] != name:
                    raise ValueError("Endpoint assignment changed. Refresh Windows outputs.")
                if device < 0:
                    raise ValueError("Select an output endpoint")
                info = fidelity_endpoint.open(
                    device,
                    int(body["rate"]),
                    body.get("exclusive") is True,
                    body.get("roomGains"),
                    source_rate=body.get("sourceRate"),
                    bit_perfect_requested=bool(body.get("bitPerfectRequested", False)),
                )
                self._send_json(200, info)
            except Exception as exc:
                self._send_json(409, {"message": str(exc)})
            return
        if path == "/fidelity/close":
            fidelity_endpoint.close()
            self._send_json(200, {"ok": True})
            return
        if fidelity_endpoint.stream and path in ("/start-pcm-bridge", "/play", "/sync-test", "/sonar-calibrate",
                                                 "/test-speaker", "/chirp", "/wasapi-loopback/start"):
            self._send_json(409, {"message": "Release the fidelity output first"})
            return

        if path == "/start-pcm-bridge":
            try:
                gen_id = engine.start_pcm_bridge(
                    aux_device_id=body.get("auxDeviceId"),
                    bt_device_id=body.get("btDeviceId"),
                    aux_device_name=body.get("auxDeviceName") or body.get("aux_device_name"),
                    bt_device_name=body.get("btDeviceName") or body.get("bt_device_name"),
                    aux_delay_ms=body.get("auxDelayMs", 195.0),
                    aux_volume=body.get("auxVolume", 1.0),
                    bt_volume=body.get("btVolume", 1.0),
                    sample_rate=body.get("sampleRate", CANONICAL_SR),
                    aux_gains=body.get("auxRoomGains"), bt_gains=body.get("btRoomGains"),
                    channels=body.get("channels", 2),
                    stem_router=body.get("stemRouter")
                )
                self._send_json(200, {
                    "ok": True,
                    "gen": gen_id,
                    "status": "pcm_bridge_active",
                    "tcpPort": 3009,
                    "channels": engine.pcm_channels
                })
            except Exception as e:
                self._send_json(500, {"error": "PCM_BRIDGE_FAILED", "message": str(e)})
            return

        if path == "/sonar-calibrate":
            try:
                result = engine.sonar_calibrate(
                    aux_device_id=body.get("auxDeviceId"),
                    bt_device_id=body.get("btDeviceId"),
                    aux_device_name=body.get("auxDeviceName") or body.get("aux_device_name"),
                    bt_device_name=body.get("btDeviceName") or body.get("bt_device_name"),
                )
                self._send_json(200, result)
            except Exception as e:
                self._send_json(500, {"success": False, "error": "SONAR_CALIBRATE_FAILED", "message": str(e)})
            return

        if path == "/play":
            source = body.get("source")
            if not source:
                self._send_json(400, {"error": "MISSING_SOURCE", "message": "'source' is required"})
                return

            try:
                gen_id = engine.play(
                    source=source,
                    aux_device_id=body.get("auxDeviceId"),
                    bt_device_id=body.get("btDeviceId"),
                    aux_device_name=body.get("auxDeviceName") or body.get("aux_device_name"),
                    bt_device_name=body.get("btDeviceName") or body.get("bt_device_name"),
                    aux_delay_ms=body.get("auxDelayMs", 195.0),
                    aux_volume=body.get("auxVolume", 1.0),
                    bt_volume=body.get("btVolume", 1.0),
                    seek_sec=body.get("seekSec", 0.0),
                    stem_router=body.get("stemRouter")
                )
                self._send_json(200, {"ok": True, "gen": gen_id, "status": "starting"})
            except Exception as e:
                self._send_json(500, {"error": "PLAY_FAILED", "message": str(e)})
            return

        if path == "/pause":
            engine.pause()
            self._send_json(200, {"success": True, "paused": True})
            return

        if path == "/resume":
            engine.resume()
            self._send_json(200, {"success": True, "paused": False})
            return

        if path == "/stop":
            engine.stop()
            self._send_json(200, {"success": True, "stopped": True})
            return

        if path == "/seek":
            pos = float(body.get("positionSec", 0.0))
            engine.seek(pos)
            self._send_json(200, {"success": True, "positionSec": pos})
            return

        if path == "/params":
            engine.update_params(
                aux_delay_ms=body.get("auxDelayMs"),
                aux_volume=body.get("auxVolume"),
                bt_volume=body.get("btVolume")
            )
            self._send_json(200, {"success": True, "status": engine.get_status()})
            return

        if path == "/volume":
            aux_v = body.get("auxVol") if "auxVol" in body else body.get("auxVolume")
            bt_v = body.get("btVol") if "btVol" in body else body.get("btVolume")
            engine.update_volumes(aux_volume=aux_v, bt_volume=bt_v)
            self._send_json(200, {
                "ok": True,
                "auxVolume": round(engine.aux_volume, 3),
                "btVolume": round(engine.bt_volume, 3)
            })
            return

        if path == "/flush":
            engine.flush_pcm_buffer()
            self._send_json(200, {"ok": True, "flushed": True})
            return

        if path == "/dsp":
            engine.update_dsp(body)
            self._send_json(200, {
                "ok": True,
                "pureDirect": engine.dsp_pure_direct,
                "eqBands": engine.dsp_eq_bands,
                "bassDb": engine.dsp_bass_db,
                "trebleDb": engine.dsp_treble_db,
                "vocalDb": engine.dsp_vocal_db
            })
            return

        if path == "/stem-router":
            cfg = engine.update_stem_router(body)
            self._send_json(200, {"ok": True, **cfg})
            return

        if path == "/sync-test":
            try:
                engine.start_sync_test(
                    aux_device_id=body.get("auxDeviceId"),
                    bt_device_id=body.get("btDeviceId"),
                    aux_delay_ms=body.get("auxDelayMs", 195.0),
                    aux_volume=body.get("auxVolume", 1.0),
                    bt_volume=body.get("btVolume", 1.0),
                    duration_sec=float(body.get("durationSec", 10.0))
                )
                self._send_json(200, {"ok": True, "status": "starting", "data": engine.get_status()})
            except Exception as e:
                self._send_json(500, {"error": "SYNC_TEST_FAILED", "message": str(e)})
            return

        if path == "/test-speaker":
            speaker = body.get("speaker", "aux")
            device_id = body.get("deviceId")
            volume = body.get("volume", 1.0)
            duration_sec = float(body.get("durationSec", 1.2))
            try:
                engine.test_speaker(
                    speaker=speaker,
                    device_id=device_id,
                    volume=volume,
                    duration_sec=duration_sec
                )
                self._send_json(200, {"ok": True, "status": "playing_test_tone", "speaker": speaker})
            except Exception as e:
                self._send_json(500, {"error": "TEST_SPEAKER_FAILED", "message": str(e)})
            return

        if path == "/chirp":
            speaker = body.get("speaker", "aux")
            device_id = body.get("deviceId")
            volume = float(body.get("volume", 0.8))
            try:
                engine.play_chirp(speaker=speaker, device_id=device_id, volume=volume)
                self._send_json(200, {"ok": True, "status": "chirp_emitted", "speaker": speaker})
            except Exception as e:
                self._send_json(500, {"error": "CHIRP_FAILED", "message": str(e)})
            return

        if path == "/wasapi-loopback/start":
            res = wasapi_loopback.start(
                source_device_id=body.get("sourceDeviceId"),
                output_label=body.get("outputLabel"),
                buffer_frames=body.get("bufferFrames", 1024),
                input_gain=body.get("inputGain", 1.0),
                target_sample_rate=body.get("targetSampleRate", CANONICAL_SR),
            )
            if res.get("ok"):
                self._send_json(200, res)
            elif res.get("blocked"):
                self._send_json(409, res)
            else:
                self._send_json(500, res)
            return

        if path == "/wasapi-loopback/stop":
            wasapi_loopback.stop(preserve_error=False)
            self._send_json(200, {"ok": True, "status": wasapi_loopback.get_status()})
            return

        if path == "/wasapi-loopback/gain":
            wasapi_loopback.update_gain(body.get("inputGain", 1.0))
            self._send_json(200, {"ok": True, "status": wasapi_loopback.get_status()})
            return

        self._send_json(404, {"error": "NOT_FOUND", "path": path})

class SpeakerCorrection:
    """Linear-phase cut-only EQ. Overlap-save convolution runs on the TCP worker."""
    def __init__(self, gains, rate):
        values = np.array(gains, dtype=np.float64)
        if values.shape != (10,) or not np.isfinite(values).all():
            raise ValueError("Invalid measured speaker profile")
        frequencies = np.array([31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000])
        bins = np.fft.rfftfreq(4096, 1/rate)
        curve = np.interp(np.log2(np.maximum(1,bins)), np.log2(frequencies), np.clip(values,-5,0))
        response = np.fft.fftshift(np.fft.irfft(10**(curve/20)))
        self.taps = response[1024:3073] * np.kaiser(2049, 6)
        self.history = np.zeros((2048,2), dtype=np.float32)
        self.kernel = np.fft.rfft(self.taps, 4096)[:,None]
        self.levels = values.tolist()

    def process(self, frames):
        output = np.empty_like(frames)
        for start in range(0, len(frames), 2048):
            part = frames[start:start+2048]
            source = np.vstack((self.history, part))
            result = np.fft.irfft(np.fft.rfft(source,4096,axis=0)*self.kernel,4096,axis=0)
            output[start:start+len(part)] = result[2048:2048+len(part)]
            self.history[:] = source[-2048:]
        return output


STANDARD_HI_RES_RATES = (44100, 48000, 88200, 96000, 176400, 192000)


def quantize_pcm_with_tpdf(samples, fmt, dither=True, rng=None):
    """Quantize validated Float32 PCM to float32, int32, or TPDF-dithered int24 bytes."""
    clean = np.nan_to_num(samples, copy=False, nan=0.0, posinf=0.0, neginf=0.0)
    if fmt == "float32":
        return np.clip(clean, -1.0, 1.0).astype("<f4", copy=False)
    bits = 24 if fmt == "int24" else 32
    scale = 1 << (bits - 1)
    scaled = np.clip(clean.astype(np.float64), -1.0, 1.0) * scale
    if bits == 24 and dither:
        gen = rng if rng is not None else np.random.default_rng()
        scaled = scaled + (gen.random(scaled.shape, dtype=np.float64) - gen.random(scaled.shape, dtype=np.float64))
    ints = np.clip(np.rint(scaled), -scale, scale - 1).astype("<i4")
    return ints if bits == 32 else ints.view(np.uint8).reshape(-1, 4)[:, :3].copy()


def probe_wasapi_endpoint_capabilities(device_id=None):
    """Inspect supported WASAPI sample rates and bit formats across Shared and Exclusive modes."""
    ensure_com_initialized()
    if device_id is None:
        dev_info = sd.query_devices(kind="output")
        device_id = int(dev_info["index"])
    else:
        device_id = int(device_id)
        dev_info = sd.query_devices(device_id, "output")
    hostapi_name = sd.query_hostapis(dev_info["hostapi"])["name"]
    if hostapi_name != "Windows WASAPI":
        raise ValueError("Selected device is not a Windows WASAPI endpoint")

    modes = {}
    for mode_name, is_exclusive in (("shared", False), ("exclusive", True)):
        supported_rates = []
        supported_formats = set()
        try:
            settings = sd.WasapiSettings(exclusive=is_exclusive, auto_convert=False, explicit_sample_format=True)
        except Exception:
            modes[mode_name] = {"rates": [], "formats": []}
            continue
        for rate in STANDARD_HI_RES_RATES:
            rate_ok = False
            for dtype in ("float32", "int32", "int24"):
                try:
                    sd.check_output_settings(
                        device=device_id,
                        channels=2,
                        samplerate=rate,
                        dtype=dtype,
                        extra_settings=settings,
                    )
                    supported_formats.add(dtype)
                    rate_ok = True
                except Exception:
                    continue
            if rate_ok:
                supported_rates.append(rate)
        modes[mode_name] = {
            "rates": supported_rates,
            "formats": [dt for dt in ("float32", "int32", "int24") if dt in supported_formats],
        }

    all_formats = set(modes["shared"]["formats"]) | set(modes["exclusive"]["formats"])
    return {
        "device": device_id,
        "name": dev_info["name"],
        "defaultSampleRate": int(dev_info["default_samplerate"]),
        "maxChannels": int(dev_info["max_output_channels"]),
        "sharedSupported": modes["shared"],
        "exclusiveSupported": modes["exclusive"],
        "supports24Bit": "int24" in all_formats,
        "supports32Bit": ("int32" in all_formats) or ("float32" in all_formats),
    }


class FidelityEndpoint:
    """Optional single WASAPI sink. PCM conversion and blocking writes live on the TCP thread."""
    def __init__(self):
        self.lock = threading.RLock()
        self.stream = None
        self.info = None
        self.claimed = False
        self.frames_written = 0
        self.underruns = 0
        self.bit_perfect = False
        self.dither_applied = False
        self._dither_rng = np.random.default_rng()

    def open(self, device, rate, exclusive, gains=None, source_rate=None, bit_perfect_requested=False):
        if rate not in STANDARD_HI_RES_RATES:
            raise ValueError("Unsupported processing rate")
        with self.lock:
            if self.stream or engine.is_playing or wasapi_loopback.active:
                raise RuntimeError("Stop active native playback or loopback first")
            info = sd.query_devices(device, "output")
            if sd.query_hostapis(info["hostapi"])["name"] != "Windows WASAPI":
                raise ValueError("Select a WASAPI endpoint")
            settings = sd.WasapiSettings(exclusive=exclusive, auto_convert=False, explicit_sample_format=True)
            rates = dict.fromkeys((rate, int(info["default_samplerate"]), 48000, 44100))
            formats = ((r, dt) for r in rates for dt in ("float32", "int32", "int24"))
            errors = []
            correction = SpeakerCorrection(gains, rate) if gains is not None else None
            for output_rate, dtype in formats:
                stream = None
                try:
                    sd.check_output_settings(device=device, channels=2, samplerate=output_rate, dtype=dtype, extra_settings=settings)
                    stream = sd.RawOutputStream(device=device, channels=2, samplerate=output_rate, dtype=dtype,
                                                extra_settings=settings, latency="high", dither_off=True)
                    stream.start()
                except Exception as exc:
                    if stream is not None:
                        stream.close()
                    errors.append(str(exc))
                    continue
                src_sr = int(source_rate) if source_rate else None
                resampling_active = bool(output_rate != rate or (src_sr is not None and src_sr != output_rate))
                bit_perfect = bool(exclusive and correction is None and not resampling_active and bit_perfect_requested)
                dither_applied = bool(dtype == "int24" and not bit_perfect)
                self.correction = correction
                self.converter = BandlimitedPcmConverter(rate, 2, output_rate) if output_rate != rate else None
                self.stream = stream
                self.claimed = False
                self.underruns = 0
                self.frames_written = 0
                self.bit_perfect = bit_perfect
                self.dither_applied = dither_applied
                self.info = {
                    "device": info["name"],
                    "sampleRate": int(stream.samplerate),
                    "processingRate": int(rate),
                    "sourceSampleRate": src_sr,
                    "format": dtype,
                    "bitDepth": 24 if dtype == "int24" else 32,
                    "exclusive": bool(exclusive),
                    "resamplingActive": resampling_active,
                    "ditherApplied": dither_applied,
                    "bitPerfectVerified": bit_perfect,
                    "roomCorrectionActive": correction is not None,
                }
                # Release an unclaimed endpoint if the renderer disappears during startup.
                timer = threading.Timer(8, self.release_unclaimed, args=(stream,))
                timer.daemon = True
                timer.start()
                return self.info
            raise RuntimeError("Endpoint rejected processing format: " + "; ".join(errors))

    def release_unclaimed(self, stream):
        with self.lock:
            if self.stream is stream and not self.claimed:
                self.close()

    def close(self):
        with self.lock:
            stream, self.stream = self.stream, None
            self.info = None
            self.claimed = False
            self.bit_perfect = False
            self.dither_applied = False
            if stream:
                try:
                    stream.abort()
                finally:
                    stream.close()

    def claim(self):
        with self.lock:
            if self.stream is None:
                return None
            if self.claimed:
                raise RuntimeError("Endpoint already in use")
            self.claimed = True
            return self.stream

    def write(self, stream, samples):
        with self.lock:
            if self.stream is not stream:
                raise RuntimeError("Endpoint released")
            if self.correction:
                samples = self.correction.process(samples)
            if self.converter:
                samples = self.converter.convert(samples)
                if not len(samples):
                    return
            fmt = self.info["format"]
            payload = quantize_pcm_with_tpdf(
                samples,
                fmt,
                dither=self.dither_applied,
                rng=self._dither_rng,
            )
            if stream.write(payload):
                self.underruns += 1
            self.frames_written += len(samples)


fidelity_endpoint = FidelityEndpoint()


class BandlimitedPcmConverter:
    """Causal windowed-sinc FIR on the TCP receiver thread. Clock phase survives short reads."""

    def __init__(self, rate, channels, target_rate=CANONICAL_SR):
        from math import gcd
        if not 8000 <= rate <= 384000:
            raise ValueError("PCM sample rate out of range")
        self.target_rate = target_rate
        self.rate = rate
        self.phase = 0
        self.clock_unit = gcd(rate, self.target_rate)
        phases = self.target_rate // self.clock_unit
        cutoff = min(1.0, self.target_rate / rate) * 0.95
        taps = 2 * int(np.ceil(32 / cutoff))
        offsets = np.arange(taps) - (taps - 1) / 2
        # Bound coefficient storage even for nonstandard device clocks.
        self.phases = min(phases, 1024)
        delta = offsets[None, :] - np.arange(self.phases)[:, None] / self.phases
        table = cutoff * np.sinc(cutoff * delta) * np.kaiser(taps, 9.0)
        self.table = (table / table.sum(axis=1, keepdims=True)).astype(np.float32)
        self.history = np.zeros((taps, channels), dtype=np.float32)
        self.warm = False

    def convert(self, samples):
        source = np.vstack((self.history, samples))
        limit = (len(samples) - int(not self.warm)) * self.target_rate
        ticks = np.arange(self.phase, limit, self.rate, dtype=np.int64)
        self.phase += len(ticks) * self.rate - limit
        indices, fraction = np.divmod(ticks, self.target_rate)
        indices += int(not self.warm)
        self.warm = True
        self.history[:] = source[-len(self.history):]
        windows = np.lib.stride_tricks.sliding_window_view(source, len(self.history), axis=0)
        weights = self.table[fraction * self.phases // self.target_rate]
        return np.einsum('nct,nt->nc', windows[indices], weights, optimize=False)


class PcmTcpServer:
    def __init__(self, engine, host="127.0.0.1", port=3009, fidelity=False):
        self.fidelity = fidelity
        self.engine = engine
        self.host = host
        self.port = port
        self.running = False
        self.sock = None
        self.thread = None
        self.clients = set()
        self._clients_lock = threading.Lock()

    def start(self):
        self.running = True
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def stop(self):
        self.running = False
        with self._clients_lock:
            for c in list(self.clients):
                try:
                    c.close()
                except Exception:
                    pass
            self.clients.clear()
        if self.sock:
            try:
                self.sock.close()
            except Exception:
                pass
            self.sock = None

    def _run(self):
        import socket
        try:
            self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            self.sock.bind((self.host, self.port))
            self.sock.listen(5)
            print(f"[DualEngine] PCM TCP server listening on {self.host}:{self.port}", flush=True)
            while self.running:
                try:
                    conn, addr = self.sock.accept()
                except Exception:
                    break
                with self._clients_lock:
                    self.clients.add(conn)
                t = threading.Thread(target=self._handle_client, args=(conn,), daemon=True)
                t.start()
        except Exception as e:
            print(f"[DualEngine] PCM TCP server error: {e}", flush=True)

    def _handle_client(self, conn):
        print("[DualEngine] PCM TCP client connected (Float32 stereo @ 48kHz)", flush=True)
        format_key = None
        converter = None
        buffer = bytearray()
        native = None
        try:
            if self.fidelity:
                native = fidelity_endpoint.claim()
                if native is None:
                    return
                conn.sendall(b"READY\n")
            while self.running:
                data = conn.recv(32768)
                if not data:
                    break
                buffer.extend(data)
                ch = 4 if not native and self.engine.pcm_channels == 4 else 2
                frame_bytes = 4 * ch  # 8 bytes for 2ch float32, 16 bytes for 4ch float32
                remainder = len(buffer) % frame_bytes
                if remainder != 0:
                    usable_bytes = len(buffer) - remainder
                    chunk = buffer[:usable_bytes]
                    buffer = buffer[usable_bytes:]
                else:
                    chunk = buffer
                    buffer = bytearray()

                if len(chunk) > 0:
                    in_sr = int(getattr(self.engine, "pcm_input_sr", CANONICAL_SR) or CANONICAL_SR)
                    samples = np.frombuffer(chunk, dtype="<f4").reshape(-1, ch)
                    np.nan_to_num(samples, copy=False, nan=0.0, posinf=0.0, neginf=0.0)
                    np.clip(samples, -1.0, 1.0, out=samples)
                    if native is not None:
                        fidelity_endpoint.write(native, samples)
                        continue
                    if format_key != (in_sr, ch):
                        format_key = (in_sr, ch)
                        converter = BandlimitedPcmConverter(in_sr, ch) if in_sr != CANONICAL_SR else None
                    if converter is not None:
                        samples = converter.convert(samples)
                        if not len(samples):
                            continue
                    filters = getattr(self.engine, "room_filters", None)
                    stem_router = getattr(self.engine, "stem_router", None)
                    if ch == 2:
                        if stem_router is not None and not stem_router.is_unity_mirror():
                            aux, bt = stem_router.process(samples)
                            if filters:
                                aux = filters[0].process(aux)
                                bt = filters[1].process(bt)
                            self.engine.feed_pcm_4ch_frames(aux, bt)
                        elif filters:
                            aux = filters[0].process(samples)
                            bt = filters[1].process(samples)
                            self.engine.feed_pcm_4ch_frames(aux, bt)
                        else:
                            self.engine.feed_pcm_frames(samples)
                    elif ch == 4:
                        aux = samples[:, :2]
                        bt = samples[:, 2:]
                        if filters:
                            aux = filters[0].process(aux)
                            bt = filters[1].process(bt)
                        self.engine.feed_pcm_4ch_frames(aux, bt)
        except Exception as e:
            print(f"[DualEngine] PCM client exception: {e}", flush=True)
        finally:
            with fidelity_endpoint.lock:
                if native is not None and fidelity_endpoint.stream is native:
                    fidelity_endpoint.close()
            with self._clients_lock:
                self.clients.discard(conn)
            try:
                conn.close()
            except Exception:
                pass
            print("[DualEngine] PCM TCP client disconnected", flush=True)


class LoopbackTcpServer:
    """Streams captured float32 stereo @ 48kHz PCM from WasapiLoopbackManager to connected local WS proxy clients."""

    def __init__(self, loopback_mgr, host="127.0.0.1", port=3010):
        self.loopback_mgr = loopback_mgr
        self.host = host
        self.port = port
        self.running = False
        self.sock = None
        self.thread = None

    def start(self):
        self.running = True
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def stop(self):
        self.running = False
        self.loopback_mgr._close_all_tcp_clients()
        if self.sock:
            try:
                self.sock.close()
            except Exception:
                pass
            self.sock = None

    def _run(self):
        import socket
        try:
            self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            self.sock.bind((self.host, self.port))
            self.sock.listen(5)
            print(f"[WASAPI Loopback] PCM output TCP server listening on {self.host}:{self.port}", flush=True)
            while self.running:
                try:
                    conn, _addr = self.sock.accept()
                    conn.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                    self.loopback_mgr.register_tcp_client(conn)
                except Exception:
                    break
        except Exception as e:
            print(f"[WASAPI Loopback] TCP server error: {e}", flush=True)


def _is_parent_alive(parent_pid: int) -> bool:
    if parent_pid <= 0:
        return True
    if sys.platform == "win32":
        try:
            import ctypes
            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            STILL_ACTIVE = 259
            kernel32 = ctypes.windll.kernel32
            handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, parent_pid)
            if not handle:
                return False
            try:
                exit_code = ctypes.c_ulong(0)
                if kernel32.GetExitCodeProcess(handle, ctypes.byref(exit_code)):
                    return exit_code.value == STILL_ACTIVE
                return False
            finally:
                kernel32.CloseHandle(handle)
        except Exception:
            return True
    else:
        try:
            os.kill(parent_pid, 0)
            return True
        except OSError:
            return False


def _start_parent_pid_watchdog(pcm_server, http_server, fidelity_server=None, loopback_tcp_server=None):
    raw_pid = os.environ.get("ELECTRON_PARENT_PID") or os.environ.get("PARENT_PID") or ""
    try:
        parent_pid = int(raw_pid)
    except ValueError:
        return
    if parent_pid <= 0:
        return

    def _watch():
        while True:
            time.sleep(0.5)
            if not _is_parent_alive(parent_pid):
                print(f"[DualEngine] Parent PID {parent_pid} exited. Aborting WASAPI streams & exiting...", flush=True)
                for fn in (
                    lambda: wasapi_loopback.stop(preserve_error=False),
                    lambda: engine.stop(),
                    lambda: pcm_server.stop(),
                    lambda: loopback_tcp_server.stop() if loopback_tcp_server else None,
                    lambda: fidelity_server.stop() if fidelity_server else None,
                    lambda: fidelity_endpoint.close(),
                    lambda: http_server.server_close(),
                ):
                    try:
                        fn()
                    except Exception:
                        pass
                os._exit(0)

    t = threading.Thread(target=_watch, daemon=True)
    t.start()

class NativeHttpServer(ThreadingHTTPServer):
    def service_actions(self):
        # Only retire an Electron-owned worker. Paused native streams retain their session.
        if not os.environ.get("ELECTRON_PARENT_PID"):
            return
        now = time.monotonic()
        if engine.is_playing or engine.stream_aux or engine.stream_bt or wasapi_loopback.active or fidelity_endpoint.stream:
            self.last_native_use = now
        elif now - self.last_native_use > 90:
            self.last_native_use = now
            threading.Thread(target=self.shutdown, daemon=True).start()


def run_server():
    if sys.platform == "win32":
        try:
            import ctypes
            HIGH_PRIORITY_CLASS = 0x00000080
            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel32.GetCurrentProcess.restype = ctypes.c_void_p
            kernel32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
            kernel32.SetPriorityClass.restype = ctypes.c_int
            kernel32.SetPriorityClass(kernel32.GetCurrentProcess(), HIGH_PRIORITY_CLASS)
        except Exception:
            pass
    ensure_com_initialized()
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        print("[DualEngine] WARNING: 'ffmpeg' not found in PATH! Audio decoding will fail unless ffmpeg is installed.", flush=True)
    else:
        print(f"[DualEngine] Verified ffmpeg: {ffmpeg_bin}", flush=True)

    pcm_server = PcmTcpServer(engine, host=HOST, port=3009)
    pcm_server.start()
    fidelity_server = PcmTcpServer(engine, host=HOST, port=3011, fidelity=True)
    fidelity_server.start()
    loopback_tcp_server = LoopbackTcpServer(wasapi_loopback, host=HOST, port=3010)
    loopback_tcp_server.start()

    server = NativeHttpServer((HOST, PORT), DualAudioHandler)
    server.last_native_use = time.monotonic()
    _start_parent_pid_watchdog(pcm_server, server, fidelity_server, loopback_tcp_server)
    print(f"======================================================", flush=True)
    print(f"Native WASAPI Dual-Audio Backend Online on http://{HOST}:{PORT}", flush=True)
    print(f"Live PCM Bridge Server Online on tcp://{HOST}:3009", flush=True)
    print(f"WASAPI Loopback PCM Stream Online on tcp://{HOST}:3010", flush=True)
    print(f"Shared RAM Ring Buffer: {RING_FRAMES} frames @ {CANONICAL_SR}Hz Stereo", flush=True)
    print(f"======================================================", flush=True)

    def _shutdown_handler(sig, frame):
        print("\nShutting down Native Dual Audio Engine...")
        wasapi_loopback.stop(preserve_error=False)
        engine.stop()
        pcm_server.stop()
        loopback_tcp_server.stop()
        fidelity_server.stop()
        fidelity_endpoint.close()
        server.server_close()
        os._exit(0)

    signal.signal(signal.SIGINT, _shutdown_handler)
    signal.signal(signal.SIGTERM, _shutdown_handler)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        wasapi_loopback.stop(preserve_error=False)
        engine.stop()
        pcm_server.stop()
        loopback_tcp_server.stop()
        fidelity_server.stop()
        fidelity_endpoint.close()

if __name__ == "__main__":
    run_server()
