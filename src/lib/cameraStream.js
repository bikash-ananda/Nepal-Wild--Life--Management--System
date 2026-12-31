import { api } from "@/api/apiClient";

const startTimeoutMs = 30000;

/** Requests a viewing session and waits for on-demand cameras to start sending video. */
export async function openCameraStream(id, signal) {
  const session = await api.cameras.viewToken(id);
  const deadline = Date.now() + startTimeoutMs;
  while (session.on_demand && !signal?.aborted) {
    const stream = await api.cameras.stream(id);
    if (stream.ready) break;
    if (Date.now() > deadline) throw new Error(stream.error || "The camera is not sending video. Check that it is powered on and connected.");
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return { ...session, whep_url: new URL(session.whep_url, window.location.origin).toString() };
}
