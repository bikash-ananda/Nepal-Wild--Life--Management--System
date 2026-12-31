#!/usr/bin/env python3
"""Play 8 kHz A-law audio from stdin on one DoLynk camera's speaker.

Prints "ready" once the camera accepts audio, and ends when stdin closes.
"""

import os
import re
import secrets
import select
import struct
import sys
import time

from dolynk_client import RecordingError, load_config, obtain_stream_url
from rtsp_ws import connect, header_value, read_rtsp_response, recv_ws_frame, send_ws_frame, send_ws_text

FRAME = 160  # 20 ms
BACKCHANNEL = "Require: www.onvif.org/ver20/backchannel\r\n"


def talk_track(sdp):
    for section in re.split(rb"(?m)(?=^m=)", sdp):
        if section.startswith(b"m=audio ") and b"a=sendonly" in section and b"PCMA/8000" in section:
            match = re.search(rb"(?m)^a=control:(trackID=\d+)\r?$", section)
            if match:
                return match[1].decode("ascii")
    raise RecordingError("This camera does not offer two-way audio.")


def rtp_channel(transport):
    # The gateway assigns its own channel and ignores the one requested.
    match = re.search(r"interleaved=(\d+)", transport or "")
    if not match or int(match[1]) > 255:
        raise RecordingError("The camera returned no talk channel.")
    return int(match[1])


def rtp_packet(channel, sequence, timestamp, ssrc, payload, marker=False):
    packet = struct.pack("!BBHII", 0x80, 0x88 if marker else 0x08,
                         sequence & 0xFFFF, timestamp & 0xFFFFFFFF, ssrc) + payload
    return struct.pack("!BBH", 0x24, channel, len(packet)) + packet


def open_session(ws, url):
    cseq = 0

    def call(method, target, headers=""):
        nonlocal cseq
        cseq += 1
        send_ws_text(ws, f"{method} {target} RTSP/1.0\r\nCSeq: {cseq}\r\n"
                         f"User-Agent: Stream Client/3.0\r\n{BACKCHANNEL}{headers}\r\n")
        response = read_rtsp_response(ws)
        if not response.startswith(b"RTSP/1.0 200"):
            raise RecordingError(f"The camera rejected the talk request ({method}).")
        return response

    described = call("DESCRIBE", url, "Accept: application/sdp\r\n")
    base = header_value(described, "Content-Base")
    track = talk_track(described.split(b"\r\n\r\n", 1)[1])
    setup = call("SETUP", (base or "") + track, "Transport: RTP/AVP/TCP;unicast;interleaved=0-1\r\n")
    session = (header_value(setup, "Session") or "").split(";", 1)[0]
    if not base or not session:
        raise RecordingError("The camera returned an incomplete talk session.")
    channel = rtp_channel(header_value(setup, "Transport"))
    call("PLAY", base, f"Session: {session}\r\nRange: npt=0.000-\r\n")

    def teardown():
        send_ws_text(ws, f"TEARDOWN {base} RTSP/1.0\r\nCSeq: {cseq + 1}\r\nSession: {session}\r\n\r\n")

    return channel, teardown


def stream(ws, channel, source):
    ssrc = secrets.randbits(32)
    sequence = timestamp = 0
    last_sent = None
    pending = b""
    while True:
        readable = [ws] if ws.pending() else select.select([ws, source], [], [])[0]
        if ws in readable:
            recv_ws_frame(ws)  # RTCP reports and pings
        if source not in readable:
            continue
        chunk = os.read(source, 4096)
        if not chunk:
            return
        pending += chunk
        now = time.monotonic()
        resumed = last_sent is None or now - last_sent > 0.5
        if resumed and last_sent is not None:
            timestamp += int((now - last_sent) * 8000)
        while len(pending) >= FRAME:
            send_ws_frame(ws, 2, rtp_packet(channel, sequence, timestamp, ssrc, pending[:FRAME], resumed))
            pending = pending[FRAME:]
            sequence += 1
            timestamp += FRAME
            last_sent = now
            resumed = False


def main():
    url = obtain_stream_url(load_config(), "talk")
    ws, _ = connect(url)
    with ws:
        channel, teardown = open_session(ws, url)
        print("ready", flush=True)
        try:
            stream(ws, channel, sys.stdin.fileno())
        finally:
            teardown()


if __name__ == "__main__":
    try:
        main()
    except (RecordingError, OSError, EOFError) as exc:
        print(str(exc) if isinstance(exc, RecordingError) else type(exc).__name__, file=sys.stderr)
        sys.exit(1)
