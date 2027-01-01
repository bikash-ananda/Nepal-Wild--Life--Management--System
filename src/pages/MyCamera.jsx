import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2, RefreshCw } from "lucide-react";
import { api } from "@/api/apiClient";
import PwaInstallPrompt from "@/components/PwaInstallPrompt";
import CameraSnapshot from "@/components/cameras/CameraSnapshot";
import MovePad from "@/components/cameras/MovePad";
import TalkButton from "@/components/cameras/TalkButton";
import WebRTCPlayer from "@/components/cameras/WebRTCPlayer";
import { Button } from "@/components/ui/button";
import PasswordInput from "@/components/PasswordInput";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/LanguageContext";
import { openCameraStream } from "@/lib/cameraStream";
import { useMyCameraName } from "@/lib/myCameraName";

const automaticRetries = 3;
const footerButton = "min-h-11 touch-manipulation select-none rounded-lg px-4 active:bg-slate-200";

/** The camera owner app. It stays under /my-camera so an installed copy never leaves its own window. */
export default function MyCamera() {
  const { user, isLoadingAuth, logout } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const { pathname } = useLocation();
  const page = pathname.split("/")[2] || "";
  const appName = useMyCameraName();

  return <div className="flex min-h-[100dvh] flex-col bg-slate-50 [-webkit-tap-highlight-color:transparent]">
    <header className="bg-emerald-950 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] text-white">
      <p className="truncate py-3 text-lg font-semibold">{appName}</p>
    </header>
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col">
      {page === "invite" ? <AcceptInvite />
        : isLoadingAuth ? <Waiting />
        : user ? <OwnerCameras cameraId={page} appName={appName} />
        : <SignIn />}
    </main>
    <footer className="flex justify-center gap-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 text-sm text-slate-500">
      <button type="button" lang={lang === "ne" ? "en" : "ne"} onClick={() => setLang(lang === "ne" ? "en" : "ne")} className={footerButton}>{lang === "ne" ? "English" : "नेपाली"}</button>
      {user && <button type="button" onClick={() => void logout(false)} className={footerButton}>{t("myCamera.signOut")}</button>}
    </footer>
  </div>;
}

function Waiting() {
  const { t } = useLanguage();
  return <div role="status" aria-label={t("myCamera.loading")} className="flex flex-1 items-center justify-center py-20"><Loader2 className="h-7 w-7 animate-spin text-emerald-700" /></div>;
}

function Notice({ title, children }) {
  return <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center"><p className="text-slate-700">{title}</p>{children}</div>;
}

function PasswordForm({ title, description, error, submitLabel, onSubmit, children }) {
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try { await onSubmit(); } finally { setBusy(false); }
  };
  return <form onSubmit={submit} className="mx-auto w-full max-w-sm space-y-4 px-5 py-10">
    <div><h1 className="text-2xl font-semibold text-slate-900">{title}</h1>{description && <p className="mt-1 text-sm text-slate-600">{description}</p>}</div>
    {children}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <Button type="submit" disabled={busy} className="h-12 w-full bg-emerald-700 text-base hover:bg-emerald-800">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{submitLabel}</Button>
  </form>;
}

function SignIn() {
  const { checkUserAuth } = useAuth();
  const { t } = useLanguage();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const signIn = async () => {
    setError("");
    try {
      await api.auth.loginViaEmailPassword(email.trim(), password);
      await checkUserAuth();
    } catch (cause) { setError(cause.status === 401 ? t("myCamera.wrongPassword") : cause.status ? cause.message : t("myCamera.noInternet")); }
  };

  return <PasswordForm title={t("myCamera.signIn")} error={error} submitLabel={t("myCamera.signIn")} onSubmit={signIn}>
    <div className="space-y-2"><Label htmlFor="email">{t("myCamera.email")}</Label><Input id="email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className="h-12 bg-white md:text-base" /></div>
    <div className="space-y-2"><Label htmlFor="password">{t("myCamera.password")}</Label><PasswordInput id="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="h-12 bg-white md:text-base" /></div>
    <p className="text-sm text-slate-600">{t("myCamera.forgot")}</p>
  </PasswordForm>;
}

function AcceptInvite() {
  const { user, checkUserAuth } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const accept = async () => {
    setError("");
    try {
      await api.auth.acceptInvite(hash.slice(1), password);
      await checkUserAuth();
      navigate("/my-camera", { replace: true });
    } catch (cause) { setError(cause.status === 400 ? t("myCamera.inviteInvalid") : cause.status ? cause.message : t("myCamera.noInternet")); }
  };

  return <PasswordForm title={t("myCamera.choosePassword")} description={t("myCamera.choosePasswordHelp")} error={error} submitLabel={t("myCamera.continue")} onSubmit={accept}>
    {user && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{t("myCamera.replacesSession", { name: user.full_name || user.email })}</p>}
    <div className="space-y-2"><Label htmlFor="new-password">{t("myCamera.password")}</Label><PasswordInput id="new-password" autoComplete="new-password" required minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} className="h-12 bg-white md:text-base" /></div>
  </PasswordForm>;
}

