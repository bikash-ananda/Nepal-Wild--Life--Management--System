import React, { useCallback, useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { api } from "@/api/apiClient";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/LanguageContext";

const tapMs = 300;
const keepConnectedMs = 15000;

function microphoneError(cause, t) {
  if (cause?.name === "NotAllowedError") return t("camera.allowMicrophone");
  if (cause?.name === "NotFoundError") return t("camera.noMicrophone");
  return cause?.message || "Could not start talking.";
}

/** Hold to talk through the camera speaker, or tap to start and tap again to stop. */
export default function TalkButton({ cameraId, onTalkingChange, className = "" }) {
  const { t } = useLanguage();
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const talkRef = useRef(null);
  const connectionRef = useRef(null);
  const closeTimerRef = useRef(null);
  const pressRef = useRef(null);

  const stop = useCallback((message = "") => {
    const talk = talkRef.current;
    if (!talk) return;
    talkRef.current = null;
    talk.stream?.getTracks().forEach((track) => track.stop());
    talk.context?.close().catch(() => {});
    setStatus("idle");
    setError(message);
    clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => connectionRef.current?.socket.close(1000), keepConnectedMs);
  }, []);

  const connect = useCallback(() => {
    clearTimeout(closeTimerRef.current);
    if (connectionRef.current) return connectionRef.current;
    const url = new URL(api.cameras.talkUrl(cameraId), window.location.origin);
    url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url);
    const connection = { socket };
    connection.ready = new Promise((resolve, reject) => {
      socket.onmessage = () => resolve();
      socket.onclose = (event) => {
        const message = event.reason || "Could not connect to the camera speaker.";
        if (connectionRef.current === connection) {
          connectionRef.current = null;
          stop(message);
        }
        reject(new Error(message));
      };
    });
    connection.ready.catch(() => {});
    connectionRef.current = connection;
    return connection;
  }, [cameraId, stop]);

  const start = useCallback(async () => {
    if (talkRef.current) return;
    const talk = {};
    talkRef.current = talk;
    setError("");
    setStatus("connecting");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Talking needs a secure (HTTPS) connection.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (talkRef.current !== talk) { stream.getTracks().forEach((track) => track.stop()); return; }
      talk.stream = stream;
      talk.context = new AudioContext();
      const { socket, ready } = connect();
      await Promise.all([talk.context.audioWorklet.addModule("/talk-worklet.js"), ready]);
      if (talkRef.current !== talk) return;
      const encoder = new AudioWorkletNode(talk.context, "camera-talk", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
      encoder.port.onmessage = ({ data }) => {
        if (talkRef.current === talk && socket.readyState === WebSocket.OPEN) socket.send(data);
      };
      talk.context.createMediaStreamSource(stream).connect(encoder);
      await talk.context.resume();
      if (talkRef.current === talk) setStatus("talking");
    } catch (cause) {
      if (talkRef.current === talk) stop(microphoneError(cause, t));
    }
  }, [connect, stop, t]);

  useEffect(() => { onTalkingChange?.(status === "talking"); }, [status, onTalkingChange]);

  useEffect(() => {
    const stopWhenHidden = () => { if (document.hidden) stop(); };
    document.addEventListener("visibilitychange", stopWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", stopWhenHidden);
      stop();
      clearTimeout(closeTimerRef.current);
      const connection = connectionRef.current;
      connectionRef.current = null;
      connection?.socket.close(1000);
    };
  }, [stop]);

  const press = () => {
    if (pressRef.current) return;
    if (talkRef.current) { stop(); return; }
    pressRef.current = { at: performance.now() };
    void start();
  };

  const release = () => {
    const pressed = pressRef.current;
    pressRef.current = null;
    if (pressed && performance.now() - pressed.at >= tapMs) stop();
  };

  const isKey = (event) => event.key === " " || event.key === "Enter";

  return <div>
    <Button type="button" aria-pressed={status !== "idle"}
      onPointerDown={(event) => { if (event.button !== 0) return; event.currentTarget.setPointerCapture?.(event.pointerId); press(); }}
      onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
      onKeyDown={(event) => { if (isKey(event)) { event.preventDefault(); if (!event.repeat) press(); } }}
      onKeyUp={(event) => { if (isKey(event)) { event.preventDefault(); release(); } }}
      onBlur={release} onContextMenu={(event) => event.preventDefault()}
      className={`${className} min-w-40 touch-none select-none transition-[transform,background-color] duration-100 active:scale-[0.98] ${status === "talking" ? "bg-rose-600 hover:bg-rose-600" : status === "connecting" ? "bg-emerald-800 hover:bg-emerald-800" : "bg-emerald-700 hover:bg-emerald-700"}`}>
      <Mic className="mr-2 h-4 w-4" />
      {t(status === "connecting" ? "camera.connecting" : status === "talking" ? "camera.speakNow" : "camera.holdToTalk")}
    </Button>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </div>;
}
