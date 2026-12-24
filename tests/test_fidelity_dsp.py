import unittest
import numpy as np
from server.dual_audio_engine import BandlimitedPcmConverter, SpeakerCorrection

class FidelityDSPTest(unittest.TestCase):
    def test_high_rate_alias_rejection(self):
        for rate in (88200,96000,176400,192000):
            t = np.arange(rate // 4) / rate
            for hz, is_passband in ((1000,True),(30000,False)):
                samples = np.sin(2*np.pi*hz*t).astype(np.float32)[:,None]
                y = BandlimitedPcmConverter(rate,1).convert(samples)[1000:-1000]
                gain = 10*np.log10(2*np.mean(y*y))
                self.assertLess(abs(gain),.01) if is_passband else self.assertLess(gain,-90)

    def test_speaker_profile_phase_and_packet_boundaries(self):
        rng = np.random.default_rng(7)
        src = rng.normal(0,.1,(8000,2)).astype(np.float32)
        level = [-3]*10
        one = SpeakerCorrection(level,48000).process(src)
        streaming = SpeakerCorrection(level,48000)
        pieces = np.vstack([streaming.process(chunk) for chunk in np.array_split(src,71)])
        np.testing.assert_allclose(one, pieces,atol=1e-7)
        np.testing.assert_allclose(one[1024:],src[:-1024]*10**(-3/20),atol=1e-7)

    def test_quantize_pcm_with_tpdf_dither_and_bit_precision(self):
        from server.dual_audio_engine import quantize_pcm_with_tpdf

        # Quiet 1 kHz test tone (-60 dBFS)
        t = np.arange(4096) / 48000.0
        tone = (1e-3 * np.sin(2 * np.pi * 1000.0 * t)).astype(np.float32)[:, None]

        # Float32 preserves exact input
        f32 = quantize_pcm_with_tpdf(tone, "float32", dither=False)
        np.testing.assert_array_equal(f32, tone)

        # NaN/Inf scrubbed safely without propagation
        dirty = np.array([[np.nan, np.inf], [-np.inf, 0.25]], dtype=np.float32)
        cleaned = quantize_pcm_with_tpdf(dirty, "float32", dither=False)
        self.assertTrue(np.isfinite(cleaned).all())
        np.testing.assert_allclose(cleaned, [[0.0, 0.0], [0.0, 0.25]])

        # int24 with TPDF dither packs 3 bytes/sample cleanly with zero DC runaway
        rng = np.random.default_rng(123)
        raw24 = quantize_pcm_with_tpdf(tone, "int24", dither=True, rng=rng)
        self.assertEqual(raw24.shape, (4096, 3))
        # Sign-extend 24-bit back to int32 and compare mean error < 2e-7
        padded = np.zeros((4096, 4), dtype=np.uint8)
        padded[:, 1:] = raw24
        reconstructed = (padded.view("<i4").reshape(-1, 1) >> 8).astype(np.float64) / (1 << 23)
        self.assertLess(abs(float(np.mean(reconstructed - tone))), 2e-7)
        self.assertLess(float(np.std(reconstructed - tone)), 1e-6)

        # Bit-perfect (dither=False) int32 is deterministic
        raw32_a = quantize_pcm_with_tpdf(tone, "int32", dither=False)
        raw32_b = quantize_pcm_with_tpdf(tone, "int32", dither=False)
        np.testing.assert_array_equal(raw32_a, raw32_b)
