# WLMS in-app audio calls

## Current implementation

- Public callers open `/call-wlms` and can use the Nepali or English fixed voice guide.
- The guide speaks through the device's browser voice engine and offers safety prompts and topic choices. It is deterministic and is **not** an open-conversation AI model.
- A caller can request an online staff member. The authenticated call center is at `/call-center` for `admin` and `field_officer` accounts.
- Staff use the browser microphone and speaker. Audio travels through WebRTC; the API carries call state and WebRTC signaling only.
- WLMS does not record or transcribe call audio. The database stores the call topic, language, lifecycle timestamps, operator assignment, and end reason.
- Calls require an internet connection. They do not use mobile-network calling, WhatsApp, SMS, or an offline mesh. The waiting queue requires the API and staff call-center page to be online; push alerts for a waiting call are not implemented.
- Caller sessions expire after 45 minutes. Signaling messages are size-limited and validated. Caller tokens are random and only their SHA-256 hashes are stored.

## WebRTC network setup

Call signaling is not the voice transport. The browser needs a usable ICE path between the caller and staff member. The API supports authorized STUN and Coturn REST-style TURN credentials:

- `WLMS_CALL_STUN_URLS`: optional comma-separated STUN URLs that WLMS is authorized to use.
- `WLMS_CALL_TURN_URLS`: comma-separated `turn:` or `turns:` URLs for the project's own or authorized Coturn service.
- `WLMS_CALL_TURN_SECRET`: server-only Coturn REST shared secret of at least 32 characters. The API derives a one-hour call-bound credential and never returns the shared secret to the browser.

Do not add a public STUN/TURN server without permission. The repository does not currently provision Coturn or configure Azure firewall/NSG rules. Until an authorized ICE service is configured, browsers can signal, but audio may fail between different networks. A self-hosted relay can use the existing VM, but it requires reviewed ports, capacity, and bandwidth. Confirm any Azure bandwidth or infrastructure charges before enabling it; no external paid service has been added.

## Verification required before production use

1. Configure an authorized ICE server and confirm the API returns only short-lived call credentials.
2. Run two browsers on separate internet connections, with one caller and one signed-in staff operator.
3. Verify microphone permission, two-way audio, mute, hangup, reconnect behavior, and call audit rows.
4. Repeat with the relay unavailable, a denied microphone, caller disconnect, staff disconnect, and an expired call.
5. Confirm the call center account is limited to an approved staff role.
6. Verify no audio file, transcript, or microphone payload is persisted by WLMS.

Automated helper tests cover allowlisted call topics, bounded signaling, and TURN credential generation. They do not prove real-device audio, NAT traversal, relay uptime, or production deployment.
