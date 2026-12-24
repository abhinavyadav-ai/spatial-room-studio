#!/usr/bin/env python3
"""
High-Precision Vectorized Dual-Output Stem Matrix DSP (48 kHz Float32).

Separates an incoming stereo audio signal cleanly into three algebraically
complementary stems with persistent filter state (`zi`) across audio blocks:
  1. Bass (20 Hz - 180 Hz): 20 Hz subsonic Butterworth HPF + 4th-order Linkwitz-Riley (LR4) LPF.
  2. Vocals (Center Vocal Band, 220 Hz - 4.2 kHz): Mid-Side center extraction paired with
     smooth 2nd-order Butterworth bandpass SOS filters on the Mid component.
  3. Instruments (Stereo Accompaniment + Harmonics): Complementary Side stereo field plus
     non-vocal Mid energy above 180 Hz.

When Vocal = 100%, Instrument = 100%, and Bass = 100%, the summed stems reconstruct the
subsonic-cleaned stereo input cleanly with zero phase hollowness or crossover dip.
Both AUX and Bluetooth mix buses apply smooth ~25ms block-wise gain ramping and
independent tanh soft-clipping safety limiters before output.
"""

import copy
import math
import threading
import numpy as np

try:
    from scipy import signal as _scipy_signal
    _HAS_SCIPY = True
except Exception:
    _scipy_signal = None
    _HAS_SCIPY = False


CANONICAL_SR = 48000
MAX_STEM_GAIN = 1.5
RAMP_TIME_SEC = 0.025
SOFT_LIMIT_KNEE = 0.92


def _clamp_gain(val) -> float:
    try:
        f = float(val)
    except (TypeError, ValueError):
        return 1.0
    if not math.isfinite(f):
        return 1.0
    return max(0.0, min(MAX_STEM_GAIN, f))


def default_speaker_mix() -> dict:
    return {
        "vocal": 1.0,
        "instrument": 1.0,
        "bass": 1.0,
        "enabled": {"vocal": True, "instrument": True, "bass": True},
    }


def normalize_speaker_mix(raw, fallback=None) -> dict:
    base = copy.deepcopy(fallback) if isinstance(fallback, dict) else default_speaker_mix()
    if not isinstance(raw, dict):
        return base
    for key in ("vocal", "instrument", "bass"):
        if key in raw:
            base[key] = _clamp_gain(raw[key])
    raw_en = raw.get("enabled")
    if isinstance(raw_en, dict):
        for key in ("vocal", "instrument", "bass"):
            if key in raw_en:
                base["enabled"][key] = bool(raw_en[key])
    return base


def effective_gains_tuple(mix: dict) -> tuple:
    en = mix.get("enabled", {})
    return (
        float(mix["vocal"]) if en.get("vocal", True) else 0.0,
        float(mix["instrument"]) if en.get("instrument", True) else 0.0,
        float(mix["bass"]) if en.get("bass", True) else 0.0,
    )


def soft_clip_tanh(samples: np.ndarray) -> np.ndarray:
    """
    Transparent soft-knee safety limiter above 0.92 with strict [-1.0, 1.0] clamp.
    Pass-through below knee keeps clean dynamics untouched.
    """
    if samples.size == 0:
        return samples.astype(np.float32, copy=False)
    out = np.nan_to_num(samples, copy=True, nan=0.0, posinf=1.0, neginf=-1.0).astype(
        np.float32, copy=False
    )
    peak = float(np.max(np.abs(out)))
    if peak <= SOFT_LIMIT_KNEE:
        return out
    np.clip(out, -4.0, 4.0, out=out)
    mask = np.abs(out) > SOFT_LIMIT_KNEE
    if np.any(mask):
        headroom = 1.0 - SOFT_LIMIT_KNEE
        v = out[mask]
        compressed = np.sign(v) * (
            SOFT_LIMIT_KNEE + headroom * np.tanh((np.abs(v) - SOFT_LIMIT_KNEE) / headroom)
        )
        out[mask] = np.clip(compressed, -1.0, 1.0)
    return out


def _design_rbj_biquad(fc: float, sr: float, btype: str, q: float = 0.7071067811865476) -> np.ndarray:
    """Designs normalized 2nd-order Butterworth/RBJ biquad section [b0, b1, b2, 1.0, a1, a2]."""
    safe_fc = max(5.0, min(float(sr) * 0.45, float(fc)))
    w0 = 2.0 * math.pi * safe_fc / float(sr)
    cw = math.cos(w0)
    sw = math.sin(w0)
    alpha = sw / (2.0 * max(0.1, float(q)))
    if btype == "low":
        b0 = (1.0 - cw) * 0.5
        b1 = 1.0 - cw
        b2 = (1.0 - cw) * 0.5
    elif btype == "high":
        b0 = (1.0 + cw) * 0.5
        b1 = -(1.0 + cw)
        b2 = (1.0 + cw) * 0.5
    else:
        raise ValueError(f"Unsupported btype: {btype}")
    a0 = 1.0 + alpha
    a1 = -2.0 * cw
    a2 = 1.0 - alpha
    return np.array([b0 / a0, b1 / a0, b2 / a0, 1.0, a1 / a0, a2 / a0], dtype=np.float64)


