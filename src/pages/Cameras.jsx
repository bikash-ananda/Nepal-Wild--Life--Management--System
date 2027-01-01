import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Camera, Loader2, Plus, RefreshCw, Search } from "lucide-react";
import { api } from "@/api/apiClient";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import AppNameDialog from "@/components/cameras/AppNameDialog";
import BindCameraDialog from "@/components/cameras/BindCameraDialog";
import CameraCard from "@/components/cameras/CameraCard";
import CameraSetupWizard from "@/components/cameras/CameraSetupWizard";
import DoLynkSetupDialog from "@/components/cameras/DoLynkSetupDialog";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/lib/AuthContext";

const searchThreshold = 6;

export default function Cameras() {
  const [cameras, setCameras] = useState([]);
  const [sites, setSites] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [owners, setOwners] = useState(null);
  const [checking, setChecking] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [rtspOpen, setRtspOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [existingOpen, setExistingOpen] = useState(false);
  const [appNameOpen, setAppNameOpen] = useState(false);
  const { user } = useAuth();
  const { toast } = useToast();
  const canManage = user?.role === "super_admin";

  const load = useCallback(() => {
    setLoadError("");
    return Promise.all([
      api.entities.Camera.list("-created_date", 200),
      api.entities.Site.list(),
      api.cameras.status().catch(() => []),
      canManage ? api.cameraOwners.list().catch(() => null) : null,
    ]).then(([cameraRows, siteRows, cameraStatuses, ownerRows]) => {
      setCameras(cameraRows);
      setSites(siteRows);
      setStatuses(cameraStatuses);
      setOwners(ownerRows);
    }).catch((cause) => setLoadError(cause.message || "Could not load cameras.")).finally(() => setLoading(false));
  }, [canManage]);

  const checkForCameras = async () => {
    setChecking(true);
    try {
      const { added } = await api.cameras.syncDoLynk();
      toast({ title: added ? `${added} ${added === 1 ? "camera" : "cameras"} added` : "No new cameras found" });
      await load();
    } catch (cause) {
      toast({ title: "Could not check for cameras", description: cause.message, variant: "destructive" });
    } finally { setChecking(false); }
  };

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let active = true;
    const interval = window.setInterval(() => {
      api.cameras.status()
        .then((cameraStatuses) => { if (active) setStatuses(cameraStatuses); })
        .catch(() => {});
    }, 10000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return cameras;
    return cameras.filter((camera) => `${camera.name || ""} ${camera.camera_id || ""} ${camera.site_name || ""} ${camera.brand || ""} ${camera.model || ""}`.toLowerCase().includes(query));
  }, [cameras, search]);

  const addButton = canManage && <div className="flex flex-wrap justify-center gap-2">
    <Button variant="outline" onClick={() => setAppNameOpen(true)}>App name</Button>
    <Button variant="outline" onClick={() => void checkForCameras()} disabled={checking}>{checking ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />} Check for new cameras</Button>
    <Button onClick={() => setAddOpen(true)} className="bg-emerald-600 hover:bg-emerald-700"><Plus className="mr-1.5 h-4 w-4" /> Add camera</Button>
  </div>;

  return <div>
    <PageHeader title="Cameras" description="Select a camera to watch it live." icon={Camera} actions={cameras.length > 0 && addButton} />
    {cameras.length > searchThreshold && <div className="relative mb-4 w-full max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search cameras" placeholder="Search cameras" /></div>}
    {loading ? <p className="py-16 text-center text-sm text-slate-500">Loading cameras…</p>
      : loadError ? <div role="alert" className="rounded-2xl border border-slate-200 bg-white"><EmptyState icon={Camera} title="Cameras could not be loaded" description={loadError} action={<Button variant="outline" onClick={load}>Try again</Button>} /></div>
      : filtered.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{filtered.map((camera) => <CameraCard key={camera.id} cam={camera} sites={sites} status={statuses.find((item) => item.camera_id === camera.id)} owners={owners?.filter((owner) => owner.camera_ids.includes(camera.id)).map((owner) => owner.full_name || owner.email)} />)}</div>
      : <div className="rounded-2xl border border-slate-200 bg-white"><EmptyState icon={Camera} title={search ? "No matching cameras" : "No cameras yet"} description={search ? "" : canManage ? "Cameras on your DoLynk account appear here automatically." : "No cameras have been added to your sites yet."} action={!search && addButton} /></div>}
    {canManage && <CameraSetupWizard open={rtspOpen} onOpenChange={setRtspOpen} sites={sites} onCreated={load} />}
    {canManage && <AppNameDialog open={appNameOpen} onOpenChange={setAppNameOpen} />}
    {canManage && <BindCameraDialog open={addOpen} onOpenChange={setAddOpen} onCreated={load} onUseExisting={() => { setAddOpen(false); setExistingOpen(true); }} onUseRtsp={() => { setAddOpen(false); setRtspOpen(true); }} />}
    {canManage && <DoLynkSetupDialog open={existingOpen} onOpenChange={setExistingOpen} sites={sites} onCreated={load} />}
  </div>;
}
