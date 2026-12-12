# WLMS Emergency Communication — User Notice

Policy version: `wlms-emergency-v1`

This notice is the initial product policy text for review and pilot feedback. It is not a substitute for a jurisdiction-specific legal review before production rollout.

## Terms of emergency communication

WLMS may provide wildlife, human–wildlife conflict and field-safety notices through channels the account holder has separately enabled. WLMS is an information and coordination platform, not a government emergency dispatch service and not a replacement for police, ambulance, disaster response or other official emergency services.

The user is responsible for keeping their primary contact number current and for reviewing channel permissions. A number is not verified merely because it was entered into the app.

## Privacy notice

WLMS stores the account identifier, contact details, language and accessibility preferences, channel-specific consent state, consent history, delivery status and acknowledgements needed to operate and audit this feature. Sensitive location and incident information must be access-controlled and must not be included in provider messages unless strictly necessary and authorized.

Contact details are not to be exposed to other users or specialist AI agents. Agents may request a communication action only through an allowlisted API. The dispatcher must enforce the user's current consent and verified contact status at send time.

## Channel-specific consent

The user makes a separate choice for each of the following:
- In-app safety inbox.
- Push notifications.
- Audible notifications.
- SMS.
- WhatsApp Business messages.
- Automated voice calls.

In-app safety notices are the minimum WLMS account channel. External channels are optional and may not be inferred from another selection. Consent may be changed or withdrawn. Withdrawal stops future attempts through that channel; it cannot recall a message or call already accepted by a provider.

Push requires operating-system/browser permission. SMS and voice calls require a verified number and an enabled provider that supports Nepal. WhatsApp messaging requires a compatible approved WhatsApp Business provider, applicable template rules and opt-in. WhatsApp messages are not WhatsApp voice calls.

## Delivery limitations

Delivery is best-effort. WLMS cannot bypass a powered-off phone, DND, force-stop, revoked OS permission, carrier filtering, network interruption, invalid contact details or provider outage. A delivery receipt may indicate provider acceptance rather than that a person read or understood the alert.

Quiet hours apply to routine notices. Any urgent-alert exception must be defined by a separately reviewed life-safety policy and remains subject to device and provider restrictions.

## AI and human oversight

An unverified model detection must not independently trigger a high-consequence alert. High/critical external escalation requires human review or a narrowly scoped, explicitly pre-authorized policy with audit evidence. WLMS communication does not dispatch responders or activate physical deterrents.

## Calls and recording

Automated calls may use speech interaction or DTMF fallback. Call audio is not recorded by default. Any future recording capability requires separate explicit consent, purpose limitation and retention controls.

## Acknowledgement and support

Users may acknowledge receipt or indicate that they are safe or need help where the channel supports it. An acknowledgement is not proof that the incident has been resolved. Users must use official emergency services when immediate human assistance is needed.

## Implementation status

The current onboarding increment stores preferences and consent. OTP delivery, external SMS, WhatsApp and telephony providers are not active until separately implemented, tested and approved. The app must show these channels as unavailable until then.


## App-to-App Internet Calls

App-to-App internet voice calls are a separate opt-in channel. They use WebRTC audio between authenticated WLMS accounts; they are not automated mobile calls or WhatsApp calls. Calls require both users to be online with an active app connection.
