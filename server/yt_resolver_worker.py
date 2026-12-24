#!/usr/bin/env python3
"""
Persistent Warm Python yt-dlp Resolver Worker for Spatial Room Studio.
Runs in memory continuously, eliminating the 3-4s cold Python boot overhead on Windows.
Communicates via JSON line protocol over stdin/stdout with bounded per-request timeouts
and client fallback strategies compatible with the installed yt-dlp version.
"""

import sys
import os
import json
import time
import threading
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError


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


def _start_parent_pid_watchdog():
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
                os._exit(0)

    threading.Thread(target=_watch, daemon=True).start()


_start_parent_pid_watchdog()

# Enforce UTF-8 on Windows stdin/stdout
if hasattr(sys.stdin, "reconfigure"):
    sys.stdin.reconfigure(encoding="utf-8")
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

try:
    import yt_dlp
except ImportError:
    print(json.dumps({"status": "error", "message": "yt_dlp not installed in Python runtime"}), flush=True)
    sys.exit(1)

BASE_YDL_OPTS = {
    "format": "251/bestaudio[acodec=opus][vcodec=none]/250/140/bestaudio[ext=m4a][vcodec=none]/bestaudio[vcodec=none]/bestaudio",
    "format_sort": ["abr", "acodec:opus"],
    "quiet": True,
    "no_warnings": True,
    "skip_download": True,
    "force_ipv4": True,
    "noplaylist": True,
    "extract_flat": False,
    "cachedir": False,
    "socket_timeout": 8,
    "retries": 1,
}

# Supported yt-dlp player client profiles in priority order (no DRM/auth bypass)
CLIENT_PROFILES = [
    ("default", {}),
    ("android_vr+tv", {"extractor_args": {"youtube": {"player_client": ["android_vr", "tv", "web"]}}}),
]

YDL_INSTANCES = []
for profile_name, extra_opts in CLIENT_PROFILES:
    opts = {**BASE_YDL_OPTS, **extra_opts}
    try:
        YDL_INSTANCES.append((profile_name, yt_dlp.YoutubeDL(opts)))
    except Exception:
        pass

if not YDL_INSTANCES:
    print(json.dumps({"status": "error", "message": "Failed to initialize any YoutubeDL profile"}), flush=True)
    sys.exit(1)

_ydl_lock = threading.Lock()
_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="yt_resolve")


def _select_audio_format(info: dict):
    stream_url = info.get("url")
    target_format = None

    if "requested_downloads" in info and len(info["requested_downloads"]) > 0:
        target_format = info["requested_downloads"][0]
        stream_url = target_format.get("url") or stream_url

    if not stream_url and "formats" in info:
        formats = [
            f for f in info.get("formats", [])
            if f.get("acodec") not in (None, "none")
            and f.get("url")
            and str(f.get("protocol") or "").startswith("http")
            and not str(f.get("protocol") or "").startswith("m3u8")
        ]
        if not formats:
            formats = [
                f for f in info.get("formats", [])
                if f.get("acodec") not in (None, "none") and f.get("url")
            ]
        if formats:
            audio_only = [f for f in formats if f.get("vcodec") in (None, "none")]
            pool = audio_only or formats
            pool.sort(
                key=lambda f: (
                    f.get("vcodec") in (None, "none"),
                    str(f.get("format_id") or "") == "251",
                    float(f.get("abr") or 0) >= 110 and "opus" in str(f.get("acodec") or "").lower(),
                    float(f.get("abr") or 0),
                    "opus" in str(f.get("acodec") or "").lower(),
                    f.get("ext") in ("webm", "m4a"),
                ),
                reverse=True,
            )
            target_format = pool[0]
            stream_url = target_format.get("url")

    return stream_url, target_format


def _classify_error(err_str: str) -> str:
    low = err_str.lower()
    if "sign in" in low or "login" in low or "age" in low or "private" in low or "drm" in low:
        return "AUTH_OR_RESTRICTED"
    if "unavailable" in low or "not available" in low or "removed" in low:
        return "AUDIO_SOURCE_UNAVAILABLE"
    if "timed out" in low or "timeout" in low or "connection" in low or "network" in low:
        return "NETWORK_INTERRUPTED"
    if "403" in low or "forbidden" in low or "410" in low:
        return "STREAM_EXPIRED"
    if "nsig" in low or "signature" in low or "extractor" in low:
        return "RESOLVER_UPDATE_REQUIRED"
    return "RESOLVER_ERROR"


