## Current project decisions (2026-12-20)

- **No paid work:** Do not onboard a paid provider, add a payment method, send a billable message, or start a billable call.
- **Recipient location:** Use the farmer's existing, officially registered permanent address. Do not request current-phone GPS or ask the farmer to enter a duplicate farm point.
- **Source gap:** The current main-branch schema and API do not expose a verified permanent-address field on `app_users` or a verified link from an address record to the alert recipient. The legacy public subscription table stores a separate GPS point and is not linked to a WLMS account. The canonical table, field names, and account key must be verified before matching.
- **Read-only server evidence (2026-12-20):** In the configured WLMS PostgreSQL database, `app_users` has one active admin and no farmer accounts; `alert_subscriptions` has zero rows; `app_records` has 16 `WildlifeObservation` and 16 `VerificationSample` rows. A recursive JSON-key scan found `province` and `district` only on `WildlifeObservation`, not on farmer profiles. No account-linked permanent-address field was found in the inspected non-system schemas. This proves that the farmer address source is not present in this configured WLMS database; it may be another database/service and must be identified before integration.
- **Safe code state:** Public GPS-based alert registration and its old point-based preview are paused. No new contact or location details are collected by that route; existing rows are left untouched. This is a fail-closed state, not an operational alert service.
- **WhatsApp voice:** Business-initiated WhatsApp calls use Meta's Calling API and incur charges. Meta's Business App coexistence documentation also says Calling API is not supported while the same number is used through coexistence. Automated WhatsApp calls therefore remain disabled under the current no-spend decision; no account migration or live call has been attempted.
- **Allowed next implementation step:** After a read-only schema check identifies the authoritative address record and farmer account key, build and test exact administrative-area matching and recipient authorization without adding a paid delivery provider. Any live delivery remains off until a genuinely no-cost channel is configured and verified.

Sources: [Meta WhatsApp Calling API](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling), [Meta Calling API pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/pricing), and [Meta Business App coexistence](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users).

# Farmer alerts and call bot

## Current channels

| Channel | Main behavior | State |
|---|---|---|
| In-app | Site-assigned report alerts for eligible officers; case records are site-scoped | Implemented; verify with real role/site accounts |
| Browser push | Durable push outbox and retries; queued after a reviewer confirms a monkey label; payload omits precise farm coordinates | Implemented conditionally; needs VAPID keys, opt-in and real delivery receipts |
| Email | Password-reset mail path | Not a general wildlife-alert channel |
| Farmer subscription | Legacy form and GPS-based preview are paused; no new records are accepted | Blocked until the existing permanent-address record is mapped to the farmer account |
| WhatsApp | Admin-only language/greeting/settings page; backend live_delivery_enabled=false and test_mode=true | Settings only; no messages/calls sent |
| Phone call | VoiceBot page plays a local browser speech preview and says no calls are placed | No telephony provider, outbound call, acknowledgement or escalation |
| SMS | No connected delivery provider | Not implemented |

The push path is not evidence that any particular farmer has been contacted. Provider status must be read from delivery records.

## Required alert policy

Verified event → site/farm scope check → conservative risk decision → consent and verified recipient check → provider delivery → receipt/acknowledgement → bounded retry → authorized escalation → audit record. Uncertain model output must use “possible/unverified” wording and a human review path. Never expose exact coordinates in a community alert.

## Gaps and acceptance

- Identify the authoritative permanent-address table/fields and link them safely to farmer accounts; then define consent and delivery preferences only for a verified no-cost channel.
- Add unique event/recipient/channel keys, cooldown/quiet hours, bounded retries and dedupe across worker restarts.
- Do not add paid provider adapters under the current no-spend decision.
- Test successful/failed delivery, provider outage, duplicate event, unreachable phone, consent withdrawal, wrong site and escalation with approved test recipients.
- Do not claim WhatsApp voice calling is available because WhatsApp messaging is configured; confirm exact provider APIs.
- The source code currently supports an AI notice draft with an explicit review/publish step; a generated notice is not a sent alert.
