import React, { useState } from "react";
import { api } from "@/api/apiClient";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export default function DoLynkSetupDialog({ open, onOpenChange, sites, onCreated }) {
  const [name, setName] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.cameras.addDoLynk({ name: name.trim(), device_id: deviceId.trim(), site_id: siteId });
      setName(""); setDeviceId(""); setSiteId("");
      onOpenChange(false);
      onCreated();
    } catch (cause) { setError(cause.message || "Could not add this camera."); }
    finally { setBusy(false); }
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-lg">
      <DialogHeader><DialogTitle>Add a DoLynk camera</DialogTitle></DialogHeader>
      <form onSubmit={save} className="space-y-4">
        <p className="text-sm text-slate-600">The server uses its configured DoLynk Developer account to connect. Video is live-only and audio is disabled.</p>
        <div className="space-y-2"><Label htmlFor="dolynk-name">Camera name</Label><Input id="dolynk-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} /></div>
        <div className="space-y-2"><Label htmlFor="dolynk-device">DoLynk device ID</Label><Input id="dolynk-device" value={deviceId} onChange={(event) => setDeviceId(event.target.value)} required pattern="[A-Za-z0-9]+" maxLength={120} autoComplete="off" /></div>
        <div className="space-y-2"><Label>Research site</Label><Select value={siteId} onValueChange={setSiteId}><SelectTrigger><SelectValue placeholder="Select site" /></SelectTrigger><SelectContent>{sites.map((site) => <SelectItem key={site.id} value={String(site.id)}>{site.name}</SelectItem>)}</SelectContent></Select></div>
        {!sites.length && <p className="text-sm text-amber-800">Create a research site before adding a camera.</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={busy || !siteId}>{busy ? "Adding…" : "Add camera"}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
