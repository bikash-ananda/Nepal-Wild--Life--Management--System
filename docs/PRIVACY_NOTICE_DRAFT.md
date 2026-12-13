# WLMS Privacy Notice — Emergency Communication

**Status:** Initial product-policy draft. Complete legal/privacy review is required before production use.

## Information processed
For emergency communication, WLMS may process:
- WLMS account identifier and account status.
- Primary, alternative and emergency contact details.
- Contact verification state and timestamps.
- Separate channel consent choices, policy version and consent history.
- Preferred language, quiet-hour and accessibility preferences.
- Emergency event metadata, delivery attempts, provider receipts and user acknowledgements.
- Incident and location information only where necessary, authorized and access-controlled.

## Purpose
Information is used to configure, authorize, deliver and audit WLMS notifications; verify contact ownership; prevent duplicate sends and abuse; support user acknowledgements; and investigate delivery or security failures.

## Consent and control
Each channel has a separate consent state. Consent to push does not imply consent to SMS, WhatsApp or voice calls. Users can update or withdraw channel consent. WLMS must check current consent and contact verification at dispatch time, not only when an event is created.

## Sharing
Contact details and sensitive wildlife locations must not be exposed to other users or sent to AI models unnecessarily. A channel provider receives only the minimum information required to deliver an authorized message. WhatsApp Business, SMS and telephony providers have their own applicable policies and processing terms.

## Security
WLMS uses authenticated access, least-privilege service boundaries, audit events and restricted handling of secrets. No provider credential may be exposed in the client, AI prompt, application logs or public API. Access to sensitive incident coordinates must be role-controlled.

## Retention
Consent history and audit evidence are retained according to the approved WLMS retention schedule and applicable law. Contact details are retained only while needed for the account and enabled communication purposes, subject to legal or incident holds. Call audio is not recorded by default. Any future recording requires separate consent and a specific retention rule.

## Delivery limitations
A delivery receipt may show provider acceptance rather than that a user read or understood a message. Powered-off devices, DND, force-stop, revoked permissions, carrier filtering, network interruptions and provider outages may prevent delivery.

## User rights and support
Users should be able to review and change contact details and channel preferences, withdraw consent and request correction of inaccurate data through the WLMS account or designated support channel. Final processes and contact details must be approved before production.

## Legal review
This notice must be reviewed against Nepal's applicable privacy and telecommunications requirements and finalized with the responsible data controller before production activation.


## App-to-App Internet Calls

For App-to-App internet voice calls, WLMS processes caller/callee account identifiers, call state and timestamps. Audio, SDP and ICE signalling are not stored by WLMS in this implementation.
