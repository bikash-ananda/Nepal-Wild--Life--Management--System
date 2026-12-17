import unittest
from pathlib import Path

from worker import build_speciesnet_command


class SpeciesNetWorkerCommandTests(unittest.TestCase):
    def test_command_uses_supported_filepaths_and_nepal_ensemble_options(self):
        command = build_speciesnet_command(Path("/data/media/sample.jpg"), Path("/tmp/result.json"))
        self.assertIn("--filepaths", command)
        self.assertIn("/data/media/sample.jpg", command)
        self.assertIn("--predictions_json", command)
        self.assertIn("/tmp/result.json", command)
        self.assertIn("--country", command)
        self.assertIn("NPL", command)
        self.assertNotIn("--bypass_prompts", command)
        self.assertNotIn("--noprogress_bars", command)

    def test_command_runs_one_image_batch_in_cpu_mode(self):
        command = build_speciesnet_command(Path("/data/media/sample.jpg"), Path("/tmp/result.json"))
        self.assertEqual(command[command.index("--batch_size") + 1], "1")
        self.assertEqual(command[command.index("--run_mode") + 1], "multi_thread")


if __name__ == "__main__":
    unittest.main()
