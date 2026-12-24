# Contributing to Spatial Room Studio

Thank you for helping improve Spatial Room Studio!

## Reporting Bugs

Before opening an issue, please include:

1. Your OS version (e.g., Windows 11 24H2), Node.js version, Python version, and whether `ffmpeg` is installed on `PATH`.
2. Clear reproduction steps and whether you were running **Single DSP**, **Pure / Direct Safe Mode**, or **Native Dual Speaker (AUX + Bluetooth)**.
3. Any console/terminal errors (please redact local usernames, file paths, or private LAN IP addresses before posting).

## Pull Requests

1. Fork the repository and create a descriptive branch (`git checkout -b fix/my-change`).
2. Keep changes focused and avoid committing generated artifacts (`dist/`, `release/`, `downloads/`, `.venv/`, `*.log`, `*.jks`).
3. Run all verification checks locally before pushing:

```bash
npm run typecheck
npm run lint
npm test
npm run build
python -m py_compile server/dual_audio_engine.py server/stem_router_dsp.py server/yt_resolver_worker.py
python -m unittest tests/test_stem_router_dsp.py tests/test_fidelity_dsp.py tests/test_pcm_transport.py -v
```
