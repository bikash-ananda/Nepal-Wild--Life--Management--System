import React from "react";
import { Link } from "react-router-dom";
import { Camera, Play } from "lucide-react";
import CameraSnapshot from "@/components/cameras/CameraSnapshot";

function cameraState(status) {
  if (status?.media_service_available === false) return { label: "Server unavailable", className: "bg-amber-100 text-amber-900" };
  if (status?.state === "apply_failed") return { label: "Needs attention", className: "bg-rose-100 text-rose-800" };
  if (!status?.configured || status.state !== "configured") return { label: "Setup required", className: "bg-slate-100 text-slate-600" };
  if (status.online) return { label: "Online", className: "bg-emerald-100 text-emerald-800" };
  if (status.dolynk && status.online === null) return { label: "Checking…", className: "bg-slate-100 text-slate-600" };
  return { label: "Offline", className: "bg-slate-100 text-slate-600" };
}

export default function CameraCard({ cam, sites = [], status, owners }) {
  const site = sites.find((item) => String(item.id) === String(cam.site_id));
  const state = cameraState(status);
  const live = ["Online", "Checking…"].includes(state.label);
  const details = `/cameras/${cam.id}`;

  return <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <Link to={live ? `${details}/live` : details} aria-label={live ? `Watch ${cam.name} live` : `View ${cam.name} details`} className="group relative flex aspect-video items-center justify-center bg-slate-900 text-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-emerald-400">
      <CameraSnapshot cameraId={cam.id} takenAt={status?.snapshot_at} className={`absolute inset-0 h-full w-full object-cover ${live ? "" : "opacity-50"}`} />
      {live ? <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-white group-hover:bg-emerald-500"><Play className="ml-0.5 h-6 w-6 fill-current" /></span> : <Camera className="relative h-10 w-10" />}
    </Link>
    <div className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate font-semibold text-slate-800">{cam.name}</h2>
          <p className="mt-0.5 truncate text-sm text-slate-500">{cam.site_name || site?.name || "No site"}</p>
          {owners && <p className={`mt-0.5 truncate text-sm ${owners.length ? "text-slate-500" : "text-amber-800"}`}>{owners.length ? `Owner: ${owners.join(", ")}` : "No owner"}</p>}
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${state.className}`}>{state.label}</span>
      </div>
      {!live && status?.last_error && <p role="status" className="mt-2 text-xs text-amber-800">{status.last_error}</p>}
      <Link to={details} className="mt-3 inline-block text-sm font-medium text-emerald-700 hover:text-emerald-900">Details</Link>
    </div>
  </article>;
}
