# Camera and wildlife evidence pipeline

## Main implementation

Camera connection setup lives in server/src/cameras.js and server/schema.sql. Profiles store a site, protocol/host/path, encrypted password fields, network mode, test/apply state and capability flags. Camera stream paths are configured through MediaMTX and shown through site-authorized short-lived playback. Target validation rejects unsafe network destinations. Real firmware/network reachability is still an acceptance dependency.

For Dahua-compatible routes, the API can subscribe to eventManager CGI over a private VPN route. An authenticated camera Alarm Center webhook can submit one bounded JPEG snapshot; credential hashes are stored server-side. Both event paths save a private snapshot and create a CameraEvent with status pending_review and species unclassified. The record is durable, but duplicate throttling/subscriber state for the CGI path is in process memory.

## Current gap in the pipeline

Current flow:

Camera motion/alarm → API event validation → private snapshot/media metadata → pending-review CameraEvent → live page event notification.

The flow does not currently continue to durable AI inference, expert review, confirmed WildlifeObservation, conflict risk, or alert dispatch. CameraEvent is not a confirmed wildlife sighting. Camera online status reports configured MediaMTX path state; it is not proof of camera-event coverage or uptime history.

Public/mobile photo capture is a separate working path: consented upload → WildlifeObservation and VerificationSample → durable AI job record → optional SpeciesNet worker → unverified candidate/human review. The camera event path is not joined to this photo AI job.

## P0 acceptance

- Identify camera model, firmware, codec, stream path, time zone and LAN/VPN route.
- Verify credentials are private/redacted and camera controls stay disabled unless the approved protocol says otherwise.
- Test live stream, snapshot, motion/webhook event, camera offline, auth failure, restart, recovery and simultaneous events.
- Add durable external event idempotency; test duplicate webhooks and listener restart.
- Surface pending/rejected/confirmed events in a site-scoped reviewer queue.
- Link a confirmed event to a human-reviewed observation while preserving original event, snapshot checksum, timestamp, model result and reviewer provenance.
- Test AI outage, DB outage, Internet outage and retry without dropping event records.
- Verify camera-offline alerting and retention after reviewing all media references; do not enable automated cleanup or deterrents without separate approval.

No real camera stream/event was tested in audit run #797.
