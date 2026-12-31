"""RTSP over DoLynk's secure WebSocket transport (standard library only)."""

import base64
import hashlib
import secrets
import socket
import ssl
import struct
from urllib.parse import urlsplit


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


def recv_ws_frame(sock):
    """Read one frame, answering pings. Control frames return an opcode of 8 or more."""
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
    if opcode == 8:
        raise EOFError("WebSocket peer closed")
    if opcode == 9:
        send_ws_frame(sock, 10, data)
    return fin, opcode, data


def recv_ws_message(sock):
    chunks = bytearray()
    first_opcode = None
    while True:
        fin, opcode, data = recv_ws_frame(sock)
        if opcode >= 8:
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


def connect(url, extra_headers=""):
    """Open DoLynk's RTSP-over-WebSocket transport. Returns the socket and HTTP status line."""
    parts = urlsplit(url)
    host, port = parts.hostname, parts.port or 554
    tls = ssl.create_default_context()
    # The DoLynk gateway only accepts TLS 1.2 with AES128-SHA, which Python disables by default.
    tls.set_ciphers("AES128-SHA:@SECLEVEL=1")
    tls.maximum_version = ssl.TLSVersion.TLSv1_2
    key = base64.b64encode(secrets.token_bytes(16)).decode("ascii")
    ws = tls.wrap_socket(socket.create_connection((host, port), timeout=12), server_hostname=host)
    try:
        ws.sendall((
            f"GET /rtspoverwebsocket HTTP/1.1\r\nHost: {host}:{port}\r\n"
            "Origin: https://open.dolynkcloud.com\r\n" + extra_headers +
            "Upgrade: websocket\r\nConnection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode("ascii"))
        response = bytearray()
        while b"\r\n\r\n" not in response:
            response.extend(recv_exact(ws, 1))
        headers = bytes(response).split(b"\r\n")
        accept = next((line.split(b":", 1)[1].strip().decode() for line in headers
                       if line.lower().startswith(b"sec-websocket-accept:")), None)
        expected = base64.b64encode(hashlib.sha1(
            (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        if accept != expected:
            raise ConnectionError("Invalid WebSocket accept")
        return ws, headers[0].decode("ascii", "replace")
    except BaseException:
        ws.close()
        raise
