import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const talkScript = fileURLToPath(new URL("../camera/dolynk/talk.py", import.meta.url));
const maxSessionMs = 2 * 60 * 1000;
const idleMs = 20 * 1000;
const maxQueuedBytes = 8000; // One second of audio; drop anything that would arrive later than that.

function startTalkProcess(deviceId) {
  return spawn("python3", [talkScript], {
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH || "", PYTHONUNBUFFERED: "1",
      DOLYNK_PRODUCT_ID: process.env.DOLYNK_PRODUCT_ID,
      DOLYNK_ACCESS_KEY: process.env.DOLYNK_ACCESS_KEY,
      DOLYNK_SECRET_ACCESS_KEY: process.env.DOLYNK_SECRET_ACCESS_KEY,
      DOLYNK_DEVICE_ID: deviceId,
    },
  });
}

/** Relays 8 kHz A-law audio from one browser at a time to each camera's speaker. */
export function createTalkRelay({ start = startTalkProcess } = {}) {
  const active = new Map();

  function connect(socket, { cameraId, deviceId, log = () => {} }) {
    if (active.has(cameraId)) {
      socket.close(1013, "Someone else is talking on this camera.");
      return false;
    }
    const worker = start(deviceId);
    let ready = false;
    let finished = false;
    let idleTimer;

    const finish = (code, reason) => {
      if (finished) return;
      finished = true;
      clearTimeout(idleTimer);
      clearTimeout(limitTimer);
      worker.stdin.end();
      const killTimer = setTimeout(() => worker.kill("SIGKILL"), 3000);
      killTimer.unref?.();
      worker.once("exit", () => clearTimeout(killTimer));
      if (active.get(cameraId) === finish) active.delete(cameraId);
      if (socket.readyState <= 1) socket.close(code, reason);
    };
    active.set(cameraId, finish);
    const limitTimer = setTimeout(() => finish(1000, "Talk time limit reached."), maxSessionMs);
    const touch = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => finish(...(ready ? [1000, "Idle"] : [1011, "The camera did not answer. Try again in a minute."])), idleMs);
    };
    touch();

    worker.stdin.on("error", () => {});
    worker.stdout.on("data", (chunk) => {
      if (ready || finished || !chunk.toString().includes("ready")) return;
      ready = true;
      touch();
      socket.send(JSON.stringify({ type: "ready" }));
    });
    worker.stderr.on("data", (chunk) => log(chunk.toString().trim().slice(0, 200)));
    worker.once("error", () => finish(1011, "Talking is unavailable on this server."));
    worker.once("exit", () => finish(1011, ready ? "The camera ended the talk session." : "The camera did not accept the talk request."));

    socket.on("message", (data, isBinary) => {
      if (!isBinary || !ready || finished) return;
      touch();
      if (worker.stdin.writableLength <= maxQueuedBytes) worker.stdin.write(data);
    });
    socket.once("close", () => finish(1000, "Closed"));
    socket.once("error", () => finish(1011, "Connection error"));
    return true;
  }

  return {
    connect,
    close(cameraId) { active.get(String(cameraId))?.(1008, "Camera access changed"); },
    closeAll() { for (const finish of [...active.values()]) finish(1001, "Camera service is restarting"); },
  };
}
