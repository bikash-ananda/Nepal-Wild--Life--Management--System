import React, { useState } from "react";
import { api } from "@/api/apiClient";

/** The camera's last saved picture. Shows nothing when there is none. */
export default function CameraSnapshot({ cameraId, takenAt, className = "", onMissing }) {
  const src = takenAt ? api.cameras.snapshotUrl(cameraId, takenAt) : "";
  const [failed, setFailed] = useState("");
  if (!src || failed === src) return null;
  return <img src={src} alt="" draggable={false} onError={() => { setFailed(src); onMissing?.(); }} className={className} />;
}
