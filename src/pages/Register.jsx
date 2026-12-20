import React, { useState } from "react";
import { Link } from "react-router-dom";
import { UserPlus, Loader2, CheckCircle2 } from "lucide-react";
import AuthLayout from "@/components/AuthLayout";
import { api } from "@/api/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function Register() {
  const [form, setForm] = useState({ full_name: "", email: "", role: "user", password: "", confirm_password: "" });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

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
      await api.auth.register({
        full_name: form.full_name.trim(),
        email: form.email.trim().toLowerCase(),
        role: form.role,
        password: form.password,
      });
      setSubmitted(true);
    } catch (cause) {
      setError(cause.message || "Could not submit your registration.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      icon={UserPlus}
      title={submitted ? "Registration submitted" : "Create a WLMS account"}
      subtitle={submitted ? "Your account is waiting for administrator approval." : "For farmers, citizens, researchers and other users"}
      footer={<><span>Already have an account?</span> <Link to="/login" className="text-primary font-medium hover:underline">Log in</Link></>}
    >
      {submitted ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm leading-6 text-emerald-950">
          <CheckCircle2 className="mb-2 h-6 w-6 text-emerald-700" />
          Your registration has been received. No citizenship card, identity document, SMS or paid WhatsApp OTP is required. A WLMS Super Admin will review and activate your account.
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
              <option value="user">User (Farmer / Citizen / Other)</option>
              <option value="researcher">Researcher</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Email address</Label>
            <Input id="email" type="email" autoComplete="email" value={form.email} onChange={(event) => update("email", event.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Password (at least 12 characters)</Label>
            <Input id="password" type="password" autoComplete="new-password" value={form.password} onChange={(event) => update("password", event.target.value)} minLength={12} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm_password">Confirm password</Label>
            <Input id="confirm_password" type="password" autoComplete="new-password" value={form.confirm_password} onChange={(event) => update("confirm_password", event.target.value)} minLength={12} required />
          </div>
          <p className="text-xs leading-5 text-muted-foreground">User and Researcher accounts can register here for free. Both remain pending until reviewed by a WLMS Super Admin. Super Admin accounts can only be created by an existing administrator. No citizenship number or identity-document upload is requested. Email is used for account contact; email OTP is not currently enabled.</p>
          <Button type="submit" className="h-12 w-full" disabled={loading}>
            {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Submitting…</> : "Create account"}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
