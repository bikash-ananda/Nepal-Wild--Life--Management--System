#!/usr/bin/env python3
"""Send RTSP OPTIONS/DESCRIBE inside DoLynk's WSS transport (stdlib only)."""

import os
import re
import sys
import time
from media_tracks import media_tracks
from rtsp_ws import connect, header_value, read_rtsp_response, recv_ws_message, send_ws_text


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
ws, status_line = connect(url, extra_headers)
with ws:
    print("TLS:", ws.version(), ws.cipher()[0])
    print("WebSocket:", status_line)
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
        tracks = media_tracks(sdp, audio=os.environ.get("DOLYNK_AUDIO_ENABLED") == "true")
        if not tracks:
            raise SystemExit("SDP has no usable trackID controls")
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
