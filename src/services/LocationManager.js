const STALE_AFTER_MS = 2 * 60 * 1000;
const MAX_FRESH_ACCURACY_METERS = 200;
const WATCH_OPTIONS = { enableHighAccuracy: true, maximumAge: 5000, timeout: 25000 };
const REFRESH_OPTIONS = { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 };

export function getDeviceTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function locationErrorMessage(error) {
  if (typeof window !== "undefined" && !window.isSecureContext) {
    return "Location access requires HTTPS. Open the secure website address, then allow location in your browser.";
  }
  if (error?.code === 1) return "Location permission is blocked. Allow location access in your browser settings.";
  if (error?.code === 2) return "The device could not determine its location. Move to an open area and try again.";
  if (error?.code === 3) return "Location took too long. Try again outdoors or enter coordinates manually.";
  return error?.message || "Could not read the device location.";
}

export function normalizePosition(position, timezone = getDeviceTimezone()) {
  const latitude = Number(position?.coords?.latitude);
  const longitude = Number(position?.coords?.longitude);
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    throw new Error("The device returned invalid coordinates.");
  }
  const timestamp = Number(position.timestamp) || Date.now();
  const rawAccuracy = Number(position?.coords?.accuracy);
  return {
    latitude,
    longitude,
    accuracy: Number.isFinite(rawAccuracy) && rawAccuracy >= 0 ? rawAccuracy : null,
    timestamp,
    captured_at: new Date(timestamp).toISOString(),
    timezone,
    source: "gps",
  };
}

export function createLocationManager({
  getGeolocation = () => globalThis.navigator?.geolocation,
  getDocument = () => (typeof document === "undefined" ? null : document),
  now = () => Date.now(),
  schedule = (callback, delay) => globalThis.setInterval(callback, delay),
  cancelSchedule = (id) => globalThis.clearInterval(id),
} = {}) {
  const listeners = new Set();
  let lastPosition = null;
  let error = null;
  let watchId = null;
  let watching = false;
  let refreshCount = 0;
  let staleTimer = null;

  const getSnapshot = () => {
    const age = lastPosition ? now() - lastPosition.timestamp : Infinity;
    const locationStatus = !lastPosition
      ? "pending"
      : age >= 0 && age <= STALE_AFTER_MS && lastPosition.accuracy != null && lastPosition.accuracy <= MAX_FRESH_ACCURACY_METERS
        ? "fresh"
        : "stale";
    const coords = lastPosition ? { ...lastPosition, location_status: locationStatus } : null;
    return {
      coords,
      error,
      loading: listeners.size > 0 && !coords && !error,
      refreshing: refreshCount > 0,
      location_status: locationStatus,
      source: coords?.source || "none",
      timezone: coords?.timezone || getDeviceTimezone(),
    };
  };

  const publish = () => {
    const snapshot = getSnapshot();
    listeners.forEach((listener) => listener(snapshot));
  };

  const stopWatch = () => {
    if (!watching) return;
    const geolocation = getGeolocation();
    try { geolocation?.clearWatch?.(watchId); } catch { /* Continue cleanup if the browser already stopped tracking. */ }
    watching = false;
    watchId = null;
  };

  const startWatch = () => {
    if (watching || listeners.size === 0) return;
    const geolocation = getGeolocation();
    if (!geolocation?.watchPosition) {
      error = "Location is not supported by this browser.";
      publish();
      return;
    }
    try {
      watching = true;
      watchId = geolocation.watchPosition((position) => {
        try {
          lastPosition = normalizePosition(position);
          error = null;
        } catch (positionError) {
          error = positionError.message;
        }
        publish();
      }, (cause) => {
        error = locationErrorMessage(cause);
        publish();
      }, WATCH_OPTIONS);
    } catch (cause) {
      watching = false;
      watchId = null;
      error = locationErrorMessage(cause);
      publish();
    }
  };

  const onVisibilityChange = () => {
    const documentRef = getDocument();
    if (documentRef?.visibilityState === "hidden") stopWatch();
    else startWatch();
    publish();
  };

  const activate = () => {
    const documentRef = getDocument();
    documentRef?.addEventListener?.("visibilitychange", onVisibilityChange);
    globalThis.addEventListener?.("pageshow", onVisibilityChange);
    if (documentRef?.visibilityState !== "hidden") startWatch();
    staleTimer = schedule(publish, 15000);
  };

  const deactivate = () => {
    stopWatch();
    const documentRef = getDocument();
    documentRef?.removeEventListener?.("visibilitychange", onVisibilityChange);
    globalThis.removeEventListener?.("pageshow", onVisibilityChange);
    if (staleTimer != null) cancelSchedule(staleTimer);
    staleTimer = null;
  };

  const subscribe = (listener) => {
    const wasInactive = listeners.size === 0;
    listeners.add(listener);
    if (wasInactive) activate();
    listener(getSnapshot());
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) deactivate();
    };
  };

  const refresh = () => new Promise((resolve, reject) => {
    const geolocation = getGeolocation();
    if (!geolocation?.getCurrentPosition) {
      error = "Location is not supported by this browser.";
      publish();
      reject(new Error(error));
      return;
    }
    refreshCount += 1;
    publish();
    geolocation.getCurrentPosition((position) => {
      try {
        lastPosition = normalizePosition(position);
        error = null;
        publish();
        resolve({ ...lastPosition, location_status: getSnapshot().location_status });
      } catch (cause) {
        error = cause.message;
        publish();
        reject(cause);
      } finally {
        refreshCount = Math.max(0, refreshCount - 1);
        publish();
      }
    }, (cause) => {
      error = locationErrorMessage(cause);
      refreshCount = Math.max(0, refreshCount - 1);
      publish();
      reject(new Error(error));
    }, REFRESH_OPTIONS);
  });

  return { getSnapshot, subscribe, refresh };
}

let sharedLocationManager;
export function getLocationManager() {
  if (!sharedLocationManager) sharedLocationManager = createLocationManager();
  return sharedLocationManager;
}
