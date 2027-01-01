import React, { useEffect, useState } from "react";
import { api } from "@/api/apiClient";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";

export default function AppNameDialog({ open, onOpenChange }) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    if (!open) return undefined;
    let current = true;
    setError("");
    setBusy(true);
    api.myCameraApp.get()
      .then((app) => { if (current) { setName(app.name); setBusy(false); } })
      .catch((cause) => { if (current) setError(cause.message || "Could not load the app name."); });
    return () => { current = false; };
  }, [open]);

  const save = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const saved = await api.myCameraApp.rename(name);
      toast({ title: `The app is now called ${saved.name || "My Camera"}` });
      onOpenChange(false);
    } catch (cause) { setError(cause.message || "Could not save the app name."); }
    finally { setBusy(false); }
  };

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-md">
      <DialogHeader><DialogTitle>App name</DialogTitle><DialogDescription>Camera owners see this name in their app and under its icon.</DialogDescription></DialogHeader>
      <form onSubmit={save} className="space-y-4">
        <div className="space-y-2"><Label htmlFor="app-name">Name</Label><Input id="app-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={30} autoComplete="off" placeholder="My Camera" /><p className="text-xs text-slate-500">Phones may shorten names over about 12 letters. People who already installed the app may need to reinstall it to see the new name under the icon.</p></div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <DialogFooter className="gap-2 sm:gap-0"><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={busy}>Save</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
