import React from "react";
import { MapPin, Clock, Loader2, RefreshCw, Trash2, Fingerprint, Bell, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

const STATUS = {
  pending: { label: "Queued", tone: "bg-amber-100 text-amber-700", dot: "bg-amber-500" },
  processing: { label: "Processing", tone: "bg-sky-100 text-sky-700", dot: "bg-sky-500 animate-pulse" },
  processed: { label: "Submitted · review pending", tone: "bg-emerald-100 text-emerald-700", dot: "bg-emerald-500" },
  failed: { label: "Failed", tone: "bg-rose-100 text-rose-700", dot: "bg-rose-500" },
};

function confidenceTone(v) {
  return v >= 0.75 ? "text-emerald-600" : v >= 0.5 ? "text-amber-600" : "text-slate-500";
}

function aiStatus(report) {
  const status = report?.status;
  if (status === "queued") return { label: "Photo received · AI queued", tone: "bg-sky-100 text-sky-700", dot: "bg-sky-500 animate-pulse" };
  if (status === "running") return { label: "AI is analysing the photo", tone: "bg-sky-100 text-sky-700", dot: "bg-sky-500 animate-pulse" };
  if (status === "ai_identified_unverified") return { label: "AI result · unverified", tone: "bg-emerald-100 text-emerald-800", dot: "bg-emerald-500" };
  if (status === "expert_review_required") return { label: "Expert review required", tone: "bg-amber-100 text-amber-800", dot: "bg-amber-500" };
  if (status === "expert_verified") return { label: "Expert verified", tone: "bg-emerald-100 text-emerald-800", dot: "bg-emerald-500" };
  if (status === "failed") return { label: "AI analysis failed", tone: "bg-rose-100 text-rose-700", dot: "bg-rose-500" };
  if (status === "unavailable") return { label: "AI result unavailable", tone: "bg-slate-100 text-slate-600", dot: "bg-slate-400" };
  return null;
}

const reviewReasons = {
  missing_or_invalid_processed_prediction: "The model could not produce a species-level result.",
  species_rank_not_confirmed: "The model detected an animal but could not confirm its species.",
  taxonomic_rollup_requires_review: "The model result is a broader animal group, not a confirmed species.",
  confidence_below_threshold: "The model confidence is below the automatic identification threshold.",
  ambiguous_or_disagreeing_models: "More than one possible identification needs expert review.",
  one_or_more_animal_detections_require_review: "An animal was detected; species identification needs expert review.",
};

export default function CaptureResultCard({ item, onRetry, onRemove }) {
  const status = STATUS[item.status] || STATUS.pending;
  const r = item.result;
  const cls = r?.classification;
  const report = item.ai_report || r?.photo_report;
  const reportResult = report?.result || {};
  const aiBadge = item.status === "processed" ? aiStatus(report) : null;
  const identification = typeof reportResult.identification === "string" ? reportResult.identification.trim() : "";
  const confidence = reportResult.confidence_percent != null && Number.isFinite(Number(reportResult.confidence_percent))
    ? Number(reportResult.confidence_percent)
    : reportResult.confidence != null && Number.isFinite(Number(reportResult.confidence)) ? Number(reportResult.confidence) * 100 : null;
  const detectedLabels = [...new Set([
    ...(Array.isArray(reportResult.detections) ? reportResult.detections : []).map((detection) => detection?.identification),
    ...(Array.isArray(reportResult.candidates) ? reportResult.candidates : []).map((candidate) => candidate?.label),
  ].filter((label) => typeof label === "string" && label.trim()))].slice(0, 4);
  const match = r?.individual_match;
  const autoLinked = match?.auto_linked;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="flex gap-3 p-3">
        <div className="w-24 h-24 rounded-xl overflow-hidden bg-slate-100 flex-shrink-0">
          {item.photoPreview ? (
            <img src={item.photoPreview} alt="wildlife capture" className="w-full h-full object-cover" />
          ) : null}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className={cn("inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full", aiBadge?.tone || status.tone)}>
              <span className={cn("w-1.5 h-1.5 rounded-full", aiBadge?.dot || status.dot)} />
              {aiBadge?.label || status.label}
            </span>
            <div className="flex items-center gap-1">
              {item.status === "failed" && (
                <button onClick={() => onRetry?.()} className="p-1 text-slate-400 hover:text-emerald-600" title="Retry">
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              )}
              <button onClick={() => onRemove?.()} className="p-1 text-slate-400 hover:text-rose-600" title="Remove">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {item.status === "processing" || item.status === "pending" ? (
            <div className="flex items-center gap-2 mt-2 text-sm text-slate-500">
              {item.status === "processing" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{item.status === "pending" ? "Waiting for connection to sync…" : "Submitting capture…"}</span>
            </div>
          ) : item.status === "failed" ? (
            <p className="mt-2 text-xs text-rose-600 line-clamp-2">{item.error || "Processing failed"}</p>
          ) : (
            <div className="mt-1.5">
              {report ? (
                <div className="mt-1 rounded-xl bg-slate-50 p-2.5" aria-live="polite">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700"><Sparkles className="h-3.5 w-3.5 text-emerald-700" />AI species assessment</div>
                  {identification ? (
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-semibold text-slate-900">{report.status === "expert_review_required" ? "Possible species: " : ""}{identification}</span>
                      {confidence != null && <span className={cn("text-xs font-bold", confidenceTone(confidence / 100))}>{Math.round(confidence)}%</span>}
                    </div>
                  ) : report.status === "queued" || report.status === "running" ? (
                    <div className="mt-1 flex items-center gap-2 text-xs text-slate-600"><Loader2 className="h-3.5 w-3.5 animate-spin" />The server received the photo. The AI result will appear here.</div>
                  ) : report.status === "unavailable" ? (
                    <p className="mt-1 text-xs text-slate-600">{report.message}</p>
                  ) : report.status === "failed" ? (
                    <p className="mt-1 text-xs text-rose-700">The photo was saved, but AI analysis did not finish. A reviewer can still inspect it.</p>
                  ) : (
                    <p className="mt-1 text-xs text-slate-700">No reliable species name was returned. An expert must review this photo.</p>
                  )}
                  {detectedLabels.length > 0 && <p className="mt-1 text-xs text-slate-600">Model candidates, not confirmed: {detectedLabels.join(", ")}</p>}
                  {report.status === "expert_review_required" && reportResult.reason && <p className="mt-1 text-xs text-amber-800">{reviewReasons[reportResult.reason] || "Please have an authorized reviewer check this result."}</p>}
                  {(report.status === "ai_identified_unverified" || report.status === "expert_review_required") && <p className="mt-1 text-[11px] font-medium text-slate-500">This is an AI suggestion, not a verified wildlife record.</p>}
                  {report.model_version && <p className="mt-1 text-[10px] text-slate-400">SpeciesNet {report.model_version}</p>}
                </div>
              ) : (
                <p className="mt-1.5 text-xs text-slate-600">Photo received. AI analysis is queued; the result will appear here when ready.</p>
              )}
              {!report && cls?.behavior && <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">{cls.behavior}</p>}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[11px] text-slate-400">
                {item.latitude != null && (
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3 h-3" />
                    {Number(item.latitude).toFixed(4)}, {Number(item.longitude).toFixed(4)}
                  </span>
                )}
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {new Date(item.captured_at || item.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
              {(r?.flagship || autoLinked) && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {r?.flagship && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 border border-rose-200">
                      <Bell className="w-2.5 h-2.5" /> Flagship alert sent
                    </span>
                  )}
                  {autoLinked && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <Fingerprint className="w-2.5 h-2.5" /> Matched: {autoLinked.nickname}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
