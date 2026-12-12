import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/api/apiClient";
import { useLanguage } from "@/lib/LanguageContext";

const CHANNELS = [
  { key: "in_app", label: "In-app safety inbox", description: "WLMS notices shown inside your account.", required: true },
  { key: "push", label: "Push notifications", description: "Browser or installed-app notifications; device permission is separate." },
  { key: "audible", label: "Audible alerts", description: "Sound alerts where the operating system permits them." },
  { key: "app_call", label: "WLMS internet voice calls", description: "Allow other WLMS users to call you over the internet while the app is connected. This is separate from automated phone calls." },
  { key: "sms", label: "SMS messages", description: "Requires a verified mobile number and an enabled Nepal SMS provider." },
  { key: "whatsapp_message", label: "WhatsApp messages", description: "Requires separate opt-in and an approved WhatsApp Business provider." },
  { key: "voice_call", label: "Automated voice calls", description: "Requires a verified number and an enabled Nepal-supported telephony provider." },
];

const POLICY_VERSION = "wlms-emergency-v1";

export default function EmergencyOnboarding() {
  const navigate = useNavigate();
  const { lang, setLang } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [providerCapabilities, setProviderCapabilities] = useState({});
  const [phone, setPhone] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);
  const [emergencyPolicyAcknowledged, setEmergencyPolicyAcknowledged] = useState(false);
  const [consents, setConsents] = useState({ in_app: true, push: false, audible: false, app_call: false, sms: false, whatsapp_message: false, voice_call: false });
  const [quietEnabled, setQuietEnabled] = useState(false);
  const [quietStart, setQuietStart] = useState("22:00");
  const [quietEnd, setQuietEnd] = useState("06:00");

  const isNepali = lang === "ne";

  useEffect(() => {
    let active = true;
    api.emergencyCommunication.setup()
      .then((data) => {
        if (!active) return;
        setProviderCapabilities(data.providerCapabilities || {});
        const primary = (data.contacts || []).find((contact) => contact.contact_type === "primary");
        if (primary?.phone_e164) setPhone(primary.phone_e164);
        if (data.profile) {
          setTermsAccepted(true);
          setPrivacyAcknowledged(true);
          setEmergencyPolicyAcknowledged(true);
          setConsents(Object.fromEntries(CHANNELS.map(({ key }) => [key, Boolean((data.consents || []).find((item) => item.channel === key)?.consented)])));
          setQuietEnabled(Boolean(data.profile.quiet_hours_enabled));
          setQuietStart(String(data.profile.quiet_hours_start || "22:00").slice(0, 5));
          setQuietEnd(String(data.profile.quiet_hours_end || "06:00").slice(0, 5));
          if (data.profile.preferred_language) setLang(data.profile.preferred_language);
        }
      })
      .catch((err) => setError(err.message || "Could not load emergency communication settings."))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [setLang]);

  const updateConsent = (key, checked) => {
    setConsents((current) => ({ ...current, [key]: checked }));
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    setSaving(true);
    try {
      const result = await api.emergencyCommunication.saveSetup({
        policyVersion: POLICY_VERSION,
        termsAccepted,
        privacyAcknowledged,
        emergencyPolicyAcknowledged,
        primaryPhone: phone,
        language: lang,
        consents,
        quietHours: { enabled: quietEnabled, start: quietStart, end: quietEnd },
      });
      setNotice(result.message || "Preferences saved.");
      window.dispatchEvent(new Event("wlms-call-consent-updated"));
      window.setTimeout(() => navigate("/", { replace: true }), 1600);
    } catch (err) {
      setError(err.message || "Could not save your preferences.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <main className="mx-auto max-w-3xl p-6" role="status">Loading emergency communication setup…</main>;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="rounded-2xl bg-slate-900 p-6 text-white shadow-lg sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">WLMS · Life-safety setup</p>
              <h1 className="mt-3 text-2xl font-bold sm:text-3xl">{isNepali ? "आपत्कालीन सञ्चार सेटअप" : "Emergency communication setup"}</h1>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-300">
                {isNepali
                  ? "आपत्कालीन सूचना कुन माध्यमबाट प्राप्त गर्ने भन्ने कुरा तपाईं आफैँले चयन गर्नुहोस्। कुनै बाह्य माध्यम तपाईंको छुट्टै सहमतिबिना प्रयोग गरिने छैन।"
                  : "Choose how WLMS may contact you about safety events. No external channel is enabled without your separate consent."}
              </p>
            </div>
            <div className="flex shrink-0 rounded-lg border border-slate-700 p-1 text-xs">
              <button type="button" onClick={() => setLang("ne")} className={`rounded-md px-3 py-2 ${isNepali ? "bg-emerald-500 text-white" : "text-slate-300"}`}>नेपाली</button>
              <button type="button" onClick={() => setLang("en")} className={`rounded-md px-3 py-2 ${!isNepali ? "bg-emerald-500 text-white" : "text-slate-300"}`}>English</button>
            </div>
          </div>
        </header>

        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>}
        {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</div>}

        <form onSubmit={submit} className="space-y-5">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900">{isNepali ? "१. नीति र गोपनीयता" : "1. Policies and privacy"}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {isNepali
                ? "WLMS ले तपाईंको खाता, सम्पर्क नम्बर, सहमति र सञ्चार डेलिभरीको स्थिति सुरक्षित राख्नेछ। आपत्कालीन सम्पर्कको उद्देश्य, सीमितता र डेटा प्रयोग बुझेर मात्र स्वीकार गर्नुहोस्।"
                : "WLMS stores your account, contact number, consent choices and delivery status. Review the purpose, limitations and data use before accepting."}
            </p>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold text-emerald-700">
              <a href="https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/blob/feat/wlms-dba-agent-foundation/docs/TERMS_AND_CONDITIONS_DRAFT.md" target="_blank" rel="noreferrer" className="underline underline-offset-4">{isNepali ? "Terms & Conditions (मस्यौदा)" : "Terms & Conditions (draft)"}</a>
              <a href="https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/blob/feat/wlms-dba-agent-foundation/docs/PRIVACY_NOTICE_DRAFT.md" target="_blank" rel="noreferrer" className="underline underline-offset-4">{isNepali ? "Privacy Notice (मस्यौदा)" : "Privacy Notice (draft)"}</a>
              <a href="https://github.com/bikash-ananda/Nepal-Wild--Life--Management--System/blob/feat/wlms-dba-agent-foundation/docs/EMERGENCY_COMMUNICATION_USER_NOTICE.md" target="_blank" rel="noreferrer" className="underline underline-offset-4">{isNepali ? "Emergency Alert Policy (मस्यौदा)" : "Emergency Alert Policy (draft)"}</a>
            </div>
            <p className="mt-2 text-xs text-slate-500">{isNepali ? "यी प्रारम्भिक मस्यौदा हुन्; उत्पादनमा सक्रिय गर्नुअघि अन्तिम कानुनी तथा गोपनीयता समीक्षा आवश्यक छ।" : "These are initial drafts; final legal and privacy review is required before production activation."}</p>
            <div className="mt-4 space-y-3">
              <label className="flex items-start gap-3 text-sm text-slate-800">
                <input required type="checkbox" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} className="mt-1 h-4 w-4 accent-emerald-700" />
                <span>{isNepali ? "Terms & Conditions पढेर स्वीकार गर्छु।" : "I have read and accept the Terms & Conditions."}</span>
              </label>
              <label className="flex items-start gap-3 text-sm text-slate-800">
                <input required type="checkbox" checked={privacyAcknowledged} onChange={(e) => setPrivacyAcknowledged(e.target.checked)} className="mt-1 h-4 w-4 accent-emerald-700" />
                <span>{isNepali ? "Privacy Notice र व्यक्तिगत विवरणको प्रयोग बुझेँ।" : "I acknowledge the Privacy Notice and understand how personal data is used."}</span>
              </label>
              <label className="flex items-start gap-3 text-sm text-slate-800">
                <input required type="checkbox" checked={emergencyPolicyAcknowledged} onChange={(e) => setEmergencyPolicyAcknowledged(e.target.checked)} className="mt-1 h-4 w-4 accent-emerald-700" />
                <span>{isNepali ? "आपत्कालीन Alert को सीमा बुझेँ; App install हुँदा मात्र सन्देश वा फोन पुग्ने ग्यारेन्टी हुँदैन।" : "I understand emergency alert limitations; installation alone cannot guarantee message or call delivery."}</span>
              </label>
            </div>
            <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-900">
              {isNepali
                ? "WLMS ले DND, बन्द फोन, Force Stop, अनुमति हटाइएको अवस्था, नेटवर्क अवरोध वा Provider failure पार गर्न सक्दैन। WLMS सूचना प्रणाली हो, सरकारी आपत्कालीन सेवाको विकल्प होइन।"
                : "WLMS cannot bypass DND, powered-off devices, force-stop, revoked permissions, network loss or provider outages. WLMS alerts do not replace official emergency services."}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900">{isNepali ? "२. प्राथमिक मोबाइल नम्बर" : "2. Primary mobile number"}</h2>
            <label className="mt-4 block text-sm font-medium text-slate-700" htmlFor="primary-phone">{isNepali ? "नेपालको मोबाइल नम्बर" : "Nepal mobile number"}</label>
            <input id="primary-phone" type="tel" autoComplete="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+977 98XXXXXXXX" className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-base outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" />
            <p className="mt-2 text-xs text-slate-500">{isNepali ? "नम्बर दर्ता गर्दा मात्र प्रमाणित हुँदैन। OTP verification provider जडान भएपछि छुट्टै प्रमाणित गरिनेछ।" : "Saving a number does not verify it. OTP verification will be a separate step after a provider is configured."}</p>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900">{isNepali ? "३. सञ्चार माध्यमका छुट्टाछुट्टै सहमति" : "3. Separate channel consent"}</h2>
            <p className="mt-2 text-sm text-slate-500">{isNepali ? "तपाईंले नछानेको माध्यम स्वतः सक्षम हुँदैन।" : "Channels you do not select remain disabled."}</p>
            <div className="mt-4 divide-y divide-slate-100">
              {CHANNELS.map((channel) => (
                <label key={channel.key} className="flex items-start gap-3 py-4">
                  <input type="checkbox" checked={Boolean(consents[channel.key])} disabled={channel.required} onChange={(e) => updateConsent(channel.key, e.target.checked)} className="mt-1 h-4 w-4 accent-emerald-700" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-900">{channel.label}{channel.required ? " · Required" : ""}</span>
                    <span className="mt-1 block text-xs leading-5 text-slate-500">{channel.description}</span>
                    {channel.key !== "in_app" && <span className="mt-1 block text-[11px] text-slate-400">Provider status: {String(providerCapabilities[channel.key] || "not tested").replaceAll("_", " ")}</span>}
                  </span>
                </label>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900">{isNepali ? "४. भाषा र शान्त समय" : "4. Language and quiet hours"}</h2>
            <label className="mt-4 flex items-center gap-3 text-sm text-slate-800">
              <input type="checkbox" checked={quietEnabled} onChange={(e) => setQuietEnabled(e.target.checked)} className="h-4 w-4 accent-emerald-700" />
              {isNepali ? "सामान्य सूचनाका लागि शान्त समय प्रयोग गर्ने" : "Use quiet hours for routine notifications"}
            </label>
            {quietEnabled && <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="text-xs text-slate-600">{isNepali ? "सुरु" : "Start"}<input type="time" value={quietStart} onChange={(e) => setQuietStart(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm" /></label>
              <label className="text-xs text-slate-600">{isNepali ? "समाप्त" : "End"}<input type="time" value={quietEnd} onChange={(e) => setQuietEnd(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm" /></label>
            </div>}
            <p className="mt-3 text-xs leading-5 text-slate-500">{isNepali ? "Quiet hours ले routine सूचनालाई मात्र असर गर्छ। जीवन सुरक्षासम्बन्धी alert मा लागू हुने नीति छुट्टै हुनेछ; OS ले रोक्न सक्ने अवस्था भने रहन्छ।" : "Quiet hours apply to routine notices only. A separate life-safety policy governs urgent alerts, subject to operating-system restrictions."}</p>
          </section>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-500">{isNepali ? "यी प्राथमिकताहरू पछि पनि Emergency Communication पेजबाट परिवर्तन गर्न सक्नुहुन्छ।" : "You can update these preferences later from Emergency Communication."}</p>
            <button type="submit" disabled={saving || !termsAccepted || !privacyAcknowledged || !emergencyPolicyAcknowledged} className="rounded-xl bg-emerald-700 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">
              {saving ? (isNepali ? "सुरक्षित गर्दै…" : "Saving…") : (isNepali ? "सहमति सुरक्षित गर्नुहोस्" : "Save preferences")}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
