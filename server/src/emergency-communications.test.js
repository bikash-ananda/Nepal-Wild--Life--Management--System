import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_POLICY_VERSION,
  EMERGENCY_CHANNELS,
  normalizeE164Phone,
  validateEmergencyOnboarding,
} from "./emergency-communications.js";

test("normalizes valid Nepal mobile numbers to E.164", () => {
  assert.equal(normalizeE164Phone("9801234567"), "+9779801234567");
  assert.equal(normalizeE164Phone("+977 980-123-4567"), "+9779801234567");
  assert.equal(normalizeE164Phone("9779801234567"), "+9779801234567");
});

test("rejects malformed or non-Nepal mobile numbers", () => {
  for (const value of ["", "1234567890", "+1 2025550100", "+97798012345", "98012345678"]) {
    assert.throws(() => normalizeE164Phone(value), /valid Nepal mobile number/);
  }
});

test("requires all policy acknowledgements and mandatory in-app channel", () => {
  const base = {
    policyVersion: DEFAULT_POLICY_VERSION,
    termsAccepted: true,
    privacyAcknowledged: true,
    emergencyPolicyAcknowledged: true,
    primaryPhone: "9801234567",
    consents: { in_app: true },
  };
  assert.equal(validateEmergencyOnboarding(base).consents.in_app, true);
  assert.throws(() => validateEmergencyOnboarding({ ...base, termsAccepted: false }), /accept all required policies/);
  assert.throws(() => validateEmergencyOnboarding({ ...base, consents: { sms: true } }), /In-app safety notifications/);
});

test("external channels are independent opt-ins and are never inferred", () => {
  const result = validateEmergencyOnboarding({
    policyVersion: DEFAULT_POLICY_VERSION,
    termsAccepted: true,
    privacyAcknowledged: true,
    emergencyPolicyAcknowledged: true,
    primaryPhone: "+9779801234567",
    consents: { in_app: true, sms: true },
  });
  assert.equal(result.consents.sms, true);
  assert.equal(result.consents.voice_call, false);
  assert.equal(result.consents.whatsapp_message, false);
  assert.deepEqual(Object.keys(result.consents).sort(), [...EMERGENCY_CHANNELS].sort());
});

test("validates quiet hours and language safely", () => {
  const base = {
    termsAccepted: true, privacyAcknowledged: true, emergencyPolicyAcknowledged: true,
    primaryPhone: "9801234567", consents: { in_app: true },
  };
  assert.equal(validateEmergencyOnboarding({ ...base, language: "en", quietHours: { enabled: true, start: "22:00", end: "06:00" } }).language, "en");
  assert.throws(() => validateEmergencyOnboarding({ ...base, quietHours: { enabled: true, start: "25:00", end: "06:00" } }), /quiet-hour/);
  assert.throws(() => validateEmergencyOnboarding({ ...base, quietHours: { enabled: true, start: "22:00", end: "22:00" } }), /quiet-hour/);
});
