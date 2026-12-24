#!/usr/bin/env python3
"""
Demucs 4-Stem AI Audio Separator
Separates music into Vocals, Drums, Bass, and Other (Instruments) using Meta's open-source htdemucs model.
"""

import sys
import os
import json
import hashlib
import subprocess
import shutil

CACHE_DIR_DEFAULT = os.path.join(os.path.expanduser("~"), ".spatial_room_studio", "stems_cache")


def check_demucs_installed():
    try:
        import demucs
        import torch
        import torchaudio
        return {
            "available": True,
            "demucs_version": getattr(demucs, "__version__", "4.1.0"),
            "torch_version": getattr(torch, "__version__", "unknown"),
            "torchaudio_version": getattr(torchaudio, "__version__", "unknown"),
            "cuda_available": torch.cuda.is_available() if hasattr(torch, "cuda") else False,
        }
    except Exception as e:
        return {
            "available": False,
            "error": str(e),
            "install_cmd": "pip install demucs torch torchaudio",
        }


def get_file_hash(filepath: str) -> str:
    h = hashlib.sha256()
    h.update(filepath.encode("utf-8"))
    try:
        size = os.path.getsize(filepath)
        h.update(str(size).encode("utf-8"))
    except Exception:
        pass
    return h.hexdigest()[:16]


def separate_stems(input_file: str, out_root: str = CACHE_DIR_DEFAULT, model: str = "htdemucs"):
    if not os.path.exists(input_file):
        print(json.dumps({"error": f"Input file not found: {input_file}"}))
        sys.exit(1)

    file_hash = get_file_hash(input_file)
    track_name = os.path.splitext(os.path.basename(input_file))[0]
    # Standard demucs output: out_root / model / track_name / [vocals.wav, drums.wav, bass.wav, other.wav]
    cached_folder = os.path.join(out_root, model, file_hash)
    os.makedirs(cached_folder, exist_ok=True)

    expected_stems = {
        "vocals": os.path.join(cached_folder, "vocals.wav"),
        "drums": os.path.join(cached_folder, "drums.wav"),
        "bass": os.path.join(cached_folder, "bass.wav"),
        "other": os.path.join(cached_folder, "other.wav"),
    }

    # 1. Check if all 4 stems already exist in cache
    all_exist = all(os.path.exists(p) and os.path.getsize(p) > 1000 for p in expected_stems.values())
    if all_exist:
        print(f"PROGRESS: 100", flush=True)
        print(f"DONE: {json.dumps(expected_stems)}", flush=True)
        return

    print(f"PROGRESS: 5", flush=True)

    # 2. Invoke demucs via python -m demucs.separate
    temp_demucs_out = os.path.join(out_root, "_temp_run", file_hash)
    os.makedirs(temp_demucs_out, exist_ok=True)

    cmd = [
        sys.executable,
        "-m",
        "demucs.separate",
        "-n",
        model,
        "-o",
        temp_demucs_out,
        input_file,
    ]

    print(f"PROGRESS: 15", flush=True)

    try:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
            universal_newlines=True,
        )

        progress = 20
        for line in proc.stdout:
            line_str = line.strip()
            # Parse percentage like "Separating track ... 45%"
            if "%" in line_str:
                for token in line_str.split():
                    if token.endswith("%"):
                        try:
                            val = int(token.replace("%", "").split(".")[0])
                            # Map 0-100% to 20-95%
                            mapped = int(20 + (val * 0.75))
                            if mapped > progress:
                                progress = mapped
                                print(f"PROGRESS: {progress}", flush=True)
                        except ValueError:
                            pass

        proc.wait()

        if proc.returncode != 0:
            print(json.dumps({"error": f"Demucs separation failed with exit code {proc.returncode}"}))
            sys.exit(proc.returncode)

        # 3. Locate generated stems in demucs output hierarchy
        # Usually: temp_demucs_out / model / <track_basename> /
        found_dir = None
        for root, dirs, files in os.walk(temp_demucs_out):
            if "vocals.wav" in files:
                found_dir = root
                break

        if not found_dir:
            print(json.dumps({"error": "Demucs output did not generate expected stems."}))
            sys.exit(1)

        # Move stems to permanent cached_folder
        for stem_name, target_path in expected_stems.items():
            src_file = os.path.join(found_dir, f"{stem_name}.wav")
            if os.path.exists(src_file):
                shutil.copy2(src_file, target_path)

        # Clean temp folder
        try:
            shutil.rmtree(temp_demucs_out)
        except Exception:
            pass

        print(f"PROGRESS: 100", flush=True)
        print(f"DONE: {json.dumps(expected_stems)}", flush=True)

    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)


def main():
    if len(sys.argv) < 2 or "--check" in sys.argv:
        status = check_demucs_installed()
        print(json.dumps(status))
        sys.exit(0)

    input_file = None
    out_dir = CACHE_DIR_DEFAULT
    model = "htdemucs"

    i = 1
    while i < len(sys.argv):
        arg = sys.argv[i]
        if arg in ("-i", "--input") and i + 1 < len(sys.argv):
            input_file = sys.argv[i + 1]
            i += 2
        elif arg in ("-o", "--outdir") and i + 1 < len(sys.argv):
            out_dir = sys.argv[i + 1]
            i += 2
        elif arg in ("-m", "--model") and i + 1 < len(sys.argv):
            model = sys.argv[i + 1]
            i += 2
        else:
            if not input_file and not arg.startswith("-"):
                input_file = arg
            i += 1

    if not input_file:
        print(json.dumps({"error": "No input file specified. Usage: stem_separator.py --input <file>"}))
        sys.exit(1)

    separate_stems(input_file, out_dir, model)


if __name__ == "__main__":
    main()
