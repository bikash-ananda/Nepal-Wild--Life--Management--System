import test from "node:test";
import assert from "node:assert/strict";
import { audioEvidenceEnabled, dolynkAudioEnabled } from "../src/audio-policy.js";

test("DoLynk live audio is on unless disabled and does not enable audio evidence", () => {
  assert.equal(dolynkAudioEnabled({}), true);
  assert.equal(dolynkAudioEnabled({ DOLYNK_AUDIO_ENABLED: "true" }), true);
  assert.equal(dolynkAudioEnabled({ DOLYNK_AUDIO_ENABLED: "False" }), false);
  assert.equal(audioEvidenceEnabled({ DOLYNK_AUDIO_ENABLED: "true" }), false);
});
