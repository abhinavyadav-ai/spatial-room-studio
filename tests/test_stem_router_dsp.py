import time
import unittest
import numpy as np

from server.stem_router_dsp import (
    DualStemRouterDSP,
    default_speaker_mix,
    effective_gains_tuple,
    normalize_speaker_mix,
)


def _rms_band(signal: np.ndarray, freq_hz: float, sr: int = 48000, tol_hz: float = 35.0) -> float:
    mono = np.mean(signal, axis=1)
    n = len(mono)
    win = np.hanning(n)
    spec = np.abs(np.fft.rfft(mono * win))
    freqs = np.fft.rfftfreq(n, d=1.0 / sr)
    mask = np.abs(freqs - freq_hz) <= tol_hz
    if not np.any(mask):
        return 0.0
    return float(np.max(spec[mask])) / max(1.0, float(np.sum(win) * 0.5))


class StemRouterDSPTest(unittest.TestCase):
    def test_config_normalization_and_muting(self):
        cfg = normalize_speaker_mix(
            {
                "vocal": 2.8,
                "instrument": -0.4,
                "bass": 0.75,
                "enabled": {"vocal": True, "instrument": True, "bass": False},
            },
            default_speaker_mix(),
        )
        self.assertEqual(cfg["vocal"], 1.5)
        self.assertEqual(cfg["instrument"], 0.0)
        self.assertEqual(cfg["bass"], 0.75)
        self.assertFalse(cfg["enabled"]["bass"])
        self.assertEqual(effective_gains_tuple(cfg), (1.5, 0.0, 0.0))

    def test_unity_mirror_fast_path_flag(self):
        dsp = DualStemRouterDSP(48000)
        self.assertTrue(dsp.is_unity_mirror())
        dsp.set_config({"aux": {"bass": 1.35}})
        self.assertFalse(dsp.is_unity_mirror())
        # Resetting back to unity clears fast-path only once ramp settles or reset_states() called
        dsp.set_config({"aux": default_speaker_mix(), "bluetooth": default_speaker_mix()})
        dsp.reset_states()
        self.assertTrue(dsp.is_unity_mirror())

    def test_bass_crossover_isolation(self):
        sr = 48000
        dsp = DualStemRouterDSP(sr)
        dsp.set_config(
            {
                "aux": {"vocal": 0.0, "instrument": 0.0, "bass": 1.5, "enabled": {"vocal": False, "instrument": False, "bass": True}},
                "bluetooth": {"vocal": 1.0, "instrument": 1.0, "bass": 0.0, "enabled": {"vocal": True, "instrument": True, "bass": False}},
            }
        )
        dsp.reset_states()

        n = sr  # 1 second
        t = np.arange(n, dtype=np.float64) / sr
        sub = 0.25 * np.sin(2.0 * np.pi * 55.0 * t)
        mid = 0.25 * np.sin(2.0 * np.pi * 1000.0 * t)
        high = 0.25 * np.sin(2.0 * np.pi * 6500.0 * t)
        stereo = np.column_stack([sub + mid + high, sub + mid - high]).astype(np.float32)

        aux_chunks, bt_chunks = [], []
        for i in range(0, n, 960):
            a, b = dsp.process(stereo[i : i + 960])
            aux_chunks.append(a)
            bt_chunks.append(b)
        aux_steady = np.vstack(aux_chunks)[sr // 4 :]
        bt_steady = np.vstack(bt_chunks)[sr // 4 :]

        aux_55 = _rms_band(aux_steady, 55.0, sr)
        aux_1k = _rms_band(aux_steady, 1000.0, sr)
        bt_55 = _rms_band(bt_steady, 55.0, sr)
        bt_1k = _rms_band(bt_steady, 1000.0, sr)

        self.assertGreater(aux_55 / max(1e-6, aux_1k), 8.0)  # > 18 dB bass isolation on AUX
        self.assertGreater(bt_1k / max(1e-6, bt_55), 8.0)    # > 18 dB sub-bass cut on BT

    def test_vocal_center_vs_side_separation(self):
        sr = 48000
        dsp = DualStemRouterDSP(sr)
        dsp.set_config(
            {
                "aux": {"vocal": 0.0, "instrument": 1.0, "bass": 1.0, "enabled": {"vocal": False, "instrument": True, "bass": True}},
                "bluetooth": {"vocal": 1.4, "instrument": 0.0, "bass": 0.0, "enabled": {"vocal": True, "instrument": False, "bass": False}},
            }
        )
        dsp.reset_states()

        n = sr // 2
        t = np.arange(n, dtype=np.float64) / sr
        vocal_center = 0.30 * np.sin(2.0 * np.pi * 1100.0 * t)
        stereo_vocal = np.column_stack([vocal_center, vocal_center]).astype(np.float32)

        aux_chunks, bt_chunks = [], []
        for i in range(0, n, 960):
            a, b = dsp.process(stereo_vocal[i : i + 960])
            aux_chunks.append(a)
            bt_chunks.append(b)
        aux_v = np.sqrt(np.mean(np.vstack(aux_chunks)[4800:] ** 2))
        bt_v = np.sqrt(np.mean(np.vstack(bt_chunks)[4800:] ** 2))
        self.assertGreater(bt_v / max(1e-6, aux_v), 5.0)  # Center vocal strongly steered to BT

        dsp.reset_states()
        side_sig = 0.30 * np.sin(2.0 * np.pi * 1100.0 * t)
        stereo_side = np.column_stack([side_sig, -side_sig]).astype(np.float32)
        aux_chunks.clear()
        bt_chunks.clear()
        for i in range(0, n, 960):
            a, b = dsp.process(stereo_side[i : i + 960])
            aux_chunks.append(a)
            bt_chunks.append(b)
        aux_s = np.sqrt(np.mean(np.vstack(aux_chunks)[4800:] ** 2))
        bt_s = np.sqrt(np.mean(np.vstack(bt_chunks)[4800:] ** 2))
        self.assertGreater(aux_s / max(1e-6, bt_s), 5.0)  # Hard-panned/side instrument stays on AUX

    def test_safety_overload_and_nan_inf_scrubbing(self):
        dsp = DualStemRouterDSP(48000)
        dsp.set_config(
            {
                "aux": {"vocal": 1.5, "instrument": 1.5, "bass": 1.5},
                "bluetooth": {"vocal": 1.5, "instrument": 1.5, "bass": 1.5},
            }
        )
        chunk = np.full((960, 2), 4.5, dtype=np.float32)
        chunk[10] = [np.nan, np.inf]
        chunk[11] = [-np.inf, -6.0]

        aux_out, bt_out = dsp.process(chunk)
        self.assertEqual(aux_out.dtype, np.float32)
        self.assertEqual(bt_out.dtype, np.float32)
        self.assertTrue(np.isfinite(aux_out).all())
        self.assertTrue(np.isfinite(bt_out).all())
        self.assertLessEqual(float(np.max(np.abs(aux_out))), 1.0)
        self.assertLessEqual(float(np.max(np.abs(bt_out))), 1.0)

    def test_smooth_gain_ramp_no_step_click(self):
        sr = 48000
        dsp = DualStemRouterDSP(sr)
        dsp.set_config({"aux": {"vocal": 1.0, "instrument": 1.0, "bass": 1.0}})
        dsp.reset_states()

        # Continuous-phase 440 Hz tone across chunk boundary (no waveform discontinuity in test signal)
        t1 = np.arange(0, 960, dtype=np.float64) / sr
        t2 = np.arange(960, 1920, dtype=np.float64) / sr
        tone1 = np.column_stack([0.4 * np.sin(2.0 * np.pi * 440.0 * t1)] * 2).astype(np.float32)
        tone2 = np.column_stack([0.4 * np.sin(2.0 * np.pi * 440.0 * t2)] * 2).astype(np.float32)

        a1, _ = dsp.process(tone1)

        dsp.set_config({"aux": {"vocal": 0.0, "instrument": 1.0, "bass": 1.0}})
        a2, _ = dsp.process(tone2)

        boundary_jump = float(np.max(np.abs(a2[0] - a1[-1])))
        self.assertLess(boundary_jump, 0.04)

    def test_realtime_20ms_frame_budget(self):
        dsp = DualStemRouterDSP(48000)
        dsp.set_config(
            {
                "aux": {"vocal": 0.7, "instrument": 1.15, "bass": 1.4},
                "bluetooth": {"vocal": 1.35, "instrument": 0.9, "bass": 0.25},
            }
        )
        rng = np.random.default_rng(42)
        chunk = (rng.normal(0.0, 0.25, (960, 2))).astype(np.float32)

        # Warmup JIT / FFT plans
        dsp.process(chunk)

        t0 = time.perf_counter()
        frames = 25
        for _ in range(frames):
            dsp.process(chunk)
        elapsed_ms = ((time.perf_counter() - t0) * 1000.0) / frames
        self.assertLess(elapsed_ms, 2.5, f"Expected <2.5ms per 20ms frame, got {elapsed_ms:.3f}ms")


if __name__ == "__main__":
    unittest.main()
