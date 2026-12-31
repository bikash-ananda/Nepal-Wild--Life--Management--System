import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Camera, Loader2, LogOut, RefreshCw } from "lucide-react";
import { api } from "@/api/apiClient";
import PwaInstallPrompt from "@/components/PwaInstallPrompt";
import TalkButton from "@/components/cameras/TalkButton";
import WebRTCPlayer from "@/components/cameras/WebRTCPlayer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/lib/AuthContext";
import { useLanguage } from "@/lib/LanguageContext";
import { openCameraStream } from "@/lib/cameraStream";

const directions = [
  { direction: "Up", Icon: ArrowUp, position: "col-start-2 row-start-1" },
  { direction: "Left", Icon: ArrowLeft, position: "col-start-1 row-start-2" },
  { direction: "Right", Icon: ArrowRight, position: "col-start-3 row-start-2" },
  { direction: "Down", Icon: ArrowDown, position: "col-start-2 row-start-3" },
];
const automaticRetries = 3;

/** The camera owner app. It stays under /my-camera so an installed copy never leaves its own window. */
export default function MyCamera() {
  const { user, isLoadingAuth, logout } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const { pathname } = useLocation();
  const page = pathname.split("/")[2] || "";

  return <div className="flex min-h-[100dvh] flex-col bg-slate-50">
    <header className="flex items-center justify-between gap-3 bg-emerald-950 px-4 py-3 text-white">
      <span className="flex items-center gap-2 font-semibold"><Camera className="h-5 w-5" />{t("myCamera.title")}</span>
      <div className="flex items-center gap-1">
        <button type="button" lang={lang === "ne" ? "en" : "ne"} onClick={() => setLang(lang === "ne" ? "en" : "ne")} className="min-h-10 rounded-lg px-3 text-sm hover:bg-white/10">{lang === "ne" ? "English" : "नेपाली"}</button>
        {user && <button type="button" aria-label={t("myCamera.signOut")} title={t("myCamera.signOut")} onClick={() => void logout(false)} className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-white/10"><LogOut className="h-4 w-4" /></button>}
      </div>
    </header>
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col">
      {page === "invite" ? <AcceptInvite />
        : isLoadingAuth ? <Waiting />
        : user ? <OwnerCameras cameraId={page} />
        : <SignIn />}
    </main>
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
    <div className="space-y-2"><Label htmlFor="password">{t("myCamera.password")}</Label><Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} className="h-12 bg-white md:text-base" /></div>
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
    <div className="space-y-2"><Label htmlFor="new-password">{t("myCamera.password")}</Label><Input id="new-password" type="password" autoComplete="new-password" required minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} className="h-12 bg-white md:text-base" /></div>
  </PasswordForm>;
}

function OwnerCameras({ cameraId }) {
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
    <LiveCamera key={selected.id} camera={selected} />
  </>;

  return <div className="p-4">
    <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200 bg-white">{cameras.map((camera) => <li key={camera.id}>
      <Link to={`/my-camera/${camera.id}`} className="flex min-h-16 items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"><span className="min-w-0 truncate font-medium text-slate-900">{camera.name}</span>{camera.online === false && <span className="shrink-0 text-sm text-slate-500">{t("myCamera.offline")}</span>}</Link>
    </li>)}</ul>
    <PwaInstallPrompt inline />
  </div>;
}

function LiveCamera({ camera }) {
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  const [session, setSession] = useState(null);
  const [failure, setFailure] = useState("");
  const [talking, setTalking] = useState(false);
  const [moving, setMoving] = useState("");
  const [moveError, setMoveError] = useState("");
  const retries = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    setSession(null);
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

  const move = async (direction) => {
    setMoving(direction);
    setMoveError("");
    try { await api.cameras.dolynkPtz(camera.id, direction); }
    catch { setMoveError(t("myCamera.moveFailed")); }
    finally { setMoving(""); }
  };

  return <div className="pb-[max(1.5rem,env(safe-area-inset-bottom))]">
    <div className="aspect-video w-full bg-slate-950 sm:mt-4 sm:overflow-hidden sm:rounded-2xl">
      {failure ? <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-slate-200">
        <p role="alert" className="text-sm">{t(`myCamera.${failure}`)}</p>
        <Button variant="outline" onClick={() => { retries.current = 0; reconnect(); }} className="border-slate-600 bg-transparent text-white hover:bg-slate-800 hover:text-white"><RefreshCw className="mr-2 h-4 w-4" />{t("myCamera.tryAgain")}</Button>
      </div>
        : session ? <WebRTCPlayer key={session.token} whepEndpoint={session.whep_url} token={session.token} audioAvailable={session.audio_enabled === true} silenced={talking} onReady={() => { retries.current = 0; }} onError={() => setFailure("interrupted")} />
        : <div role="status" className="flex h-full flex-col items-center justify-center gap-2 text-slate-300"><Loader2 className="h-7 w-7 animate-spin" /><p className="text-sm">{t("camera.starting")}</p></div>}
    </div>
    <div className="px-4">
      <h1 className="mt-4 text-lg font-semibold text-slate-900">{camera.name}</h1>
      {camera.talk && failure !== "noAccess" && <div className="mt-4"><TalkButton cameraId={camera.id} onTalkingChange={setTalking} className="h-14 w-full text-base" /></div>}
      {camera.controls && failure !== "noAccess" && <div role="group" aria-label={t("myCamera.move")} className="mx-auto mt-6 grid w-56 grid-cols-3 grid-rows-3 gap-2">
        {directions.map(({ direction, Icon, position }) => <Button key={direction} type="button" variant="outline" aria-label={t(`myCamera.move${direction}`)} disabled={Boolean(moving)} onClick={() => void move(direction)} className={`h-16 w-full touch-manipulation bg-white ${position}`}>{moving === direction ? <Loader2 className="h-5 w-5 animate-spin" /> : <Icon className="h-6 w-6" />}</Button>)}
      </div>}
      {moveError && <p role="alert" className="mt-3 text-center text-sm text-red-700">{moveError}</p>}
      <PwaInstallPrompt inline />
    </div>
  </div>;
}