function OwnerCameras({ cameraId, appName }) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [cameras, setCameras] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    api.cameras.mine().then(setCameras).catch(() => setFailed(true));
  }, []);

  useEffect(() => { if (user.role === "camera_owner") load(); }, [load, user.role]);

  if (user.role !== "camera_owner") return <Notice title={t("myCamera.otherAccount")}><Button asChild variant="outline"><a href="/cameras">{t("myCamera.openWlms")}</a></Button></Notice>;
  if (failed) return <Notice title={t("myCamera.noInternet")}><Button variant="outline" onClick={load}><RefreshCw className="mr-2 h-4 w-4" />{t("myCamera.tryAgain")}</Button></Notice>;
  if (!cameras) return <Waiting />;
  if (!cameras.length) return <Notice title={t("myCamera.none")}><Button variant="outline" onClick={load}><RefreshCw className="mr-2 h-4 w-4" />{t("myCamera.tryAgain")}</Button></Notice>;

  const selected = cameras.length === 1 ? cameras[0] : cameras.find((camera) => camera.id === cameraId);
  if (selected) return <>
    {cameras.length > 1 && <Link to="/my-camera" className="flex min-h-11 items-center gap-2 px-4 text-sm text-slate-700"><ArrowLeft className="h-4 w-4" />{t("myCamera.all")}</Link>}
    <LiveCamera key={selected.id} camera={selected} appName={appName} />
  </>;

  return <div className="p-4">
    <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">{cameras.map((camera) => <li key={camera.id}>
      <Link to={`/my-camera/${camera.id}`} className="flex items-center gap-3 p-3 active:bg-slate-100"><span className="relative aspect-video w-28 shrink-0 overflow-hidden rounded-lg bg-slate-900"><CameraSnapshot cameraId={camera.id} takenAt={camera.snapshot_at} className="h-full w-full object-cover" /></span><span className="min-w-0 flex-1 truncate font-medium text-slate-900">{camera.name}</span>{camera.online === false && <span className="shrink-0 text-sm text-slate-500">{t("myCamera.offline")}</span>}</Link>
    </li>)}</ul>
    <PwaInstallPrompt inline name={appName} />
  </div>;
}

function LiveCamera({ camera, appName }) {
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  const [session, setSession] = useState(null);
  const [failure, setFailure] = useState("");
  const [talking, setTalking] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [hasSnapshot, setHasSnapshot] = useState(Boolean(camera.snapshot_at));
  const retries = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    setSession(null);
    setPlaying(false);
    setFailure("");
    openCameraStream(camera.id, controller.signal)
      .then((next) => { if (!controller.signal.aborted) setSession(next); })
      .catch((cause) => { if (!controller.signal.aborted) setFailure(!cause.status && cause instanceof TypeError ? "noInternet" : cause.status === 503 ? "busy" : cause.status === 403 ? "noAccess" : "noVideo"); });
    return () => controller.abort();
  }, [camera.id, attempt]);

  const reconnect = useCallback(() => setAttempt((value) => value + 1), []);

  // Phones drop video when the app is in the background, so recover without asking.
  useEffect(() => {
    if (!failure) return undefined;
    const onVisible = () => { if (!document.hidden) { retries.current = 0; reconnect(); } };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    let timer;
    if (failure === "interrupted" && !document.hidden && retries.current < automaticRetries) {
      retries.current += 1;
      timer = setTimeout(reconnect, 2000);
    }
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
      clearTimeout(timer);
    };
  }, [failure, reconnect]);

  // Stays behind the video, so the live picture fades in over the saved one.
  const starting = <div role={playing ? undefined : "status"} aria-label={playing ? undefined : t("camera.starting")} className="absolute inset-0 overflow-hidden">
    {hasSnapshot ? <CameraSnapshot cameraId={camera.id} takenAt={camera.snapshot_at} onMissing={() => setHasSnapshot(false)} className={`h-full w-full scale-110 object-cover blur-md ${playing ? "" : "motion-safe:animate-pulse"}`} />
      : !playing && <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-300"><Loader2 className="h-7 w-7 animate-spin" /><p className="text-sm">{t("camera.starting")}</p></div>}
  </div>;

  return <div className="flex flex-1 flex-col [@media(orientation:landscape)_and_(max-height:500px)]:flex-row">
    <div className="relative aspect-video w-full shrink-0 overflow-hidden bg-slate-950 sm:mt-4 sm:rounded-2xl [@media(orientation:landscape)_and_(max-height:500px)]:mt-0 [@media(orientation:landscape)_and_(max-height:500px)]:w-3/5 [@media(orientation:landscape)_and_(max-height:500px)]:self-start">
      {failure ? <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-slate-200">
        <p role="alert" className="text-sm">{t(`myCamera.${failure}`)}</p>
        <Button variant="outline" onClick={() => { retries.current = 0; reconnect(); }} className="h-11 border-slate-600 bg-transparent text-white hover:bg-slate-800 hover:text-white"><RefreshCw className="mr-2 h-4 w-4" />{t("myCamera.tryAgain")}</Button>
      </div>
        : <>{starting}{session && <WebRTCPlayer key={session.token} whepEndpoint={session.whep_url} token={session.token} audioAvailable={session.audio_enabled === true} silenced={talking} transparent onReady={() => { retries.current = 0; setPlaying(true); }} onError={() => setFailure("interrupted")} />}</>}
    </div>
    <div className="flex flex-1 flex-col px-4 pt-4 [@media(max-height:600px)]:pt-2">
      <h1 className="truncate text-lg font-semibold text-slate-900">{camera.name}</h1>
      {camera.controls && failure !== "noAccess" && <div className="flex flex-1 items-center justify-center py-5 [@media(max-height:600px)]:py-2"><MovePad cameraId={camera.id} /></div>}
      {camera.talk && failure !== "noAccess" && <TalkButton cameraId={camera.id} onTalkingChange={setTalking} className="h-16 w-full rounded-2xl text-lg" />}
      <PwaInstallPrompt inline name={appName} />
    </div>
  </div>;
}
