# Email providers and direct user creation

The October 11, 2026 update adds SendGrid alongside Resend and enables tenant
managers to create new user accounts without an invitation email.

## Email setup

In **Platform → Integrations**, save the SendGrid API key, sender email, and sender
name. Use a key with Mail Send permission and a verified sender address or domain.
Then select **SendGrid** under **Email provider** and save. A provider-specific
test button sends to the signed-in super admin using that provider's saved
settings, even when another provider is active. A successful API submission
does not guarantee inbox delivery.

Existing installations continue using Resend until explicitly changed.
`PlatformSettings.emailProvider` selects the platform default. A super admin can
set `TenantSettings.integrations.emailProvider` to `resend` or `sendgrid`, or
leave it empty to inherit. Credentials and sender overrides remain independent
for each provider and inherit only from the same provider's platform settings.
Clearing a credential override leaves provider selection unchanged; selecting
the platform default restores provider inheritance.

API keys use the existing AES-256-GCM encryption. Masked settings expose only a
`hasApiKey` flag and sender fields; blank key inputs preserve the saved key.
No new environment variables or email SDK are required. All application email
uses `emailService` and `settingsService.getEmailConfig`; common templates live
in `src/lib/emailTemplates.js`. The Resend template export remains compatible.
SendGrid uses a 15-second timeout and no automatic retries or fallback provider,
to avoid duplicate deliveries after an ambiguous failure.

The request format follows the official
[SendGrid v3 Mail Send reference](https://www.twilio.com/docs/sendgrid/api-reference/mail-send/mail-send).

## User setup

**Users → Add user** accepts email, name, password, and the existing permission
flags. Tenant managers and platform super admins can create a new active account
without sending email. Passwords are bcrypt-hashed, require at least eight
characters, and may not exceed bcrypt's 72-byte limit. The manager shares the
password with the user separately. Audit entries exclude passwords and hashes.
The target tenant comes from the trusted route context, never the submitted body.

Direct creation rejects existing global identities, including pending accounts,
so it cannot reset another account's password, reactivate it, or change existing
memberships. Use the invitation flow for existing accounts. Unique-index conflicts
produce the same friendly error. The existing platform user form follows these
same rules. Password-reset actions now require membership in the current tenant.

## Verification

All 27 automated tests passed. All 13 changed JavaScript files passed syntax
checks, and all 36 EJS templates compiled.

- Automated coverage includes encrypted/masked credentials, legacy defaults,
  provider selection and tenant isolation, sender fallback, SendGrid payloads and
  failure handling, provider-specific tests, manager/super-admin creation,
  publish-only and other permission denial, existing-account protection,
  password hashing/limits, and cross-tenant reset rejection.
- Hebrew RTL forms were inspected in a browser at desktop width and 390 × 844;
  the mobile provider pages have no horizontal overflow. Real EJS user and
  integration pages render in isolated HTTP tests without exposing secrets.
- Database models and external mail providers are mocked. No real email was
  sent, no production account was created, and no SendGrid credential was
  configured during verification. Actual delivery requires configuration and
  a provider test in the deployed application.
