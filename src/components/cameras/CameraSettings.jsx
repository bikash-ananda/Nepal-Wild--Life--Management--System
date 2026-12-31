import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/api/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";

const noSite = "none";

export default function CameraSettings({ camera, sites, onSaved }) {
  const [name, setName] = useState(camera.name || "");
  const [siteId, setSiteId] = useState(camera.site_id ? String(camera.site_id) : noSite);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast } = useToast();
  const navigate = useNavigate();

  const run = async (action) => {
    setBusy(true);
    setError("");
    try { await action(); }
    catch (cause) { setError(cause.message || "The change could not be saved."); }
    finally { setBusy(false); }
  };

  const save = (event) => {
    event.preventDefault();
    const site = sites.find((item) => String(item.id) === siteId);
    void run(async () => {
      await api.entities.Camera.update(camera.id, { name: name.trim(), site_id: site ? String(site.id) : "", site_name: site?.name || "", ward: site?.ward || "" });
      toast({ title: "Camera saved" });
      onSaved();
    });
  };

  const remove = () => {
    if (!window.confirm(`Remove ${camera.name}? Its owners will lose access, and it will not be added again automatically.`)) return;
    void run(async () => {
      await api.entities.Camera.delete(camera.id);
      navigate("/cameras");
    });
  };

  return <section aria-label="Camera settings" className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
    <h2 className="font-semibold text-slate-900">Settings</h2>
    <form onSubmit={save} className="mt-3 grid gap-3 sm:grid-cols-2">
      <div className="space-y-2"><Label htmlFor="camera-name">Name</Label><Input id="camera-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} /></div>
      <div className="space-y-2"><Label htmlFor="camera-site">Site</Label>
        <Select value={siteId} onValueChange={setSiteId}><SelectTrigger id="camera-site"><SelectValue /></SelectTrigger><SelectContent>
          <SelectItem value={noSite}>No site</SelectItem>
          {sites.map((site) => <SelectItem key={site.id} value={String(site.id)}>{site.name}</SelectItem>)}
        </SelectContent></Select>
        <p className="text-xs text-slate-500">Everyone assigned to the site can also watch this camera.</p>
      </div>
      <div className="flex flex-wrap justify-between gap-2 sm:col-span-2">
        <Button type="submit" disabled={busy}>Save</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={remove} className="text-rose-700">Remove camera</Button>
      </div>
    </form>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
  </section>;
}
