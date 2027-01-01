import { mkdirSync } from "node:fs";
import { readdir, readFile, stat, unlink } from "node:fs/promises";
import path from "node:path";

/** Keeps one picture per camera, replaced while someone is watching, so nothing accumulates. */
export function createCameraSnapshots(mediaRoot) {
  const directory = path.join(mediaRoot, "camera-snapshots");
  const fileFor = (cameraId) => path.join(directory, `${path.basename(String(cameraId))}.jpg`);

  return {
    /** Where the publisher writes a camera's latest picture. */
    target(cameraId) {
      try { mkdirSync(directory, { recursive: true }); } catch { return ""; } // Video must work without pictures.
      return fileFor(cameraId);
    },
    /** When the picture was taken, in milliseconds, or null when there is none. */
    time: (cameraId) => stat(fileFor(cameraId)).then((file) => Math.round(file.mtimeMs), () => null),
    read: (cameraId) => readFile(fileFor(cameraId)).catch(() => null),
    /** Deletes pictures of cameras that no longer exist. */
    async prune(cameraIds) {
      const keep = new Set(cameraIds.map((id) => path.basename(fileFor(id))));
      for (const name of await readdir(directory).catch(() => [])) {
        if (!keep.has(name)) await unlink(path.join(directory, name)).catch(() => {});
      }
    },
  };
}
