import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { api } from "@/api/apiClient";
import { useLanguage } from "@/lib/LanguageContext";

const directions = [
  { direction: "Up", Icon: ChevronUp, position: "left-1/3 top-0" },
  { direction: "Left", Icon: ChevronLeft, position: "left-0 top-1/3" },
  { direction: "Right", Icon: ChevronRight, position: "right-0 top-1/3" },
  { direction: "Down", Icon: ChevronDown, position: "bottom-0 left-1/3" },
];
const holdMs = 350;
// Each "start" moves the camera for 5 seconds at most, so a longer hold renews it.
const renewMs = 4000;

/** Tap to nudge the camera, or hold to keep it moving until release. */
export default function MovePad({ cameraId }) {
  const { t } = useLanguage();
  const [active, setActive] = useState("");
  const [failed, setFailed] = useState(false);
  const pressRef = useRef(null);
  const queueRef = useRef(Promise.resolve());

  // Commands go one at a time, so a "stop" can never overtake the movement it ends.
  const send = useCallback((press, action) => {
    queueRef.current = queueRef.current.then(async () => {
      if (action === "start" && press.released) return;
      if (action === "start") press.started = true;
      if (action === "stop" && !press.started) return;
      await api.cameras.dolynkPtz(cameraId, press.direction, action);
    }).catch(() => setFailed(true));
  }, [cameraId]);

  const release = useCallback(() => {
    const press = pressRef.current;
    if (!press) return;
    pressRef.current = null;
    press.released = true;
    clearTimeout(press.holdTimer);
    clearInterval(press.renewTimer);
    setActive("");
    send(press, "stop");
  }, [send]);

  const press = (direction) => {
    if (pressRef.current) return;
    const current = { direction };
    pressRef.current = current;
    setActive(direction);
    setFailed(false);
    send(current, "step");
    current.holdTimer = setTimeout(() => {
      send(current, "start");
      current.renewTimer = setInterval(() => send(current, "start"), renewMs);
    }, holdMs);
  };

  useEffect(() => {
    const onHidden = () => { if (document.hidden) release(); };
    document.addEventListener("visibilitychange", onHidden);
    return () => { document.removeEventListener("visibilitychange", onHidden); release(); };
  }, [release]);

  const isKey = (event) => event.key === " " || event.key === "Enter";

  return <div className="flex flex-col items-center">
    <div role="group" aria-label={t("myCamera.move")} className="relative h-56 w-56 touch-none [@media(max-height:600px)]:h-44 [@media(max-height:600px)]:w-44 select-none rounded-full border border-slate-200 bg-white shadow-sm [-webkit-touch-callout:none]">
      {directions.map(({ direction, Icon, position }) => <button key={direction} type="button" aria-label={t(`myCamera.move${direction}`)}
        onPointerDown={(event) => { if (event.button !== 0) return; event.currentTarget.setPointerCapture?.(event.pointerId); press(direction); }}
        onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
        onKeyDown={(event) => { if (isKey(event)) { event.preventDefault(); if (!event.repeat) press(direction); } }}
        onKeyUp={(event) => { if (isKey(event)) { event.preventDefault(); release(); } }}
        // Screen readers send a click without a pointer press.
        onClick={(event) => { if (event.detail === 0 && !pressRef.current) { press(direction); release(); } }}
        onBlur={release} onContextMenu={(event) => event.preventDefault()}
        className={`absolute flex h-1/3 w-1/3 touch-none items-center justify-center rounded-full transition-[transform,background-color] duration-100 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${position} ${active === direction ? "scale-95 bg-emerald-700 text-white" : "text-slate-700"}`}>
        <Icon className="h-8 w-8" aria-hidden="true" />
      </button>)}
      <span aria-hidden="true" className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-200" />
    </div>
    {failed && <p role="alert" className="mt-3 text-center text-sm text-red-700">{t("myCamera.moveFailed")}</p>}
  </div>;
}
