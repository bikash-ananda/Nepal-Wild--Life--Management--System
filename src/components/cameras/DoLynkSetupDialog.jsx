import React, { useEffect, useState } from "react";
import { api } from "@/api/apiClient";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export default function DoLynkSetupDialog({ open, onOpenChange, sites, onCreated, onUseRtsp }) {
  const [devices, setDevices] = useState(null);
  const [listError, setListError] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [name, setName] = useState("");
  const [siteId, setSiteId] = useState("none");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setDevices(null); setListError(""); setDeviceId(""); setName(""); setError("");
    api.cameras.dolynkDevices().then((rows) => {
      if (!active) return;
      const available = rows.filter((device) => !device.added);
      setDevices(available);
      if (available.length === 1) { setDeviceId(available[0].device_id); setName(available[0].name); }
    }).catch((cause) => {
      if (!active) return;
      setDevices([]);
      setListError(cause.message || "Could not list your DoLynk cameras.");
    });
    return () => { active = false; };
  }, [open]);

  const pickDevice = (id) => {
    setDeviceId(id);
    setName(devices.find((device) => device.device_id === id)?.name || "");
  };

  const save = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.cameras.addDoLynk({ name: name.trim(), device_id: deviceId.trim(), site_id: siteId === "none" ? "" : siteId });
      onOpenChange(false);
      onCreated();
    } catch (cause) { setError(cause.message || "Could not add this camera."); }
    finally { setBusy(false); }
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-md">
      <DialogHeader>
        <DialogTitle>Add camera</DialogTitle>
        <DialogDescription>New cameras are added automatically. Use this to bring back one you removed.</DialogDescription>
      </DialogHeader>
      <form onSubmit={save} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="dolynk-device">{listError ? "Camera serial number" : "Camera"}</Label>
          {devices === null ? <p role="status" className="py-2 text-sm text-slate-500">Finding your cameras…</p>
            : listError ? <>
              <Input id="dolynk-device" value={deviceId} onChange={(event) => setDeviceId(event.target.value)} required pattern="[A-Za-z0-9]+" maxLength={120} autoComplete="off" />
              <p className="text-sm text-amber-800">{listError} You can enter the serial number instead.</p>
            </>
            : devices.length ? <Select value={deviceId} onValueChange={pickDevice}>
              <SelectTrigger id="dolynk-device"><SelectValue placeholder="Select a camera" /></SelectTrigger>
              <SelectContent>{devices.map((device) => <SelectItem key={device.device_id} value={device.device_id}>{device.name} · {device.device_id.slice(-4)}{device.online ? "" : " (offline)"}</SelectItem>)}</SelectContent>
            </Select>
            : <p className="text-sm text-slate-600">There are no removed cameras to add back.</p>}
        </div>
        {(listError || devices?.length > 0) && <>
          <div className="space-y-2"><Label htmlFor="dolynk-name">Name</Label><Input id="dolynk-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} /></div>
          {sites.length > 0 && <div className="space-y-2">
            <Label htmlFor="dolynk-site">Site</Label>
            <Select value={siteId} onValueChange={setSiteId}><SelectTrigger id="dolynk-site"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">No site</SelectItem>{sites.map((site) => <SelectItem key={site.id} value={String(site.id)}>{site.name}</SelectItem>)}</SelectContent></Select>
          </div>}
        </>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={busy || !deviceId}>{busy ? "Adding…" : "Add camera"}</Button></DialogFooter>
      </form>
      <button type="button" onClick={onUseRtsp} className="justify-self-start text-sm text-slate-500 underline underline-offset-2 hover:text-slate-800">Add an RTSP camera instead</button>
    </DialogContent>
  </Dialog>;
}
