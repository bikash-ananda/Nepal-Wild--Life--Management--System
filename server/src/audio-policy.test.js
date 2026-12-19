import assert from "node:assert/strict";
import test from "node:test";
import { audioEvidenceEnabled, cameraAudioAvailable, ensureAudioEvidenceEnabled } from "./audio-policy.js";

test("audio evidence is disabled unless explicitly enabled", () => {
  assert.equal(audioEvidenceEnabled({}), false);
  assert.equal(audioEvidenceEnabled({ WLMS_AUDIO_EVIDENCE_ENABLED: "false" }), false);
  assert.equal(audioEvidenceEnabled({ WLMS_AUDIO_EVIDENCE_ENABLED: "1" }), false);
});

test("audio evidence can only be enabled with an explicit true setting", () => {
  assert.equal(audioEvidenceEnabled({ WLMS_AUDIO_EVIDENCE_ENABLED: "true" }), true);
  assert.equal(audioEvidenceEnabled({ WLMS_AUDIO_EVIDENCE_ENABLED: " TRUE " }), true);
  assert.doesNotThrow(() => ensureAudioEvidenceEnabled({ WLMS_AUDIO_EVIDENCE_ENABLED: "true" }));
});

test("disabled audio evidence fails with a client error", () => {
  assert.throws(
    () => ensureAudioEvidenceEnabled({}),
    (error) => error.statusCode === 415 && /image-only pilot/.test(error.message)
  );
});
test("camera audio stays unavailable unless both server opt-in and camera config allow it", () => {
  assert.equal(cameraAudioAvailable({ audio_enabled: true }, {}), false);
  assert.equal(cameraAudioAvailable({ audio_enabled: false }, { WLMS_AUDIO_EVIDENCE_ENABLED: "true" }), false);
  assert.equal(cameraAudioAvailable({ audio_enabled: true }, { WLMS_AUDIO_EVIDENCE_ENABLED: "true" }), true);
});
