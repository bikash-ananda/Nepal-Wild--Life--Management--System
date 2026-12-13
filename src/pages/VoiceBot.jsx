import { useEffect, useRef, useState } from "react";
import { Bot, Mic, MicOff, Send, Volume2, VolumeX, PhoneCall, ShieldCheck, Loader2 } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { api } from "@/api/apiClient";
import { useLanguage } from "@/lib/LanguageContext";

export default function VoiceBot() {
  const { lang } = useLanguage();
  const ne = lang === "ne";
  const [status, setStatus] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState("");
  const recognitionRef = useRef(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    let active = true;
    api.aiCallBot.status().then((value) => { if (active) setStatus(value); })
      .catch((err) => { if (active) setError(err.message || "Could not load AI Call Bot status."); });
    return () => {
      active = false;
      recognitionRef.current?.stop?.();
      window.speechSynthesis?.cancel?.();
    };
  }, []);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, loading]);

  const speak = (text) => {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = /[\u0900-\u097F]/.test(text) ? "ne-NP" : "en-US";
    utterance.rate = 0.94;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  };

  const startListening = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError(ne ? "यो browser मा voice input उपलब्ध छैन। कृपया message टाइप गर्नुहोस्।" : "Voice input is unavailable in this browser. Please type your message.");
      return;
    }
    setError("");
    const recognition = new SpeechRecognition();
    recognition.lang = ne ? "ne-NP" : "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => setDraft((current) => [current, event.results?.[0]?.[0]?.transcript || ""].filter(Boolean).join(" "));
    recognition.onerror = (event) => setError(event.error === "not-allowed" ? (ne ? "माइक्रोफोन अनुमति दिनुहोस्।" : "Please allow microphone access.") : (ne ? "आवाज बुझ्न सकिएन। फेरि प्रयास गर्नुहोस्।" : "Speech could not be recognized. Please try again."));
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const send = async () => {
    const message = draft.trim();
    if (!message || loading) return;
    setDraft("");
    setError("");
    const next = [...messages, { role: "user", content: message }];
    setMessages(next);
    setLoading(true);
    try {
      const result = await api.aiCallBot.turn(message, messages.slice(-8));
      const answer = result.answer;
      setMessages((current) => [...current, { role: "assistant", content: answer }]);
      speak(answer);
    } catch (err) {
      setError(err.message || (ne ? "AI Call Bot सँग सम्पर्क हुन सकेन।" : "Could not reach the AI Call Bot."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="mx-auto max-w-4xl space-y-5">
      <PageHeader title={ne ? "WLMS AI Call Bot" : "WLMS AI Call Bot"} description={ne ? "नेपाली वा अंग्रेजीमा आवाज वा text मार्फत WLMS सँग कुरा गर्नुहोस्।" : "Talk to WLMS in Nepali or English using voice or text."} icon={PhoneCall} />
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between gap-3 bg-slate-950 p-4 text-white sm:p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-300"><Bot size={24} /></div>
            <div><div className="font-semibold">WLMS AI Assistant</div><div className="text-xs text-slate-300">{status?.enabled ? (ne ? "AI सेवा तयार छ" : "AI service ready") : (ne ? "AI सेवा कन्फिगर गरिएको छैन" : "AI service not configured")}</div></div>
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-medium ${status?.enabled ? "bg-emerald-400/15 text-emerald-200" : "bg-amber-400/15 text-amber-200"}`}>{status?.enabled ? "Ready" : "Offline"}</span>
        </div>
        <div className="min-h-[340px] max-h-[55vh] space-y-4 overflow-y-auto bg-slate-50 p-4 sm:p-6" aria-live="polite">
          {messages.length === 0 && <div className="mx-auto max-w-md py-12 text-center">
            <Bot className="mx-auto h-10 w-10 text-emerald-600" />
            <h2 className="mt-3 text-lg font-semibold text-slate-900">{ne ? "नमस्कार! म WLMS AI सहायक हुँ।" : "Hello! I am the WLMS AI Assistant."}</h2>
            <p className="mt-2 text-sm text-slate-500">{ne ? "वन्यजन्तु रिपोर्ट, सुरक्षित व्यवहार, SOS प्रक्रिया वा WLMS app प्रयोगबारे सोध्नुहोस्।" : "Ask about wildlife reports, safe coexistence, SOS workflows, or using the WLMS app."}</p>
          </div>}
          {messages.map((item, index) => <div key={index} className={`flex ${item.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed ${item.role === "user" ? "rounded-br-md bg-emerald-700 text-white" : "rounded-bl-md border border-slate-200 bg-white text-slate-800"}`}>
              <div>{item.content}</div>
              {item.role === "assistant" && <button onClick={() => speak(item.content)} className="mt-2 inline-flex items-center gap-1 text-xs text-emerald-700"><Volume2 size={14} />{ne ? "सुन्नुहोस्" : "Listen"}</button>}
            </div>
          </div>)}
          {loading && <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" />{ne ? "जवाफ तयार हुँदैछ…" : "Preparing a response…"}</div>}
          <div ref={bottomRef} />
        </div>
        {error && <div role="alert" className="border-t border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
        {!status?.enabled && <div className="border-t border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{ne ? "AI Call Bot चलाउन server मा स्वीकृत AI provider को URL, model र API key राखेर WLMS_CALL_BOT_ENABLED=true गर्नुपर्छ। अहिले कुनै बाह्य कल वा WhatsApp सन्देश पठाइँदैन।" : "An approved AI provider URL, model and API key must be configured on the server and WLMS_CALL_BOT_ENABLED=true. No external phone call or WhatsApp message is sent."}</div>}
        <div className="flex items-end gap-2 border-t border-slate-200 bg-white p-3 sm:p-4">
          <button onClick={listening ? () => recognitionRef.current?.stop?.() : startListening} disabled={loading || !status?.enabled} className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${listening ? "bg-rose-600 text-white" : "bg-slate-100 text-slate-700"} disabled:opacity-40`} aria-label={listening ? "Stop microphone" : "Start voice input"}>{listening ? <MicOff size={19} /> : <Mic size={19} />}</button>
          <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); send(); } }} rows={2} maxLength={1200} placeholder={ne ? "यहाँ लेख्नुहोस् वा माइक्रोफोन थिच्नुहोस्…" : "Type here or use the microphone…"} className="max-h-32 min-h-11 flex-1 resize-y rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" />
          <button onClick={send} disabled={!draft.trim() || loading || !status?.enabled} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white disabled:opacity-40" aria-label="Send message"><Send size={18} /></button>
        </div>
      </section>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" /><div><div className="text-sm font-semibold text-slate-900">{ne ? "सुरक्षा र गोपनीयता" : "Safety and privacy"}</div><p className="mt-1 text-xs leading-relaxed text-slate-500">{ne ? "यो in-app AI सहायक हो। कुराकानी transcript server मा भण्डारण हुँदैन।" : "This is an in-app AI assistant. Conversation transcripts are not stored on the server."}</p></div></div>
        <div className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4"><VolumeX className="mt-0.5 h-5 w-5 shrink-0 text-slate-600" /><div><div className="text-sm font-semibold text-slate-900">{ne ? "फोन कल र WhatsApp अलग छन्" : "Phone and WhatsApp are separate"}</div><p className="mt-1 text-xs leading-relaxed text-slate-500">{ne ? "अहिले यो app भित्रको आवाज सहायक हो; PSTN वा WhatsApp call provider जोडिएको छैन।" : "This is an in-app voice assistant; no PSTN or WhatsApp calling provider is connected."}</p></div></div>
      </div>
    </main>
  );
}
