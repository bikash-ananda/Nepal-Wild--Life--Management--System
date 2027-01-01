import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, Video, Volume2, VolumeX } from "lucide-react";
import { useLanguage } from "@/lib/LanguageContext";

const noIceServers = Object.freeze([]);
// Remembered across reconnects, which replace the player.
let mutedByViewer = false;

/** Receives a short-lived, site-authorized MediaMTX WHEP stream. With `transparent`, what is behind it shows while it connects. */
export default function WebRTCPlayer({ whepEndpoint, token, iceServers = noIceServers, audioAvailable = false, silenced = false, transparent = false, onError, onReady }) {
  const { t } = useLanguage();
  const videoRef = useRef(null);
  const pcRef = useRef(null);
  const resourceRef = useRef(null);
  const onErrorRef = useRef(onError);
  const onReadyRef = useRef(onReady);
  onErrorRef.current = onError;
  onReadyRef.current = onReady;
  const [status, setStatus] = useState("connecting");
  const [errorMsg, setErrorMsg] = useState("");
  const [muted, setMuted] = useState(mutedByViewer);
  const [soundBlocked, setSoundBlocked] = useState(false);

  const play = useCallback(() => {
    const video = videoRef.current;
    video?.play().catch((cause) => {
      if (cause?.name !== "NotAllowedError" || video.muted) return;
      // Browsers may refuse sound until the first tap. Show silent video until then.
      setSoundBlocked(true);
      video.muted = true;
      video.play().catch(() => {});
    });
  }, []);

  useEffect(() => {
    if (!soundBlocked) return undefined;
    const allowSound = (event) => {
      if (event.target.closest?.("[data-sound-button]")) return; // It handles its own tap.
      setSoundBlocked(false);
      if (muted || silenced) return;
      videoRef.current.muted = false;
      play();
    };
    document.addEventListener("click", allowSound, true);
    return () => document.removeEventListener("click", allowSound, true);
  }, [soundBlocked, muted, silenced, play]);

  useEffect(() => {
    let cancelled = false;
    let gatherTimer;
    let connectionTimer;
    let disconnectTimer;
    let videoTrackTimer;
    let playbackTimer;
    let responseLocation = null;
    setStatus("connecting");
    setErrorMsg("");

    const start = async () => {
      if (!whepEndpoint || !token) throw new Error("A valid camera viewing session is required.");
      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;
      pc.addTransceiver("video", { direction: "recvonly" });
      if (audioAvailable) pc.addTransceiver("audio", { direction: "recvonly" });
      pc.ontrack = (event) => {
        if (cancelled || !videoRef.current) return;
        if (event.track.kind !== "video") return;
        clearTimeout(videoTrackTimer);
        clearTimeout(connectionTimer);
        clearTimeout(disconnectTimer);
        videoRef.current.onplaying = () => {
          if (cancelled) return;
          clearTimeout(playbackTimer);
          setStatus("playing");
          setErrorMsg("");
          onReadyRef.current?.();
        };
        videoRef.current.onerror = () => {
          if (cancelled) return;
          const message = "The browser received a video track but could not decode it. Check camera codec compatibility; H.265 playback depends on the browser and device.";
          setStatus("error");
          setErrorMsg(message);
          onErrorRef.current?.(message);
        };
        videoRef.current.srcObject = event.streams[0] || new MediaStream([event.track]);
        play();
        playbackTimer = setTimeout(() => {
          if (cancelled) return;
          const message = "The camera sent a video track, but the browser did not start playback. Check its H.265 codec support or use a server-side H.264 transcode.";
          setStatus("error");
          setErrorMsg(message);
          onErrorRef.current?.(message);
        }, 12000);
      };
      pc.onconnectionstatechange = () => {
        if (cancelled) return;
        if (pc.connectionState === "connected") {
          clearTimeout(connectionTimer);
          clearTimeout(disconnectTimer);
        } else if (pc.connectionState === "disconnected") {
          clearTimeout(disconnectTimer);
          disconnectTimer = setTimeout(() => {
            if (cancelled || pc.connectionState !== "disconnected") return;
            const message = "The video network path dropped. Check that the configured WebRTC UDP port reaches the server, then reconnect.";
            setStatus("error");
            setErrorMsg(message);
            onErrorRef.current?.(message);
          }, 8000);
        } else if (["failed", "closed"].includes(pc.connectionState)) {
          clearTimeout(connectionTimer);
          clearTimeout(disconnectTimer);
          const message = "The browser could not establish the WebRTC media path. Check the configured WebRTC UDP port and reconnect.";
          setStatus("error");
          setErrorMsg(message);
          onErrorRef.current?.(message);
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await new Promise((resolve) => {
        if (pc.iceGatheringState === "complete") return resolve();
        const check = () => {
          if (pc.iceGatheringState === "complete") {
            pc.removeEventListener("icegatheringstatechange", check);
            clearTimeout(gatherTimer);
            resolve();
          }
        };
        pc.addEventListener("icegatheringstatechange", check);
        gatherTimer = setTimeout(() => {
          pc.removeEventListener("icegatheringstatechange", check);
          resolve();
        }, 4000);
      });

      const response = await fetch(whepEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/sdp", Accept: "application/sdp", Authorization: `Bearer ${token}` },
        body: pc.localDescription.sdp,
      });
      if (cancelled) return;
      if (!response.ok) throw new Error(`The media service rejected the stream request (${response.status}). Check the camera route and viewing permissions.`);
      const location = response.headers.get("Location");
      if (location) {
        responseLocation = new URL(location, whepEndpoint).toString();
        resourceRef.current = responseLocation;
      }
      const answer = await response.text();
      try {
        await pc.setRemoteDescription({ type: "answer", sdp: answer });
      } catch (cause) {
        const details = String(cause?.message || "");
        if (cause?.name === "OperationError" || /codec|sdp|video.*description|unsupported/i.test(details)) {
          throw new Error("The camera reached the media service, but this browser rejected its video format. Dahua P3I-PV cameras use H.265; browser support varies. Check codec compatibility or use a server-side H.264 transcode.");
        }
        throw cause;
      }
      connectionTimer = setTimeout(() => {
        if (cancelled || ["connected", "closed"].includes(pc.connectionState)) return;
        const message = "The stream request was accepted, but the browser could not establish the media path. Check the configured WebRTC UDP port.";
        setStatus("error");
        setErrorMsg(message);
        onErrorRef.current?.(message);
      }, 20000);
      videoTrackTimer = setTimeout(() => {
        if (cancelled || videoRef.current?.srcObject) return;
        const message = "The media service accepted the request but no video arrived. Check that the camera source is online and that the browser supports its video codec (H.265 support varies).";
        setStatus("error");
        setErrorMsg(message);
        onErrorRef.current?.(message);
      }, 25000);
    };

    start().catch((error) => {
      if (cancelled) return;
      setStatus("error");
      setErrorMsg(error.message || "Failed to start the live camera stream.");
      onErrorRef.current?.(error.message);
    });

    return () => {
      cancelled = true;
      clearTimeout(gatherTimer);
      clearTimeout(connectionTimer);
      clearTimeout(disconnectTimer);
      clearTimeout(videoTrackTimer);
      clearTimeout(playbackTimer);
      if (resourceRef.current || responseLocation) {
        fetch(resourceRef.current || responseLocation, { method: "DELETE", headers: { Authorization: `Bearer ${token}` }, keepalive: true }).catch(() => {});
        resourceRef.current = null;
      }
      if (pcRef.current) {
        try { pcRef.current.close(); } catch {}
        pcRef.current = null;
      }
      if (videoRef.current) videoRef.current.srcObject = null;
      if (videoRef.current) {
        videoRef.current.onplaying = null;
        videoRef.current.onerror = null;
      }
    };
  }, [whepEndpoint, token, iceServers, audioAvailable, play]);

  const quiet = muted || soundBlocked;
  const toggleSound = () => {
    mutedByViewer = !quiet;
    setMuted(!quiet);
    setSoundBlocked(false);
    if (!quiet || silenced) return;
    videoRef.current.muted = false;
    play();
  };

  return <div className={`relative flex h-full w-full items-center justify-center ${transparent ? "" : "bg-slate-950"}`}>
    <video ref={videoRef} autoPlay playsInline muted={quiet || silenced || !audioAvailable} className={`relative h-full w-full object-contain transition-opacity duration-300 ${status === "playing" ? "opacity-100" : "opacity-0"}`} />
    {audioAvailable && status === "playing" && <button type="button" data-sound-button aria-label={t(quiet ? "camera.enableAudio" : "camera.muteAudio")} title={t(quiet ? "camera.enableAudio" : "camera.muteAudio")} onClick={toggleSound} className="absolute bottom-3 right-3 flex h-11 w-11 touch-manipulation select-none items-center justify-center rounded-full bg-black/60 text-white transition-transform duration-100 active:scale-95">{quiet ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}</button>}
    {status === "connecting" && !transparent && <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400"><Loader2 className="mb-2 h-8 w-8 animate-spin" /><p className="text-sm">{t("camera.starting")}</p></div>}
    {status === "error" && <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center text-slate-400"><AlertTriangle className="mb-2 h-8 w-8 text-amber-400" /><p className="mb-1 text-sm font-medium text-slate-300">Live stream unavailable</p><p className="max-w-sm text-xs text-slate-500">{errorMsg}</p></div>}
    {status === "error" && <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-md bg-black/50 px-2 py-1 backdrop-blur"><Video className="h-3 w-3 text-slate-400" /><span className="font-mono text-[10px] text-slate-300">no signal</span></div>}
  </div>;
}
