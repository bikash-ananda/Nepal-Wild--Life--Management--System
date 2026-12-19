export function audioEvidenceEnabled(env = process.env) {
  return String(env.WLMS_AUDIO_EVIDENCE_ENABLED || "").trim().toLowerCase() === "true";
}

export function ensureAudioEvidenceEnabled(env = process.env) {
  if (audioEvidenceEnabled(env)) return;
  throw Object.assign(new Error("Audio evidence is disabled for the current image-only pilot."), { statusCode: 415 });
}
