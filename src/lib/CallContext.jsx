import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Phone, PhoneOff, Mic, MicOff, X } from "lucide-react";
import { api } from "@/api/apiClient";
import { useAuth } from "@/lib/AuthContext";

const CallContext = createContext(null);

export function CallProvider({ children }) {
  const { isAuthenticated, user } = useAuth();
  const socketRef = useRef(null);
  const peerRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const pendingSignalsRef = useRef([]);
  const callIdRef = useRef(null);
  const incomingCallRef = useRef(null);
  const [socketState, setSocketState] = useState("offline");
  const [activeCall, setActiveCall] = useState(null);
  const [incomingCall, setIncomingCall] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [muted, setMuted] = useState(false);
  const [callError, setCallError] = useState("");

  useEffect(() => { incomingCallRef.current = incomingCall; }, [incomingCall]);

  const send = useCallback((payload) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error("WLMS call service is not connected. Reopen the Calls page and try again.");
    socket.send(JSON.stringify(payload));
  }, []);

  const cleanupMedia = useCallback(() => {
    try { peerRef.current?.close(); } catch {}
    peerRef.current = null;
    if (localStreamRef.current) localStreamRef.current.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    if (remoteStreamRef.current) remoteStreamRef.current.getTracks().forEach((track) => track.stop());
    remoteStreamRef.current = null;
    setRemoteStream(null);
    setMuted(false);
  }, []);

  const finishCall = useCallback((message = "") => {
    cleanupMedia();
    callIdRef.current = null;
    pendingSignalsRef.current = [];
    setActiveCall(null);
    setIncomingCall(null);
    if (message) setCallError(message);
  }, [cleanupMedia]);

  const createPeer = useCallback(async (callId) => {
    if (peerRef.current) return peerRef.current;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone access requires HTTPS and a supported browser.");
    const [ice, stream] = await Promise.all([
      api.calls.iceConfig(),
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }),
    ]);
    localStreamRef.current = stream;
    const peer = new RTCPeerConnection({ iceServers: ice.iceServers || [{ urls: "stun:stun.l.google.com:19302" }] });
    peerRef.current = peer;
    stream.getAudioTracks().forEach((track) => peer.addTrack(track, stream));
    peer.ontrack = (event) => {
      const incoming = event.streams?.[0] || new MediaStream([event.track]);
      remoteStreamRef.current = incoming;
      setRemoteStream(incoming);
    };
    peer.onicecandidate = (event) => {
      if (event.candidate) {
        try { send({ type: "ice", callId, signal: event.candidate.toJSON() }); } catch {}
      }
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "connected") setActiveCall((current) => current ? { ...current, status: "connected" } : current);
      if (peer.connectionState === "failed") finishCall("Internet call connection failed.");
    };
    return peer;
  }, [finishCall, send]);

  const applySignal = useCallback(async (message) => {
    const callId = message.callId;
    if (!peerRef.current || callIdRef.current !== callId) {
      pendingSignalsRef.current.push(message);
      return;
    }
    const peer = peerRef.current;
    if (message.signalType === "offer") {
      await peer.setRemoteDescription(new RTCSessionDescription(message.signal));
      const queuedIce = pendingSignalsRef.current.splice(0);
      for (const queued of queuedIce) if (queued.callId === callId && queued.signalType === "ice") await peer.addIceCandidate(new RTCIceCandidate(queued.signal));
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      send({ type: "answer", callId, signal: peer.localDescription.toJSON() });
      setActiveCall((current) => current ? { ...current, status: "connecting" } : current);
    } else if (message.signalType === "answer") {
      if (peer.signalingState === "have-local-offer") await peer.setRemoteDescription(new RTCSessionDescription(message.signal));
      const queuedIce = pendingSignalsRef.current.splice(0);
      for (const queued of queuedIce) if (queued.callId === callId && queued.signalType === "ice") await peer.addIceCandidate(new RTCIceCandidate(queued.signal));
    } else if (message.signalType === "ice") {
      try { await peer.addIceCandidate(new RTCIceCandidate(message.signal)); } catch (error) {
        if (peer.remoteDescription) throw error;
        pendingSignalsRef.current.push(message);
      }
    }
  }, [send]);

  const processPendingSignals = useCallback(async (callId) => {
    const queued = pendingSignalsRef.current.splice(0);
    for (const message of queued) if (message.callId === callId) await applySignal(message);
  }, [applySignal]);

  const startOutgoing = useCallback(async (callId, peerInfo) => {
    callIdRef.current = callId;
    setActiveCall({ id: callId, peer: peerInfo, direction: "outgoing", status: "ringing" });
    try {
      const peer = await createPeer(callId);
      const offer = await peer.createOffer({ offerToReceiveAudio: true });
      await peer.setLocalDescription(offer);
      send({ type: "offer", callId, signal: peer.localDescription.toJSON() });
    } catch (error) {
      try { send({ type: "end", callId }); } catch {}
      finishCall(error.message || "Could not start the call.");
    }
  }, [createPeer, finishCall, send]);

  const callUser = useCallback((contact) => {
    setCallError("");
    if (socketState !== "connected") throw new Error("WLMS call service is offline. Connect to the internet and retry.");
    send({ type: "invite", calleeId: contact.id });
    setActiveCall({ peer: contact, direction: "outgoing", status: "starting" });
  }, [send, socketState]);

  const acceptCall = useCallback(async () => {
    if (!incomingCall) return;
    const callId = incomingCall.callId;
    callIdRef.current = callId;
    setCallError("");
    try {
      await createPeer(callId);
      send({ type: "accept", callId });
      setActiveCall({ id: callId, peer: incomingCall.caller, direction: "incoming", status: "connecting" });
      setIncomingCall(null);
      await processPendingSignals(callId);
    } catch (error) {
      try { send({ type: "reject", callId }); } catch {}
      finishCall(error.message || "Could not accept the call.");
    }
  }, [createPeer, finishCall, incomingCall, processPendingSignals, send]);

  const rejectCall = useCallback(() => {
    if (incomingCall) {
      try { send({ type: "reject", callId: incomingCall.callId }); } catch {}
    }
    setIncomingCall(null);
  }, [incomingCall, send]);

  const endCall = useCallback(() => {
    const callId = callIdRef.current || activeCall?.id;
    if (callId) { try { send({ type: "end", callId }); } catch {} }
    finishCall();
  }, [activeCall, finishCall, send]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !next; });
    setMuted(next);
  }, [muted]);

  useEffect(() => {
    if (!isAuthenticated) {
      socketRef.current?.close();
      socketRef.current = null;
      setSocketState("offline");
      finishCall();
      return undefined;
    }
    let disposed = false;
    let retryTimer;
    let socket;
    const connect = () => {
      if (disposed) return;
      setSocketState("connecting");
      socket = new WebSocket(api.calls.websocketUrl());
      socketRef.current = socket;
      socket.onopen = () => { if (!disposed) setSocketState("connected"); };
      socket.onmessage = async (event) => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        try {
          if (message.type === "ready") setSocketState(message.callEnabled ? "connected" : "consent_required");
          else if (message.type === "call:incoming") {
            setIncomingCall({ callId: message.callId, caller: message.caller });
          } else if (message.type === "call:created") {
            callIdRef.current = message.callId;
            setActiveCall((current) => ({ ...(current || {}), id: message.callId, peer: message.peer, direction: "outgoing", status: "ringing" }));
            await startOutgoing(message.callId, message.peer);
          } else if (message.type === "signal") await applySignal(message);
          else if (message.type === "call:accepted") {
            if (incomingCallRef.current?.callId === message.callId) setIncomingCall(null);
            setActiveCall((current) => current ? { ...current, status: "connecting" } : current);
          } else if (["call:rejected", "call:missed", "call:ended", "call:failed", "peer-disconnected"].includes(message.type)) {
            finishCall(message.type === "call:rejected" ? "The other user declined the call." : message.type === "call:missed" ? "No answer." : message.type === "peer-disconnected" ? "The other user's connection was lost." : "");
          } else if (message.type === "call:busy") {
            finishCall("This user is already on another WLMS call.");
          } else if (message.type === "unavailable") {
            finishCall("This user is offline or cannot receive calls right now.");
          } else if (message.type === "call:error") finishCall(message.message || "Call error.");
        } catch (error) {
          setCallError(error.message || "Call signalling error.");
        }
      };
      socket.onerror = () => { if (!disposed) setSocketState("offline"); };
      socket.onclose = () => {
        if (disposed) return;
        setSocketState("offline");
        finishCall("Call service disconnected.");
        retryTimer = window.setTimeout(connect, 4000);
      };
    };
    const onConsentUpdated = () => socketRef.current?.close();
    window.addEventListener("wlms-call-consent-updated", onConsentUpdated);
    connect();
    return () => {
      window.removeEventListener("wlms-call-consent-updated", onConsentUpdated);
      disposed = true;
      window.clearTimeout(retryTimer);
      socket?.close();
      if (socketRef.current === socket) socketRef.current = null;
      cleanupMedia();
    };
  }, [isAuthenticated, applySignal, cleanupMedia, finishCall, startOutgoing]);

  const value = useMemo(() => ({
    socketState, activeCall, incomingCall, remoteStream, muted, callError,
    callUser, acceptCall, rejectCall, endCall, toggleMute, setCallError,
  }), [socketState, activeCall, incomingCall, remoteStream, muted, callError, callUser, acceptCall, rejectCall, endCall, toggleMute]);

  return (
    <CallContext.Provider value={value}>
      {children}
      <audio autoPlay playsInline ref={(element) => { if (element && remoteStream && element.srcObject !== remoteStream) element.srcObject = remoteStream; }} />
      {incomingCall && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-label="Incoming WLMS internet call">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><Phone className="h-7 w-7" /></div>
            <p className="mt-4 text-xs font-semibold uppercase tracking-widest text-emerald-700">Incoming WLMS call</p>
            <h2 className="mt-2 text-xl font-bold text-slate-900">{incomingCall.caller?.name || "WLMS user"}</h2>
            <p className="mt-1 text-sm text-slate-500">Internet voice call · Audio only</p>
            <div className="mt-6 flex justify-center gap-4">
              <button onClick={rejectCall} className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white" aria-label="Decline call"><PhoneOff /></button>
              <button onClick={acceptCall} className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-white" aria-label="Accept call"><Phone /></button>
            </div>
          </div>
        </div>
      )}
      {activeCall && (
        <div className="fixed bottom-4 left-1/2 z-[90] w-[min(92vw,390px)] -translate-x-1/2 rounded-2xl border border-slate-200 bg-slate-950 p-4 text-white shadow-2xl">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0"><div className="truncate text-sm font-semibold">{activeCall.peer?.name || "WLMS user"}</div><div className="text-xs text-slate-300">{activeCall.status === "ringing" ? "Calling…" : activeCall.status === "connecting" ? "Connecting…" : activeCall.status === "starting" ? "Starting call…" : "Internet voice call"}</div></div>
            <div className="flex shrink-0 gap-2">
              <button onClick={toggleMute} className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-700" aria-label={muted ? "Unmute microphone" : "Mute microphone"}>{muted ? <MicOff size={18} /> : <Mic size={18} />}</button>
              <button onClick={endCall} className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-600" aria-label="End call"><PhoneOff size={18} /></button>
            </div>
          </div>
        </div>
      )}
      {callError && <div className="fixed bottom-24 left-1/2 z-[110] flex w-[min(92vw,420px)] -translate-x-1/2 items-center gap-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800 shadow-lg" role="alert"><span className="flex-1">{callError}</span><button onClick={() => setCallError("")} aria-label="Dismiss"><X size={16} /></button></div>}
    </CallContext.Provider>
  );
}

export function useAppCalls() {
  const value = useContext(CallContext);
  if (!value) throw new Error("useAppCalls must be used inside CallProvider.");
  return value;
}
