import React, { useState } from "react";
import { MapPin, Clock, Camera, Brain, ChevronDown, ChevronUp, PenTool, SkipForward } from "lucide-react";
import { cn } from "@/lib/utils";
import BoundingBoxEditor from "./BoundingBoxEditor";
import PrivateImage from "@/components/PrivateImage";
import PrivateAudio from "@/components/PrivateAudio";

const verificationOptions = [
  "Monkey", "Wild Boar", "Elephant", "Leopard", "Bear",
  "Human", "Livestock", "Dog", "Bird", "Unknown Animal",
  "False Detection", "Other"
];

const aiReviewReasonLabels = {
  confidence_below_threshold: "The species confidence is below the review threshold.",
  detector_output_not_species_identification: "An animal detector found a candidate, but did not identify its species.",
  invalid_placeholder_species_label: "The model returned a placeholder instead of a usable species name.",
  multiple_species_in_image: "Different species candidates were found in one image.",
  no_species_level_ensemble_prediction: "The model did not return a species-level identification.",
  per_animal_species_classification_missing: "At least one detected animal has no species classification.",
  species_classification_missing: "The detector found an animal, but the species classifier returned no result.",
  species_rank_not_confirmed: "The model returned a broader animal group instead of a species.",
  speciesnet_component_failure: "A SpeciesNet component failed, so this result needs review.",
  taxonomic_rollup_requires_review: "The model returned a broader taxonomic group instead of a species.",
  one_or_more_animal_detections_require_review: "One or more animal detections need researcher review.",
};

