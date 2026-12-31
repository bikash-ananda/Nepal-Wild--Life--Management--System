function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

/**
 * Runs one publisher per DoLynk camera, only while someone is watching.
 * `getPaths` returns a Map of relay path name to { ready, readers }, or null when the relay is unreachable.
 */
export function createStreamSupervisor({ startWorker, getPaths, ensurePath, deletePath, maxStreams = 4, lingerMs = 60000, now = Date.now, onError = () => {} }) {
  const wantedUntil = new Map();
  const workers = new Map();
  const errors = new Map();

  function stop(cameraId) {
    workers.get(cameraId)?.process.kill("SIGTERM");
    workers.delete(cameraId);
    wantedUntil.delete(cameraId);
    errors.delete(cameraId);
  }

  function start(row) {
    const id = row.camera_id;
    const process = startWorker(row);
    const worker = { process, path: row.path_name };
    workers.set(id, worker);
    const ended = (message) => () => {
      if (workers.get(id) !== worker) return;
      workers.delete(id);
      errors.set(id, message);
    };
    process.stderr?.on("data", (chunk) => {
      if (workers.get(id) === worker && /Stream stopped|Missing required settings/i.test(chunk.toString())) {
        errors.set(id, "The camera is not sending video. Check that it is powered on and connected.");
      }
    });
    process.once("error", ended("The camera publisher could not start. Check server dependencies."));
    process.once("exit", ended("The camera publisher stopped; the server will retry."));
  }

  return {
    /** Marks a camera as being opened by a viewer. */
    want(cameraId) {
      const time = now();
      const others = new Set([...workers.keys(), ...[...wantedUntil].filter(([, until]) => until > time).map(([id]) => id)]);
      others.delete(cameraId);
      if (others.size >= maxStreams) throw httpError(503, "Too many cameras are being watched. Try again shortly.");
      wantedUntil.set(cameraId, time + lingerMs);
    },

    error: (cameraId) => errors.get(cameraId) || "",

    async reconcile(rows) {
      const time = now();
      const paths = await getPaths();
      const byId = new Map(rows.map((row) => [row.camera_id, row]));
      for (const [id, worker] of workers) {
        // An unreachable relay says nothing about viewers, so do not stop on missing information.
        if (!paths || paths.get(worker.path)?.readers > 0) wantedUntil.set(id, time + lingerMs);
        if (paths?.get(worker.path)?.ready) errors.delete(id);
      }
      for (const id of new Set([...workers.keys(), ...wantedUntil.keys()])) {
        if (byId.has(id) && (wantedUntil.get(id) || 0) > time) continue;
        const path = workers.get(id)?.path;
        stop(id);
        if (path && !byId.has(id)) await deletePath(path).catch(() => {});
      }
      for (const id of wantedUntil.keys()) {
        if (workers.has(id)) continue;
        const row = byId.get(id);
        try {
          await ensurePath(row.path_name);
          if (!workers.has(id) && wantedUntil.has(id)) start(row);
        } catch (error) {
          errors.set(id, "The camera streaming service is unavailable.");
          onError(id, error);
        }
      }
    },

    stopAll() { for (const id of [...workers.keys()]) stop(id); },
  };
}
