import { api } from "@/api/apiClient";

export async function connectWlmsAudioCall({
  callId,
  role,
  callerToken,
  mediaStream,
  onRemoteStream,
  onStatus,
  onError,
  onEnded,
}) {
  const config = await api.calls.config(callId);
  const peer = new RTCPeerConnection({ iceServers: config?.ice_servers || [] });
  const remoteStream = new MediaStream();
  let socket;
  let intentionalClose = false;
  let joined = false;
  let queuedCandidates = [];

  const send = (type, payload = {}) => {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type, payload }));
      return true;
    }
    return false;
  };

  const flushCandidates = async () => {
    const pending = queuedCandidates;
    queuedCandidates = [];
    for (const candidate of pending) {
      await peer.addIceCandidate(candidate);
    }
  };

  for (const track of mediaStream.getAudioTracks()) peer.addTrack(track, mediaStream);

  peer.onicecandidate = (event) => {
    if (event.candidate) send("ice", event.candidate.toJSON());
    else send("ice", { candidate: null });
  };

  peer.ontrack = (event) => {
    const stream = event.streams?.[0];
    if (stream) {
      onRemoteStream?.(stream);
      return;
    }
    if (!remoteStream.getTracks().some((track) => track.id === event.track.id)) {
      remoteStream.addTrack(event.track);
    }
    onRemoteStream?.(remoteStream);
  };

  peer.onconnectionstatechange = () => {
    onStatus?.(peer.connectionState);
    if (peer.connectionState === "failed") {
      onError?.("The audio route could not be established. Check the internet connection and WLMS call relay settings.");
    }
  };

  socket = new WebSocket(api.calls.signalUrl(callId, role));
  const joinedPromise = new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error("WLMS call signaling did not become ready.")), 12000);
    socket.onopen = () => {
      socket.send(JSON.stringify({ type: "join", ...(role === "caller" ? { caller_token: callerToken } : {}) }));
    };
    socket.onerror = () => {
      window.clearTimeout(timeout);
      reject(new Error("Could not connect to WLMS call signaling."));
    };
    socket.onclose = () => {
      if (!joined && !intentionalClose) {
        window.clearTimeout(timeout);
        reject(new Error("WLMS call signaling closed before it was ready."));
      }
      if (!intentionalClose) onEnded?.();
    };
    socket.onmessage = (event) => {
      let message;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      void (async () => {
        if (message.type === "joined") {
          joined = true;
          window.clearTimeout(timeout);
          onStatus?.("signaling");
          resolve();
          return;
        }
        if (message.type === "peer_joined" && role === "caller") {
          const offer = await peer.createOffer();
          await peer.setLocalDescription(offer);
          send("offer", peer.localDescription.toJSON());
          onStatus?.("connecting");
          return;
        }
        if (message.type === "offer" && role === "operator") {
          await peer.setRemoteDescription(message.payload);
          await flushCandidates();
          const answer = await peer.createAnswer();
          await peer.setLocalDescription(answer);
          send("answer", peer.localDescription.toJSON());
          onStatus?.("connecting");
          return;
        }
        if (message.type === "answer" && role === "caller") {
          await peer.setRemoteDescription(message.payload);
          await flushCandidates();
          return;
        }
        if (message.type === "ice") {
          if (!message.payload?.candidate) return;
          const candidate = new RTCIceCandidate(message.payload);
          if (peer.remoteDescription) await peer.addIceCandidate(candidate);
          else queuedCandidates.push(candidate);
          return;
        }
        if (message.type === "operator_disconnected") {
          onStatus?.("waiting_staff");
          return;
        }
        if (message.type === "hangup") {
          onEnded?.();
          close();
        }
      })().catch((error) => onError?.(error?.message || "The WLMS audio call failed."));
    };
  });

  function close() {
    if (intentionalClose) return;
    intentionalClose = true;
    try { socket?.close(1000, "Call closed"); } catch {}
    try { peer.close(); } catch {}
    for (const track of mediaStream.getTracks()) track.stop();
  }

  try {
    await joinedPromise;
  } catch (error) {
    close();
    throw error;
  }

  return { close, peer, config };
}
