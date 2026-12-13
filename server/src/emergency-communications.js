import { addAudit } from "./db.js";

export const EMERGENCY_CHANNELS = Object.freeze([
  "in_app", "push", "audible", "app_call", "sms", "whatsapp_message", "voice_call",
]);

export const DEFAULT_POLICY_VERSION = "wlms-emergency-v1";

export function normalizeE164Phone(value) {
  const raw = String(value || "").trim().replace(/[\s()-]/g, "");
  if (/^9[6-8][0-9]{8}$/.test(raw)) return "+977" + raw;
  if (/^9779[6-8][0-9]{8}$/.test(raw)) return "+" + raw;
  if (/^\+9779[6-8][0-9]{8}$/.test(raw)) return raw;
  throw Object.assign(new Error("Enter a valid Nepal mobile number in +977 format."), { statusCode: 400 });
}

export function validateEmergencyOnboarding(input = {}) {
  const policyVersion = String(input.policyVersion || DEFAULT_POLICY_VERSION).trim();
  if (policyVersion !== DEFAULT_POLICY_VERSION) {
    throw Object.assign(new Error("The emergency communication policy has changed. Reload and review it again."), { statusCode: 409 });
  }
  if (input.termsAccepted !== true || input.privacyAcknowledged !== true || input.emergencyPolicyAcknowledged !== true) {
    throw Object.assign(new Error("Review and accept all required policies before continuing."), { statusCode: 400 });
  }
  const phone = normalizeE164Phone(input.primaryPhone);
  const language = input.language === "en" ? "en" : "ne";
  const requested = input.consents && typeof input.consents === "object" ? input.consents : {};
  const consents = Object.fromEntries(EMERGENCY_CHANNELS.map((channel) => [channel, requested[channel] === true]));
  // The in-app safety inbox is the minimum internal channel. External channels
  // remain independent opt-ins and are never inferred from another selection.
  if (!consents.in_app) {
    throw Object.assign(new Error("In-app safety notifications must remain enabled for an active WLMS account."), { statusCode: 400 });
  }
  const quietHours = input.quietHours && typeof input.quietHours === "object" ? input.quietHours : {};
  const quietHoursEnabled = quietHours.enabled === true;
  const timePattern = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
  const start = String(quietHours.start || "");
  const end = String(quietHours.end || "");
  if (quietHoursEnabled && (!timePattern.test(start) || !timePattern.test(end) || start === end)) {
    throw Object.assign(new Error("Set valid, different quiet-hour start and end times."), { statusCode: 400 });
  }
  return {
    phone, language, consents, policyVersion,
    quietHoursEnabled,
    quietHoursStart: quietHoursEnabled ? start : null,
    quietHoursEnd: quietHoursEnabled ? end : null,
  };
}

