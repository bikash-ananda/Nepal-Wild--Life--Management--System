import React, { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Loader2, MailCheck } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import { api } from "@/api/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function VerifyEmail() {
  const [token] = useState(() => new URLSearchParams(window.location.search).get("token") || "");
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState(token ? "ready" : "missing");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const verify = async () => {
    if (!token || loading) return;
    setLoading(true);
    setMessage("");
    window.history.replaceState(null, "", "/verify-email");
    try {
      await api.auth.verifyEmail(token);
      setStatus("verified");
    } catch (error) {
      setStatus("invalid");
      setMessage(error.message || "This link is invalid or expired.");
    } finally {
      setLoading(false);
    }
  };

  const resend = async (event) => {
    event.preventDefault();
    if (loading || !email.trim()) return;
    setLoading(true);
    setMessage("");
    try {
      await api.auth.resendVerification(email.trim().toLowerCase());
      setStatus("resent");
      setMessage("If the account is waiting for verification, a new link has been sent. / खाता प्रमाणिकरण पर्खिरहेको छ भने नयाँ लिंक पठाइएको छ।");
    } catch (error) {
      setStatus("invalid");
      setMessage(error.message || "Could not resend the verification email.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      icon={MailCheck}
      title="Verify your email / इमेल प्रमाणित गर्नुहोस्"
      subtitle="Confirm your email to activate your WLMS account. / WLMS खाता सक्रिय गर्न इमेल पुष्टि गर्नुहोस्।"
      footer={<><span>Already verified?</span> <Link to="/login" className="text-primary font-medium hover:underline">Log in</Link></>}
    >
      <div className="space-y-4" aria-live="polite">
        {status === "ready" && <>
          <p className="text-sm leading-6 text-slate-600">This one-time link expires after 24 hours. / यो एकपटक प्रयोग हुने लिंक २४ घण्टापछि समाप्त हुन्छ।</p>
          <Button type="button" onClick={verify} disabled={loading} className="h-12 w-full">
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Verifying…</> : "Verify email / इमेल प्रमाणित गर्नुहोस्"}
          </Button>
        </>}

        {status === "verified" && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm leading-6 text-emerald-950">
          <CheckCircle2 className="mb-2 h-6 w-6 text-emerald-700" />
          <p>Your email is verified and your WLMS account is active. / तपाईंको इमेल प्रमाणित भयो र WLMS खाता सक्रिय छ।</p>
          <Link to="/login" className="mt-4 inline-flex font-semibold text-emerald-800 hover:underline">Continue to login / लगइन गर्नुहोस्</Link>
        </div>}

        {message && status !== "verified" && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{message}</p>}
        {["missing", "invalid", "resent"].includes(status) && <form onSubmit={resend} className="space-y-3">
          <p className="text-sm text-slate-600">Request a fresh link / नयाँ लिंक माग्नुहोस्</p>
          <div className="space-y-2">
            <Label htmlFor="verification-email">Email address / इमेल ठेगाना</Label>
            <Input id="verification-email" type="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </div>
          <Button type="submit" variant="outline" disabled={loading} className="w-full">
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Sending…</> : "Resend verification / प्रमाणिकरण फेरि पठाउनुहोस्"}
          </Button>
        </form>}
      </div>
    </AuthLayout>
  );
}
