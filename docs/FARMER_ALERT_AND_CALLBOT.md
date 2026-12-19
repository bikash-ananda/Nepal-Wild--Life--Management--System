# Farmer alerts and call bot

## Current channels

| Channel | Main behavior | State |
|---|---|---|
| In-app | Site-assigned report alerts for eligible officers; case records are site-scoped | Implemented; verify with real role/site accounts |
| Browser push | Durable push outbox and retries; queued after a reviewer confirms a monkey label; payload omits precise farm coordinates | Implemented conditionally; needs VAPID keys, opt-in and real delivery receipts |
| Email | Password-reset mail path | Not a general wildlife-alert channel |
| Farmer subscription | Public endpoint stores contact, farm point, channel consent and risk choices as pending_verification; admin can preview eligible matches | No verification/dispatch; preview never sends |
| WhatsApp | Admin-only language/greeting/settings page; backend live_delivery_enabled=false and test_mode=true | Settings only; no messages/calls sent |
| Phone call | VoiceBot page plays a local browser speech preview and says no calls are placed | No telephony provider, outbound call, acknowledgement or escalation |
| SMS | No connected delivery provider | Not implemented |

The push path is not evidence that any particular farmer has been contacted. Provider status must be read from delivery records.

## Required alert policy

Verified event → site/farm scope check → conservative risk decision → consent and verified recipient check → provider delivery → receipt/acknowledgement → bounded retry → authorized escalation → audit record. Uncertain model output must use “possible/unverified” wording and a human review path. Never expose exact coordinates in a community alert.

## Gaps and acceptance

- Complete contact verification, preferred language, channel-specific consent history, opt-out/STOP and emergency preferences.
- Add unique event/recipient/channel keys, cooldown/quiet hours, bounded retries and dedupe across worker restarts.
- Use provider-specific adapters only after owner account, credentials, price, local rules and callback verification are reviewed.
- Test successful/failed delivery, provider outage, duplicate event, unreachable phone, consent withdrawal, wrong site and escalation with approved test recipients.
- Do not claim WhatsApp voice calling is available because WhatsApp messaging is configured; confirm exact provider APIs.
- The source code currently supports an AI notice draft with an explicit review/publish step; a generated notice is not a sent alert.
