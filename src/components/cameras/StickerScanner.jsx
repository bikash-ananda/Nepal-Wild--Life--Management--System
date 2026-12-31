import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { parseCameraSticker } from "@/lib/cameraSticker";

/** Scans a camera sticker with the device's own camera. Images never leave the browser. */
export default function StickerScanner({ onScan, onCancel }) {
  const videoRef = useRef(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const [message, setMessage] = useState("Point the camera at the QR code on the sticker.");

  useEffect(() => {
    let stopped = false;
    let stream;
    let timer;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Scanning needs a secure (HTTPS) connection.");
      const [{ default: readQr }, media] = await Promise.all([
        import("jsqr"),
        navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } }).then((value) => { stream = value; return value; }),
      ]);
      if (stopped) { media.getTracks().forEach((track) => track.stop()); return; }
      const video = videoRef.current;
      video.srcObject = media;
      await video.play();
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const scan = () => {
        if (stopped) return;
        if (video.videoWidth) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          context.drawImage(video, 0, 0);
          const code = readQr(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
          const sticker = code && parseCameraSticker(code.data);
          if (sticker) { onScanRef.current(sticker); return; }
          if (code?.data) setMessage("That is not a camera sticker. Try the QR code next to the serial number (SN).");
        }
        timer = setTimeout(scan, 200);
      };
      scan();
    };
    start().catch((cause) => {
      if (stopped) return;
      setMessage(cause.name === "NotAllowedError" ? "Allow camera access in your browser, or type the serial number instead."
        : cause.name === "NotFoundError" ? "This device has no camera. Type the serial number instead."
        : cause.message || "Could not start scanning. Type the serial number instead.");
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return <div className="space-y-3">
    <video ref={videoRef} muted playsInline className="aspect-video w-full rounded-xl bg-slate-950 object-cover" />
    <p role="status" className="text-sm text-slate-600">{message}</p>
    <Button type="button" variant="outline" onClick={onCancel}>Type it instead</Button>
  </div>;
}
