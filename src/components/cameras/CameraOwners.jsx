import React, { useCallback, useEffect, useState } from "react";
import { Copy, Share2, UserPlus } from "lucide-react";
import { api } from "@/api/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";

export default function CameraOwners({ cameraId }) {
  const [owners, setOwners] = useState(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [invite, setInvite] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const load = useCallback(() => api.cameraOwners.list().then(setOwners).catch((cause) => {
    setOwners([]);
    setError(cause.message || "Could not load owners.");
  }), []);

  useEffect(() => { void load(); }, [load]);

  const run = async (action) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
    } catch (cause) { setError(cause.message || "The change could not be saved."); }
    finally { setBusy(false); }
  };

  const showInvite = (owner, path) => setInvite({ name: owner.full_name || owner.email, url: `${window.location.origin}${path}` });

  const create = (event) => {
    event.preventDefault();
    void run(async () => {
      const result = await api.cameraOwners.create({ camera_id: cameraId, full_name: name.trim(), email: email.trim() });
      showInvite(result.owner, result.invite_path);
      setName(""); setEmail(""); setAdding(false);
    });
  };

  const newInvite = (owner) => run(async () => showInvite(owner, (await api.cameraOwners.invite(owner.id)).invite_path));

  const remove = (owner) => {
    if (!window.confirm(`Remove ${owner.full_name || owner.email}'s access to this camera?`)) return;
    void run(() => api.cameraOwners.remove(cameraId, owner.id));
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invite.url);
      toast({ title: "Link copied" });
    } catch { setError("Could not copy automatically. Select the link and copy it."); }
  };

  const current = (owners || []).filter((owner) => owner.camera_ids.includes(cameraId));
  const available = (owners || []).filter((owner) => !owner.camera_ids.includes(cameraId) && owner.status === "active");

  return <section aria-label="Camera owners" className="mt-5 rounded-2xl border border-slate-200 bg-white p-5">
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-semibold text-slate-900">Owners</h2>
      {!adding && <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}><UserPlus className="mr-2 h-4 w-4" />Add owner</Button>}
    </div>

    {owners === null ? <p role="status" className="mt-3 text-sm text-slate-500">Loading owners…</p>
      : current.length ? <ul className="mt-3 divide-y divide-slate-100">{current.map((owner) => <li key={owner.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-800">{owner.full_name || owner.email}</p>
          <p className="truncate text-xs text-slate-500">{owner.email}{owner.status !== "active" ? " · Disabled" : owner.last_login_at ? "" : " · Has not signed in yet"}</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy || owner.status !== "active"} onClick={() => void newInvite(owner)}>New invite link</Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => remove(owner)} className="text-rose-700">Remove</Button>
        </div>
      </li>)}</ul>
      : <p className="mt-3 text-sm text-slate-500">No owner yet. Only administrators and people assigned to its site can see this camera.</p>}

    {invite && <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
      <p className="text-sm font-medium text-emerald-950">Send this link to {invite.name}</p>
      <p className="mt-1 text-xs text-emerald-900">It works once, for 7 days. They choose their password when they open it.</p>
      <Input readOnly aria-label="Invite link" value={invite.url} onFocus={(event) => event.target.select()} className="mt-3 bg-white" />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => void copy()}><Copy className="mr-2 h-4 w-4" />Copy link</Button>
        {navigator.share && <Button type="button" size="sm" variant="outline" onClick={() => navigator.share({ url: invite.url }).catch(() => {})}><Share2 className="mr-2 h-4 w-4" />Share</Button>}
        <Button type="button" size="sm" variant="ghost" onClick={() => setInvite(null)}>Done</Button>
      </div>
    </div>}

    {adding && <div className="mt-3 space-y-4 rounded-xl bg-slate-50 p-4">
      {available.length > 0 && <div className="space-y-2">
        <Label htmlFor="existing-owner">Existing owner</Label>
        <Select value="" onValueChange={(id) => void run(async () => { await api.cameraOwners.assign(cameraId, id); setAdding(false); })} disabled={busy}>
          <SelectTrigger id="existing-owner" className="bg-white"><SelectValue placeholder="Choose an owner" /></SelectTrigger>
          <SelectContent>{available.map((owner) => <SelectItem key={owner.id} value={owner.id}>{owner.full_name || owner.email}</SelectItem>)}</SelectContent>
        </Select>
        <p className="pt-2 text-sm text-slate-500">Or invite someone new:</p>
      </div>}
      <form onSubmit={create} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2"><Label htmlFor="owner-name">Name</Label><Input id="owner-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} autoComplete="off" className="bg-white" /></div>
        <div className="space-y-2"><Label htmlFor="owner-email">Email</Label><Input id="owner-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} autoComplete="off" className="bg-white" /></div>
        <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Create invite link"}</Button><Button type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button></div>
      </form>
    </div>}
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
  </section>;
}