def _df1_step_block(sos: np.ndarray, x: np.ndarray, x_hist: np.ndarray, y_hist: np.ndarray):
    """Exact double-precision reference stepper (used only once at __init__ for basis curves)."""
    b0, b1, b2, _, a1, a2 = sos
    y = np.empty_like(x, dtype=np.float64)
    xm1 = x_hist[1].copy()
    xm2 = x_hist[0].copy()
    ym1 = y_hist[1].copy()
    ym2 = y_hist[0].copy()
    for n in range(len(x)):
        xn = x[n]
        yn = b0 * xn + b1 * xm1 + b2 * xm2 - a1 * ym1 - a2 * ym2
        y[n] = yn
        xm2, xm1 = xm1, xn
        ym2, ym1 = ym1, yn
    return y, np.array([xm2, xm1]), np.array([ym2, ym1])


class _VectorizedBiquadSection:
    """
    Exact causal IIR biquad using vectorized Zero-Input + FFT Zero-State decomposition.
    Maintains persistent Direct-Form I history across blocks with zero Python per-sample loops.
    """

    def __init__(self, sos: np.ndarray, channels: int, max_block: int = 1024, n_fft: int = 2048):
        self.channels = int(channels)
        self.max_block = int(max_block)
        self.n_fft = int(n_fft)

        # Truncate causal impulse response strictly at max_block before zero-padding to n_fft >= 2*max_block
        # so indices 0..max_block-1 have exact linear convolution with ZERO circular wraparound.
        imp = np.zeros((self.max_block, 1), dtype=np.float64)
        imp[0, 0] = 1.0
        h, _, _ = _df1_step_block(sos, imp, np.zeros((2, 1)), np.zeros((2, 1)))
        self._H = np.fft.rfft(h[:, 0], n=self.n_fft).astype(np.complex128)

        zeros_x = np.zeros((self.max_block, 1), dtype=np.float64)
        self._basis = np.zeros((4, self.max_block), dtype=np.float64)
        for k in range(4):
            xh = np.zeros((2, 1), dtype=np.float64)
            yh = np.zeros((2, 1), dtype=np.float64)
            if k < 2:
                xh[k, 0] = 1.0
            else:
                yh[k - 2, 0] = 1.0
            yk, _, _ = _df1_step_block(sos, zeros_x, xh, yh)
            self._basis[k] = yk[:, 0]

        self._xh = np.zeros((2, self.channels), dtype=np.float64)
        self._yh = np.zeros((2, self.channels), dtype=np.float64)

    def reset(self):
        self._xh.fill(0.0)
        self._yh.fill(0.0)

    def _process_chunk(self, chunk: np.ndarray) -> np.ndarray:
        n = len(chunk)
        if n == 0:
            return chunk
        if self.channels == 1:
            x1 = chunk[:, 0] if chunk.ndim == 2 else chunk
            yzs = np.fft.irfft(np.fft.rfft(x1, n=self.n_fft) * self._H, n=self.n_fft)[:n]
            yzi = (
                self._basis[0, :n] * self._xh[0, 0]
                + self._basis[1, :n] * self._xh[1, 0]
                + self._basis[2, :n] * self._yh[0, 0]
                + self._basis[3, :n] * self._yh[1, 0]
            )
            y = yzs + yzi
            if n >= 2:
                self._xh[0, 0], self._xh[1, 0] = float(x1[-2]), float(x1[-1])
                self._yh[0, 0], self._yh[1, 0] = float(y[-2]), float(y[-1])
            else:
                self._xh[0, 0], self._xh[1, 0] = self._xh[1, 0], float(x1[-1])
                self._yh[0, 0], self._yh[1, 0] = self._yh[1, 0], float(y[-1])
            return y if chunk.ndim == 1 else y[:, None]

        yzs = np.fft.irfft(
            np.fft.rfft(chunk, n=self.n_fft, axis=0) * self._H[:, None],
            n=self.n_fft,
            axis=0,
        )[:n]
        yzi = (
            self._basis[0, :n, None] * self._xh[0]
            + self._basis[1, :n, None] * self._xh[1]
            + self._basis[2, :n, None] * self._yh[0]
            + self._basis[3, :n, None] * self._yh[1]
        )
        y = yzs + yzi
        if n >= 2:
            self._xh[0], self._xh[1] = chunk[-2], chunk[-1]
            self._yh[0], self._yh[1] = y[-2], y[-1]
        else:
            self._xh[0], self._xh[1] = self._xh[1], chunk[-1]
            self._yh[0], self._yh[1] = self._yh[1], y[-1]
        return y

    def process(self, x: np.ndarray) -> np.ndarray:
        total = len(x)
        if total == 0:
            return x
        if total <= self.max_block:
            return self._process_chunk(x)
        out = np.empty_like(x, dtype=np.float64)
        for start in range(0, total, self.max_block):
            end = min(total, start + self.max_block)
            out[start:end] = self._process_chunk(x[start:end])
        return out


