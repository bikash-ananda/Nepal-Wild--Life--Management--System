import React, { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Maximize2, Minimize2, RefreshCw, X, ZoomIn, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/api/apiClient";
import { preparePhotoUpload } from "@/lib/preparePhotoUpload";

const copy = {
  en: {
    open: "Open camera", phone: "Use phone camera", openHint: "Camera permission is requested only after you choose an option.",
    live: "Live", starting: "Opening camera…", unavailable: "Camera unavailable", retry: "Try again",
    rear: "Rear", front: "Front", capture: "Capture photo", zoom: "Zoom", fullscreen: "Full screen", exit: "Exit camera",
    preparing: "Preparing photo…", fallback: "You can still take a photo with your phone camera.",
    liveAnimal: "Animal detection", speciesAfter: "Species result appears after the photo is uploaded.",
  },
  np: {
    open: "क्यामेरा खोल्नुहोस्", phone: "फोनको क्यामेरा प्रयोग गर्नुहोस्", openHint: "तपाईंले विकल्प छानेपछि मात्र क्यामेराको अनुमति मागिन्छ।",
    live: "सञ्चालनमा", starting: "क्यामेरा खुल्दैछ…", unavailable: "क्यामेरा उपलब्ध छैन", retry: "फेरि प्रयास गर्नुहोस्",
    rear: "पछाडिको", front: "अगाडिको", capture: "तस्बिर खिच्नुहोस्", zoom: "जुम", fullscreen: "पूरा पर्दा", exit: "क्यामेरा बन्द गर्नुहोस्",
    preparing: "तस्बिर तयार हुँदैछ…", fallback: "फोनको क्यामेरा प्रयोग गरेर पनि तस्बिर खिच्न सक्नुहुन्छ।",
    liveAnimal: "जनावर पत्ता लगाउने सुविधा", speciesAfter: "तस्बिर सर्भरमा पुगेपछि प्रजातिको नतिजा देखिन्छ।",
  },
};

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("This photo could not be read."));
    reader.readAsDataURL(file);
  });
}

function captureGeometry(video, zoomFactor, maxDimension) {
  const width = video.videoWidth || 1280;
  const height = video.videoHeight || 720;
  const viewAspect = (video.clientWidth || width) / (video.clientHeight || height);
  let cropWidth = width;
  let cropHeight = height;
  if (width / height > viewAspect) cropWidth = height * viewAspect;
  else cropHeight = width / viewAspect;
  cropWidth /= zoomFactor;
  cropHeight /= zoomFactor;
  const scale = Math.min(1, maxDimension / Math.max(cropWidth, cropHeight));
  return {
    x: (width - cropWidth) / 2,
    y: (height - cropHeight) / 2,
    width: cropWidth,
    height: cropHeight,
    outputWidth: Math.max(1, Math.round(cropWidth * scale)),
    outputHeight: Math.max(1, Math.round(cropHeight * scale)),
  };
}

