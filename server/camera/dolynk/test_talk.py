import os
import struct
import unittest
from unittest.mock import patch

import talk
from dolynk_client import RecordingError

SDP = (b"v=0\r\nm=audio 0 RTP/AVP 97\r\na=control:trackID=1\r\na=rtpmap:97 MPEG4-GENERIC/16000\r\na=recvonly\r\n"
       b"m=audio 0 RTP/AVP 8\r\na=control:trackID=5\r\na=rtpmap:8 PCMA/8000\r\na=sendonly\r\n")


class TalkTests(unittest.TestCase):
    def test_selects_only_the_send_track(self):
        self.assertEqual(talk.talk_track(SDP), "trackID=5")
        with self.assertRaises(RecordingError):
            talk.talk_track(SDP.split(b"m=audio 0 RTP/AVP 8")[0])

    def test_uses_the_channel_assigned_by_the_gateway(self):
        self.assertEqual(talk.rtp_channel("RTP/AVP/TCP;unicast;interleaved=10-11;ssrc=00000000"), 10)
        with self.assertRaises(RecordingError):
            talk.rtp_channel(None)

    def test_streams_20ms_a_law_packets(self):
        class Socket:
            def pending(self):
                return 0

        read, write = os.pipe()
        os.write(write, b"a" * 200 + b"b" * 130)
        os.close(write)
        sent = []
        with patch.object(talk.select, "select", lambda *_: ([read], [], [])), \
                patch.object(talk, "send_ws_frame", lambda _ws, opcode, data: sent.append((opcode, data))):
            talk.stream(Socket(), 10, read)
        os.close(read)
        self.assertEqual([len(data) for _, data in sent], [176, 176])
        first, second = (struct.unpack("!BBHBBHII", data[:16]) for _, data in sent)
        self.assertEqual(first[:6], (0x24, 10, 172, 0x80, 0x88, 0))
        self.assertEqual(second[:7], (0x24, 10, 172, 0x80, 0x08, 1, 160))


if __name__ == "__main__":
    unittest.main()
