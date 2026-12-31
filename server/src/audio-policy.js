export function audioEvidenceEnabled(env = process.env) {
  return String(env.WLMS_AUDIO_EVIDENCE_ENABLED || "").trim().toLowerCase() === "true";
}

// Live listening and talking on DoLynk cameras, on unless set to "false".
// Separate from audio evidence, which allows recordings to be uploaded.
export function dolynkAudioEnabled(env = process.env) {
  return String(env.DOLYNK_AUDIO_ENABLED || "").trim().toLowerCase() !== "false";
}

export function cameraAudioAvailable(connection, env = process.env) {
  return audioEvidenceEnabled(env) && connection?.audio_enabled === true;
}

export function ensureAudioEvidenceEnabled(env = process.env) {
  if (audioEvidenceEnabled(env)) return;
  throw Object.assign(new Error("Audio evidence is disabled for the current image-only pilot."), { statusCode: 415 });
}
