import asyncio
import json
import math
import threading
import time
import numpy as np
import pyaudiowpatch as pyaudio
import websockets

BUFFER_SECONDS = 2.0
CHUNK_FRAMES = 256  # ~5.3ms low-latency pipeline (reduced from 512)


class StereoBiquad:
    """Zero-allocation transposed Direct Form II stereo biquad filter."""
    def __init__(self):
        self.b0 = 1.0
        self.b1 = 0.0
        self.b2 = 0.0
        self.a1 = 0.0
        self.a2 = 0.0
        self.z1 = np.zeros(2, dtype=np.float32)
        self.z2 = np.zeros(2, dtype=np.float32)

    def set_low_shelf(self, f0: float, fs: float, gain_db: float, q: float = 0.7071):
        if abs(gain_db) < 0.01:
            self.b0, self.b1, self.b2 = 1.0, 0.0, 0.0
            self.a1, self.a2 = 0.0, 0.0
            return
        A = 10.0 ** (gain_db / 40.0)
        w0 = 2.0 * math.pi * f0 / fs
        cos_w0 = math.cos(w0)
        sin_w0 = math.sin(w0)
        alpha = sin_w0 / (2.0 * q)
        two_sqrt_a_alpha = 2.0 * math.sqrt(A) * alpha

        b0 = A * ((A + 1.0) - (A - 1.0) * cos_w0 + two_sqrt_a_alpha)
        b1 = 2.0 * A * ((A - 1.0) - (A + 1.0) * cos_w0)
        b2 = A * ((A + 1.0) - (A - 1.0) * cos_w0 - two_sqrt_a_alpha)
        a0 = (A + 1.0) + (A - 1.0) * cos_w0 + two_sqrt_a_alpha
        a1 = -2.0 * ((A - 1.0) + (A + 1.0) * cos_w0)
        a2 = (A + 1.0) + (A - 1.0) * cos_w0 - two_sqrt_a_alpha

        self.b0 = float(b0 / a0)
        self.b1 = float(b1 / a0)
        self.b2 = float(b2 / a0)
        self.a1 = float(a1 / a0)
        self.a2 = float(a2 / a0)

    def set_high_shelf(self, f0: float, fs: float, gain_db: float, q: float = 0.7071):
        if abs(gain_db) < 0.01:
            self.b0, self.b1, self.b2 = 1.0, 0.0, 0.0
            self.a1, self.a2 = 0.0, 0.0
            return
        A = 10.0 ** (gain_db / 40.0)
        w0 = 2.0 * math.pi * f0 / fs
        cos_w0 = math.cos(w0)
        sin_w0 = math.sin(w0)
        alpha = sin_w0 / (2.0 * q)
        two_sqrt_a_alpha = 2.0 * math.sqrt(A) * alpha

        b0 = A * ((A + 1.0) + (A - 1.0) * cos_w0 + two_sqrt_a_alpha)
        b1 = -2.0 * A * ((A - 1.0) + (A + 1.0) * cos_w0)
        b2 = A * ((A + 1.0) + (A - 1.0) * cos_w0 - two_sqrt_a_alpha)
        a0 = (A + 1.0) - (A - 1.0) * cos_w0 + two_sqrt_a_alpha
        a1 = 2.0 * ((A - 1.0) - (A + 1.0) * cos_w0)
        a2 = (A + 1.0) - (A - 1.0) * cos_w0 - two_sqrt_a_alpha

        self.b0 = float(b0 / a0)
        self.b1 = float(b1 / a0)
        self.b2 = float(b2 / a0)
        self.a1 = float(a1 / a0)
        self.a2 = float(a2 / a0)

    def process(self, x: np.ndarray) -> np.ndarray:
        if abs(self.b0 - 1.0) < 1e-4 and abs(self.b1) < 1e-4 and abs(self.b2) < 1e-4:
            return x
        y = np.empty_like(x)
        b0, b1, b2 = self.b0, self.b1, self.b2
        a1, a2 = self.a1, self.a2
        z1 = self.z1.copy()
        z2 = self.z2.copy()
        for i in range(len(x)):
            inp = x[i]
            out = b0 * inp + z1
            z1 = b1 * inp - a1 * out + z2
            z2 = b2 * inp - a2 * out
            y[i] = out
        self.z1 = z1
        self.z2 = z2
        return y