function initialReviewBoxes(sample) {
  if (Array.isArray(sample?.bounding_boxes) && sample.bounding_boxes.length) return sample.bounding_boxes;
  return (Array.isArray(sample?.model_detections) ? sample.model_detections : [])
    .filter((detection) => Array.isArray(detection.bbox) && detection.bbox.length === 4)
    .map((detection) => {
      const [x, y, width, height] = detection.bbox.map(Number);
      if (![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > 1.001 || y + height > 1.001) return null;
      return {
        x: x * 640,
        y: y * 360,
        w: width * 640,
        h: height * 360,
        x_norm: x,
        y_norm: y,
        width_norm: width,
        height_norm: height,
        label: `${detection.label || "Animal candidate"} · AI unverified`,
      };
    })
    .filter(Boolean);
}

export default function VerificationCard({ sample, onVerify, onSkip }) {
  const [boxes, setBoxes] = useState(() => initialReviewBoxes(sample));
  const [showBBox, setShowBBox] = useState(false);
  const [customLabel, setCustomLabel] = useState("");

  if (!sample) return null;
  const hasModelPrediction = Number.isFinite(sample.ai_confidence);
  const conf = hasModelPrediction ? Math.round(sample.ai_confidence * 100) : null;
  const aiSpecies = String(sample.ai_prediction || sample.ai_result?.identification || "").trim();
  const aiReviewReason = sample.ai_result?.reason;
  const hasSpeciesCandidate = hasModelPrediction && aiSpecies && !["animal", "unknown", "unverified"].includes(aiSpecies.toLowerCase());
  const speciesDetections = Array.isArray(sample.model_detections) ? sample.model_detections : [];
  const hasAiBoxes = speciesDetections.some((detection) => Array.isArray(detection.bbox));

  const handleVerify = (label) => {
    onVerify(sample, label, boxes);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6">
      {/* Header */}
      <div className="text-center mb-4">
        <div className="inline-flex items-center gap-1.5 text-sm font-semibold mb-1 text-amber-700">
          <span className="w-2 h-2 rounded-full bg-amber-500" />
          {hasSpeciesCandidate
            ? `SpeciesNet preliminary: ${aiSpecies} · ${conf}% · unverified`
            : hasModelPrediction
              ? `Animal candidate · ${conf}% detector score · unverified`
              : "Unverified · human review required"}
        </div>
        <div className="text-lg font-bold text-slate-800">Review this wildlife capture.</div>
        {hasModelPrediction && <div className="mt-1 text-xs text-slate-500">AI scores have not yet been validated for Nepal field conditions. Check the photo before confirming.</div>}
      </div>

      {sample.ai_job_status === "expert_review_required" && <div role="status" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <strong>AI review required.</strong> {aiReviewReasonLabels[aiReviewReason] || "The model could not safely confirm a species from this image."}
      </div>}

      {/* Image / Video */}
      <div className="relative rounded-xl overflow-hidden mb-3 bg-slate-100">
        {sample.video_url ? (
          <video src={sample.video_url} controls className="w-full h-64 object-cover" poster={sample.image_url} />
        ) : (
          <PrivateImage fileUri={sample.image_url} alt="Detection" className="w-full h-64 object-cover" />
        )}
        {hasModelPrediction && <div className="absolute top-2 left-2 bg-black/70 text-white text-xs px-2 py-1 rounded-lg backdrop-blur-sm">
          Unverified AI candidate: <span className="font-semibold">{aiSpecies || sample.ai_label || "Animal"}</span> · {conf}% score
        </div>}
        <div className="absolute top-2 right-2 bg-black/70 text-white text-[10px] px-2 py-1 rounded-lg backdrop-blur-sm flex items-center gap-1">
          <Camera className="w-3 h-3" /> {sample.camera_name || sample.camera_id || "Unknown"}
        </div>
        <div className="absolute bottom-2 left-2 bg-black/70 text-white text-[10px] px-2 py-1 rounded-lg backdrop-blur-sm">
          {sample.site_name || "Unknown Site"}
        </div>
      </div>

      {sample.audio_uri && <div className="mb-3"><PrivateAudio fileUri={sample.audio_uri} /></div>}

      {/* Metadata Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3 text-xs">
        <div className="bg-slate-50 rounded-lg p-2">
          <div className="text-[10px] text-slate-400 uppercase flex items-center gap-1"><Camera className="w-3 h-3" /> Camera ID</div>
          <div className="font-medium text-slate-700 truncate">{sample.camera_id || "CAM-001"}</div>
        </div>
        <div className="bg-slate-50 rounded-lg p-2">
          <div className="text-[10px] text-slate-400 uppercase flex items-center gap-1"><MapPin className="w-3 h-3" /> GPS</div>
          <div className="font-medium text-slate-700 truncate">{sample.latitude ? `${sample.latitude.toFixed(4)}, ${sample.longitude?.toFixed(4)}` : "N/A"}</div>
        </div>
        <div className="bg-slate-50 rounded-lg p-2">
          <div className="text-[10px] text-slate-400 uppercase flex items-center gap-1"><Clock className="w-3 h-3" /> Date/Time</div>
          <div className="font-medium text-slate-700 truncate">{new Date(sample.captured_at || sample.created_date || Date.now()).toLocaleString()}</div>
        </div>
        {hasModelPrediction && <div className="bg-slate-50 rounded-lg p-2">
          <div className="text-[10px] text-slate-400 uppercase flex items-center gap-1"><Brain className="w-3 h-3" /> AI Confidence</div>
          <div className="font-medium text-slate-700">{conf}%</div>
        </div>}
      </div>

      {/* Bounding Box Toggle */}
      {hasAiBoxes && <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">AI-proposed boxes are unverified. Review, edit, or remove them before saving your human review.</div>}
      <button
        onClick={() => setShowBBox(!showBBox)}
        className="w-full flex items-center justify-between bg-slate-50 rounded-lg p-2.5 mb-3 text-xs font-medium text-slate-600 hover:bg-slate-100"
      >
        <span className="flex items-center gap-1.5"><PenTool className="w-3.5 h-3.5 text-emerald-500" /> {showBBox ? "Hide" : "Draw"} Bounding Box</span>
        {showBBox ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>
      {showBBox && (
        <div className="mb-3">
          <BoundingBoxEditor imageUrl={sample.image_url} initialBoxes={boxes} onChange={setBoxes} className="" />
        </div>
      )}

      {speciesDetections.length > 0 && <div className="mb-3 rounded-lg bg-slate-50 p-3">
        <div className="mb-2 text-[10px] font-medium uppercase text-slate-400">AI detections · {sample.ai_model_version || "model version unavailable"}</div>
        <div className="space-y-2">{speciesDetections.map((detection, i) => <div key={`${detection.label}-${i}`} className="text-xs text-slate-600">
          <div className="flex justify-between gap-3"><span>Animal {i + 1}: <strong>{detection.label}</strong></span><span>{Math.round((Number(detection.confidence) || 0) * 100)}% score</span></div>
          {detection.candidates?.length > 1 && <div className="mt-1 text-[11px] text-slate-500">Other candidates: {detection.candidates.slice(1, 4).map((candidate) => `${candidate.label} (${Math.round(candidate.score * 100)}%)`).join(", ")}</div>}
          {detection.requires_expert_review && <div className="mt-1 text-[11px] font-medium text-amber-700">Needs researcher review</div>}
        </div>)}</div>
      </div>}

      {/* Verification Options */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {verificationOptions.map((opt) => (
          <button
            key={opt}
            onClick={() => handleVerify(opt)}
            className={cn(
              "py-3 px-3 rounded-xl border-2 text-sm font-semibold transition-all active:scale-95",
              opt === "False Detection"
                ? "border-red-200 hover:border-red-400 hover:bg-red-50 text-red-600"
                : opt === "Other"
                ? "border-slate-200 hover:border-slate-400 hover:bg-slate-50 text-slate-500"
                : "border-slate-200 hover:border-emerald-400 hover:bg-emerald-50 text-slate-700"
            )}
          >
            {opt}
          </button>
        ))}
      </div>

      {/* Custom label input for "Other" */}
      <div className="mt-2">
        <input
          value={customLabel}
          onChange={(e) => setCustomLabel(e.target.value)}
          placeholder="Or type a custom label..."
          className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:border-emerald-400"
        />
        {customLabel && (
          <button
            onClick={() => handleVerify(customLabel)}
            className="mt-2 w-full py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700"
          >
            Confirm: {customLabel}
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => onSkip?.(sample)}
        className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-amber-400 hover:bg-amber-50 hover:text-amber-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
      >
        <SkipForward className="h-4 w-4" />
        Can’t verify this image · Pass it to another reviewer
      </button>
    </div>
  );
}
