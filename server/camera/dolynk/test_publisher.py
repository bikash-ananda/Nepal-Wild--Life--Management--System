import os
import tempfile
import unittest
from unittest.mock import patch

from publish_mediamtx import audio_args, publisher_target, retry_delay, snapshot_args
from dolynk_client import RecordingError
from media_tracks import media_tracks


class PublisherTargetTests(unittest.TestCase):
    def test_requests_audio_only_when_enabled(self):
        sdp = b"v=0\r\nm=video 0 RTP/AVP 98\r\na=control:trackID=0\r\nm=audio 0 RTP/AVP 97\r\na=control:trackID=1\r\n"
        self.assertEqual(media_tracks(sdp), [b"trackID=0"])
        self.assertEqual(media_tracks(sdp, audio=True), [b"trackID=0", b"trackID=1"])
        self.assertEqual(audio_args(False), ["-an"])
        self.assertEqual(media_tracks(b"m=audio 0 RTP/AVP 97\r\na=control:trackID=1\r\n"), [])

    def test_streams_without_pictures_when_they_cannot_be_saved(self):
        self.assertEqual(snapshot_args(""), [])
        self.assertEqual(snapshot_args("/missing/folder/camera.jpg"), [])
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(snapshot_args(f"{folder}/camera.jpg")[-1], f"{folder}/camera.jpg")

    def test_backs_off_after_repeated_failures(self):
        self.assertEqual([retry_delay(n) for n in (1, 3, 4, 6, 20)], [5, 5, 10, 40, 60])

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
