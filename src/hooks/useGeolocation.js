import { useCallback, useEffect, useState } from "react";
import { getLocationManager, getDeviceTimezone } from "@/services/LocationManager";

const emptySnapshot = () => ({
  coords: null,
  error: null,
  loading: false,
  refreshing: false,
  location_status: "pending",
  source: "none",
  timezone: getDeviceTimezone(),
});

// Shared, foreground-only location tracking. Public capture must pass `enabled`
// only after the user accepts its photo/location consent.
export function useGeolocation(enabled = true) {
  const manager = getLocationManager();
  const [snapshot, setSnapshot] = useState(() => enabled ? manager.getSnapshot() : emptySnapshot());

  useEffect(() => {
    if (!enabled) {
      setSnapshot(emptySnapshot());
      return undefined;
    }
    return manager.subscribe(setSnapshot);
  }, [enabled, manager]);

  const refresh = useCallback(() => {
    if (!enabled) return Promise.reject(new Error("Accept the photo and location notice before requesting GPS."));
    return manager.refresh();
  }, [enabled, manager]);

  return { ...snapshot, refresh };
}
