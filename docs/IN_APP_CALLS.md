# WLMS in-app audio calls

## Current implementation

- Public callers open `/call-wlms` and can use the Nepali or English fixed voice guide. It is deterministic and is **not** an open-conversation AI model.
- A caller can request an online staff member. The authenticated call center is at `/call-center` for `admin` and `field_officer` accounts.
- Calls are internet-only and audio-only. Each browser publishes to its own short-lived MediaMTX WHIP path and reads the other participant's WHEP path. MediaMTX routes the streams through the existing WLMS server; the browser does not make a peer-to-peer call.
- The API issues a signed, short-lived media token only after staff accepts the call. The token is limited to one call, one participant role, and that role's publish/read paths. MediaMTX asks the API to verify the call is still connected and, for staff, that the operator is assigned to it.
- The public `wildlifemanagement.nicnepal.org` Caddy route proxies HTTPS media signaling to MediaMTX. Audio transport uses the existing MediaMTX WebRTC UDP/TCP listener on port `8190`; Azure NSG reachability still needs an external-device check.
- WLMS does not record or transcribe call audio. The database stores the call topic, language, lifecycle timestamps, operator assignment, and end reason.
- Calls require internet access. They do not use mobile-network calling, WhatsApp, SMS, offline mesh, or a paid call provider. The staff page must remain open and online to receive calls; push alerts are not included.
- Caller sessions expire after 45 minutes. Both clients poll call status so a remote hangup or expiry closes their local media tracks. If staff status polling stops for 60 seconds, the call returns to the staff queue; if the caller status polling stops for 90 seconds, the call ends. These windows allow brief mobile background throttling and network interruptions.

## Server and browser requirements

- MediaMTX must use the repository's supported image version and keep its HTTP WebRTC signaling behind the HTTPS Caddy route.
- `webrtcAdditionalHosts` must include the public hostname used by WLMS.
- Azure network security rules must permit inbound `8190/UDP` and `8190/TCP` for WebRTC media. No TURN port or service is required for the server-relayed design.
- Caddy must allow the microphone for the same origin with `Permissions-Policy: microphone=(self)`. Browser microphone permission is requested only when a participant joins.
- Do not expose the MediaMTX Control API or its credentials publicly.

## Security and operational notes

- MediaMTX versions `>=0.23.0,<1.21.4` have a Control API configuration-response credential-disclosure issue. Use a patched release; the repository pins `1.22.1`.
- Call media paths are derived from the call UUID and are authorized through the API callback. Tokens are not returned for waiting, ended, expired, or unassigned calls.
- Media sessions start only after staff accepts and the caller chooses to join. Media session resources are deleted when a browser closes the call.
- The API never stores microphone content, audio files, or transcripts.

## Verification required before production acceptance

1. Validate the deployed MediaMTX config against the new image and confirm the API callback remains private.
2. Confirm the Azure NSG permits UDP and TCP `8190` from an external network. A Docker port listing alone does not prove reachability.
3. Use two real devices on separate internet connections: one public caller and one signed-in staff operator.
4. Verify two-way audio, mute, hangup, staff rejection/expiry, page refresh, microphone denial, network loss, and reconnect behavior.
5. Confirm a caller token cannot publish or read another call's paths and an operator cannot access a call assigned to another staff account.
6. Confirm no audio file, transcript, or microphone payload is persisted by WLMS.

Automated tests cover call path derivation, ticket lifetime, role/path authorization, call status, and API/frontend build behavior. They do not prove Azure NSG reachability, real-device audio quality, or production deployment.