export function registerEmergencyCommunicationRoutes(app, pool, requireAuth, checkOrigin) {
  app.get("/api/emergency-communications/setup", { preHandler: requireAuth }, async (request) => {
    const [profile, consents, contacts] = await Promise.all([
      pool.query(
        "SELECT policy_version, preferred_language, quiet_hours_enabled, quiet_hours_start, quiet_hours_end, onboarding_completed_at FROM emergency_communication_profiles WHERE user_id = $1",
        [request.user.id],
      ),
      pool.query(
        "SELECT channel, consented, policy_version, granted_at, withdrawn_at, updated_at FROM emergency_communication_consents WHERE user_id = $1 ORDER BY channel",
        [request.user.id],
      ),
      pool.query(
        "SELECT id, contact_type, display_name, phone_e164, relationship, verification_status, verified_at, created_at FROM emergency_communication_contacts WHERE user_id = $1 AND verification_status <> 'revoked' ORDER BY CASE contact_type WHEN 'primary' THEN 0 WHEN 'alternative' THEN 1 ELSE 2 END, created_at",
        [request.user.id],
      ),
    ]);
    return {
      policyVersion: DEFAULT_POLICY_VERSION,
      completed: Boolean(profile.rowCount && profile.rows[0].policy_version === DEFAULT_POLICY_VERSION),
      profile: profile.rows[0] || null,
      consents: consents.rows,
      contacts: contacts.rows,
      providerCapabilities: {
        in_app: true,
        push: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
        audible: "device_permission_required",
        app_call: "available_when_both_users_are_online",
        sms: "not_configured",
        whatsapp_message: "not_configured",
        voice_call: "not_configured",
      },
    };
  });

  app.put("/api/emergency-communications/setup", {
    preHandler: requireAuth,
    config: { rateLimit: { max: 5, timeWindow: "1 hour" } },
  }, async (request, reply) => {
    if (!checkOrigin(request, reply)) return;
    let input;
    try {
      input = validateEmergencyOnboarding(request.body || {});
    } catch (error) {
      return reply.code(error.statusCode || 400).send({ error: error.message });
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO emergency_communication_profiles
          (user_id, policy_version, terms_accepted_at, privacy_acknowledged_at,
           emergency_policy_acknowledged_at, preferred_language, quiet_hours_enabled,
           quiet_hours_start, quiet_hours_end)
         VALUES ($1,$2,now(),now(),now(),$3,$4,$5,$6)
         ON CONFLICT (user_id) DO UPDATE SET
           policy_version=EXCLUDED.policy_version,
           terms_accepted_at=CASE WHEN emergency_communication_profiles.policy_version <> EXCLUDED.policy_version THEN now() ELSE emergency_communication_profiles.terms_accepted_at END,
           privacy_acknowledged_at=CASE WHEN emergency_communication_profiles.policy_version <> EXCLUDED.policy_version THEN now() ELSE emergency_communication_profiles.privacy_acknowledged_at END,
           emergency_policy_acknowledged_at=CASE WHEN emergency_communication_profiles.policy_version <> EXCLUDED.policy_version THEN now() ELSE emergency_communication_profiles.emergency_policy_acknowledged_at END,
           preferred_language=EXCLUDED.preferred_language,
           quiet_hours_enabled=EXCLUDED.quiet_hours_enabled,
           quiet_hours_start=EXCLUDED.quiet_hours_start,
           quiet_hours_end=EXCLUDED.quiet_hours_end,
           updated_at=now()`,
        [request.user.id, input.policyVersion, input.language, input.quietHoursEnabled, input.quietHoursStart, input.quietHoursEnd],
      );

      const existingPrimary = await client.query(
        "SELECT id, phone_e164 FROM emergency_communication_contacts WHERE user_id=$1 AND contact_type='primary' AND verification_status <> 'revoked' FOR UPDATE",
        [request.user.id],
      );
      let primaryContactId;
      if (existingPrimary.rowCount) {
        primaryContactId = existingPrimary.rows[0].id;
        if (existingPrimary.rows[0].phone_e164 !== input.phone) {
          await client.query(
            "UPDATE emergency_communication_contacts SET phone_e164=$2, verification_status='unverified', verified_at=NULL, contact_consent_at=now(), updated_at=now() WHERE id=$1",
            [primaryContactId, input.phone],
          );
          await client.query(
            "UPDATE emergency_communication_verification_challenges SET consumed_at=now() WHERE contact_id=$1 AND consumed_at IS NULL",
            [primaryContactId],
          );
        }
      } else {
        const inserted = await client.query(
          `INSERT INTO emergency_communication_contacts
            (user_id, contact_type, phone_e164, verification_status, contact_consent_at)
           VALUES ($1,'primary',$2,'unverified',now()) RETURNING id`,
          [request.user.id, input.phone],
        );
        primaryContactId = inserted.rows[0].id;
      }

      for (const channel of EMERGENCY_CHANNELS) {
        const consented = input.consents[channel];
        await client.query(
          `INSERT INTO emergency_communication_consents
            (user_id, channel, consented, policy_version, granted_at, withdrawn_at)
           VALUES ($1,$2,$3,$4,CASE WHEN $3 THEN now() ELSE NULL END,CASE WHEN $3 THEN NULL ELSE now() END)
           ON CONFLICT (user_id, channel) DO UPDATE SET
             consented=EXCLUDED.consented,
             policy_version=EXCLUDED.policy_version,
             granted_at=CASE WHEN EXCLUDED.consented THEN now() ELSE emergency_communication_consents.granted_at END,
             withdrawn_at=CASE WHEN EXCLUDED.consented THEN NULL ELSE now() END,
             updated_at=now()`,
          [request.user.id, channel, consented, input.policyVersion],
        );
        await client.query(
          "INSERT INTO emergency_communication_consent_history (user_id,channel,consented,policy_version,actor_id) VALUES ($1,$2,$3,$4,$5)",
          [request.user.id, channel, consented, input.policyVersion, request.user.id],
        );
      }
      await client.query("COMMIT");
      await addAudit(request.user.id, "emergency_communication.onboarding_saved", "EmergencyCommunication", primaryContactId, {
        language: input.language,
        consented_channels: EMERGENCY_CHANNELS.filter((channel) => input.consents[channel]),
        withdrawn_channels: EMERGENCY_CHANNELS.filter((channel) => !input.consents[channel]),
        phone_changed: !existingPrimary.rowCount || existingPrimary.rows[0].phone_e164 !== input.phone,
      });
      return reply.code(200).send({
        success: true,
        completed: true,
        primaryContact: { id: primaryContactId, phone: input.phone, verificationStatus: "unverified" },
        message: "Preferences saved. Phone verification and provider activation are still required before external alerts can be sent.",
      });
    } catch (error) {
      await client.query("ROLLBACK");
      request.log.error({ err: error }, "Emergency communication onboarding save failed");
      return reply.code(503).send({ error: "Emergency communication preferences could not be saved." });
    } finally {
      client.release();
    }
  });
}