class PersistentSosChain:
    """
    Cascaded Second-Order Sections IIR filter chain with persistent filter state (`zi`).
    Uses `scipy.signal.sosfilt` when available, otherwise vectorized pure-NumPy SOS sections.
    """

    def __init__(self, sos_sections: np.ndarray, channels: int, n_fft: int = 2048):
        self.sos = np.asarray(sos_sections, dtype=np.float64)
        self.channels = int(channels)
        if _HAS_SCIPY:
            zi_base = _scipy_signal.sosfilt_zi(self.sos) * 0.0
            if self.channels == 1:
                self._zi = zi_base.copy()
            else:
                self._zi = np.repeat(zi_base[:, :, None], self.channels, axis=2)
            self._sections = None
        else:
            self._zi = None
            max_blk = max(256, int(n_fft) // 2)
            self._sections = [
                _VectorizedBiquadSection(row, channels=self.channels, max_block=max_blk, n_fft=n_fft)
                for row in self.sos
            ]

    def reset(self):
        if _HAS_SCIPY and self._zi is not None:
            self._zi.fill(0.0)
        elif self._sections is not None:
            for sec in self._sections:
                sec.reset()

    def process(self, x: np.ndarray) -> np.ndarray:
        if len(x) == 0:
            return x.astype(np.float32, copy=False)
        x64 = np.asarray(x, dtype=np.float64)
        if _HAS_SCIPY:
            y, self._zi = _scipy_signal.sosfilt(self.sos, x64, axis=0, zi=self._zi)
            return y.astype(np.float32, copy=False)
        cur = x64
        for sec in self._sections:
            cur = sec.process(cur)
        return cur.astype(np.float32, copy=False)


class DualStemRouterDSP:
    """
    Real-time vectorized 3-stem (Vocal / Instrument / Bass) matrix router for Dual Audio.
    Processes 48 kHz float32 stereo blocks into independent AUX and Bluetooth mix buses
    with block-rate gain smoothing (~25ms) and soft-clipping safety limiters.
    """

    def __init__(self, sample_rate: int = CANONICAL_SR):
        self.sample_rate = max(16000, min(192000, int(sample_rate or CANONICAL_SR)))
        self._lock = threading.Lock()

        # Complementary crossover & center vocal SOS filters (float64 coefficients, persistent zi)
        q_bt = math.sqrt(0.5)
        self._subsonic_hpf = PersistentSosChain(
            [_design_rbj_biquad(20.0, self.sample_rate, "high", q=q_bt)],
            channels=2,
            n_fft=2048,
        )
        # 4th-order Linkwitz-Riley (LR4) 180 Hz crossover pair (sum is exact unity-magnitude all-pass)
        self._bass_lr4_lpf = PersistentSosChain(
            [
                _design_rbj_biquad(180.0, self.sample_rate, "low", q=q_bt),
                _design_rbj_biquad(180.0, self.sample_rate, "low", q=q_bt),
            ],
            channels=2,
            n_fft=2048,
        )
        self._upper_lr4_hpf = PersistentSosChain(
            [
                _design_rbj_biquad(180.0, self.sample_rate, "high", q=q_bt),
                _design_rbj_biquad(180.0, self.sample_rate, "high", q=q_bt),
            ],
            channels=2,
            n_fft=2048,
        )
        # Center Vocal Bandpass (220 Hz - 4.2 kHz, smooth 2nd-order slopes) on Mid channel
        self._vocal_bp = PersistentSosChain(
            [
                _design_rbj_biquad(220.0, self.sample_rate, "high", q=q_bt),
                _design_rbj_biquad(4200.0, self.sample_rate, "low", q=q_bt),
            ],
            channels=1,
            n_fft=2048,
        )

        self._config = {
            "aux": default_speaker_mix(),
            "bluetooth": default_speaker_mix(),
        }
        self._curr_aux = [1.0, 1.0, 1.0]
        self._curr_bt = [1.0, 1.0, 1.0]

    def reset_states(self):
        with self._lock:
            self._subsonic_hpf.reset()
            self._bass_lr4_lpf.reset()
            self._upper_lr4_hpf.reset()
            self._vocal_bp.reset()
            t_aux = effective_gains_tuple(self._config["aux"])
            t_bt = effective_gains_tuple(self._config["bluetooth"])
            self._curr_aux = [t_aux[0], t_aux[1], t_aux[2]]
            self._curr_bt = [t_bt[0], t_bt[1], t_bt[2]]

    def get_config(self) -> dict:
        with self._lock:
            return copy.deepcopy(self._config)

    def set_config(self, config: dict) -> dict:
        if not isinstance(config, dict):
            return self.get_config()
        with self._lock:
            if "aux" in config:
                self._config["aux"] = normalize_speaker_mix(config["aux"], self._config["aux"])
            if "bluetooth" in config:
                self._config["bluetooth"] = normalize_speaker_mix(
                    config["bluetooth"], self._config["bluetooth"]
                )
            return copy.deepcopy(self._config)

    def is_unity_mirror(self) -> bool:
        """Returns True only when both buses are strictly at unity 100% across all stems."""
        with self._lock:
            aux_t = effective_gains_tuple(self._config["aux"])
            bt_t = effective_gains_tuple(self._config["bluetooth"])
            all_unity = all(abs(g - 1.0) < 1e-5 for g in (*aux_t, *bt_t))
            settled = all(abs(g - 1.0) < 1e-5 for g in (*self._curr_aux, *self._curr_bt))
            return all_unity and settled

    def _ramp_gains(self, curr: list, targets: tuple, frames: int):
        alpha = min(1.0, float(frames) / max(1.0, float(self.sample_rate) * RAMP_TIME_SEC))
        curves = []
        next_curr = []
        for c, t in zip(curr, targets):
            diff = t - c
            if abs(diff) < 1e-5:
                next_curr.append(t)
                curves.append(np.full((frames, 1), t, dtype=np.float32))
            else:
                end_val = c + diff * alpha
                next_curr.append(end_val)
                step_frac = (np.arange(1, frames + 1, dtype=np.float32) / float(max(1, frames)))[:, None]
                curves.append(np.float32(c) + step_frac * np.float32(end_val - c))
        return curves, next_curr

    def process(self, stereo_frames: np.ndarray) -> tuple:
        """
        Process a `(N, 2)` float32 stereo block into `(aux_out, bt_out)` `(N, 2)` float32 arrays.
        """
        if stereo_frames is None or len(stereo_frames) == 0:
            empty = np.zeros((0, 2), dtype=np.float32)
            return empty, empty

        x = np.nan_to_num(
            np.asarray(stereo_frames, dtype=np.float32),
            copy=False,
            nan=0.0,
            posinf=1.0,
            neginf=-1.0,
        )
        if x.ndim == 1:
            x = np.repeat(x[:, None], 2, axis=1)
        elif x.shape[1] != 2:
            x = x[:, :2]

        n = len(x)
        with self._lock:
            t_aux = effective_gains_tuple(self._config["aux"])
            t_bt = effective_gains_tuple(self._config["bluetooth"])
            (g_av, g_ai, g_ab), self._curr_aux = self._ramp_gains(self._curr_aux, t_aux, n)
            (g_bv, g_bi, g_bb), self._curr_bt = self._ramp_gains(self._curr_bt, t_bt, n)

            # 1. Clean 20 Hz subsonic HPF + true LR4 180 Hz complementary Bass / Upper crossover
            x_clean = self._subsonic_hpf.process(x)
            bass_stem = self._bass_lr4_lpf.process(x_clean)
            upper_rest = self._upper_lr4_hpf.process(x_clean)

            # 2. Mid-Side decomposition & center Vocal formant bandpass (220 Hz - 4.2 kHz)
            mid = 0.5 * (upper_rest[:, 0] + upper_rest[:, 1])
            side = 0.5 * (upper_rest[:, 0] - upper_rest[:, 1])
            vocal_mid = self._vocal_bp.process(mid)

            # 3. Complementary stereo Vocal and Instrument stems
            vocal_stem = np.column_stack((vocal_mid, vocal_mid))
            inst_mid = mid - vocal_mid
            inst_stem = np.column_stack((inst_mid + side, inst_mid - side))

        # 4. Independent speaker mix buses + soft-knee tanh safety limiter
        aux_mix = vocal_stem * g_av + inst_stem * g_ai + bass_stem * g_ab
        bt_mix = vocal_stem * g_bv + inst_stem * g_bi + bass_stem * g_bb
        return soft_clip_tanh(aux_mix), soft_clip_tanh(bt_mix)
