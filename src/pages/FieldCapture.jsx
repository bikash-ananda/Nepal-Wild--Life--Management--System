import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Satellite, WifiOff, Wifi, MapPin, Loader2, NotebookPen, Camera, History, Info, RefreshCw } from "lucide-react";
import { api } from "@/api/apiClient";
import PageHeader from "@/components/PageHeader";
import CameraViewfinder from "@/components/field/CameraViewfinder";
import CaptureResultCard from "@/components/field/CaptureResultCard";
import { useGeolocation } from "@/hooks/useGeolocation";
import { getDeviceTimezone } from "@/services/LocationManager";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useCaptureQueue } from "@/hooks/useCaptureQueue";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/use-toast";

export default function FieldCapture() {
  const { coords, error: gpsError, loading: gpsLoading, refreshing: gpsRefreshing, refresh: refreshGps } = useGeolocation();
  const online = useOnlineStatus();
  const [notes, setNotes] = useState("");
  const [locationName, setLocationName] = useState("");
  const [manualLat, setManualLat] = useState("");
  const [manualLng, setManualLng] = useState("");
  const [useManualLocation, setUseManualLocation] = useState(false);
  const [lastCaptureAt, setLastCaptureAt] = useState(null);
  const [sites, setSites] = useState([]);
  const [siteId, setSiteId] = useState("");
  const [photoConsent, setPhotoConsent] = useState(null);
  const [liveAiReady, setLiveAiReady] = useState(false);

  useEffect(() => {
    api.entities.Site.list().then((availableSites) => {
      setSites(availableSites);
      if (availableSites.length === 1) setSiteId(String(availableSites[0].id));
    }).catch(() => setSites([]));
  }, []);

  useEffect(() => {
    if (!online) {
      setLiveAiReady(false);
      return undefined;
    }
    let active = true;
    api.ai.status().then((status) => {
      if (active) setLiveAiReady(status?.state === "ready" && status?.model_available === true);
    }).catch(() => {
      if (active) setLiveAiReady(false);
    });
    return () => { active = false; };
  }, [online]);

  const { queue, enqueue, removeItem, flush, syncing, loadingQueue, storageError } = useCaptureQueue(
    online,
    () => toast({ title: "Photo received by the server", description: "AI analysis is starting. This report will remain unverified until an authorized expert reviews it." }),
    (_id, report) => {
      const species = report.result?.identification;
      const confidence = report.result?.confidence_percent;
      toast({
        title: report.status === "failed" ? "AI analysis unavailable" : report.status === "expert_review_required" ? "AI analysis needs expert review" : report.status === "ai_identified_unverified" ? "AI result is ready" : report.status === "expert_verified" ? "Expert review is complete" : "AI analysis finished",
        description: report.status === "failed"
          ? "The photo is saved on the server, but AI analysis did not finish. The photo remains available for review."
          : species
            ? `${species}${confidence != null ? ` · ${confidence}%` : ""}.${report.status === "expert_verified" ? " Confirmed by an authorized reviewer." : " AI suggestion; not expert-verified."}`
            : "The photo was saved, but the AI could not give a reliable species name. The photo is ready for expert review.",
      });
    }
  );

  const handleCapture = async (photoDataUrl, photoCapturedAt) => {
    let location;
    let locationStatus = "pending";
    let locationSource = "none";
    let locationCapturedAt = null;
    if (useManualLocation) {
      const latitude = Number(manualLat);
      const longitude = Number(manualLng);
      if (!manualLat.trim() || !manualLng.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        toast({ title: "Enter valid coordinates", description: "Latitude must be between -90 and 90 and longitude between -180 and 180.", variant: "destructive" });
        return false;
      }
      location = { latitude, longitude, accuracy: null };
      locationStatus = "manual";
      locationSource = "manual";
    } else {
      if (coords) {
        location = coords;
        locationStatus = coords.location_status || "stale";
        locationSource = "gps";
        locationCapturedAt = coords.captured_at || (coords.timestamp ? new Date(coords.timestamp).toISOString() : null);
      }
    }
    try {
      const capturedAt = photoCapturedAt && Number.isFinite(Date.parse(photoCapturedAt))
        ? new Date(photoCapturedAt).toISOString()
        : new Date().toISOString();
      await enqueue({
        photoDataUrl,
        latitude: location?.latitude ?? null,
        longitude: location?.longitude ?? null,
        accuracy: location?.accuracy ?? null,
        location_captured_at: locationCapturedAt,
        location_status: locationStatus,
        location_source: locationSource,
        timezone: location?.timezone || getDeviceTimezone(),
        site_id: siteId,
        location_name: locationName,
        notes,
        captured_at: capturedAt,
      });
    } catch (error) {
      toast({ title: "Capture could not be saved", description: error.message, variant: "destructive" });
      return false;
    }
    setLastCaptureAt(Date.now());
    setNotes("");
    if (!location) {
      toast({ title: "Photo saved without GPS", description: "The photo can still be submitted. Add farm coordinates later if needed." });
    } else if (locationStatus === "stale") {
      toast({ title: "Photo saved with an older GPS fix", description: "Review the displayed location before using it for field decisions." });
    }
    if (online) flush();
    return true;
  };

  const pendingCount = queue.filter((q) => q.status === "pending" || q.status === "failed").length;

  return (
    <div className="max-w-2xl mx-auto pb-10">
      <PageHeader
        title="Field Capture"
        description="Capture wildlife observations on your phone and submit them for review, even when offline."
        icon={Camera}
      />

      {/* Connectivity + GPS status strip */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div
          className={`flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 ${
            online ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50"
          }`}
        >
          {online ? <Wifi className="w-4 h-4 text-emerald-600" /> : <WifiOff className="w-4 h-4 text-amber-600" />}
          <div className="min-w-0">
            <div className={`text-sm font-semibold ${online ? "text-emerald-700" : "text-amber-700"}`}>
              {online ? "Online" : "Offline"}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {online ? "Photo uploads and AI results update here" : `${pendingCount} queued — syncs when reconnected`}
            </div>
          </div>
        </div>

        <div
          className={`flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 ${
              coords && !useManualLocation ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-white"
          }`}
        >
          <Satellite className={`w-4 h-4 ${coords && !useManualLocation ? "text-emerald-600" : "text-slate-400"}`} />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-700">
              {useManualLocation ? "Manual coordinates" : gpsLoading ? "Acquiring GPS…" : coords ? "GPS fix available" : "No GPS fix"}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {useManualLocation
                ? "The entered farm coordinates will be attached to captures"
                : coords
                  ? `${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)} · accuracy ±${Math.round(coords.accuracy)} m${coords.timestamp ? ` · ${Math.max(0, Math.round((Date.now() - coords.timestamp) / 1000))}s ago` : ""}`
                  : gpsError || "Waiting for signal"}
            </div>
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
          <input type="checkbox" checked={useManualLocation} onChange={(event) => setUseManualLocation(event.target.checked)} className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500" />
          Use manually entered farm coordinates
        </label>
        <Button type="button" variant="outline" size="sm" onClick={() => refreshGps().catch(() => {})} disabled={gpsRefreshing}>
          <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${gpsRefreshing ? "animate-spin" : ""}`} />{gpsRefreshing ? "Getting GPS…" : "Refresh GPS"}
        </Button>
      </div>

      {(useManualLocation || !coords || gpsError) && <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-amber-800"><MapPin className="h-3.5 w-3.5" /> Farm coordinates</div>
        <div className="grid grid-cols-2 gap-2">
          <Input type="number" step="any" inputMode="decimal" value={manualLat} onChange={(event) => setManualLat(event.target.value)} placeholder="Latitude (e.g. 28.20)" aria-label="Manual latitude" />
          <Input type="number" step="any" inputMode="decimal" value={manualLng} onChange={(event) => setManualLng(event.target.value)} placeholder="Longitude (e.g. 83.98)" aria-label="Manual longitude" />
        </div>
        {gpsError && <p className="mt-2 text-[11px] text-amber-800">{gpsError} On phones, GPS requires location permission and a secure HTTPS page.</p>}
      </div>}

      {storageError && <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
        Offline-safe storage is unavailable in this browser. Captures are disabled to avoid losing field evidence. {storageError}
      </div>}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        {/* Capture column */}
        <div className="lg:col-span-3 space-y-4">
          {photoConsent === true ? (
            <>
              <CameraViewfinder onCapture={handleCapture} disabled={Boolean(storageError) || loadingQueue || (syncing && online)} liveAiEnabled={liveAiReady} online={online} />
            </>
          ) : (
            <section role="dialog" aria-modal="true" aria-labelledby="photo-consent-title" className="relative overflow-hidden rounded-3xl border-2 border-emerald-200 bg-white p-5 shadow-2xl sm:p-7">
              <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-emerald-100/70" aria-hidden="true" />
              <div className="relative mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-emerald-100 text-emerald-800"><Camera className="h-10 w-10" /></div>
              <h2 id="photo-consent-title" className="relative mt-4 text-center text-xl font-extrabold leading-snug text-slate-950 sm:text-2xl">तस्बिर खिचेर WLMS मा पठाउन अनुमति दिनुहुन्छ?</h2>
              <p className="relative mt-2 text-center text-sm leading-6 text-slate-700">तपाईंले खिच्नुभएको तस्बिर वन्यजन्तु अवलोकनको रिपोर्टसँग जोडेर परियोजनाका अधिकृत समीक्षकले हेर्न सक्नेछन्। तस्बिर खिच्नुअघि तपाईंको अनुमति आवश्यक छ।</p>
              <div className="relative mt-5 grid gap-3 sm:grid-cols-2">
                <button type="button" onClick={() => setPhotoConsent(true)} className="inline-flex min-h-[68px] items-center justify-center gap-3 rounded-2xl bg-emerald-700 px-5 py-4 text-lg font-extrabold text-white shadow-lg transition hover:bg-emerald-800 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-emerald-500"><span aria-hidden="true" className="text-3xl leading-none">✓</span><span>अनुमति दिनुहोस्</span></button>
                <button type="button" onClick={() => setPhotoConsent(false)} className="inline-flex min-h-[68px] items-center justify-center gap-3 rounded-2xl border-2 border-slate-300 bg-white px-5 py-4 text-lg font-bold text-slate-800 transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-slate-400"><span aria-hidden="true" className="text-3xl leading-none">×</span><span>अहिले अनुमति नदिने</span></button>
              </div>
              {photoConsent === false && <p role="status" className="relative mt-3 rounded-xl bg-amber-50 p-3 text-center text-sm font-medium text-amber-900">तपाईंले फोटो अनुमति दिनुभएको छैन। फोटो नखिची अन्य विवरण हेर्न वा पृष्ठ छोड्न सक्नुहुन्छ।</p>}
              <p className="relative mt-3 text-center text-xs text-slate-500">अनुमति दिनु वैकल्पिक हो। अनुमति नदिँदा पनि अन्य रिपोर्टिङ सुविधा प्रयोग गर्न सकिन्छ।</p>
            </section>
          )}

          <div className="space-y-3">
            {sites.length > 0 && <div className="space-y-1.5">
              <Label className="text-xs text-slate-500">Research site (optional)</Label>
              <Select value={siteId} onValueChange={setSiteId}>
                <SelectTrigger><SelectValue placeholder="Choose an assigned site" /></SelectTrigger>
                <SelectContent>{sites.map((site) => <SelectItem key={site.id} value={String(site.id)}>{site.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>}
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-500">Location / Area name (optional)</Label>
              <Input
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="e.g. Bardia Buffer Zone — Sector 3"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs text-slate-500 flex items-center gap-1.5">
                <NotebookPen className="w-3 h-3" /> Notes (optional)
              </Label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder="Behavior, condition, direction of movement…"
              />
            </div>
          </div>
        </div>

        {/* Queue / results column */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-1.5">
              <History className="w-4 h-4" /> Captures
              <span className="text-xs font-normal text-slate-400">({queue.length})</span>
            </h3>
            {(syncing || loadingQueue) && (
              <span className="flex items-center gap-1.5 text-xs text-sky-600">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> {loadingQueue ? "Loading saved captures" : "Syncing"}
              </span>
            )}
          </div>

          {queue.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-center">
              <Camera className="w-7 h-7 text-slate-300 mx-auto mb-2" />
              <p className="text-sm text-slate-500">No captures yet</p>
              <p className="text-xs text-slate-400 mt-1">Frame an animal and tap the capture button.</p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[560px] overflow-y-auto pr-1">
              {queue.map((item) => (
                <CaptureResultCard
                  key={item.id}
                  item={item}
                  onRetry={() => flush()}
                  onRemove={() => removeItem(item.id)}
                />
              ))}
            </div>
          )}

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex gap-2">
            <Info className="w-4 h-4 text-slate-400 flex-shrink-0 mt-0.5" />
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Photos upload securely when online. SpeciesNet returns a preliminary identification when it can; uncertain or broad results go to expert review. AI suggestions remain unverified until an authorized reviewer confirms them. View records in{" "}
              <Link to="/sightings" className="text-emerald-600 font-medium underline">Wildlife Sightings</Link>.
            </p>
          </div>
        </div>
      </div>

    </div>
  );
}
