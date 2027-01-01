import React, { useState } from "react";
import { Link } from "react-router-dom";
import { UserPlus, Loader2, CheckCircle2 } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import { api } from "@/api/apiClient";
import { Button } from "@/components/ui/button";
import PasswordInput from "@/components/PasswordInput";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function Register() {
  const [form, setForm] = useState({ full_name: "", email: "", role: "farmer", password: "", confirm_password: "" });
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [resendMessage, setResendMessage] = useState("");

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (form.password.length < 12) {
      setError("Password must contain at least 12 characters.");
      return;
    }
    if (form.password !== form.confirm_password) {
      setError("The passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const email = form.email.trim().toLowerCase();
      await api.auth.register({
        full_name: form.full_name.trim(),
        email,
        role: form.role,
        password: form.password,
      });
      setSubmittedEmail(email);
      setSubmitted(true);
    } catch (cause) {
      setError(cause.message || "Could not submit your registration.");
    } finally {
      setLoading(false);
    }
  };

  const resendVerification = async () => {
    if (!submittedEmail || resending) return;
    setResending(true);
    setError("");
    setResendMessage("");
    try {
      await api.auth.resendVerification(submittedEmail);
      setResendMessage("If this account is waiting for verification, a new link has been sent. Check your inbox and spam folder. / यो खाता प्रमाणित हुन बाँकी छ भने नयाँ लिंक पठाइएको छ। Inbox र spam folder जाँच गर्नुहोस्।");
    } catch (cause) {
      setError(cause.message || "Could not resend the verification email.");
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout
      icon={UserPlus}
      title={submitted ? "Verify your email / इमेल प्रमाणित गर्नुहोस्" : "Create a WLMS account / WLMS खाता खोल्नुहोस्"}
      subtitle={submitted ? "Use the link sent to your email to activate your account." : "Choose Farmer or Researcher. / किसान वा अनुसन्धानकर्ता छान्नुहोस्।"}
      footer={<><span>Already have an account?</span> <Link to="/login" className="text-primary font-medium hover:underline">Log in</Link></>}
    >
      {submitted ? (
        <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm leading-6 text-emerald-950" aria-live="polite">
          <CheckCircle2 className="h-6 w-6 text-emerald-700" />
          <p>If this email is eligible, a one-time verification link was sent to <strong>{submittedEmail}</strong>. Open it within 24 hours to activate your account.</p>
          <p>यो इमेलमा खाता बनाउन मिल्ने भए एकपटक प्रयोग हुने प्रमाणिकरण लिंक पठाइएको छ। खाता सक्रिय गर्न २४ घण्टाभित्र खोल्नुहोस्।</p>
          <p>No citizenship card, identity document, SMS, or paid OTP is required. / नागरिकता, परिचयपत्र, SMS वा पैसा लाग्ने OTP चाहिँदैन।</p>
          {error && <div role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
          {resendMessage && <p role="status" className="text-sm">{resendMessage}</p>}
          <Button type="button" variant="outline" onClick={resendVerification} disabled={resending}>
            {resending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Sending…</> : "Resend verification email / प्रमाणिकरण इमेल फेरि पठाउनुहोस्"}
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <div role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
          <div className="space-y-2">
            <Label htmlFor="full_name">Full name</Label>
            <Input id="full_name" autoComplete="name" value={form.full_name} onChange={(event) => update("full_name", event.target.value)} required maxLength={120} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="role">Account type</Label>
            <select id="role" value={form.role} onChange={(event) => update("role", event.target.value)} className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
              <option value="farmer">Farmer / किसान</option>
              <option value="researcher">Researcher / अनुसन्धानकर्ता</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Email address</Label>
            <Input id="email" type="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" value={form.email} onChange={(event) => update("email", event.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Password (at least 12 characters)</Label>
            <PasswordInput id="password" autoComplete="new-password" value={form.password} onChange={(event) => update("password", event.target.value)} minLength={12} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm_password">Confirm password</Label>
            <PasswordInput id="confirm_password" autoComplete="new-password" value={form.confirm_password} onChange={(event) => update("confirm_password", event.target.value)} minLength={12} required />
          </div>
          <p className="text-xs leading-5 text-muted-foreground">Farmer and Researcher accounts activate after email verification. A farmer may need a WLMS administrator to assign the correct site before accessing private site records or alerts. Super Admin accounts cannot self-register. / किसान र अनुसन्धानकर्ताको खाता इमेल प्रमाणित भएपछि सक्रिय हुन्छ। निजी साइट विवरण वा सूचना प्रयोग गर्न किसानलाई सही साइट तोक्न WLMS प्रशासक आवश्यक पर्न सक्छ। Super Admin खाता आफैँ बनाउन मिल्दैन।</p>
          <Button type="submit" className="h-12 w-full" disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Submitting…</> : "Create account"}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
