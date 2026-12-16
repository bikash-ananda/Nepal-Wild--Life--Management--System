import React, { useState, useEffect, useRef } from "react";
import { Camera, RefreshCw, CameraOff, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";\nimport { api } from "@/api/apiClient";

// Mobile camera viewfinder using the browser MediaDevices API.
// Captures a frame to a compressed JPEG dataURL and calls onCapture(dataUrl).
// Supports switching between rear (environment) and front (user) cameras.
export default function CameraViewfinder({ onCapture, disabled, liveAiEnabled = false, online = true, onLiveDetections }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [facing, setFacing] = useState("environment");
  const [ready, setReady] = useState(false);
  const [starting, setStarting] = useState(true);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState(null);\n  const [liveDetections, setLiveDetections] = useState([]);\n  const liveRequestRef = useRef(false);

  const stop = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const start = async (facingMode) => {
    setStarting(true);
    setReady(false);
    setError(null);
    stop();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError("Camera API not supported on this device");
      setStarting(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facingMode } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setReady(true);
    } catch (e) {
      setError(e.message || "Camera access denied");
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => {
    start(facing);
    return () => stop();

  }, [facing]);

  // Analyze a small, transient preview frame every 3.2 seconds while online.
  // One request at a time; failures never interrupt the normal photo capture flow.
  useEffect(() => {
    if (!ready || !liveAiEnabled || !online) {
      setLiveDetections([]);
      onLiveDetections?.([]);
      return undefined;
    }
    let active = true;
    const timer = window.setInterval(async () => {
      if (!active || liveRequestRef.current) return;
      const video = videoRef.current;
      if (!video || !video.videoWidth || !video.videoHeight) return;
      liveRequestRef.current = true;
      try {
        const maxDim = 480;
        const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) return;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const frame = canvas.toDataURL("image/jpeg", 0.58);
        const result = await api.ai.liveDetect(frame);
        if (!active) return;
        const next = Array.isArray(result?.detections) ? result.detections : [];
        setLiveDetections(next);
        onLiveDetections?.(next);
      } catch {
        if (active) {
          setLiveDetections([]);
          onLiveDetections?.([]);
        }
      } finally {
        liveRequestRef.current = false;
      }
    }, 3200);
    return () => {
      active = false;
      window.clearInterval(timer);
      liveRequestRef.current = false;
    };
  }, [ready, liveAiEnabled, online, onLiveDetections]);

  const capture = async () => {
    const video = videoRef.current;
    if (!video || !ready || disabled || capturing) return;
    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 720;
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    try {
      const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
      setCapturing(true);
      await onCapture?.(dataUrl);
    } catch {
      // The parent reports save errors; keep this control usable for another attempt.
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="relative w-full aspect-[3/4] sm:aspect-video bg-slate-900 rounded-3xl overflow-hidden">
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className={cn(
          "w-full h-full object-cover transition-opacity duration-300",
          ready ? "opacity-100" : "opacity-0"
        )}
      />

      {ready && liveAiEnabled && liveDetections.length > 0 && (
        <div className="pointer-events-none absolute inset-0" aria-live="polite">
          {liveDetections.filter((item) => item.label?.toLowerCase() === "animal").map((item, index) => {
            const box = item.bbox || {};
            const left = Math.max(0, Math.min(100, Number(box.x_min) * 100));
            const top = Math.max(0, Math.min(100, Number(box.y_min) * 100));
            const width = Math.max(0, Math.min(100 - left, (Number(box.x_max) - Number(box.x_min)) * 100));
            const height = Math.max(0, Math.min(100 - top, (Number(box.y_max) - Number(box.y_min)) * 100));
            return <div key={index} className="absolute rounded-md border-2 border-amber-300 shadow-[0_0_0_1px_rgba(0,0,0,0.35)]" style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}>
              <span className="absolute -top-6 left-0 whitespace-nowrap rounded bg-amber-300 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">Animal · {Math.round(Number(item.confidence || 0) * 100)}%</span>
            </div>;
          })}
        </div>
      )}

      {/* Framing reticle */}
      {ready && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="w-2/3 h-2/3 border-2 border-white/30 rounded-2xl" />
        </div>
        )}

      {/* Top bar: facing toggle + status */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between">
        <span
          className={cn(
            "flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full backdrop-blur",
            ready ? "bg-emerald-500/90 text-white" : "bg-white/80 text-slate-700"
          )}
        >
          <span className={cn("w-1.5 h-1.5 rounded-full", ready ? "bg-white" : "bg-slate-400 animate-pulse")} />
          {starting ? "Starting" : ready ? "Live" : "Paused"}
        </span>
        <button
          type="button"
          onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}
          disabled={starting}
          className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-black/50 text-white backdrop-blur disabled:opacity-50"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {facing === "environment" ? "Rear" : "Front"}
        </button>
      </div>

      {/* Capture button */}
      <div className="absolute bottom-4 left-0 right-0 flex items-center justify-center">
        <button
          type="button"
          onClick={capture}
          disabled={!ready || disabled || starting || capturing}
          className={cn(
            "w-18 h-18 rounded-full border-4 border-white/90 flex items-center justify-center shadow-lg transition-transform active:scale-95 disabled:opacity-40",
            "bg-white/15 backdrop-blur"
          )}
          style={{ width: 72, height: 72 }}
          aria-label="Capture photo"
        >
          <span className="w-14 h-14 rounded-full bg-white/90 flex items-center justify-center">
            {capturing ? <Loader2 className="w-6 h-6 animate-spin text-slate-800" /> : <Camera className="w-6 h-6 text-slate-800" />}
          </span>
        </button>
      </div>

      {/* Loading / error overlays */}
      {(starting || error) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 bg-slate-900/80">
          {error ? (
            <>
              <CameraOff className="w-10 h-10 text-rose-400 mb-3" />
              <p className="text-sm text-white font-medium mb-1">Camera unavailable</p>
              <p className="text-xs text-slate-300 max-w-xs">{error}</p>
              <button
                onClick={() => start(facing)}
                className="mt-4 text-xs font-medium px-3 py-1.5 rounded-full bg-white/15 text-white backdrop-blur"
              >
                Try again
              </button>
            </>
          ) : (
            <>
              <Loader2 className="w-8 h-8 text-white/80 animate-spin mb-2" />
              <p className="text-xs text-slate-300">Starting camera…</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
