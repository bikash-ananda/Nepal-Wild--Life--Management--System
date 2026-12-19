# WLMS IoT device integration

## Current main status

Main contains device/sensor inventory pages and a Sensor & IoT Agent adapter that reads stored Device, Sensor, EdgeDevice and Camera metadata. The adapter explicitly reports liveTelemetryConnected=false and actuationEnabled=false. There is no dedicated server/src/iot.js device-enrollment/telemetry API on main. Open PR #12 proposes an ESP32 controller registry and command polling API, but its own description says firmware compatibility and physical operation are not proven.

Camera PTZ/control over dh-fwd is a separate camera integration and does not establish ESP32 telemetry.

## Safe target boundary

- Enroll each device with unique identity and site/farm assignment.
- Store only hashed high-entropy device credentials; support revocation and firmware version.
- Authenticate telemetry, heartbeat and command ACKs; validate bounded schema, units and timestamps.
- Expose site-scoped history and offline status; record commands and outcomes.
- Keep physical relays/sirens/lights off by default; no autonomous or high-voltage control during the research pilot.
- On link loss, use safe hardware defaults and local emergency override.

## Hardware acceptance

Test with actual ESP32 and each supported sensor: enrollment, credential rejection/revocation, signed or authenticated readings, timestamp drift, missing heartbeat, reconnect, duplicate telemetry, command ACK timeout, firmware update/version, safe power loss and operator override. Verify electrical isolation and field safety before any actuator is considered.

No real ESP32 or sensor test was performed in this audit. Do not call inventory data live telemetry.
