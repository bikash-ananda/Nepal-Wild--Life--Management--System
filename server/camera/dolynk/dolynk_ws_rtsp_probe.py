#!/usr/bin/env python3
"""Send RTSP OPTIONS/DESCRIBE inside DoLynk's WSS transport (stdlib only)."""

import base64
import hashlib
import os
import re
import secrets
import socket
import ssl
import struct
import sys
import time
from urllib.parse import urlsplit
from video_tracks import video_tracks


def recv_exact(sock, count):
    out = bytearray()
    while len(out) < count:
        part = sock.recv(count - len(out))
        if not part:
            raise EOFError("connection closed")
        out.extend(part)
    return bytes(out)


def send_ws_frame(sock, opcode, payload):
    mask = secrets.token_bytes(4)
    length = len(payload)
    head = bytearray([0x80 | opcode])
    if length < 126:
        head.append(0x80 | length)
    elif length <= 0xFFFF:
        head.append(0x80 | 126)
        head.extend(struct.pack("!H", length))
    else:
        head.append(0x80 | 127)
        head.extend(struct.pack("!Q", length))
    head.extend(mask)
    head.extend(byte ^ mask[i % 4] for i, byte in enumerate(payload))
    sock.sendall(head)


def send_ws_text(sock, payload):
    send_ws_frame(sock, 1, payload.encode("ascii"))


def recv_ws_message(sock):
    chunks = bytearray()
    first_opcode = None
    while True:
        b1, b2 = recv_exact(sock, 2)
        fin, opcode = bool(b1 & 0x80), b1 & 0x0F
        masked = bool(b2 & 0x80)
        length = b2 & 0x7F
        if length == 126:
            length = struct.unpack("!H", recv_exact(sock, 2))[0]
        elif length == 127:
            length = struct.unpack("!Q", recv_exact(sock, 8))[0]
        mask = recv_exact(sock, 4) if masked else b""
        data = recv_exact(sock, length)
        if masked:
            data = bytes(byte ^ mask[i % 4] for i, byte in enumerate(data))
        if opcode >= 8:  # close/ping/pong
            if opcode == 8:
                raise EOFError("WebSocket peer closed")
            if opcode == 9:
                send_ws_frame(sock, 10, data)
            continue
        if opcode != 0:
            first_opcode = opcode
        chunks.extend(data)
        if fin:
            return first_opcode, bytes(chunks)


def read_rtsp_response(sock):
    opcode, data = recv_ws_message(sock)
    if opcode not in (1, 2):
        raise RuntimeError(f"unexpected WebSocket opcode {opcode}")
    while b"\r\n\r\n" not in data:
        _, part = recv_ws_message(sock)
        data += part
    head, body = data.split(b"\r\n\r\n", 1)
    length = 0
    for line in head.split(b"\r\n"):
        if line.lower().startswith(b"content-length:"):
            length = int(line.split(b":", 1)[1].strip())
    while len(body) < length:
        _, part = recv_ws_message(sock)
        body += part
    return head + b"\r\n\r\n" + body[:length]


def header_value(response, name):
    for line in response.split(b"\r\n\r\n", 1)[0].split(b"\r\n"):
        if line.lower().startswith(name.lower().encode() + b":"):
            return line.split(b":", 1)[1].strip().decode("ascii", "replace")
    return None


def show_response(method, response, signed_url):
    message = response.decode("utf-8", errors="replace")
    message = message.replace(signed_url, "[SIGNED_URL_REDACTED]")
    message = re.sub(r"(?im)^(Session:\s*)[^\r\n]+", r"\1[REDACTED_SESSION]", message)
    message = re.sub(r"(?i)(digest=)[0-9a-f]+", r"\1[REDACTED]", message)
    print(f"\n--- {method} ---")
    print(message)