class NativeSyncRouter:
    def __init__(self):
        self.p = pyaudio.PyAudio()
        self.running = False
        # Default to 0.0ms so AUX never overshoots behind Bluetooth by default
        self.delay_ms = 0.0
        self.aux_gain = 1.0
        self.muted = False
        self.in_stream = None
        self.out_stream = None
        self.lock = threading.Lock()
        self.ring_buf = None
        self.write_pos = 0
        self.read_pos = 0
        self.last_input_time = 0.0
        self.in_rate = 48000
        self.out_rate = 48000
        self.in_channels = 2
        self.status_msg = "Idle"

        # Hardware EQ (Bass punch for Sony SA-D40 & vocal clarity)
        self.eq_enabled = True
        self.bass_gain_db = 2.5
        self.clarity_gain_db = 1.5
        self.bass_filter = StereoBiquad()
        self.clarity_filter = StereoBiquad()

        # Calibration test pulse generator
        self.pulse_buffer = None
        self.pulse_target = None
        self.pulse_pos = 0

    def _update_eq_coefficients(self):
        if self.out_rate > 0:
            self.bass_filter.set_low_shelf(100.0, float(self.out_rate), self.bass_gain_db)
            self.clarity_filter.set_high_shelf(4500.0, float(self.out_rate), self.clarity_gain_db)

    def trigger_pulse(self, target: str = "aux"):
        """Generates a sharp 15ms 1kHz Gaussian-windowed click for AI Auto-Sync measurement."""
        sr = self.out_rate or 48000
        dur_samples = int(sr * 0.015)
        t = np.linspace(0.0, 0.015, dur_samples, endpoint=False)
        tone = np.sin(2.0 * np.pi * 1000.0 * t) * np.hanning(dur_samples)
        pulse = np.column_stack((tone, tone)).astype(np.float32)

        with self.lock:
            self.pulse_buffer = pulse
            self.pulse_target = target
            self.pulse_pos = 0

    def list_devices(self):
        wasapi = self.p.get_host_api_info_by_type(pyaudio.paWASAPI)
        outputs = []
        loopbacks = []
        for i in range(self.p.get_device_count()):
            dev = self.p.get_device_info_by_index(i)
            if dev["hostApi"] != wasapi["index"]:
                continue
            item = {
                "index": dev["index"],
                "name": dev["name"],
                "sampleRate": int(dev["defaultSampleRate"]),
                "channels": int(dev["maxOutputChannels"] or dev["maxInputChannels"]),
                "isDefault": dev["index"] == wasapi["defaultOutputDevice"],
            }
            if dev.get("isLoopbackDevice"):
                loopbacks.append(item)
            elif dev["maxOutputChannels"] > 0:
                outputs.append(item)
        return {"outputs": outputs, "loopbacks": loopbacks}

    def _find_default_loopback(self):
        wasapi = self.p.get_host_api_info_by_type(pyaudio.paWASAPI)
        default_out = self.p.get_device_info_by_index(wasapi["defaultOutputDevice"])
        if default_out.get("isLoopbackDevice"):
            return default_out
        for lb in self.p.get_loopback_device_info_generator():
            if default_out["name"] in lb["name"]:
                return lb
        raise RuntimeError("No WASAPI loopback device found for default output.")

    def _write_ring(self, data: np.ndarray):
        n = len(data)
        size = len(self.ring_buf)
        idx = self.write_pos % size
        first = min(n, size - idx)
        self.ring_buf[idx : idx + first] = data[:first]
        if n > first:
            self.ring_buf[: n - first] = data[first:]
        self.write_pos += n

    def _read_ring(self, start_pos: int, n: int) -> np.ndarray:
        size = len(self.ring_buf)
        idx = start_pos % size
        first = min(n, size - idx)
        if n <= first:
            return self.ring_buf[idx : idx + n].copy()
        return np.vstack((self.ring_buf[idx:], self.ring_buf[: n - first]))

    def _in_callback(self, in_data, frame_count, time_info, status):
        raw = np.frombuffer(in_data, dtype=np.float32)
        if self.in_channels == 1:
            stereo = np.column_stack((raw, raw))
        else:
            stereo = raw.reshape(-1, self.in_channels)[:, :2]

        # Resample cleanly if Bluetooth (e.g., 44100 Hz) != AUX (e.g., 48000 Hz)
        if self.in_rate != self.out_rate:
            n_out = max(1, int(round(len(stereo) * self.out_rate / self.in_rate)))
            x_old = np.linspace(0.0, 1.0, len(stereo), endpoint=False)
            x_new = np.linspace(0.0, 1.0, n_out, endpoint=False)
            left = np.interp(x_new, x_old, stereo[:, 0])
            right = np.interp(x_new, x_old, stereo[:, 1])
            stereo = np.column_stack((left, right)).astype(np.float32)

        with self.lock:
            # Mix calibration pulse into loopback if requested
            if self.pulse_target == "loopback" and self.pulse_buffer is not None:
                rem = len(self.pulse_buffer) - self.pulse_pos
                to_mix = min(len(stereo), rem)
                stereo[:to_mix] += self.pulse_buffer[self.pulse_pos : self.pulse_pos + to_mix]
                self.pulse_pos += to_mix
                if self.pulse_pos >= len(self.pulse_buffer):
                    self.pulse_buffer = None
                    self.pulse_target = None

            self._write_ring(stereo)
            self.last_input_time = time.monotonic()
        return (None, pyaudio.paContinue)

    def _out_callback(self, in_data, frame_count, time_info, status):
        with self.lock:
            # Check calibration pulse for aux
            pulse_chunk = None
            if self.pulse_target == "aux" and self.pulse_buffer is not None:
                rem = len(self.pulse_buffer) - self.pulse_pos
                to_mix = min(frame_count, rem)
                pulse_chunk = np.zeros((frame_count, 2), dtype=np.float32)
                pulse_chunk[:to_mix] = self.pulse_buffer[self.pulse_pos : self.pulse_pos + to_mix]
                self.pulse_pos += to_mix
                if self.pulse_pos >= len(self.pulse_buffer):
                    self.pulse_buffer = None
                    self.pulse_target = None

            if self.muted or (time.monotonic() - self.last_input_time) > 0.25:
                silence = np.zeros((frame_count, 2), dtype=np.float32)
                if pulse_chunk is not None:
                    silence += pulse_chunk
                return (silence.tobytes(), pyaudio.paContinue)

            target_delay = int((self.delay_ms / 1000.0) * self.out_rate)
            target_delay = max(CHUNK_FRAMES, min(target_delay, len(self.ring_buf) - frame_count - 1))

            # Auto-correct clock drift between Bluetooth & Realtek AUX hardware clocks
            current_lag = self.write_pos - self.read_pos
            if abs(current_lag - target_delay) > CHUNK_FRAMES * 3:
                self.read_pos = self.write_pos - target_delay

            if self.read_pos < 0:
                silence = np.zeros((frame_count, 2), dtype=np.float32)
                if pulse_chunk is not None:
                    silence += pulse_chunk
                return (silence.tobytes(), pyaudio.paContinue)

            block = self._read_ring(self.read_pos, frame_count)
            self.read_pos += frame_count
            gain = self.aux_gain
            do_eq = self.eq_enabled

        # Real-time Hardware EQ (Low-Shelf Bass Punch & High-Shelf Vocal Clarity)
        if do_eq:
            block = self.bass_filter.process(block)
            block = self.clarity_filter.process(block)

        # Mix calibration click into AUX if active
        if pulse_chunk is not None:
            block += pulse_chunk

        # Soft-clip limiter prevents harsh distortion at high gain
        out = np.tanh(block * gain) if gain > 1.0 else (block * gain)
        return (out.astype(np.float32).tobytes(), pyaudio.paContinue)

    def start(self, aux_device_index: int, loopback_index: int | None = None):
        self.stop()
        lb_dev = (
            self.p.get_device_info_by_index(loopback_index)
            if loopback_index is not None
            else self._find_default_loopback()
        )
        aux_dev = self.p.get_device_info_by_index(aux_device_index)

        self.in_rate = int(lb_dev["defaultSampleRate"])
        self.out_rate = int(aux_dev["defaultSampleRate"])
        self.in_channels = max(1, int(lb_dev["maxInputChannels"]))

        self._update_eq_coefficients()

        buf_frames = int(self.out_rate * BUFFER_SECONDS)
        self.ring_buf = np.zeros((buf_frames, 2), dtype=np.float32)
        self.write_pos = 0
        self.read_pos = 0
        self.last_input_time = 0.0

        self.in_stream = self.p.open(
            format=pyaudio.paFloat32,
            channels=self.in_channels,
            rate=self.in_rate,
            input=True,
            input_device_index=lb_dev["index"],
            frames_per_buffer=CHUNK_FRAMES,
            stream_callback=self._in_callback,
        )
        self.out_stream = self.p.open(
            format=pyaudio.paFloat32,
            channels=2,
            rate=self.out_rate,
            output=True,
            output_device_index=aux_dev["index"],
            frames_per_buffer=CHUNK_FRAMES,
            stream_callback=self._out_callback,
        )
        self.running = True
        self.status_msg = f"Mirroring '{lb_dev['name']}' -> '{aux_dev['name']}'"
        return {"running": True, "status": self.status_msg, "inRate": self.in_rate, "outRate": self.out_rate}

    def stop(self):
        self.running = False
        for s in (self.in_stream, self.out_stream):
            if s is not None:
                try:
                    s.stop_stream()
                    s.close()
                except Exception:
                    pass
        self.in_stream = None
        self.out_stream = None
        self.status_msg = "Stopped"


