#!/usr/bin/env python3
"""DoLynk Developer API and video probe helpers."""

import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib import error, request
from urllib.parse import urlsplit
import uuid


ROOT = Path(__file__).resolve().parent
BASE = "https://open-api-sg.dolynkcloud.com"
KEYS = ("DOLYNK_PRODUCT_ID", "DOLYNK_ACCESS_KEY",
        "DOLYNK_SECRET_ACCESS_KEY", "DOLYNK_DEVICE_ID")


class RecordingError(Exception):
    """A failure message that is safe to display."""


def load_config():
    values = {key: os.environ.get(key, "") for key in KEYS}
    missing = [key for key in KEYS if not values[key]]
    if missing:
        raise RecordingError("Missing required settings: " + ", ".join(missing) +
                             ". Configure them in the server environment.")
    if not values["DOLYNK_DEVICE_ID"].isascii() or not values["DOLYNK_DEVICE_ID"].isalnum():
        raise RecordingError("DOLYNK_DEVICE_ID must be alphanumeric.")
    return values


def api_headers(config, token="", payload=None):
    timestamp = str(int(time.time() * 1000))
    nonce = uuid.uuid4().hex
    string_to_sign = "POST" if payload is None else "POST\n" + hashlib.sha512(payload).hexdigest()
    material = config["DOLYNK_ACCESS_KEY"] + token + timestamp + nonce + string_to_sign
    signature = hmac.new(config["DOLYNK_SECRET_ACCESS_KEY"].encode(),
                         material.encode(), hashlib.sha512).hexdigest().upper()
    headers = {
        "Content-Type": "application/json", "Accept-Language": "en-US",
        "Version": "v1", "AccessKey": config["DOLYNK_ACCESS_KEY"],
        "Timestamp": timestamp, "Nonce": nonce, "Sign": signature,
        "X-TraceId-Header": str(uuid.uuid4()), "ProductId": config["DOLYNK_PRODUCT_ID"],
    }
    if token:
        headers["AppAccessToken"] = token
    return headers


def post_api(config, path, body=None, token=""):
    payload = json.dumps(body, separators=(",", ":")).encode() if body is not None else None
    call = path.rsplit("/", 1)[-1]
    try:
        base = os.environ.get("DOLYNK_API_BASE") or BASE
        req = request.Request(base.rstrip("/") + path, data=payload or b"",
                              headers=api_headers(config, token, payload), method="POST")
        with request.urlopen(req, timeout=20) as response:
            result = json.load(response)
    except error.HTTPError as exc:
        raise RecordingError(f"{call}: HTTP {exc.code}; response body withheld.") from None
    except (error.URLError, TimeoutError):
        raise RecordingError(f"{call}: network/TLS request failed; check DNS, connectivity and system time.") from None
    except (ValueError, UnicodeError):
        raise RecordingError(f"{call}: invalid JSON response; body withheld.") from None
    if not isinstance(result, dict):
        raise RecordingError(f"{call}: invalid API response.")
    if result.get("success") is not True or str(result.get("code")) != "200":
        code = str(result.get("code", "unknown"))
        code = code if re.fullmatch(r"(?:\d{3}|[A-Z]{2,6}\d{4})", code) else "unknown"
        raise RecordingError(f"{call}: API code {code}; check Developer credentials, device access and service permissions.")
    return result.get("data")


def obtain_stream_url(config, business_type="real"):
    data = post_api(config, "/open-api/api-base/auth/getAppAccessToken")
    token = data.get("appAccessToken") if isinstance(data, dict) else None
    if not isinstance(token, str) or not token:
        raise RecordingError("getAppAccessToken returned no access token.")
    print("Developer API authentication succeeded.", file=sys.stderr, flush=True)
    body = {"deviceId": config["DOLYNK_DEVICE_ID"], "channelId": "0",
            "businessType": business_type, "encryptMode": 0, "streamType": 0, "protoType": "rtsp"}
    if business_type == "talk":
        body["deviceType"] = "device"
    data = post_api(config, "/open-api/api-iot/device/createDeviceStreamUrl", body, token)
    url = data.get("url") if isinstance(data, dict) else None
    if not isinstance(url, str):
        raise RecordingError("createDeviceStreamUrl returned no stream URL.")
    try:
        parts = urlsplit(url)
        valid = parts.scheme == "rtsp" and bool(parts.hostname and parts.path) and parts.port is not None
    except ValueError:
        valid = False
    if not valid:
        raise RecordingError("createDeviceStreamUrl returned an invalid RTSP URL; value withheld.")
    return url


def report_probe_diagnostics(pipe, state):
    # The existing probe prints RTSP headers/SDP. Forward only allowed status
    # fields, so even unexpected URL shapes or tracebacks cannot leak secrets.
    method = "RTSP"
    for raw in pipe:
        line = raw.decode("utf-8", errors="replace").strip()
        match = re.fullmatch(r"--- (OPTIONS|DESCRIBE|SETUP trackID=\d+|PLAY|keepalive) ---", line)
        if match:
            method = match[1]
        match = re.match(r"RTSP/1\.0 (\d{3})\b", line)
        if match:
            state["status"] = f"{method}: {match[1]}"
            print("RTSP " + state["status"], file=sys.stderr, flush=True)
        match = re.match(r"WebSocket: HTTP/1\.1 (\d{3})\b", line)
        if match:
            state["status"] = "WebSocket: " + match[1]
            print(state["status"], file=sys.stderr, flush=True)
        match = re.match(r"Captured (\d+) DHAV packets, (\d+) bytes, .*elapsed=([\d.]+)s,", line)
        if match:
            print(f"Captured {match[1]} DHAV packets, {match[2]} bytes over {match[3]} seconds.",
                  file=sys.stderr, flush=True)


def start_probe(url, capture_seconds=30, audio=False):
    env = {key: value for key, value in os.environ.items() if not key.startswith("DOLYNK_")}
    env.update(DOLYNK_STREAM_URL=url, DOLYNK_PLAY="1", DOLYNK_CAPTURE_SECONDS=str(capture_seconds),
               DOLYNK_CAPTURE_PATH="-", PYTHONUNBUFFERED="1",
               DOLYNK_AUDIO_ENABLED="true" if audio else "false")
    return subprocess.Popen([sys.executable, str(ROOT / "dolynk_ws_rtsp_probe.py")],
                            env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)


def stop_process(process):
    if process is not None and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
