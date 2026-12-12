# WLMS Emergency Communication & Life-Safety Layer

## Delivery scope

This feature is built on the existing authenticated WLMS account and notification infrastructure. The first implementation increment adds a consent-aware setup registry and first-authenticated-use onboarding. It does not yet send SMS, WhatsApp messages, OTPs, or voice calls.

A browser/PWA cannot reliably detect or block the operating-system installation event. WLMS therefore presents mandatory onboarding on the first authenticated app session. Public capture and public information routes remain available without an account.

## Implemented in this increment

- Versioned PostgreSQL schema for communication profile, per-channel consent, append-only consent history, contacts, verification challenge storage, emergency events, durable outbox, delivery attempts and acknowledgements.
- Authenticated setup read/write API.
- Separate consent state for `in_app`, `push`, `audible`, `sms`, `whatsapp_message`, and `voice_call`.
- Nepal mobile-number normalization and validation. A saved number remains unverified.
- Required Terms, Privacy and Emergency Policy acknowledgements.
- Nepali/English selection and routine quiet-hours preferences.
- Mandatory first-authenticated-use onboarding gate.
- Provider capability status is reported honestly; unavailable external providers remain disabled.

## Consent and contact rules

- Consent is per account and per channel; one channel never implies another.
- In-app safety inbox is the minimum internal channel required for an authenticated WLMS account.
- A changed primary phone number loses any previous verification state.
- Contact verification is not implemented by this increment. Challenge storage exists for a future OTP provider, but no OTP is generated or delivered.
- Alternative/emergency contacts must be separately registered and their own consent/verification policy implemented before use.
- Consent changes are written to an append-only history table.

## Delivery architecture

All specialist agents must publish an allowlisted event to the shared emergency communication API. The future dispatcher will check event verification/approval, recipient preferences and verified contact state before creating channel-specific outbox work. Delivery attempts and acknowledgements must be durable and idempotent.

Provider adapters are planned for:
1. Existing in-app notification inbox.
2. Existing Web Push worker (subject to the user's separate push consent and OS permission).
3. Nepal-capable SMS provider.
4. Meta-approved WhatsApp Business messaging.
5. Nepal-supported PSTN/mobile telephony provider with Nepali/English voice and DTMF fallback.

No provider is selected or activated in this increment. Production credentials, provider contracts, legal/regulatory review, pricing, caller ID and coverage must be reviewed before activation. WhatsApp messaging is not WhatsApp voice calling.

## Life-safety safeguards

- Do not send a high-consequence alert based solely on an unverified AI detection.
- Human review or a narrowly scoped, explicitly pre-authorized policy is required for high/critical escalation.
- Do not dispatch responders or activate physical deterrents from this communication layer.
- Quiet hours apply to routine notices; urgent alert policy is separate. Operating-system restrictions still apply.
- No call audio recording by default. Recording requires separate consent and a retention policy.
- WLMS is not an official emergency-services replacement.
- Delivery is best-effort; powered-off devices, force-stop, DND, revoked permissions, carrier filtering, network outages and provider outages cannot be bypassed.

## API contract

- `GET /api/emergency-communications/setup`: authenticated account's setup, consent and contact status plus provider capability indicators.
- `PUT /api/emergency-communications/setup`: authenticated account's policy acknowledgements, primary number, language, quiet hours and per-channel consent.

The API does not expose verification codes, provider secrets, contact data for other users, or message sending operations.

## Remaining delivery gates

- OTP provider selection and implementation, abuse controls, attempt limits, resend cooldown and verified-contact lifecycle.
- Alternative and emergency contact management, including consent of the contact person.
- Push permission/subscription linkage to the explicit push consent.
- Audible in-app notification and acknowledgement experience.
- Durable dispatcher, idempotent event creation, retry/backoff, delivery receipts and escalation state machine.
- SMS, WhatsApp Business and telephony adapters for Nepal.
- AI voice conversation, DTMF fallback, language testing and human handoff.
- End-to-end, accessibility, security, provider failure and Pokhara field tests.
- Independent review and explicit production activation approval.


## App-to-App Internet Calls

App-to-App internet voice calls are a separate opt-in channel. They use WebRTC audio between authenticated WLMS accounts; they are not automated mobile calls or WhatsApp calls. Calls require both users to be online with an active app connection.
