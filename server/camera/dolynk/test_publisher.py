import os
import unittest
from unittest.mock import patch

from publish_mediamtx import publisher_target
from dolynk_client import RecordingError
from video_tracks import video_tracks


class PublisherTargetTests(unittest.TestCase):
    def test_requests_only_video_tracks(self):
        sdp = b"v=0\r\nm=video 0 RTP/AVP 98\r\na=control:trackID=0\r\nm=audio 0 RTP/AVP 97\r\na=control:trackID=1\r\n"
        self.assertEqual(video_tracks(sdp), [b"trackID=0"])
        self.assertEqual(video_tracks(b"m=audio 0 RTP/AVP 97\r\na=control:trackID=1\r\n"), [])

    def test_builds_private_authenticated_rtmp_target(self):
        with patch.dict(os.environ, {
            "DOLYNK_MEDIAMTX_HOST": "mediamtx",
            "DOLYNK_PUBLISH_USER": "camera-id",
            "DOLYNK_PUBLISH_PASSWORD": "a+b",
        }, clear=True):
            self.assertEqual(
                publisher_target("cam-front"),
                "rtmp://mediamtx:1935/cam-front?user=camera-id&pass=a%2Bb",
            )

    def test_rejects_invalid_paths_and_missing_credentials(self):
        with patch.dict(os.environ, {}, clear=True):
            for path in ("../other", "camera?x=1", "valid"):
                with self.subTest(path=path), self.assertRaises(RecordingError):
                    publisher_target(path)


if __name__ == "__main__":
    unittest.main()
