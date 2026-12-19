import React, { useState, useEffect } from "react";
import { Phone, Loader2, Volume2, Languages, PhoneCall, CheckCircle2, XCircle } from "lucide-react";
import { api } from "@/api/apiClient";
import PageHeader from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";

const templates = {
  critical_monkey: "Hello. An unverified report of possible monkey activity has been received near your area. Please keep a safe distance and contact the local field team.",
  warning_elephant: "Attention. An unverified report of possible elephant activity has been received near your area. Stay in a safe place and contact the local field team.",
  device_offline: "Notice. Your camera has gone offline. Please check the device.",
};

export default function VoiceBot() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState(templates.critical_monkey);
  const [testing, setTesting] = useState(false);
  const [loadError, setLoadError] = useState("");
  const { toast } = useToast();

  const load = async () => {
    try {
      const records = await api.entities.VoiceCallLog.list("-initiated_at", 20);
      setLogs(Array.isArray(records) ? records : []);
    } catch (error) {
      setLoadError(error.message || "Could not load stored historical call records.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const playPreview = async () => {
    setTesting(true);
    try {
      if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
        throw new Error("Voice preview is not supported in this browser.");
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(message);
      utterance.lang = "en-US";
      utterance.rate = 0.95;
      window.speechSynthesis.speak(utterance);
      toast({ title: "Playing local preview", description: "This plays on this device only; no phone call or alert was sent." });
    } catch (error) {
      toast({ title: "Voice preview unavailable", description: error.message, variant: "destructive" });
    } finally {
      setTesting(false);
    }
  };

  const statusIcons = {
    answered: { icon: CheckCircle2, color: "text-emerald-500" },
    no_answer: { icon: XCircle, color: "text-slate-400" },
    failed: { icon: XCircle, color: "text-red-500" },
    busy: { icon: XCircle, color: "text-amber-500" },
    initiated: { icon: PhoneCall, color: "text-blue-500" },
  };

  return (
    <div>
      <PageHeader title="Voice Message Preview" description="Preview English safety wording on this device. No calls are placed." icon={Phone} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center gap-2 mb-4"><Languages className="w-5 h-5 text-emerald-600" /><div className="text-sm font-semibold text-slate-700">Voice Message Builder</div></div>

          <div className="space-y-3">
            <div><Label>Message Template</Label>
              <Select onValueChange={setMessage}>
                <SelectTrigger><SelectValue placeholder="Select template..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={templates.critical_monkey}>Critical: Monkey Detection</SelectItem>
                  <SelectItem value={templates.warning_elephant}>Warning: Wildlife Detection</SelectItem>
                  <SelectItem value={templates.device_offline}>Info: Device Offline</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div><Label>Custom Message</Label><Textarea value={message} onChange={e => setMessage(e.target.value)} className="min-h-[120px]" /></div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <Button onClick={playPreview} disabled={testing} className="bg-emerald-600 hover:bg-emerald-700 flex-1">
              {testing ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Volume2 className="w-4 h-4 mr-1" />}
              {testing ? "Preparing preview…" : "Play voice preview"}
            </Button>
          </div>
          <p className="mt-3 text-xs text-slate-500">English voice availability depends on the phone's installed voices. This is a local preview, not an emergency alert channel.</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <div className="flex items-center gap-2 mb-4"><PhoneCall className="w-5 h-5 text-blue-600" /><div className="text-sm font-semibold text-slate-700">Historical call records</div></div>
          <p className="mb-3 text-xs text-slate-500">Stored history only. These records do not mean this system placed or delivered a call.</p>
          {loading ? <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 text-emerald-500 animate-spin" /></div> : loadError ? (
            <div role="alert" className="py-8 text-center text-sm text-rose-700">{loadError}</div>
          ) : logs.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-400">No historical call records.</div>
          ) : (
            <div className="space-y-2 max-h-[500px] overflow-y-auto">
              {logs.map(l => {
                const st = statusIcons[l.status] || statusIcons.initiated;
                const StIcon = st.icon;
                return (
                  <div key={l.id} className="flex items-start gap-3 p-3 rounded-xl border border-slate-100">
                    <StIcon className={`w-4 h-4 mt-1 ${st.color}`} />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-slate-700 truncate">{l.contact_name}</div>
                      <div className="text-xs text-slate-400">{l.trigger} · {l.language === "ne" ? "Nepali" : l.language === "en" ? "English" : l.language || "Unknown language"}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{new Date(l.initiated_at).toLocaleString()}</div>
                    </div>
                    {l.acknowledged && <span className="text-[10px] text-emerald-600">✓ Acknowledged</span>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 bg-blue-50 rounded-2xl p-4">
        <div className="text-sm font-semibold text-blue-700 mb-1">How it works</div>
        <div className="text-xs text-blue-600">This page only plays a local browser speech preview. It does not place calls, send alerts, or run an escalation workflow.</div>
      </div>
    </div>
  );
}