def _resolve_video(video_id: str) -> dict:
    url = f"https://www.youtube.com/watch?v={video_id}"
    t0 = time.time()
    last_error = "NO_STREAM_URL"

    for profile_name, ydl_inst in YDL_INSTANCES:
        try:
            with _ydl_lock:
                info = ydl_inst.extract_info(url, download=False)
            if not isinstance(info, dict):
                continue

            stream_url, target_format = _select_audio_format(info)
            if not stream_url or not (stream_url.startswith("http://") or stream_url.startswith("https://")):
                last_error = "NO_STREAM_URL"
                continue

            elapsed_ms = int((time.time() - t0) * 1000)
            src = target_format or info
            ext = (src.get("ext") or "webm").lower()
            acodec = str(src.get("acodec") or "").lower()
            is_webm = "webm" in ext or "opus" in acodec or "audio/webm" in str(info.get("format") or "").lower()
            is_m4a = ext in ("m4a", "mp4") or "mp4a" in acodec or "aac" in acodec

            raw_abr = src.get("abr") or info.get("abr")
            bitrate_kbps = int(round(float(raw_abr))) if raw_abr else None
            raw_asr = src.get("asr") or info.get("asr")
            sample_rate = int(raw_asr) if raw_asr else (48000 if is_webm else 44100 if is_m4a else None)
            format_id = str(src.get("format_id") or info.get("format_id") or "")
            content_length = src.get("filesize") or src.get("filesize_approx") or info.get("filesize") or info.get("filesize_approx")
            http_headers = dict(src.get("http_headers") or info.get("http_headers") or {})
            if not http_headers.get("User-Agent"):
                http_headers["User-Agent"] = (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36"
                )

            if is_webm:
                content_type = "audio/webm"
                codec = "opus"
            elif is_m4a:
                content_type = "audio/mp4"
                codec = "aac"
            else:
                content_type = f"audio/{ext}" if ext else "application/octet-stream"
                codec = acodec or ext or "unknown"

            return {
                "ok": True,
                "id": video_id,
                "url": stream_url,
                "formatId": format_id or None,
                "contentType": content_type,
                "codec": codec,
                "bitrateKbps": bitrate_kbps,
                "sampleRate": sample_rate,
                "ext": ext,
                "bitrate": f"{bitrate_kbps}kbps" if bitrate_kbps else None,
                "contentLength": int(content_length) if content_length else None,
                "headers": http_headers,
                "duration": info.get("duration"),
                "elapsedMs": elapsed_ms,
                "tier": f"Tier 0 (Warm Python Worker:{profile_name})",
            }
        except Exception as exc:
            last_error = str(exc)
            # Do not retry alternate clients for restricted/unavailable videos
            if _classify_error(last_error) in ("AUTH_OR_RESTRICTED", "AUDIO_SOURCE_UNAVAILABLE"):
                break

    return {
        "ok": False,
        "error": last_error,
        "errorCode": _classify_error(last_error),
    }


# Notify Node parent process that worker is warm and ready
print(
    json.dumps({
        "status": "ready",
        "version": getattr(getattr(yt_dlp, "version", None), "__version__", "unknown"),
        "profiles": [name for name, _ in YDL_INSTANCES],
    }),
    flush=True,
)

for raw_line in sys.stdin:
    line = raw_line.strip()
    if not line:
        continue

    req_id = None
    try:
        data = json.loads(line)
        req_id = data.get("reqId")
        video_id = data.get("id")

        if not video_id or not isinstance(video_id, str):
            print(json.dumps({"reqId": req_id, "ok": False, "error": "MISSING_ID", "errorCode": "MISSING_ID"}), flush=True)
            continue

        future = _executor.submit(_resolve_video, video_id)
        try:
            result = future.result(timeout=12.0)
        except FuturesTimeoutError:
            result = {
                "ok": False,
                "error": "Warm resolver timed out after 12s",
                "errorCode": "TIMEOUT",
            }

        result["reqId"] = req_id
        print(json.dumps(result), flush=True)
    except Exception as e:
        print(
            json.dumps({
                "reqId": req_id,
                "ok": False,
                "error": str(e),
                "errorCode": _classify_error(str(e)),
            }),
            flush=True,
        )

os._exit(0)
