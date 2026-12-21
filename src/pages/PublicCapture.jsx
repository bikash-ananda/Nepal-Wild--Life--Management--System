import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Satellite, Loader2, Camera, RefreshCw, MapPin,
} from "lucide-react";
import CameraViewfinder from "@/components/field/CameraViewfinder";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/use-toast";
import { PUBLIC_CAPTURE_CONSENT_VERSION, createOfflineReportId, createReportAccessToken, enqueueOfflineReport, saveCaptureDraft, deleteOfflineReport, getOfflineReport, getOfflineReports, updateOfflineReport, syncOfflineReports, requestOfflineReportSync, requestOfflineStoragePersistence, isTerminalPhotoReportStatus } from "@/lib/offlinePublicReports";

const CONSENT_STORAGE_KEY = "wlms-photo-location-consent-v2";
const CONSENT_AT_STORAGE_KEY = "wlms-photo-location-consent-at-v2";

function readCurrentPhotoLocationConsentAt() {
  try {
    if (window.localStorage.getItem(CONSENT_STORAGE_KEY) !== "accepted") return null;
    return window.localStorage.getItem(CONSENT_AT_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

const labels = {
  en: {
    title: "WLMS — Wildlife Management System", subtitle: "Report wildlife from anywhere in the world — no account needed",
    gpsLoading: "Acquiring GPS…", gpsLocked: "GPS locked", noGps: "No GPS fix", enableGps: "GPS can use satellite signals without internet. Allow location access; HTTPS is required. A fix may take longer or be unavailable in some places.", refreshGps: "Get / refresh GPS", gettingGps: "Getting location…", manualCoordinates: "Or enter coordinates manually", latitude: "Latitude", longitude: "Longitude", coordinatePair: "Enter both latitude and longitude, or leave both blank.", coordinateInvalid: "Check coordinates: latitude −90 to 90, longitude −180 to 180.",
    captured: "Captured photo", retake: "Retake", name: "Your name (optional)", namePlaceholder: "e.g. Ram Sharma", country: "Country", countryPlaceholder: "e.g. Nepal", countryRequired: "Enter the country where this photo was taken.", province: "State / Province / Region (optional)", district: "District / County (optional)", location: "Location / Area name", locationPlaceholder: "City, village, farm or landmark", notes: "Notes (optional)", notesPlaceholder: "What was the animal doing?", submit: "Submit report for review", submitting: "Submitting report…", thankYou: "Thank you! Your report was received.", flagship: "Priority species — reviewer attention requested", privacy: "Photos are stored privately. Reports are reviewed before they are treated as confirmed.", consentBeforeCapture: "Before the camera opens, please agree that WLMS will use the photo capture time and the GPS location available on your phone. Location is attached only when you allow GPS and is shared with authorized reviewers for wildlife observation and safety analysis. Your choice is saved on this device and will not be asked again unless the terms change.", backgroundSyncNote: "The report is queued after you submit it. Background upload depends on browser and device support; keep WLMS open until upload is confirmed when possible.", submitted: "Your report was received for human review.", language: "नेपाली", consent: "I agree WLMS may save and upload this photo, its capture time and the GPS location I provide to authorized reviewers for wildlife observation and safety analysis. Exact location is restricted.", locationRequired: "Location is required. Allow GPS or enter both coordinates manually.", gpsPrecision: "GPS is an estimate. Check its displayed accuracy before sending.",
  },
  np: {
    title: "WLMS — मानव–वन्यजन्तु व्यवस्थापन प्रणाली", subtitle: "विश्वको जुनसुकै ठाउँबाट वन्यजन्तुको जानकारी दिनुहोस् — खाता आवश्यक छैन",
    gpsLoading: "GPS खोज्दै…", gpsLocked: "GPS प्राप्त भयो", noGps: "GPS स्थान प्राप्त भएन", enableGps: "GPS ले इन्टरनेटबिना पनि उपग्रहबाट स्थान लिन सक्छ। स्थान अनुमति दिनुहोस्; HTTPS आवश्यक छ। केही ठाउँमा स्थान पत्ता लगाउन समय लाग्न सक्छ।", refreshGps: "GPS लिनुहोस् / फेरि खोज्नुहोस्", gettingGps: "स्थान खोज्दै…", manualCoordinates: "वा निर्देशाङ्क आफैँ लेख्नुहोस्", latitude: "अक्षांश", longitude: "देशान्तर", coordinatePair: "अक्षांश र देशान्तर दुवै लेख्नुहोस् वा दुवै खाली छोड्नुहोस्।", coordinateInvalid: "निर्देशाङ्क जाँच्नुहोस्: अक्षांश −९० देखि ९० र देशान्तर −१८० देखि १८० सम्म।",
    captured: "तस्बिर खिचियो", retake: "फेरि खिच्नुहोस्", name: "तपाईंको नाम (वैकल्पिक)", namePlaceholder: "जस्तै: राम शर्मा", country: "देश", countryPlaceholder: "जस्तै: नेपाल", countryRequired: "तस्बिर खिचिएको देश लेख्नुहोस्।", province: "प्रदेश / राज्य / क्षेत्र (वैकल्पिक)", district: "जिल्ला / काउन्टी (वैकल्पिक)", location: "स्थान / क्षेत्र", locationPlaceholder: "सहर, गाउँ, खेत वा चिनारीको स्थान", notes: "टिप्पणी (वैकल्पिक)", notesPlaceholder: "जनावरले के गरिरहेको थियो?", submit: "समीक्षाका लागि पठाउनुहोस्", submitting: "पठाउँदै…", thankYou: "धन्यवाद! तपाईंको विवरण प्राप्त भयो।", flagship: "प्राथमिक प्रजाति — समीक्षकले हेर्नुपर्ने", privacy: "तस्बिर निजी रूपमा सुरक्षित हुन्छ। पुष्टि भएको मान्नुअघि विवरण समीक्षा गरिन्छ।", backgroundSyncNote: "रिपोर्ट पठाएपछि विवरण लाममा राखिन्छ। एप बन्द भएपछि स्वतः पठिने सुविधा ब्राउजर र फोनमा निर्भर हुन्छ; सम्भव भए सर्भरबाट प्राप्त भएको पुष्टि नहुँदासम्म WLMS खुला राख्नुहोस्।", submitted: "तपाईंको विवरण मानव समीक्षाका लागि प्राप्त भयो।", language: "English", consent: "यो तस्बिर, खिचिएको समय र मैले दिएको GPS स्थान WLMS ले सुरक्षित गरी वन्यजन्तु अवलोकन तथा सुरक्षा विश्लेषणका लागि अधिकृत समीक्षकलाई पठाउन सक्छ भन्नेमा म सहमत छु। वास्तविक स्थानमा पहुँच सीमित हुनेछ।", locationRequired: "स्थान आवश्यक छ। GPS अनुमति दिनुहोस् वा दुवै निर्देशाङ्क आफैँ लेख्नुहोस्।", gpsPrecision: "GPS अनुमानित हुन्छ। पठाउनुअघि देखाइएको शुद्धता जाँच्नुहोस्।", consentBeforeCapture: "क्यामेरा खुल्नुअघि WLMS ले तस्बिर खिचिएको समय र फोनबाट उपलब्ध GPS स्थान प्रयोग गर्ने कुरामा सहमति दिनुहोस्। GPS अनुमति दिनुभएको अवस्थामा मात्र स्थान जोडिनेछ। यो विवरण वन्यजन्तु अवलोकन तथा सुरक्षा विश्लेषणका लागि अधिकृत समीक्षकसँग साझा गरिनेछ। तपाईंको सहमति यही फोनमा सुरक्षित हुन्छ र सर्त परिवर्तन नभएसम्म फेरि सोधिने छैन।",
  },
};

export default function PublicCapture() {
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = searchParams.get("lang") === "np" ? "np" : "en";
  const t = labels[lang];
  const [coords, setCoords] = useState(null);
  const [gpsError, setGpsError] = useState(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsRefreshing, setGpsRefreshing] = useState(false);
  const [submitterName, setSubmitterName] = useState("");
  const [locationName, setLocationName] = useState("");
  const [country, setCountry] = useState("");
  const [province, setProvince] = useState("");
  const [district, setDistrict] = useState("");
  const [manualLatitude, setManualLatitude] = useState("");
  const [manualLongitude, setManualLongitude] = useState("");
  const [notes, setNotes] = useState("");
  const [pendingPhoto, setPendingPhoto] = useState(null);
  const [reportResult, setReportResult] = useState(null);
  const [reportPoll, setReportPoll] = useState(null);
  const [reportToastDismissed, setReportToastDismissed] = useState(false);

  useEffect(() => { setReportToastDismissed(false); }, [reportResult?.status, reportResult?.updated_at]);

  useEffect(() => {
    requestOfflineStoragePersistence().catch(() => {});
    const sync = async () => {
      await syncOfflineReports().catch(() => null);
      const reports = await getOfflineReports().catch(() => []);
      const latest = reports
        .filter((item) => item.kind === "capture" && item.status === "synced" &&
          item.payload?.report_access_token && Date.now() - Date.parse(item.created_at) < 7 * 24 * 60 * 60 * 1000)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      if (latest) {
        const savedReport = latest.server_report || null;
        setReportResult(savedReport || { status: "queued" });
        if (!savedReport || !isTerminalPhotoReportStatus(savedReport.status)) {
          setReportPoll({ captureId: latest.id, token: latest.payload.report_access_token });
        }
      }
      requestOfflineReportSync().catch(() => {});
    };
    sync();
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);
  const [captureMetadata, setCaptureMetadata] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const [consentAt, setConsentAt] = useState(readCurrentPhotoLocationConsentAt);
  const [consent, setConsent] = useState(() => Boolean(readCurrentPhotoLocationConsentAt()));
  const [consentPromptOpen, setConsentPromptOpen] = useState(() => !readCurrentPhotoLocationConsentAt());
  const [captureLocationBusy, setCaptureLocationBusy] = useState(false);
  const acceptPhotoLocationTerms = () => { const acceptedAt = new Date().toISOString(); try { window.localStorage.setItem(CONSENT_STORAGE_KEY, "accepted"); window.localStorage.setItem(CONSENT_AT_STORAGE_KEY, acceptedAt); } catch {} setConsent(true); setConsentAt(acceptedAt); setConsentPromptOpen(false); };

  useEffect(() => {
    let restoredUrl = null;
    getOfflineReports().then((reports) => {
      const draft = reports
        .filter((item) => item.kind === "capture" && item.status === "draft" && item.photo_blob instanceof Blob)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      if (!draft) return;
      restoredUrl = URL.createObjectURL(draft.photo_blob);
      const payload = draft.payload || {};
      setPendingPhoto(restoredUrl);
      const currentConsentAt = readCurrentPhotoLocationConsentAt();
      setConsent(Boolean(currentConsentAt));
      setConsentAt(currentConsentAt);
      setCaptureMetadata({
        capture_id: draft.id,
        captured_at: payload.captured_at || draft.created_at,
        coords: Number.isFinite(Number(payload.latitude)) && Number.isFinite(Number(payload.longitude))
          ? {
              latitude: Number(payload.latitude),
              longitude: Number(payload.longitude),
              accuracy: payload.accuracy == null ? null : Number(payload.accuracy),
              timestamp: payload.location_captured_at ? Date.parse(payload.location_captured_at) : null,
            }
          : null,
      });
      setCountry(String(payload.country || ""));
      setLocationName(String(payload.location_name || ""));
      setProvince(String(payload.province || ""));
      setDistrict(String(payload.district || ""));
      setNotes(String(payload.notes || ""));
    }).catch(() => {});
    return () => { if (restoredUrl) URL.revokeObjectURL(restoredUrl); };
  }, []);

  useEffect(() => {
    if (!reportPoll?.captureId || !reportPoll?.token) return;
    let stopped = false;
    let timer = null;
    let attempts = 0;
    const poll = async () => {
      if (stopped) return;
      attempts += 1;
      try {
        const reportPath = "/api/public/photo-reports/" + encodeURIComponent(reportPoll.captureId);
        const response = await fetch(reportPath, {
          credentials: "omit",
          headers: { "x-wlms-report-token": reportPoll.token },
        });
        if (response.ok) {
          const body = await response.json();
          if (body?.report) {
            setReportResult(body.report);
            await updateOfflineReport(reportPoll.captureId, { server_report: body.report }).catch(() => {});
            if (isTerminalPhotoReportStatus(body.report.status)) {
              setReportPoll(null);
              return;
            }
          }
        }
      } catch { /* Retry while offline or while inference is running. */ }
      if (!stopped) {
        const delay = Math.min(30000, 3000 * (2 ** Math.min(Math.max(attempts - 1, 0), 3)));
        timer = window.setTimeout(poll, delay);
      }
    };
    poll();
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [reportPoll?.captureId, reportPoll?.token]);

  const localizeGpsError = (message) => {
    if (lang !== "np") return message;
    if (message?.includes("HTTPS")) return "स्थानका लागि HTTPS वेबसाइट खोल्नुहोस् र ब्राउजरमा अनुमति दिनुहोस्।";
    if (message?.includes("permission")) return "स्थान अनुमति रोकिएको छ। फोन वा ब्राउजरको सेटिङबाट अनुमति दिनुहोस्।";
    if (message?.includes("too long")) return "स्थान पत्ता लगाउन ढिलो भयो। खुला ठाउँमा फेरि प्रयास गर्नुहोस्।";
    if (message?.includes("not supported")) return "यो ब्राउजरले GPS उपलब्ध गराउँदैन। निर्देशाङ्क आफैँ लेख्नुहोस्।";
    return message;
  };

  const refreshGps = () => new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      const error = new Error("Location is not supported by this browser.");
      setGpsError(error.message);
      reject(error);
      return;
    }
    setGpsLoading(true);
    setGpsRefreshing(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          timestamp: position.timestamp || Date.now(),
        };
        setCoords(point);
        setGpsError(null);
        resolve(point);
      },
      (cause) => {
        const message = !window.isSecureContext ? "Location access requires HTTPS."
          : cause?.code === 1 ? "Location permission is blocked."
          : cause?.code === 2 ? "The device could not determine its location."
          : cause?.code === 3 ? "Location took too long."
          : "Could not read the device location.";
        setGpsError(message);
        reject(new Error(message));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
  }).finally(() => {
    setGpsLoading(false);
    setGpsRefreshing(false);
  });

  const getManualPoint = () => {
    const hasLatitude = manualLatitude.trim() !== "";
    const hasLongitude = manualLongitude.trim() !== "";
    if (!hasLatitude && !hasLongitude) return null;
    if (!hasLatitude || !hasLongitude) throw new Error("COORDINATE_PAIR");
    const latitude = Number(manualLatitude);
    const longitude = Number(manualLongitude);
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
      throw new Error("COORDINATES_INVALID");
    }
    return { latitude, longitude, accuracy: null };
  };

  const handleRefreshGps = async () => {
    try {
      await refreshGps();
    } catch { /* The hook exposes a clear, actionable GPS error in the status panel. */ }
  };

  const handleCapture = async (photoDataUrl) => {
    if (!consent || !consentAt) return false;
    const capturedAt = new Date().toISOString();
    const captureId = createOfflineReportId();
    let reportAccessToken;
    try { reportAccessToken = createReportAccessToken(); }
    catch (error) { toast({ title: lang === "np" ? "सुरक्षित रिपोर्ट तयार भएन" : "Secure report could not be prepared", description: error.message, variant: "destructive" }); return false; }
    setReportResult(null);
    setPendingPhoto(photoDataUrl);
    const fixAge = coords?.timestamp ? Date.now() - Number(coords.timestamp) : Infinity;
    const freshFix = coords && fixAge >= 0 && fixAge <= 30000 ? { ...coords } : null;
    const basePayload = {
      captured_at: capturedAt,
      latitude: freshFix?.latitude ?? null,
      longitude: freshFix?.longitude ?? null,
      accuracy: freshFix?.accuracy ?? null,
      location_captured_at: freshFix?.timestamp ? new Date(freshFix.timestamp).toISOString() : null,
      consent: true,
      consent_at: consentAt,
      consent_text_version: PUBLIC_CAPTURE_CONSENT_VERSION,
      report_access_token: reportAccessToken,
    };
    setCaptureMetadata({ capture_id: captureId, captured_at: capturedAt, coords: freshFix });
    try {
      const blob = await (await fetch(photoDataUrl)).blob();
      await saveCaptureDraft({ id: captureId, payload: basePayload, photoBlob: blob, consentAt });
      if (!freshFix) await updateOfflineReport(captureId, { status: "draft" });
    } catch (error) {
      toast({ title: lang === "np" ? "तस्बिर फोनमा सुरक्षित गर्न सकिएन" : "Could not save photo on this device", description: error.message, variant: "destructive" });
    }
    if (freshFix) return true;
    setCaptureLocationBusy(true);
    try {
      const freshCoords = await refreshGps();
      const locationCapturedAt = freshCoords.timestamp ? new Date(freshCoords.timestamp).toISOString() : null;
      setCaptureMetadata((metadata) => metadata ? { ...metadata, coords: freshCoords } : metadata);
      await updateOfflineReport(captureId, {
        payload: {
          ...basePayload,
          latitude: freshCoords.latitude,
          longitude: freshCoords.longitude,
          accuracy: freshCoords.accuracy ?? null,
          location_captured_at: locationCapturedAt,
          consent: true,
          consent_at: consentAt,
          consent_text_version: PUBLIC_CAPTURE_CONSENT_VERSION,
        },
        status: "draft",
      });
    } catch {
      // The photo draft remains saved; the reporter can retry GPS or enter coordinates manually.
    } finally {
      setCaptureLocationBusy(false);
    }
    return true;
  };

  const handleSubmit = async () => {
    if (!pendingPhoto) return;
    setSubmitting(true);
    try {
      const manualPoint = getManualPoint();
      const point = manualPoint || captureMetadata?.coords;
      if (!point) throw new Error("LOCATION_REQUIRED");
      const captureId = captureMetadata?.capture_id || createOfflineReportId();
      const existingDraft = await getOfflineReport(captureId);
      const blob = existingDraft?.photo_blob || await (await fetch(pendingPhoto)).blob();
      const payload = {
        ...(existingDraft?.payload || {}),
        consent: true,
        consent_at: consentAt || existingDraft?.payload?.consent_at || new Date().toISOString(),
        consent_text_version: PUBLIC_CAPTURE_CONSENT_VERSION,
        latitude: point.latitude,
        longitude: point.longitude,
        accuracy: manualPoint ? null : point.accuracy ?? null,
        location_captured_at: manualPoint ? null : (point.timestamp ? new Date(point.timestamp).toISOString() : null),
        location_name: [country.trim() ? `Country: ${country.trim()}` : "", locationName.trim()].filter(Boolean).join(" · "),
        country,
        province,
        district,
        submitter_name: submitterName,
        notes,
        captured_at: captureMetadata?.captured_at || new Date().toISOString(),
        audio_consent: false,
        report_access_token: existingDraft?.payload?.report_access_token || createReportAccessToken(),
      };
      if (existingDraft) {
        await updateOfflineReport(captureId, { kind: "capture", payload, photo_blob: blob, audio_blob: null, status: "pending", lock_until: null, last_error: "" });
      } else {
        await enqueueOfflineReport({ id: captureId, kind: "capture", payload, photoBlob: blob });
      }
      await syncOfflineReports();
      const saved = await getOfflineReport(captureId);
      if (saved?.status === "failed") throw new Error(saved.last_error || "The server rejected this report. Please review the details and try again.");
      if (saved?.status !== "synced") {
        requestOfflineReportSync().catch(() => {});
        setReportResult({ status: "waiting_for_upload" });
      } else {
        setReportResult({ status: "queued" });
        const reportToken = saved?.payload?.report_access_token || payload.report_access_token;
        setReportPoll({ captureId, token: reportToken });
      }
      setPendingPhoto(null);
      setCaptureMetadata(null);
      setAudioNote(null);
      setConsent(false);
      setConsentAt(null);
      setManualLatitude("");
      setManualLongitude("");
      toast({
        title: t.submitted,
        description: saved?.status === "synced"
          ? (point.accuracy == null ? t.thankYou : `${t.gpsPrecision} (±${Math.round(point.accuracy)} m)`)
          : (lang === "np" ? "तस्बिर, वैकल्पिक आवाज, समय र स्थान फोनमा सुरक्षित भयो। इन्टरनेट आएपछि स्वतः पठाइनेछ।" : "Photo, optional voice note, time and location are saved on this device. They will upload automatically when internet is available."),
      });
    } catch (e) {
      const description = e.message === "COORDINATE_PAIR" ? t.coordinatePair
        : e.message === "COORDINATES_INVALID" ? t.coordinateInvalid
          : e.message === "LOCATION_REQUIRED" ? t.locationRequired
          : e.message || localizeGpsError(e.message);
      toast({ title: lang === "np" ? "रिपोर्ट सुरक्षित गर्न सकिएन" : "Could not save report", description, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const displayedCoords = pendingPhoto ? captureMetadata?.coords : coords;

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50 via-white to-white">
      <header className="sticky top-0 z-20 glass border-b border-emerald-100">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <Link to="/" aria-label={lang === "np" ? "WLMS मुख्य पृष्ठ" : "WLMS home"} className="shrink-0"><img src="/wams-logo.webp?v=4" alt="WLMS" width="52" height="52" fetchPriority="high" className="h-12 w-12 rounded-xl bg-white object-contain p-0.5 shadow-sm ring-1 ring-emerald-900/10" /></Link>
          <div className="min-w-0">
            <h1 className="font-bold text-slate-800 leading-tight">{t.title}</h1>
            <p className="text-[11px] text-slate-500">{t.subtitle}</p>
          </div>
          <button type="button" onClick={() => setSearchParams({ lang: lang === "en" ? "np" : "en" })} className="ml-auto shrink-0 rounded-full border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">{t.language}</button>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-5 pb-16">
        {/* GPS status */}
        <div className={`mb-4 rounded-2xl border px-3.5 py-3 ${coords ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-white"}`}>
          <div className="flex items-start gap-2.5">
            <Satellite className={`mt-0.5 h-4 w-4 shrink-0 ${coords ? "text-emerald-600" : "text-slate-400"}`} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-slate-700">{captureLocationBusy ? t.gettingGps : gpsLoading ? t.gpsLoading : displayedCoords ? t.gpsLocked : t.noGps}</div>
              <div className="break-words text-[11px] text-slate-500">
                {displayedCoords ? `${displayedCoords.latitude.toFixed(6)}, ${displayedCoords.longitude.toFixed(6)} (±${Math.round(displayedCoords.accuracy)}m)` : gpsError ? localizeGpsError(gpsError) : t.enableGps}
              </div>
              {displayedCoords && <a className="mt-1 inline-flex text-[11px] font-semibold text-emerald-800 underline" href={`https://www.openstreetmap.org/?mlat=${displayedCoords.latitude}&mlon=${displayedCoords.longitude}#map=18/${displayedCoords.latitude}/${displayedCoords.longitude}`} target="_blank" rel="noreferrer">{lang === "np" ? "नक्सामा स्थान जाँच्नुहोस्" : "Check this point on a map"}</a>}
            </div>
            <button type="button" onClick={handleRefreshGps} disabled={gpsRefreshing} className="shrink-0 rounded-full border border-emerald-900/15 bg-white px-3 py-2 text-xs font-semibold text-emerald-900 disabled:opacity-60">
              {gpsRefreshing ? t.gettingGps : t.refreshGps}
            </button>
          </div>
        </div>

        {consentPromptOpen && (!pendingPhoto || !consent || !consentAt) && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="photo-location-consent-title">
            <div className="w-full max-w-lg rounded-3xl border border-emerald-200 bg-white p-6 shadow-2xl sm:p-8">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800"><MapPin className="h-7 w-7" /></div>
              <h2 id="photo-location-consent-title" className="text-2xl font-extrabold leading-tight text-slate-950 sm:text-3xl">{lang === "np" ? "तस्बिरको समय र स्थान प्रयोगसम्बन्धी सहमति" : "Photo time and location permission"}</h2>
              <p className="mt-4 text-base font-medium leading-7 text-slate-800 sm:text-lg">{t.consent}</p>
              <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">{t.consentBeforeCapture}</p>
              <button type="button" onClick={acceptPhotoLocationTerms} className="mt-6 min-h-14 w-full rounded-2xl bg-emerald-800 px-5 py-4 text-lg font-extrabold text-white shadow-lg">{lang === "np" ? "सर्त स्वीकार गर्छु — क्यामेरा खोल्नुहोस्" : "I agree — open camera"}</button>
              <p className="mt-3 text-center text-xs leading-5 text-slate-500">{lang === "np" ? "स्वीकार नगरेसम्म क्यामेरा खुल्दैन।" : "The camera will remain closed until you accept."}</p>
            </div>
          </div>
        )}

        {/* Camera or pending preview */}
        {pendingPhoto ? (
          <div className="mb-4">
            <div className="relative w-full aspect-[3/4] sm:aspect-video rounded-3xl overflow-hidden bg-slate-900">
              <img src={pendingPhoto} alt={t.captured} className="w-full h-full object-cover" />
              <button
                disabled={captureLocationBusy}
                onClick={() => { if (captureMetadata?.capture_id) deleteOfflineReport(captureMetadata.capture_id).catch(() => {}); setPendingPhoto(null); setCaptureMetadata(null); setConsent(false); setConsentAt(null); }}
                className="absolute top-3 right-3 flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full bg-black/55 text-white backdrop-blur"
              >
                <RefreshCw className="w-3.5 h-3.5" /> {t.retake}
              </button>
            </div>
          </div>
        ) : consent ? (
          <div className="mb-4">
            <CameraViewfinder onCapture={handleCapture} disabled={submitting} lang={lang} />
          </div>
        ) : (
          <div className="mb-4 flex min-h-64 flex-col items-center justify-center rounded-3xl border-2 border-dashed border-emerald-200 bg-white p-6 text-center">
            <Camera className="mb-3 h-12 w-12 text-emerald-800" />
            <p className="text-lg font-bold text-slate-900">{lang === "np" ? "क्यामेरा खोल्न सहमति आवश्यक छ" : "Consent required to open camera"}</p>
            <p className="mt-2 text-sm leading-6 text-slate-600">{lang === "np" ? "माथिको सूचना पढेर एकपटक स्वीकार गर्नुहोस्।" : "Read and accept the notice above once to continue."}</p>
          </div>
        )}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-3">
          <p className="text-xs leading-5 text-emerald-950">{lang === "np" ? "जनावरको पहिचान वा व्यवहारबारे जान्न चाहनुहुन्छ?" : "Want to learn about the animal or compare species?"}</p>
          <a href={"/species-library?lang=" + lang} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center rounded-full border border-emerald-900/15 bg-white px-3 text-xs font-semibold text-emerald-900 underline-offset-2 hover:underline">{lang === "np" ? "वन्यजन्तु परिचय खोल्नुहोस्" : "Open wildlife guide"}</a>
        </div>

        {/* Optional details: no name or profile required for a public wildlife photo */}
        <details className="mb-4 rounded-2xl border border-slate-200 bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">{lang === "np" ? "थप विवरण (ऐच्छिक)" : "Add optional details"}</summary>
          <div className="mt-4 space-y-3">
            <div className="space-y-1.5"><Label className="text-xs text-slate-500">{t.name}</Label><Input value={submitterName} onChange={(e) => setSubmitterName(e.target.value)} placeholder={t.namePlaceholder} /></div>
            <div className="space-y-1.5"><Label className="text-xs text-slate-500">{t.country} ({lang === "np" ? "ऐच्छिक" : "optional"})</Label><Input value={country} onChange={(e) => setCountry(e.target.value)} autoComplete="country-name" placeholder={t.countryPlaceholder} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label className="text-xs text-slate-500">{t.province}</Label><Input value={province} onChange={(e) => setProvince(e.target.value)} autoComplete="address-level1" /></div>
              <div className="space-y-1.5"><Label className="text-xs text-slate-500">{t.district}</Label><Input value={district} onChange={(e) => setDistrict(e.target.value)} autoComplete="address-level2" /></div>
            </div>
            <div className="space-y-1.5"><Label className="text-xs text-slate-500">{t.location}</Label><Input value={locationName} onChange={(e) => setLocationName(e.target.value)} placeholder={t.locationPlaceholder} /></div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="mb-2 text-xs font-semibold text-slate-600">{t.manualCoordinates}</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0 space-y-1.5"><Label className="text-xs text-slate-500">{t.latitude}</Label><Input inputMode="decimal" value={manualLatitude} onChange={(event) => setManualLatitude(event.target.value)} placeholder="28.21" /></div>
                <div className="min-w-0 space-y-1.5"><Label className="text-xs text-slate-500">{t.longitude}</Label><Input inputMode="decimal" value={manualLongitude} onChange={(event) => setManualLongitude(event.target.value)} placeholder="83.99" /></div>
              </div>
            </div>
            <div className="space-y-1.5"><Label className="text-xs text-slate-500">{t.notes}</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder={t.notesPlaceholder} /></div>
          </div>
        </details>

        {/* Submit */}
        {pendingPhoto && (
          <button
            onClick={handleSubmit}
            disabled={submitting || captureLocationBusy || !consent}
            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-emerald-600 text-white font-semibold shadow-lg shadow-emerald-600/20 hover:bg-emerald-700 active:scale-[0.99] transition-all disabled:opacity-60 mb-4"
          >
            {submitting ? (
              <><Loader2 className="w-5 h-5 animate-spin" /> {t.submitting}</>
            ) : (
              <><Camera className="w-5 h-5" /> {t.submit}</>
            )}
          </button>
        )}

        {pendingPhoto && <p className="mb-3 text-center text-[11px] leading-5 text-slate-500">{t.backgroundSyncNote}</p>}
        {reportResult && !reportToastDismissed && (
          <aside
            role="status"
            aria-live="polite"
            className="fixed inset-x-3 bottom-5 z-[130] mx-auto max-w-xl rounded-3xl border-2 border-emerald-500 bg-white p-6 shadow-[0_20px_70px_rgba(0,0,0,.35)] sm:bottom-8 sm:p-8"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-base font-extrabold uppercase tracking-wide text-emerald-800 sm:text-lg">
                  {lang === "np" ? "WLMS फोटो प्रतिवेदन" : "WLMS photo report"}
                </p>
                <p className="mt-2 text-xl font-extrabold leading-snug text-slate-950 sm:text-2xl">
                  {reportResult.status === "waiting_for_upload"
                    ? (lang === "np" ? "फोनमा सुरक्षित — सर्भरमा पठाउन बाँकी" : "Saved on this phone — waiting to upload")
                    : reportResult.status === "queued"
                      ? (lang === "np" ? "फोटो प्राप्त भयो — सर्भरमा प्रक्रिया हुन बाँकी" : "Photo received — waiting for server processing")
                      : ["running", "still_processing"].includes(reportResult.status)
                        ? (lang === "np" ? "AI विश्लेषण जारी छ" : "AI analysis is running")
                      : reportResult.status === "ai_identified_unverified"
                        ? (lang === "np" ? "AI को प्रारम्भिक पहिचान" : "AI preliminary identification")
                        : reportResult.status === "expert_verified"
                          ? (lang === "np" ? "विशेषज्ञबाट प्रमाणित" : "Expert verified")
                          : (lang === "np" ? "विशेषज्ञ समीक्षा आवश्यक" : "Expert review required")}
                </p>
                {reportResult.result?.identification && (
                  <p className="mt-1 text-sm text-emerald-800">
                    {reportResult.result.identification}
                    {reportResult.result.confidence_percent != null
                      ? " · " + reportResult.result.confidence_percent + "%"
                      : ""}
                  </p>
                )}
                {Array.isArray(reportResult.result?.detections) && reportResult.result.detections.length > 0 && (
                  <ul className="mt-2 space-y-1 text-xs text-slate-600">
                    {reportResult.result.detections.map((detection, index) => (
                      <li key={`capture-detection-${index}`}>
                        {lang === "np" ? `जनावर ${index + 1}: ` : `Animal ${index + 1}: `}
                        {detection.identification || (lang === "np" ? "पहिचान बाँकी" : "identification pending")}
                        {detection.confidence_percent != null ? ` · ${detection.confidence_percent}%` : ""}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 text-sm font-semibold leading-6 text-slate-700 sm:text-base">
                  {lang === "np" ? "स्थान" : "Location"}: {locationName || district || (captureMetadata?.coords
                    ? captureMetadata.coords.latitude.toFixed(5) + ", " + captureMetadata.coords.longitude.toFixed(5)
                    : (lang === "np" ? "उपलब्ध छैन" : "Not available"))}
                </p>
                <p className="mt-2 text-sm font-semibold leading-6 text-slate-700 sm:text-base">
                  {lang === "np" ? "सम्बन्धित निकाय" : "Responsible office"}: {reportResult.routing?.agency_name || reportResult.routing?.recipient_label || (lang === "np"
                    ? "स्थानअनुसार निकाय निर्धारण/पठाउने प्रक्रिया बाँकी"
                    : "Agency assignment and delivery are not yet confirmed")}
                </p>
                <p className="mt-3 text-xs font-medium leading-5 text-slate-500 sm:text-sm">
                  {lang === "np" ? "AI नतिजा विशेषज्ञबाट प्रमाणित नभएसम्म प्रारम्भिक अनुमान मात्र हो।" : "AI output is preliminary until confirmed by an authorized expert."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportToastDismissed(true)}
                aria-label={lang === "np" ? "बन्द गर्नुहोस्" : "Dismiss"}
                className="shrink-0 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <span aria-hidden="true">×</span>
              </button>
            </div>
          </aside>
        )}
        {reportResult && (
          <section aria-live="polite" className="mb-4 rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900">{lang === "np" ? "तपाईंको फोटो प्रतिवेदन" : "Your photo report"}</h2>
            {reportResult.status === "waiting_for_upload" ? (
              <p className="mt-2 text-sm text-slate-700">{lang === "np" ? "रिपोर्ट फोनमा सुरक्षित छ। इन्टरनेट जडान भएपछि सर्भरमा पठाइनेछ।" : "The report is saved on this phone and will upload when internet is available."}</p>
            ) : reportResult.status === "queued" ? (
              <p className="mt-2 text-sm text-slate-700">{lang === "np" ? "तस्बिर प्राप्त भयो। सर्भरमा प्रक्रिया हुन बाँकी छ।" : "Photo received. Waiting for server processing."}</p>
            ) : reportResult.status === "running" ? (
              <p className="mt-2 text-sm text-slate-700">{lang === "np" ? "AI विश्लेषण हुँदैछ।" : "AI analysis is running."}</p>
            ) : reportResult.status === "still_processing" ? (
              <p className="mt-2 text-sm text-slate-700">{lang === "np" ? "विश्लेषण जारी छ। यो प्रतिवेदन फोनमा सुरक्षित छ; एप फेरि खोल्दा पछिल्लो अवस्था स्वतः जाँचिनेछ।" : "Analysis is still running. This report is saved on this phone and will be checked again when you reopen the app."}</p>
            ) : reportResult.status === "ai_identified_unverified" ? (
              <>
                <p className="mt-2 text-sm font-semibold text-emerald-800">{lang === "np" ? "AI को प्रारम्भिक पहिचान" : "AI preliminary identification"}: {reportResult.result?.identification}</p>
                <p className="mt-1 text-xs text-slate-600">{lang === "np" ? "विश्वास स्कोर: " + (reportResult.result?.confidence_percent ?? "—") + "%. यो विशेषज्ञबाट प्रमाणित भएको होइन।" : "Model score: " + (reportResult.result?.confidence_percent ?? "—") + "%. This is not expert-certified."}</p>
              </>
            ) : reportResult.status === "expert_verified" ? (
              <p className="mt-2 text-sm font-semibold text-emerald-800">{lang === "np" ? "विशेषज्ञबाट प्रमाणित" : "Expert verified"}: {reportResult.result?.identification}</p>
            ) : (
              <>
                <p className="mt-2 text-sm font-semibold text-amber-800">{lang === "np" ? "विशेषज्ञ प्रमाणीकरण आवश्यक" : "Expert verification required"}</p>
                <p className="mt-1 text-xs text-slate-600">{lang === "np" ? "AI ले प्रजाति निश्चित गर्न सकेन। विशेषज्ञको निर्णय नआएसम्म यसलाई अन्तिम पहिचान मानिँदैन।" : "The AI could not confidently identify a species. This is not a final identification until an expert reviews it."}</p>
              </>
            )}
            {Array.isArray(reportResult.result?.detections) && reportResult.result.detections.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-slate-600">
                {reportResult.result.detections.map((detection, index) => (
                  <li key={`report-detection-${index}`}>
                    {lang === "np" ? `जनावर ${index + 1}: ` : `Animal ${index + 1}: `}
                    {detection.identification || (lang === "np" ? "पहिचान बाँकी" : "identification pending")}
                    {detection.confidence_percent != null ? ` · ${detection.confidence_percent}%` : ""}
                  </li>
                ))}
              </ul>
            )}
            {reportResult.model_version && <p className="mt-2 text-[10px] text-slate-400">SpeciesNet {reportResult.model_version}</p>}
          </section>
        )}
        <p className="text-[11px] text-slate-400 text-center flex items-center justify-center gap-1">
          <MapPin className="w-3 h-3" />
          {t.privacy}
        </p>
        <div className="mt-3 text-center"><Link to="/welcome" className="text-xs font-semibold text-emerald-800 underline underline-offset-4">{lang === "np" ? "सार्वजनिक मुख्य पृष्ठमा फर्कनुहोस्" : "Back to the public home page"}</Link></div>
      </main>
    </div>
  );
}
