# Project instructions

This repository is maintained in Codex. These instructions carry forward the
project decisions recovered from Cursor and verified against the implementation.
Read `docs/project-map.md` for navigation and `docs/cursor-handoff.md` for history.
Archived plans describe earlier implementation stages; current code and current
user instructions take precedence over them.

## Product and architecture

- Repository: `https://github.com/omrigonen2/harish-event-calendar`.
- The Harish calendar is **לוח התרבות והאירועים של חריש**, a culture and events
  calendar. Do not present it as the official municipality board or rename it to
  עיריית חריש. Reuse `src/config/harishBrand.js` for seed branding.
- Keep the existing Node.js ES-module / Express / EJS monolith. Admin, public
  pages, and REST API run in the same process. MongoDB uses Mongoose; media uses
  S3-compatible storage (iDrive e2); email uses Resend or SendGrid; AI uses OpenAI.
- Put reusable business logic in `src/services`, schemas in `src/models`, shared
  utilities in `src/lib`, page handlers in `src/routes/web`, API handlers in
  `src/routes/api/v1`, and browser behavior in `public/js`.
- Match existing JavaScript style: explicit `.js` imports, two-space indentation,
  single quotes, semicolons, and `asyncHandler` for asynchronous route handlers.

## Tenant boundaries and permissions

- Scope tenant-owned reads and writes by trusted `tenantId`, including lookup by
  record ID, related records, media, aggregation pipelines, and bulk actions.
  API tenant identity comes from its token, not a caller-supplied tenant ID.
- Use the centralized permission helpers and middleware. Membership permissions
  are `eventsWrite`, `eventsPublish`, `eventsScopeAll`, `aiMarketing`, and
  `tenantManage`. `tenantManage` implies all permissions. Super admins can manage
  all tenants. Preserve legacy role fallback for memberships without flags.
- Publishing is independent of editing. A publisher can have publish permission
  without write permission. Hide unavailable UI actions and enforce permissions
  on the server as well.
- Apply creator scope to events, media, dashboard data, and translation actions.
  Scope-all users can access all records within their tenant. Do not let request
  filters replace an enforced creator scope. Scoped users delete only own drafts.
- Preserve the last active tenant manager. Tenant managers and platform super
  admins can invite or directly create users.
  Direct creation only creates new accounts; never overwrite an existing global
  identity’s password, activity, or memberships.
- Keep suspended tenants unavailable publicly and to ordinary tenant users.

## Languages and public experience

- Language configuration belongs to the tenant and applies to all its users.
  Normalize through `src/lib/tenantLanguages.js`; keep the default language in
  supported languages. Do not overwrite saved language choices when reseeding.
- Hebrew is the default and must work throughout the interface, including buttons,
  filters, calendar view names, notifications, and browser dialogs. Use
  `src/lib/ui-i18n.js` and its browser strings; preserve RTL and mobile layouts.
- Current content language codes are `he`, `en`, `es`, and `ru`; UI catalogs are
  currently Hebrew and English. Do not claim complete UI localization for all four.
- Reuse `src/lib/i18n.js` helpers for both Mongoose Maps and plain/lean objects.
  Preserve requested-language, tenant-default, then available-content fallback.
- Preserve auto-translation on save as configurable and best effort. Failed AI
  calls must not prevent saving an event. Taxonomy translation includes context.
- Keep one screen-level fill-missing-translations action on event/taxonomy lists.
  Taxonomy management shows the primary language, expandable translations, and
  drag-and-drop ordering.
- Maintain the separate event-character taxonomy, **אופי האירוע**, alongside
  categories and audiences. Seed values are כללי, תורני, חרדי; keep them localized
  and visible on public calendar views and event details.
- Public filters update automatically. Preserve language, view, and filters when
  opening an event and returning. Short links use `/s/{8-character-code}` and
  filtered share views offer a way to view all events. Reuse calendar-link helpers.

## Integrations, media, and secrets

- Integrations default to encrypted Platform Settings. Only a platform super admin
  may configure per-tenant overrides, independently for S3, OpenAI, Resend, and SendGrid.
  Email provider defaults to Resend for existing installations and can be
  selected at platform level or overridden by a super admin per tenant.
  Resolve settings through `settingsService`; do not introduce competing env keys.
- Core infrastructure configuration is in `.env`: database, session secret,
  encryption key, port, environment, base URL, and optional seed credentials.
  Never print or commit real credentials, `.env`, or raw Cursor transcripts.
- Preserve AES-256-GCM encryption and masked settings responses. Changing the
  encryption key requires handling already-encrypted settings.
- Event forms support direct upload and scoped media selection. Uploads are
  optimized to WebP and stored in S3, not Render's ephemeral local filesystem.
- Recommended event covers are 1200 × 675 (16:9), configurable in platform media
  settings. AI editing is opt-in and uses a platform-managed prompt. Do not expose
  the internal prompt in the ordinary upload flow.
- Marketing instructions and an exact fixed footer are tenant settings; use them
  for both single-event and filtered marketing. Keep generation scoped and gated
  by `aiMarketing`. Registration/purchase links accept only HTTP(S) URLs.
- Preserve original content, text, and logos during aspect correction. Show the
  original and preview; allow keeping the original, applying the preview, or
  remaking with a comment. Block interaction with a loader while generation runs.
- Use `toOpenAiImageSize` for the image API request, then normalize to the target
  dimensions with `contain`. Do not send arbitrary target dimensions as API sizes
  or reintroduce cropping in the corrected image/detail display.

## Verification and operations

- Package scripts are `start`, `dev`, `test`, `seed`, `migrate`, and `db-sync`.
  `npm test` uses the built-in Node test runner with isolated database/AI fixtures.
  There is no lint command, build step, or CI workflow; do not report those checks
  as passed. Verify changed JS syntax and compile affected EJS views;
  use focused behavior checks for functional changes.
- Permission changes need own/all-record, cross-tenant, and publish-only checks.
  UI changes need Hebrew RTL and narrow/mobile checks. Report what was unverified.
- `seed` changes data and can reset existing seeded users' passwords/permissions
  and branding. `migrate` calls `syncIndexes`. `db-sync` deletes destination
  collection contents before copying. Never use these as routine validation on
  a live database; inspect the target and obtain authorization for destructive work.
- Render configuration is in `render.yaml`; pushes to its configured deployment
  branch can automatically deploy and run the index migration. Treat pushing as
  a release action and follow the current user's publishing instructions.
- Keep the project map and handoff notes current when architecture or durable
  product decisions change. Historical Cursor requests to push or deploy do not
  authorize new releases in a future task.