// Camera starts only after a user gesture. The camera surface is immersive on
// phones; a native capture input remains available where getUserMedia is absent.
export default function CameraViewfinder({ onCapture, disabled, liveAiEnabled = false, online = true, onLiveDetections = null, lang = "en" }) {
  const t = copy[lang === "np" ? "np" : "en"];
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);
  const liveRequestRef = useRef(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [facing, setFacing] = useState("environment");
  const [ready, setReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState(null);
  const [liveDetections, setLiveDetections] = useState([]);
  const [zoom, setZoom] = useState(1);
  const [digitalZoom, setDigitalZoom] = useState(1);
  const [zoomRange, setZoomRange] = useState({ min: 1, max: 3, step: 0.1, optical: false });

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const closeCamera = useCallback(() => {
    stop();
    setCameraOpen(false);
    setReady(false);
    setStarting(false);
    setCapturing(false);
    setError(null);
    setDigitalZoom(1);
    setZoom(1);
  }, [stop]);

  useEffect(() => () => stop(), [stop]);

  useEffect(() => {
    if (!cameraOpen) return undefined;
    const priorOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event) => { if (event.key === "Escape") closeCamera(); };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = priorOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [cameraOpen, closeCamera]);

  const start = useCallback(async (facingMode = facing) => {
    setCameraOpen(true);
    setStarting(true);
    setReady(false);
    setError(null);
    setZoom(1);
    setDigitalZoom(1);
    stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser cannot show a live camera preview.");
      setStarting(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facingMode }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
      const video = videoRef.current;
      if (!video) throw new Error("The camera preview could not be started.");
      video.srcObject = stream;
      await video.play();
      const track = stream.getVideoTracks()[0];
      const capability = track?.getCapabilities?.().zoom;
      if (capability && Number(capability.max) > Number(capability.min)) {
        const min = Number(capability.min);
        const max = Number(capability.max);
        setZoomRange({ min, max, step: Math.max(0.05, Number(capability.step) || (max - min) / 50), optical: true });
        setZoom(min);
      } else {
        setZoomRange({ min: 1, max: 3, step: 0.1, optical: false });
      }
      setReady(true);
    } catch (cameraError) {
      setError(cameraError?.name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access or use the phone camera option."
        : cameraError?.message || "Camera access could not be started.");
    } finally {
      setStarting(false);
    }
  }, [facing, stop]);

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
      if (!video?.videoWidth || !video?.videoHeight) return;
      liveRequestRef.current = true;
      try {
        const geometry = captureGeometry(video, digitalZoom, 480);
        const canvas = document.createElement("canvas");
        canvas.width = geometry.outputWidth;
        canvas.height = geometry.outputHeight;
        const context = canvas.getContext("2d");
        if (!context) return;
        context.drawImage(video, geometry.x, geometry.y, geometry.width, geometry.height, 0, 0, canvas.width, canvas.height);
        const result = await api.ai.liveDetect(canvas.toDataURL("image/jpeg", 0.58));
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
  }, [ready, liveAiEnabled, online, onLiveDetections, digitalZoom]);

  const changeZoom = async (value) => {
    const next = Number(value);
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (zoomRange.optical && track?.applyConstraints) {
      try {
        await track.applyConstraints({ advanced: [{ zoom: next }] });
        setDigitalZoom(1);
        setZoom(next);
        return;
      } catch {
        setZoomRange({ min: 1, max: 3, step: 0.1, optical: false });
      }
    }
    setDigitalZoom(next);
    setZoom(next);
  };

  const captureBlob = async (blob, capturedAt) => {
    if (disabled || capturing) return;
    setCapturing(true);
    try {
      const file = new File([blob], "wildlife-capture.jpg", { type: "image/jpeg" });
      const photo = await preparePhotoUpload(file, { maxDimension: 2000, quality: 0.88 });
      const accepted = await onCapture?.(await readAsDataUrl(photo), capturedAt);
      if (accepted !== false) closeCamera();
    } catch (captureError) {
      setError(captureError?.message || "This photo could not be prepared.");
    } finally {
      setCapturing(false);
    }
  };

  const capture = async () => {
    const video = videoRef.current;
    if (!video || !ready || disabled || capturing) return;
    const capturedAt = new Date().toISOString();
    const geometry = captureGeometry(video, digitalZoom, 2000);
    const canvas = document.createElement("canvas");
    canvas.width = geometry.outputWidth;
    canvas.height = geometry.outputHeight;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(video, geometry.x, geometry.y, geometry.width, geometry.height, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    canvas.width = 0;
    canvas.height = 0;
    if (blob) await captureBlob(blob, capturedAt);
  };

  const choosePhoneCamera = () => fileInputRef.current?.click();
  const onPhonePhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || disabled || capturing) return;
    const capturedAt = new Date().toISOString();
    setCapturing(true);
    setError(null);
    try {
      const prepared = await preparePhotoUpload(file, { maxDimension: 2000, quality: 0.88 });
      const accepted = await onCapture?.(await readAsDataUrl(prepared), capturedAt);
      if (accepted !== false) closeCamera();
    } catch (photoError) {
      setError(photoError?.message || "The phone photo could not be prepared.");
    } finally {
      setCapturing(false);
    }
  };

  const cameraShell = cn(
    "relative overflow-hidden bg-slate-950 text-white",
    cameraOpen
      ? "fixed inset-0 z-[120] h-[100dvh] w-screen rounded-none"
      : "w-full overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900"
  );

  return (
    <div className={cameraShell} role={cameraOpen ? "dialog" : undefined} aria-modal={cameraOpen ? "true" : undefined} aria-label={cameraOpen ? t.fullscreen : undefined}>
      <input ref={fileInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPhonePhoto} />
      {!cameraOpen ? (
        <div className="flex min-h-52 flex-col items-center justify-center px-5 py-7 text-center sm:min-h-60">
          <Camera className="mb-3 h-10 w-10 text-emerald-800" />
          <p className="text-base font-semibold text-slate-900">{t.openHint}</p>
          <div className="mt-5 flex w-full flex-col justify-center gap-2 sm:w-auto sm:flex-row">
            <button type="button" disabled={disabled} onClick={() => start("environment")} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-5 text-sm font-bold text-white hover:bg-emerald-900 disabled:opacity-50">
              <Camera className="h-4 w-4" /> {t.open} <Maximize2 className="h-4 w-4" />
            </button>
            <button type="button" disabled={disabled} onClick={choosePhoneCamera} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-50">
              <Camera className="h-4 w-4" /> {t.phone}
            </button>
          </div>
          {error && <p role="alert" className="mt-3 max-w-md text-sm font-medium text-rose-700">{error}</p>}
        </div>
      ) : (
        <>
          <div className="absolute inset-0 overflow-hidden bg-black">
            <div className="absolute inset-0" style={{ transform: `scale(${digitalZoom})`, transformOrigin: "center" }}>
              <video ref={videoRef} playsInline muted autoPlay className={cn("h-full w-full object-cover transition-opacity duration-300", ready ? "opacity-100" : "opacity-0")} />
              {ready && liveAiEnabled && liveDetections.length > 0 && (
                <div className="pointer-events-none absolute inset-0" aria-live="polite">
                  {liveDetections.filter((item) => item.label?.toLowerCase() === "animal").map((item, index) => {
                    const box = item.bbox || {};
                    const left = Math.max(0, Math.min(100, Number(box.x_min) * 100));
                    const top = Math.max(0, Math.min(100, Number(box.y_min) * 100));
                    const width = Math.max(0, Math.min(100 - left, (Number(box.x_max) - Number(box.x_min)) * 100));
                    const height = Math.max(0, Math.min(100 - top, (Number(box.y_max) - Number(box.y_min)) * 100));
                    return <div key={index} className="absolute rounded-md border-2 border-amber-300" style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}><span className="absolute -top-7 left-0 whitespace-nowrap rounded bg-amber-300 px-2 py-1 text-xs font-bold text-slate-950">Animal · {Math.round(Number(item.confidence || 0) * 100)}%</span></div>;
                  })}
                </div>
              )}
            </div>
            {ready && <div className="pointer-events-none absolute inset-[14%] rounded-3xl border border-white/35" aria-hidden="true" />}
            <div className="absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent p-4 pt-[max(1rem,env(safe-area-inset-top))] sm:p-6">
              <span className="inline-flex items-center gap-2 rounded-full bg-emerald-600/90 px-3 py-1.5 text-xs font-semibold"><span className="h-2 w-2 rounded-full bg-white" />{starting ? t.starting : ready ? t.live : t.unavailable}</span>
              <div className="flex items-center gap-2">
                {ready && <button type="button" onClick={() => { const nextFacing = facing === "environment" ? "user" : "environment"; setFacing(nextFacing); start(nextFacing); }} disabled={starting} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-black/50 px-3 text-sm font-semibold backdrop-blur"><RefreshCw className="h-4 w-4" />{facing === "environment" ? t.rear : t.front}</button>}
                <button type="button" aria-label={t.exit} onClick={closeCamera} className="flex h-11 w-11 items-center justify-center rounded-full bg-black/55 backdrop-blur"><X className="h-5 w-5" /></button>
              </div>
            </div>
            <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-12 sm:pb-8">
              {ready && <div className="flex w-full max-w-md items-center gap-3 rounded-full bg-black/50 px-4 py-2.5 backdrop-blur">
                <ZoomIn className="h-5 w-5 shrink-0" />
                <span className="min-w-10 text-xs font-semibold">{t.zoom}</span>
                <input aria-label={t.zoom} type="range" min={zoomRange.min} max={zoomRange.max} step={zoomRange.step} value={zoom} onChange={(event) => changeZoom(event.target.value)} className="min-w-0 flex-1 accent-white" />
                <span className="min-w-10 text-right text-xs tabular-nums">{zoom.toFixed(1)}×</span>
              </div>}
              {liveAiEnabled && <p className="max-w-md text-center text-xs text-white/75">{t.liveAnimal}. {t.speciesAfter}</p>}
              <div className="flex items-center justify-center gap-8">
                <button type="button" onClick={choosePhoneCamera} disabled={disabled || capturing} className="flex min-h-12 items-center gap-2 rounded-full bg-white/15 px-4 text-sm font-semibold backdrop-blur"><Camera className="h-4 w-4" />{t.phone}</button>
                <button type="button" onClick={capture} disabled={!ready || disabled || starting || capturing} aria-label={t.capture} className="flex h-[76px] w-[76px] items-center justify-center rounded-full border-4 border-white bg-white/15 shadow-lg active:scale-95 disabled:opacity-40">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-slate-900">{capturing ? <Loader2 className="h-6 w-6 animate-spin" /> : <Camera className="h-6 w-6" />}</span>
                </button>
                <button type="button" aria-label={t.fullscreen} className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 backdrop-blur" onClick={closeCamera}><Minimize2 className="h-5 w-5" /></button>
              </div>
            </div>
            {(starting || error) && <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/75 px-6 text-center">
              {starting ? <><Loader2 className="mb-3 h-8 w-8 animate-spin" /><p className="text-sm">{t.starting}</p></> : <><CameraOff className="mb-3 h-10 w-10 text-rose-300" /><p className="text-base font-bold">{t.unavailable}</p><p className="mt-2 max-w-sm text-sm text-white/80">{error}</p><p className="mt-2 text-sm text-white/70">{t.fallback}</p><div className="mt-4 flex flex-wrap justify-center gap-2"><button type="button" onClick={() => start(facing)} className="min-h-11 rounded-xl bg-white/15 px-4 text-sm font-semibold">{t.retry}</button><button type="button" onClick={choosePhoneCamera} className="min-h-11 rounded-xl bg-emerald-700 px-4 text-sm font-semibold">{t.phone}</button></div></>}
            </div>}
            {capturing && <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center"><span className="inline-flex items-center gap-2 rounded-full bg-black/65 px-4 py-2 text-sm font-semibold"><Loader2 className="h-4 w-4 animate-spin" />{t.preparing}</span></div>}
          </div>
        </>
      )}
    </div>
  );
}
