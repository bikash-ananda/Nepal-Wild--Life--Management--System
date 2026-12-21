import React, { useState, useEffect, useCallback, useRef } from "react";
import { Brain, CheckCircle2, Loader2, Image as ImageIcon, UsersRound } from "lucide-react";
import { api } from "@/api/apiClient";
import PageHeader from "@/components/PageHeader";
import EmptyState from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import VerificationCard from "@/components/ai/VerificationCard";
import PrivateImage from "@/components/PrivateImage";

export default function AIVerification() {
  const [pending, setPending] = useState([]);
  const [verified, setVerified] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deferredIds, setDeferredIds] = useState(() => new Set());
  const { toast } = useToast();
  const refreshInFlight = useRef(false);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    if (!quiet) setLoading(true);
    try {
      const [queue, reviewed] = await Promise.all([
        api.entities.VerificationSample.filter({ status: "pending" }, "created_date", 50),
        api.entities.VerificationSample.filter({ status: "verified" }, "-verified_at", 10),
      ]);
      setPending(queue);
      setVerified(reviewed);
    } catch (error) {
      if (!quiet) toast({ title: "Could not load review queue", description: error.message, variant: "destructive" });
    } finally {
      if (!quiet) setLoading(false);
      refreshInFlight.current = false;
    }
  }, [toast]);

  useEffect(() => {
    void load();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void load({ quiet: true });
    };
    const timer = window.setInterval(refreshWhenVisible, 15000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [load]);

  const handleVerify = async (sample, label, boundingBoxes) => {
    if (label !== "False Detection" && !(boundingBoxes || []).length) {
      toast({ title: "Draw an object box first", description: "Add a box around the animal or object so this reviewed image can support detection training later.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      await api.functions.invoke("verificationGame", {
        action: "overrideLabel",
        sample_id: sample.id,
        label,
        bounding_boxes: boundingBoxes || [],
      });
      toast({ title: `Verified as ${label}`, description: "Human-reviewed label saved. Model training remains disabled until the dataset is approved." });
      await load();
    } catch (error) {
      toast({ title: "Verification could not be saved", description: error.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleSkip = (sample) => {
    setDeferredIds((current) => new Set([...current, sample.id]));
    toast({ title: "Passed to the next reviewer", description: "This sample stays unverified and can be reviewed by someone else." });
  };

  const currentSample = pending.find((sample) => !deferredIds.has(sample.id));
  const deferredCount = pending.filter((sample) => deferredIds.has(sample.id)).length;
  const aiIdentifiedCount = pending.filter((sample) => sample.ai_job_status === "ai_identified_unverified").length;
  const aiReviewCount = pending.filter((sample) => sample.ai_job_status === "expert_review_required").length;
  const stats = [
    { label: "Waiting for researcher review", value: pending.length, icon: ImageIcon, color: "text-amber-600", bg: "bg-amber-50" },
    { label: "Preliminary AI identifications", value: aiIdentifiedCount, icon: Brain, color: "text-blue-600", bg: "bg-blue-50" },
    { label: "AI requires expert review", value: aiReviewCount, icon: UsersRound, color: "text-orange-600", bg: "bg-orange-50" },
    { label: "Recently verified", value: verified.length, icon: CheckCircle2, color: "text-emerald-600", bg: "bg-emerald-50" },
  ];

  return (
    <div>
      <PageHeader title="Human Verification" description="Review field submissions and AI candidates. The queue refreshes automatically while this page is open; AI labels remain unverified until a researcher confirms them." icon={Brain} />

      <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        Detector output is only an animal candidate and may be wrong or miss an animal. Researchers must confirm every label; saved corrections do not automatically train or deploy a model.
      </div>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-6">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return <div key={stat.label} className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className={`w-8 h-8 rounded-lg ${stat.bg} flex items-center justify-center mb-2`}><Icon className={`w-4 h-4 ${stat.color}`} /></div>
            <div className="text-2xl font-bold text-slate-800">{stat.value}</div>
            <div className="text-[10px] text-slate-400 uppercase">{stat.label}</div>
          </div>;
        })}
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 text-emerald-500 animate-spin" /></div>
      ) : !currentSample && pending.length > 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center">
          <h2 className="font-semibold text-slate-800">All remaining samples were skipped for now</h2>
          <p className="mt-2 text-sm text-slate-500">{deferredCount} sample(s) remain unverified. Passing them did not reject or change them; another reviewer can review them later.</p>
          <Button variant="outline" className="mt-4" onClick={() => setDeferredIds(new Set())}>Review skipped samples</Button>
        </div>
      ) : !currentSample ? (
        <div className="bg-white rounded-2xl border border-slate-200">
          <EmptyState icon={CheckCircle2} title="Review queue is clear" description="New mobile and public submissions will appear here as unverified evidence." />
        </div>
      ) : (
        <div className="max-w-2xl mx-auto">
          <div className="mb-3 text-xs text-slate-400">Reviewing {pending.length - deferredCount} of {pending.length} pending · {deferredCount} passed</div>
          {saving ? (
            <div className="flex flex-col items-center py-20"><Loader2 className="w-8 h-8 text-emerald-500 animate-spin mb-2" /><div className="text-sm text-slate-500">Saving human review…</div></div>
          ) : <VerificationCard key={currentSample.id} sample={currentSample} onVerify={handleVerify} onSkip={handleSkip} />}
        </div>
      )}

      {verified.length > 0 && <div className="mt-6">
        <div className="text-sm font-semibold text-slate-700 mb-3">Recently verified</div>
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {verified.map((sample) => <div key={sample.id} className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <PrivateImage fileUri={sample.image_uri || sample.image_url} alt="Human-reviewed wildlife sample" className="w-full h-24 object-cover" />
            <div className="p-2"><div className="text-xs font-semibold text-emerald-700">{sample.verified_label || sample.species_name}</div><div className="text-[10px] text-slate-400">{sample.verified_at ? new Date(sample.verified_at).toLocaleDateString() : "Reviewed"}</div></div>
          </div>)}
        </div>
      </div>}
    </div>
  );
}
