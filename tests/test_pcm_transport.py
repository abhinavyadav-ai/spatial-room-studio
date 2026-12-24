"""Exercise the native PCM receiver with fragmented TCP reads and no audio device."""
import unittest
from types import SimpleNamespace
from unittest.mock import Mock

import numpy as np

from server.dual_audio_engine import PcmTcpServer


def receive(source, rate, packet_bytes):
    channels = source.shape[1]
    output = []
    engine = SimpleNamespace(
        pcm_input_sr=rate,
        pcm_channels=channels,
        feed_pcm_frames=output.append,
        feed_pcm_4ch_frames=lambda aux, bt: output.append(np.column_stack((aux, bt))),
    )
    receiver = PcmTcpServer(engine)
    receiver.running = True
    payload = source.astype("<f4").tobytes()
    connection = Mock()
    packets = (payload[i:i + packet_bytes] for i in range(0, len(payload), packet_bytes))
    connection.recv.side_effect = lambda _: next(packets, b"")
    receiver._handle_client(connection)
    return np.vstack(output)


class PcmTransportTest(unittest.TestCase):
    def test_packet_boundaries_preserve_audio_and_duration(self):
        for rate in (44100, 48000, 96000):
            for channels in (2, 4):
                with self.subTest(rate=rate, channels=channels):
                    source = np.random.default_rng(42).uniform(-1, 1, (4801, channels))
                    small = receive(source, rate, 137)
                    large = receive(source, rate, 32768)
                    np.testing.assert_array_equal(small, large)
                    expected = len(source) if rate == 48000 else int(np.ceil((len(source)-1)*48000/rate))
                    self.assertEqual(small.shape, (expected, channels))

    def test_invalid_values_and_channel_order(self):
        source = np.array([[np.inf, -np.inf, np.nan, -2], [1.5, -.75, .1, .5]])
        expected = np.array([[0, 0, 0, -1], [1, -.75, .1, .5]], dtype=np.float32)
        np.testing.assert_array_equal(receive(source, 48000, 7), expected)
