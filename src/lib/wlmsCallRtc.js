import { api } from "@/api/apiClient";

const ICE_GATHER_TIMEOUT_MS = 8000;
const WAIT_FOR_PEER_TIMEOUT_MS = 30_000;

function waitForIceGathering(peer) {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    let timer;
    const finish = () => {
      peer.removeEventListener("icegatheringstatechange", check);
      window.clearTimeout(timer);
      resolve();
    };
    const check = () => {
      if (peer.iceGatheringState === "complete") finish();
    };
    peer.addEventListener("icegatheringstatechange", check);
    timer = window.setTimeout(finish, ICE_GATHER_TIMEOUT_MS);
  });
}

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function absoluteUrl(value) {
  return new URL(value, window.location.href).toString();
}

async function postOffer(peer, endpoint, token, { waitForPublisher = false, isClosed }) {
  const offer = await peer.createOffer();
  await peer.setLocalDescription(offer);
  await waitForIceGathering(peer);
  const deadline = Date.now() + (waitForPublisher ? WAIT_FOR_PEER_TIMEOUT_MS : 0);

  while (!isClosed()) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/sdp",
        Accept: "application/sdp",
        Authorization: `Bearer ${token}`,
      },
      body: peer.localDescription.sdp,
    });
    if (response.ok) {
      const location = response.headers.get("Location");
      const answer = await response.text();
      if (!answer) throw new Error("The WLMS audio relay returned an empty session description.");
      await peer.setRemoteDescription({ type: "answer", sdp: answer });
      return location ? absoluteUrl(new URL(location, absoluteUrl(endpoint)).toString()) : null;
    }

    const retryable = waitForPublisher && [400, 404, 503].includes(response.status);
    if (!retryable || Date.now() >= deadline) {
      const message = waitForPublisher
        ? "The other caller has not started audio yet. Keep this call open and try again."
        : "The WLMS audio relay could not start this call. Check the server media route and try again.";
      throw new Error(`${message} (${response.status})`);
    }
    await response.body?.cancel().catch(() => {});
    await wait(1000);
  }
  return null;
}

export async function connectWlmsAudioCall({
  callId,
  role,
  callerToken = "",
  mediaStream,
  onRemoteStream,
  onStatus,
  onError,
}) {
  if (!mediaStream?.getAudioTracks?.().length) throw new Error("Allow microphone access before joining the WLMS audio call.");

  const ticket = role === "operator"
    ? await api.calls.operatorMediaTicket(callId)
    : await api.calls.callerMediaTicket(callId, callerToken);
  if (!ticket?.publish_url || !ticket?.read_url || !ticket?.token) {
    throw new Error("The WLMS server did not issue a valid audio session.");
  }

  let publisher;
  let receiver;
  let publishResource = null;
  let readResource = null;
  let intentionalClose = false;
  let failureReported = false;
  const remoteStream = new MediaStream();

  const close = () => {
    if (intentionalClose) return;
    intentionalClose = true;
    for (const [resource, peer] of [[publishResource, publisher], [readResource, receiver]]) {
      if (resource) {
        fetch(resource, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${ticket.token}` },
          keepalive: true,
        }).catch(() => {});
      }
      try { peer?.close(); } catch {}
    }
    for (const track of mediaStream.getTracks()) track.stop();
    for (const track of remoteStream.getTracks()) track.stop();
  };

  const updateStatus = () => {
    if (intentionalClose) return;
    const states = [publisher?.connectionState, receiver?.connectionState].filter(Boolean);
    if (states.includes("failed")) {
      if (!failureReported) {
        failureReported = true;
        onError?.("The WLMS audio route failed. Check the internet connection and confirm that the server media port is reachable.");
      }
      return;
    }
    onStatus?.(states.length === 2 && states.every((state) => state === "connected") ? "connected" : "connecting");
  };

  try {
    publisher = new RTCPeerConnection({ iceServers: [] });
    receiver = new RTCPeerConnection({ iceServers: [] });
    publisher.onconnectionstatechange = updateStatus;
    receiver.onconnectionstatechange = updateStatus;
    receiver.addTransceiver("audio", { direction: "recvonly" });
    receiver.ontrack = (event) => {
      const stream = event.streams?.[0];
      if (stream) {
        onRemoteStream?.(stream);
        return;
      }
      if (!remoteStream.getTracks().some((track) => track.id === event.track.id)) remoteStream.addTrack(event.track);
      onRemoteStream?.(remoteStream);
    };
    for (const track of mediaStream.getAudioTracks()) publisher.addTrack(track, mediaStream);

    onStatus?.("connecting");
    publishResource = await postOffer(publisher, ticket.publish_url, ticket.token, { isClosed: () => intentionalClose });
    if (intentionalClose) return { close, peer: publisher, ticket };
    readResource = await postOffer(receiver, ticket.read_url, ticket.token, { waitForPublisher: true, isClosed: () => intentionalClose });
    if (intentionalClose) return { close, peer: publisher, ticket };
    updateStatus();
    return { close, peer: publisher, ticket };
  } catch (error) {
    close();
    throw error;
  }
}
