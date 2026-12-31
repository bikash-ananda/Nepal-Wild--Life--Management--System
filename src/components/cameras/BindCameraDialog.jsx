import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, QrCode } from "lucide-react";
import { api } from "@/api/apiClient";
import CameraOwners from "@/components/cameras/CameraOwners";
import StickerScanner from "@/components/cameras/StickerScanner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function BindCameraDialog({ open, onOpenChange, onCreated, onUseExisting, onUseRtsp }) {
  const [scanning, setScanning] = useState(false);
  const [serial, setSerial] = useState("");
  const [model, setModel] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [camera, setCamera] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setScanning(false); setSerial(""); setModel(""); setPassword(""); setName(""); setCamera(null); setError("");
  }, [open]);

  const save = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await api.cameras.bindDoLynk({ device_id: serial.trim().toUpperCase(), model, password, name: name.trim() });
      setPassword("");
      setCamera(result.camera);
      onCreated();
    } catch (cause) { setError(cause.message || "Could not add this camera."); }
    finally { setBusy(false); }
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
      {camera ? <>
        <DialogHeader><DialogTitle>{camera.name} was added</DialogTitle><DialogDescription>Add its owner now, or do it later from the camera's details.</DialogDescription></DialogHeader>
        <CameraOwners cameraId={camera.id} />
        <DialogFooter className="gap-2 sm:gap-0"><Button asChild variant="outline"><Link to={`/cameras/${camera.id}/live`}>Watch live</Link></Button><Button type="button" onClick={() => onOpenChange(false)}>Done</Button></DialogFooter>
      </> : <>
        <DialogHeader><DialogTitle>Add camera</DialogTitle><DialogDescription>Set the camera up in the DMSS app first, then delete it from DMSS. Keep it switched on and connected.</DialogDescription></DialogHeader>
        {scanning ? <StickerScanner onCancel={() => setScanning(false)} onScan={(sticker) => { setSerial(sticker.serial); setModel(sticker.model); setScanning(false); }} />
          : <form onSubmit={save} className="space-y-4">
            <Button type="button" variant="outline" className="w-full" onClick={() => setScanning(true)}><QrCode className="mr-2 h-4 w-4" />Scan the sticker</Button>
            <div className="space-y-2"><Label htmlFor="camera-serial">Serial number (SN)</Label><Input id="camera-serial" value={serial} onChange={(event) => { setSerial(event.target.value); setModel(""); }} required pattern="\s*[A-Za-z0-9]+\s*" maxLength={120} autoComplete="off" autoCapitalize="characters" spellCheck={false} /></div>
            <div className="space-y-2"><Label htmlFor="camera-password">Camera password</Label><Input id="camera-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required maxLength={128} autoComplete="new-password" /><p className="text-xs text-slate-500">The password you set in DMSS for this camera, not your DMSS account password or the safety code. WLMS does not save it.</p></div>
            <div className="space-y-2"><Label htmlFor="new-camera-name">Name</Label><Input id="new-camera-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} autoComplete="off" placeholder="Farm gate" /></div>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <DialogFooter className="gap-2 sm:gap-0"><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{busy ? "Adding…" : "Add camera"}</Button></DialogFooter>
          </form>}
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-slate-500">
          <button type="button" onClick={onUseExisting} className="underline underline-offset-2 hover:text-slate-800">Bring back a removed camera</button>
          <button type="button" onClick={onUseRtsp} className="underline underline-offset-2 hover:text-slate-800">Add an RTSP camera</button>
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}
