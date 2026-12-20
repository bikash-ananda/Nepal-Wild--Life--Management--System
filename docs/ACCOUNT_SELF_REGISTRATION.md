# WLMS Account Self-Registration

## Public registration

`/register` accepts Farmer and Researcher accounts. Applicants provide a name, email address, and password with at least 12 characters. Super Admin is not available for self-registration.

New accounts stay pending until the applicant opens the one-use email verification link. Verification links expire after 24 hours. Their SHA-256 hashes are stored in `email_verification_tokens`; raw links are sent only through the configured SMTP service and are not written to logs. Verification activates the selected Farmer or Researcher role. Re-sending a link is rate-limited and does not reveal whether an email address has an account.

Farmer accounts start with no site assignments. They can submit their own wildlife and conflict reports, but cannot access private site records until an administrator assigns the correct site. Farmer accounts do not receive staff call-center access. Researcher accounts receive the Researcher role after email verification, as approved for the pilot.

## Required configuration

The API uses existing Compose environment variables:

- `APP_ORIGIN` must be the public HTTPS application origin in production.
- `SMTP_HOST`, plus `SMTP_FROM` or `SMTP_USER`, must be configured for delivery.
- `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, and `SMTP_PASSWORD` follow the selected existing mail server configuration.
- `ALLOW_SELF_REGISTRATION=false` disables public account creation.

If email delivery is not configured, registration returns an explicit unavailable message and does not create a new account. If delivery fails after the account is saved, the applicant can use the resend action.

## Super Admin bootstrap

Super Admin cannot self-register. The existing bootstrap uses `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD`; `PRIMARY_SUPER_ADMIN_EMAIL` defaults to `bikashengineering100@gmail.com`, but an explicit `BOOTSTRAP_ADMIN_EMAIL` takes precedence. The server Compose file requires the bootstrap email and password to be present. Never put a password in chat or commit it to Git.

## Verification evidence needed for production readiness

- Confirm SMTP settings are present without printing their values.
- Confirm a new Farmer and Researcher can each receive and use a link.
- Confirm expired and already-used links fail.
- Confirm Farmer site scoping and Researcher access match the configured policy.
- Confirm the configured primary Super Admin email and active role without exposing password data.