capture_path = "-"
media_fd = None
if capture_path == "-":
    # Keep diagnostics on stderr so stdout contains only concatenated DHAV.
    media_fd = os.dup(sys.stdout.fileno())
    os.dup2(sys.stderr.fileno(), sys.stdout.fileno())

url = os.environ["DOLYNK_STREAM_URL"]
parts = urlsplit(url)
host, port = parts.hostname, parts.port or 554
ws_path = "/rtspoverwebsocket"
tls = ssl.create_default_context()
# The DoLynk gateway only accepts TLS 1.2 with AES128-SHA, which Python disables by default.
tls.set_ciphers("AES128-SHA:@SECLEVEL=1")
tls.maximum_version = ssl.TLSVersion.TLSv1_2
key = base64.b64encode(secrets.token_bytes(16)).decode("ascii")
browser_headers = os.environ.get("DOLYNK_BROWSER_HEADERS") == "1"
extra_headers = (
    "Accept: */*\r\n"
    "Accept-Encoding: gzip, deflate, br, zstd\r\n"
    "Accept-Language: en-US,en;q=0.9\r\n"
    "Cache-Control: no-cache\r\n"
    "Pragma: no-cache\r\n"
    "Sec-Fetch-Dest: empty\r\n"
    "Sec-Fetch-Mode: websocket\r\n"
    "Sec-Fetch-Site: same-site\r\n"
    "Sec-WebSocket-Extensions: permessage-deflate\r\n"
    "User-Agent: Mozilla/5.0 (X11; Linux x86_64; rv:154.0) Gecko/20100101 Firefox/154.0\r\n"
) if browser_headers else ""
request = (
    f"GET {ws_path} HTTP/1.1\r\nHost: {host}:{port}\r\n"
    "Origin: https://open.dolynkcloud.com\r\n" + extra_headers +
    "Upgrade: websocket\r\n"
    "Connection: Upgrade\r\n"
    f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n"
)
with socket.create_connection((host, port), timeout=12) as raw:
    with tls.wrap_socket(raw, server_hostname=host) as ws:
        ws.settimeout(12)
        ws.sendall(request.encode("ascii"))
        response = bytearray()
        while b"\r\n\r\n" not in response:
            response.extend(ws.recv(4096))
        headers = bytes(response).split(b"\r\n\r\n", 1)[0]
        print("TLS:", ws.version(), ws.cipher()[0])
        print("WebSocket:", headers.split(b"\r\n", 1)[0].decode())
        accept = next((line.split(b":", 1)[1].strip().decode()
                       for line in headers.split(b"\r\n")
                       if line.lower().startswith(b"sec-websocket-accept:")), None)
        expected = base64.b64encode(hashlib.sha1(
            (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        if accept != expected:
            raise SystemExit("Invalid WebSocket accept")
        describe_response = None
        for cseq, method, extra in (
            (1, "OPTIONS", ""),
            (2, "DESCRIBE", "Accept: application/sdp\r\n"),
        ):
            msg = (f"{method} {url} RTSP/1.0\r\nCSeq: {cseq}\r\n"
                   "User-Agent: Stream Client/3.0\r\n" + extra + "\r\n")
            send_ws_text(ws, msg)
            data = read_rtsp_response(ws)
            show_response(method, data, url)
            if method == "DESCRIBE":
                describe_response = data

        if os.environ.get("DOLYNK_PLAY") == "1":
            if not describe_response.startswith(b"RTSP/1.0 200"):
                raise SystemExit("DESCRIBE did not return SDP; SETUP was not attempted")
            content_base = header_value(describe_response, "Content-Base")
            if not content_base:
                raise SystemExit("DESCRIBE response has no Content-Base")
            sdp = describe_response.split(b"\r\n\r\n", 1)[1]
            tracks = video_tracks(sdp)
            if not tracks:
                raise SystemExit("SDP has no video trackID controls; audio tracks will not be requested")
            session = None
            cseq = 3
            for index, track in enumerate(tracks):
                track_url = content_base + track.decode("ascii")
                channel = index * 2
                extra = f"Session: {session}\r\n" if session else ""
                msg = (f"SETUP {track_url} RTSP/1.0\r\nCSeq: {cseq}\r\n"
                       "User-Agent: Stream Client/3.0\r\n" + extra +
                       f"Transport: IV/AVP/TCP;unicast;interleaved={channel}-{channel+1};mode=play\r\n\r\n")
                send_ws_text(ws, msg)
                data = read_rtsp_response(ws)
                show_response(f"SETUP {track.decode('ascii')}", data, url)
                if not data.startswith(b"RTSP/1.0 200"):
                    raise SystemExit("SETUP failed; PLAY was not attempted")
                if session is None:
                    value = header_value(data, "Session")
                    if not value:
                        raise SystemExit("SETUP response has no Session")
                    session = value.split(";", 1)[0]
                cseq += 1
            msg = (f"PLAY {content_base} RTSP/1.0\r\nCSeq: {cseq}\r\n"
                   f"User-Agent: Stream Client/3.0\r\nSession: {session}\r\n"
                   "Range: npt=0.000000-\r\n\r\n")
            send_ws_text(ws, msg)
            data = read_rtsp_response(ws)
            show_response("PLAY", data, url)
            if not data.startswith(b"RTSP/1.0 200"):
                raise SystemExit("PLAY failed; no media frames requested")
            capture_seconds = float(os.environ.get("DOLYNK_CAPTURE_SECONDS", "0"))
            if capture_seconds != 0:
                path = capture_path
                count = 0
                total = 0
                channels = {}
                started = time.monotonic()
                next_keepalive = started + 20
                keepalive_cseq = cseq + 1
                output_fd = media_fd
                with os.fdopen(output_fd, "wb") as output:
                    while capture_seconds < 0 or time.monotonic() - started < capture_seconds:
                        if time.monotonic() >= next_keepalive:
                            send_ws_text(ws, f"OPTIONS {url} RTSP/1.0\r\nCSeq: {keepalive_cseq}\r\nUser-Agent: Stream Client/3.0\r\n\r\n")
                            keepalive_cseq += 1
                            next_keepalive = time.monotonic() + 20
                        opcode, message = recv_ws_message(ws)
                        if message.startswith(b"RTSP/1.0"):
                            if not message.startswith(b"RTSP/1.0 200"):
                                show_response("keepalive", message, url)
                            continue
                        if opcode != 2:
                            continue
                        offset = 0
                        while offset < len(message):
                            if len(message) - offset < 6 or message[offset] != 0x24:
                                raise RuntimeError(f"Unexpected media framing at offset {offset}: first16={message[offset:offset+16].hex()} length={len(message)}")
                            channel = message[offset + 1]
                            size = int.from_bytes(message[offset + 2:offset + 6], "big")
                            data = message[offset + 6:offset + 6 + size]
                            if len(data) != size:
                                raise RuntimeError("Truncated DoLynk media packet")
                            if data.startswith(b"DHAV"):
                                output.write(data)
                                count += 1
                                total += len(data)
                                channels[channel] = channels.get(channel, 0) + 1
                            else:
                                print(f"Non-DHAV payload on channel {channel}: {data[:8].hex()}")
                            offset += 6 + size
                print(f"Captured {count} DHAV packets, {total} bytes, channels={channels}, elapsed={time.monotonic()-started:.1f}s, file={path}")
            else:
                for index in range(5):
                    opcode, payload = recv_ws_message(ws)
                    prefix = payload[:16].hex()
                    interleaved = ""
                    if len(payload) >= 6 and payload[0] == 0x24:
                        interleaved = f" channel={payload[1]} declared_length={int.from_bytes(payload[2:6], 'big')}"
                    print(f"media frame {index+1}: ws_opcode={opcode} bytes={len(payload)} first16={prefix}{interleaved}")
