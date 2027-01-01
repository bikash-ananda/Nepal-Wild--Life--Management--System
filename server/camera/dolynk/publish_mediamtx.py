#!/usr/bin/env python3
"""Publish one DoLynk camera to its own private MediaMTX path."""

import os
import re
import select
import signal
import shutil
import subprocess
import sys
import threading
import time
from urllib.parse import quote

from dolynk_client import (RecordingError, load_config, obtain_stream_url,
                              report_probe_diagnostics, start_probe, stop_process)


def publisher_target(path=None):
    path = os.environ.get("DOLYNK_MEDIAMTX_PATH", "camera") if path is None else path
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", path):
        raise RecordingError("DOLYNK_MEDIAMTX_PATH must be 1-80 letters, numbers, hyphens or underscores.")
    host = os.environ.get("DOLYNK_MEDIAMTX_HOST", "mediamtx")
    if not re.fullmatch(r"[A-Za-z0-9.-]{1,253}", host):
        raise RecordingError("Invalid private MediaMTX hostname.")
    port = os.environ.get("DOLYNK_MEDIAMTX_PORT", "1935")
    if not port.isascii() or not port.isdigit() or not 1 <= int(port) <= 65535:
        raise RecordingError("Invalid private MediaMTX port.")
    user = os.environ.get("DOLYNK_PUBLISH_USER", "")
    password = os.environ.get("DOLYNK_PUBLISH_PASSWORD", "")
    if not user or not password:
        raise RecordingError("Private MediaMTX publishing credentials are required.")
    return f"rtmp://{host}:{port}/{path}?user={quote(user, safe='')}&pass={quote(password, safe='')}"


def audio_args(enabled):
    # WebRTC needs Opus. The "?" keeps video working if the camera's microphone is off.
    return ["-map", "0:a:0?", "-c:a", "libopus", "-b:a", "48k", "-ar", "48000", "-ac", "1"] if enabled else ["-an"]


def snapshot_args(path):
    # One small picture, replaced every 20 seconds, for the app to show while video starts.
    # A single thread writes the first picture at once instead of holding it until the next.
    if not path or not os.access(os.path.dirname(path), os.W_OK):
        return []
    return ["-map", "0:v:0", "-an",
            "-vf", "select='isnan(prev_selected_t)+gte(t-prev_selected_t,20)',scale=640:-2",
            "-fps_mode", "vfr", "-c:v", "mjpeg", "-threads", "1", "-pix_fmt", "yuvj420p", "-q:v", "5",
            "-f", "image2", "-update", "1", "-atomic_writing", "1", path]


def publish(config, target):
    audio = os.environ.get("DOLYNK_AUDIO_ENABLED") == "true"
    probe = ffmpeg = None
    try:
        probe = start_probe(obtain_stream_url(config), -1, audio)
        threading.Thread(target=report_probe_diagnostics,
                         args=(probe.stderr, {}), daemon=True).start()
        ffmpeg_env = {
            key: value for key, value in os.environ.items()
            if not key.startswith("DOLYNK_")
        }
        ffmpeg = subprocess.Popen([
            "ffmpeg", "-hide_banner", "-loglevel", "warning", "-fflags", "+genpts",
            "-f", "dhav", "-i", "pipe:0", "-map", "0:v:0", *audio_args(audio),
            "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency",
            "-pix_fmt", "yuv420p", "-bf", "0", "-g", "30", "-f", "flv",
            target, *snapshot_args(os.environ.get("DOLYNK_SNAPSHOT_FILE", "")),
        ], stdin=subprocess.PIPE, stderr=subprocess.DEVNULL, env=ffmpeg_env)
        print("Publishing to the private media relay.", file=sys.stderr, flush=True)
        while True:
            if not select.select([probe.stdout], [], [], 35)[0]:
                raise RecordingError("Camera stream stalled.")
            chunk = os.read(probe.stdout.fileno(), 65536)
            if not chunk:
                raise RecordingError("Camera stream ended.")
            ffmpeg.stdin.write(chunk)
    finally:
        stop_process(probe)
        stop_process(ffmpeg)
        for process in (probe, ffmpeg):
            if process:
                for stream in (process.stdin, process.stdout, process.stderr):
                    if stream and not stream.closed:
                        try:
                            stream.close()
                        except BrokenPipeError:
                            pass


def retry_delay(failures):
    """Wait longer after repeated failures; quick reconnects can make a camera stop sending video."""
    return min(60, 5 * 2 ** max(0, failures - 3))


def main():
    if not shutil.which("ffmpeg"):
        raise RecordingError("ffmpeg with the libx264 encoder is required.")
    config = load_config()
    target = publisher_target()
    failures = 0
    while True:
        started = time.monotonic()
        try:
            publish(config, target)
        except (RecordingError, BrokenPipeError, OSError) as exc:
            detail = str(exc) if isinstance(exc, RecordingError) else type(exc).__name__
            failures = 1 if time.monotonic() - started > 60 else failures + 1
            print(f"Stream stopped ({detail}); retrying in {retry_delay(failures)} seconds.",
                  file=sys.stderr, flush=True)
        time.sleep(retry_delay(failures))


if __name__ == "__main__":
    try:
        signal.signal(signal.SIGTERM, lambda _signum, _frame: (_ for _ in ()).throw(KeyboardInterrupt()))
        main()
    except KeyboardInterrupt:
        print("Stopped.", file=sys.stderr)
    except RecordingError as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