router = NativeSyncRouter()


async def ws_handler(websocket):
    try:
        async for raw_msg in websocket:
            try:
                msg = json.loads(raw_msg)
                cmd = msg.get("cmd")
                if cmd == "devices":
                    await websocket.send(json.dumps({"ok": True, "data": router.list_devices()}))
                elif cmd == "start":
                    loopback_idx = int(msg["loopbackIndex"]) if msg.get("loopbackIndex") is not None else None
                    res = router.start(int(msg["auxIndex"]), loopback_idx)
                    await websocket.send(json.dumps({"ok": True, "data": res}))
                elif cmd == "stop":
                    router.stop()
                    await websocket.send(json.dumps({"ok": True, "data": {"running": False}}))
                elif cmd == "config":
                    with router.lock:
                        if "delayMs" in msg:
                            router.delay_ms = max(0.0, min(1500.0, float(msg["delayMs"])))
                        if "gain" in msg:
                            router.aux_gain = max(0.0, min(2.0, float(msg["gain"])))
                        if "muted" in msg:
                            router.muted = bool(msg["muted"])
                    await websocket.send(json.dumps({
                        "ok": True,
                        "data": {"delayMs": router.delay_ms, "gain": router.aux_gain, "muted": router.muted},
                    }))
                elif cmd == "auto_delay":
                    delay = max(0.0, min(1500.0, float(msg.get("delayMs", 0.0))))
                    with router.lock:
                        router.delay_ms = delay
                    await websocket.send(json.dumps({
                        "ok": True,
                        "data": {"delayMs": router.delay_ms, "status": f"Auto-delay locked to {delay:.1f}ms"},
                    }))
                elif cmd == "pulse":
                    target = str(msg.get("target", "aux")).lower()
                    router.trigger_pulse(target)
                    await websocket.send(json.dumps({"ok": True, "data": {"pulseTriggered": True, "target": target}}))
                elif cmd == "eq":
                    with router.lock:
                        if "bassGain" in msg:
                            router.bass_gain_db = max(-15.0, min(15.0, float(msg["bassGain"])))
                        if "clarityGain" in msg:
                            router.clarity_gain_db = max(-15.0, min(15.0, float(msg["clarityGain"])))
                        if "enabled" in msg:
                            router.eq_enabled = bool(msg["enabled"])
                        router._update_eq_coefficients()
                    await websocket.send(json.dumps({
                        "ok": True,
                        "data": {
                            "eqEnabled": router.eq_enabled,
                            "bassGain": router.bass_gain_db,
                            "clarityGain": router.clarity_gain_db,
                        },
                    }))
                elif cmd == "status":
                    await websocket.send(json.dumps({
                        "ok": True,
                        "data": {
                            "running": router.running,
                            "status": router.status_msg,
                            "delayMs": router.delay_ms,
                            "gain": router.aux_gain,
                            "muted": router.muted,
                            "inRate": router.in_rate,
                            "outRate": router.out_rate,
                            "eqEnabled": router.eq_enabled,
                            "bassGain": router.bass_gain_db,
                            "clarityGain": router.clarity_gain_db,
                            "chunkFrames": CHUNK_FRAMES,
                        },
                    }))
            except Exception as e:
                await websocket.send(json.dumps({"ok": False, "error": str(e)}))
    except (websockets.exceptions.ConnectionClosed, websockets.exceptions.ConnectionClosedOK, websockets.exceptions.ConnectionClosedError):
        pass
    except Exception as e:
        print(f"[NativeSync] WS error: {e}", flush=True)


async def main():
    port = 3012
    print(f"Native Multi-Speaker Sync Engine listening on ws://127.0.0.1:{port}", flush=True)
    try:
        async with websockets.serve(ws_handler, "127.0.0.1", port):
            await asyncio.Future()
    except OSError as e:
        if "10048" in str(e) or "address already in use" in str(e).lower():
            print(f"[NativeSync] Port {port} is already in use by another instance. Exiting gracefully.", flush=True)
            return
        raise


if __name__ == "__main__":
    asyncio.run(main())
