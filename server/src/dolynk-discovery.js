/** Registers every camera on the DoLynk account and remembers which are online. */
export function createDiscovery({ listDevices, pool, register }) {
  let online = new Map();
  let known = false;
  let running = null;

  async function run() {
    const devices = await listDevices();
    // Nothing is ever removed here: a failed or empty response must not delete cameras.
    online = new Map(devices.map((device) => [device.device_id, device.online]));
    known = true;
    const existing = await pool.query("SELECT device_id FROM dolynk_camera_profiles UNION SELECT device_id FROM dolynk_ignored_devices");
    const skip = new Set(existing.rows.map((row) => row.device_id));
    let added = 0;
    for (const device of devices) {
      if (skip.has(device.device_id)) continue;
      try {
        await register({ deviceId: device.device_id, name: device.name.slice(0, 120) });
        added++;
      } catch (error) {
        if (error.code !== "23505") throw error; // Another process registered it first.
      }
    }
    return { found: devices.length, added };
  }

  return {
    sync() {
      running ||= run().finally(() => { running = null; });
      return running;
    },
    /** null until the account has been read at least once. */
    isOnline: (deviceId) => (known ? online.get(deviceId) === true : null),
  };
}
