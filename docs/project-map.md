# Project map

Mapped on 2026-10-03 from the working tree, GitHub, recovered Cursor context,
Atlas inventory, and the deployed health endpoint.

## Identity and current baseline

| Item | Finding |
| --- | --- |
| GitHub | [omrigonen2/harish-event-calendar](https://github.com/omrigonen2/harish-event-calendar), public |
| Local directory | `event-calender` (existing spelling; package name matches) |
| Branch at handoff | `main` |
| App baseline | `7949158a5ab023eca37d45f00ee453d3669ba6f4`, matches remote `main` at mapping time |
| Product | Multi-tenant culture and events calendar; initial tenant `harish` |
| Runtime | Node >=20, ES modules; locally Node 22.15.0 / npm 11.5.2 |
| Persistence | MongoDB via Mongoose; Mongo-backed web sessions; S3 media |
| Rendering | Express 5, EJS + ejs-mate; browser JavaScript and shared CSS |
| Integrations | OpenAI, Resend, AWS SDK v3 for S3-compatible iDrive e2 |
| Product specification | [Original PRD](event-calender.md), broader than implemented behavior |
| Agent guidance | [AGENTS.md](../AGENTS.md) |

## Request and data flow

```mermaid
flowchart TD
  Server[server.js: connect MongoDB, then listen] --> App[app.js: Express setup]
  App --> Static[public assets]
  App --> Health[/health: DB readiness]
  App --> Share[/s/:code: filtered calendar redirect]
  App --> API[/api/v1: token auth and API rate limits]
  App --> Web[session, current user, CSRF, view helpers]
  Web --> Auth[login, invitations, password reset]
  Web --> Platform[/platform: super admin]
  Web --> Admin[/admin/:tenantSlug: membership and permissions]
  Web --> Public[/c/:tenantSlug: active tenant and published events]
  API --> Services[domain services]
  Platform --> Services
  Admin --> Services
  Public --> Services
  Services --> Models[Mongoose models / MongoDB]
  Services --> Settings[settingsService: platform defaults and tenant overrides]
  Settings --> Integrations[S3 / OpenAI / Resend / SendGrid]
```

Order matters: health, short shares, and the API mount before the web session and
CSRF stack. The API index is public; its resource routes require bearer tokens.
Web session cookies are httpOnly, sameSite lax, secure in production. Helmet is
installed, but CSP and COEP are currently disabled in `src/app.js`.

## Where to make changes

| Area | Main entry points | Related UI / helpers |
| --- | --- | --- |
| Startup and environment | `src/server.js`, `src/app.js`, `src/config/env.js`, `src/lib/db.js` | `.env.example`, `render.yaml` |
| Authentication | `src/routes/web/auth.js`, `src/services/authService.js` | `src/views/auth`, session/current-user/CSRF/rate-limit middleware |
| Tenants and platform | `src/routes/web/platform.js`, `tenantService.js`, `settingsService.js` | `src/views/platform`, `src/models/Tenant*.js`, `PlatformSettings.js` |
| Permission enforcement | `src/lib/permissions.js`, `src/middleware/requireRole.js`, `resolveTenant.js` | `User.js`, `src/views/partials/admin-nav.ejs` |
| Event CRUD and filters | `src/routes/web/admin/events.js`, `src/services/eventService.js` | `src/models/Event.js`, `src/views/admin/events`, `public/js/event-form.js` |
| Recurring events and local time | `public/js/recurrence.js`, occurrence helpers in `eventService.js` | `public/js/recurrence-form.js`, `admin/events/recurrence.ejs`, [usage and verification](recurrence-and-ui.md) |
| Free advance registration / event links / empty calendar deletion | `eventRegistration.js`, `eventService.js`, `tenantDeletionService.js` | [Behavior and safeguards](registration-and-calendar-cleanup.md) |
| Taxonomies | `src/routes/web/admin/taxonomy.js`, `src/services/taxonomyService.js` | Category/Audience/EventCharacter models, `taxonomy-manager.ejs`, `public/js/admin.js` |
| Media and AI aspect edit | `src/routes/web/admin/media.js`, `src/services/mediaService.js` | `MediaAsset.js`, `eventCover.js`, `eventCoverAspect.js`, `public/js/media-aspect.js` |
| AI translation / marketing | `src/routes/web/admin/ai.js`, `src/services/aiService.js` | `src/lib/openai.js`, event form, `src/views/admin/marketing.ejs` |
| Public calendar / event / ICS | `src/routes/web/public.js` | `src/views/public`, `public/js/public.js`, `src/lib/ics.js` |
| Filtered short links | `src/routes/web/share.js`, `src/lib/calendarLink.js` | `src/models/ShareLink.js`, marketing and public routes |
| Content / interface languages | `src/lib/i18n.js`, `tenantLanguages.js`, `ui-i18n.js` | `src/config/constants.js`, `src/lib/helpers.js`, layouts |
| Users | `src/routes/web/admin/users.js`, `src/services/userService.js` | Platform tenant-user page, `src/models/User.js` |
| Dashboard | `src/routes/web/admin/dashboard.js`, `src/services/dashboardService.js` | `src/views/admin/dashboard.ejs` |
| Audit and notifications | `auditService.js`, `notificationService.js`, `emailService.js` | Admin audit/notifications routes and views, `src/lib/emailTemplates.js`, `resend.js`, `sendgrid.js` |
| REST API | `src/routes/api/v1/index.js` and resource routers | `src/middleware/apiAuth.js`, `src/services/apiTokenService.js` |
| Branding and shared styling | `src/config/harishBrand.js`, `src/lib/calendarBrand.js` | `public/css/harish-hayom.css`, shared layouts, and tenant branding settings |

Unqualified service filenames in the table are under `src/services/`.

The `harish` calendar and the shared sign-in and platform screens use the
supplied Harish Tarbut logo and the [Harish Hayom](https://www.harishhayom.co.il/)
red accent.
The Harish theme treats the original blue and dark seed colors as legacy
defaults, and renders saved custom colors when they differ from those defaults.
Other tenant calendars and their administration screens use their own colors.
The cropped logo and its favicon are served locally from `public/brand`.
The root of `events.harishhayom.co.il` opens the public Harish calendar for
signed-out visitors. The sign-in page is at `/login`.

## Data model

| Model | Responsibility / relationships |
| --- | --- |
| PlatformSettings | Singleton; encrypted S3/OpenAI/Resend/SendGrid defaults and event-cover AI settings |
| Tenant | Slug, name, active/suspended status, domain field |
| TenantSettings | One per tenant; branding, SEO, languages, timezone, AI prompt/model, optional encrypted integration overrides |
| User | Global login identity; active tenant memberships, legacy roles and five permission flags, invite/reset tokens |
| Event | Tenant, creator, draft/published/archived status, translation Map, dates/timezone, optional recurrence, taxonomy/media references, pricing |
| Category / Audience / EventCharacter | Separate tenant taxonomies; translated names and ordering |
| MediaAsset | Tenant/owner, S3 key, dimensions, hash for duplicate detection, folder/tags, usage references |
| ShareLink | Tenant, unique eight-character code, saved calendar filters, creator |
| ApiToken | Tenant, creator, hashed bearer token, scopes, revocation and webhook URL |
| AuditLog | Action, actor, entity and metadata; tenant when applicable |
| Notification | Recipient, optional tenant, message/link, read state and email state |

Events have tenant/status/start, tenant/category, tenant/audience, and
tenant/event-character indexes. Search currently uses escaped title regexes over
supported languages rather than the text indexes proposed in the old plan.
`sessions` is managed by connect-mongo rather than a project model.

## Routes and implemented behavior

The October update adds optional registration/purchase links, single-event marketing,
tenant marketing instructions and a fixed footer, plus the shared UI refresh.
See [feature and verification notes](marketing-and-ui.md).

Email now supports an explicit Resend/SendGrid provider with encrypted platform
credentials and super-admin-controlled tenant overrides. Tenant managers can
create new active accounts without invitation. Existing identities keep their
credentials and use the invitation flow. See [email and user notes](email-and-users.md).

The October 17 local update adds daily/weekly/monthly recurrence, occurrence-aware
public calendar/detail/ICS, local-time inputs and shared interface improvements.
See [recurrence and UI notes](recurrence-and-ui.md) for semantics and limits.

- `/`: login redirect or appropriate platform/tenant dashboard.
- Auth: `/login`, `/logout`, password invitation/reset pages in the auth router.
- `/platform`: tenants, direct tenant-user creation, tenant integration overrides,
  platform integrations/media settings, and global audit.
- `/admin/:tenantSlug`: dashboard, event CRUD/status, media, categories, audiences,
  event characters, users, settings/API tokens, AI translation/marketing, audit,
  notifications. Permission flags govern actions and record scope.
- `/c/:tenantSlug`: month/week/day/agenda/list/cards, automatic filtering, event
  detail, event ICS download, tenant media redirects. Published events only;
  calendar grids fetch their visible period; lists default to the coming year.
  Occurrence responses cap at 2000 with an explicit truncation notice.
- `/s/:code`: short filtered calendar link; context persists into event/back links.
- `/api/v1`: events, categories, audiences, event-characters, users, images,
  translations, calendar, and webhooks, including `/events/occurrences` reads.
  Tokens authorize tenant-wide resources
  through scopes; they do not inherit interactive editor ownership scope.

AI supports event translation preview/save, configurable automatic missing
translations, taxonomy translation/bulk fill, marketing content from filters with
optional short links, and cover aspect correction with preview/remake/apply.
Media is auto-rotated, bounded to 2000 px, converted to WebP, and deduplicated by
tenant/hash. Corrected covers use supported OpenAI request sizes then fit into
configurable output dimensions, default 1200 × 675, without cropping.

## Local operations and validation

1. Install locked dependencies with `npm ci` when an installation is needed.
2. Configure infrastructure values from `.env.example`. A local `.env` already
   exists and is ignored; its values are not included in this documentation.
3. Start with `npm run dev` (Node watch) or `npm start`; startup requires MongoDB.
4. Use `/health`, `/login`, `/c/harish`, and `/admin/harish/dashboard` as entry points.

Database maintenance commands have side effects: `npm run migrate` synchronizes
indexes and creates platform settings, `npm run seed` creates/updates demo data,
branding and seeded accounts, and `npm run db-sync` replaces destination collection
contents. They were not run during this handoff.

At the initial handoff there was no test/lint/build script or checked-in CI workflow.
`npm test` now runs the Node test runner; see [marketing and UI changes](marketing-and-ui.md). Baseline verification
on 2026-10-03: **88 JavaScript files passed `node --check`; 36 EJS templates compiled**
using the installed EJS library. Compilation does not prove render-time locals or
page behavior. The deployed `/health` returned HTTP 200 with DB connected. No
authenticated role/UI flows, integration calls, email sends, or write operations
were exercised.

## Deployment and external resources

| Resource | Evidence / status at handoff |
| --- | --- |
| Render app | [harish-event-calendar.onrender.com](https://harish-event-calendar.onrender.com); URL recovered from Cursor, health verified HTTP 200 |
| Public Harish calendar | [Calendar](https://harish-event-calendar.onrender.com/c/harish); path derived from routes, UI not exercised |
| Render configuration | `render.yaml`: Node web service `harish-event-calendar`, starter plan, `npm install`, predeploy migration, `node src/server.js`, `/health`, commit auto-deploy trigger |
| Historical Render service ID | `srv-d90ad467r5hc73b0bt40`; recovered from Cursor, not confirmed through current Render inventory |
| Atlas project | `Harish`, ID `69deaeda63b513e10986e80d`; verified through Atlas connector |
| Atlas calendar cluster | `harish-events`, FREE, AWS `EU_CENTRAL_1`, IDLE and unpaused; verified through Atlas connector |

The Atlas project contains other clusters (`HarishEvents`, `rabbizigdon`); do not
assume they belong to this app. The calendar cluster association comes from Cursor
history and matching inventory; the deployed environment's connection was not
inspected. The Render workspace was confirmed for the October feature update and the service
identity, repository, `main` branch, and commit auto-deploy were verified. The live
service did not report a healthCheckPath even though the Blueprint defines one. Live dashboard configuration can differ from YAML.

## Gaps and follow-up candidates

These are observations, not extra changes made as part of the handoff:

- **Ownership filter precedence (fixed):** creator filters can no longer override
  enforced owner scope. Marketing chooser and generation now enforce the same
  scope; automated tests cover own/all records and cross-tenant rejection.
- **Timezone handling:** inputs, list filters, recurring dates and dashboard month
  boundaries now use tenant/event local time. Existing stored instants remain;
  verify historical data and production rendering before release.
- **Cover display:** latest fixes preserve generated output and event-detail
  covers with `contain`; some cards/thumbnails still use `object-fit: cover`.
  Confirm the intended behavior for artwork containing text in every display.
- **Seed credentials:** the seed script contains fixed account credentials and
  can reset an existing account. Review this before another reseed; no credentials
  are copied into the handoff documents.
- **Localization:** content supports four languages, while UI catalogs implement
  Hebrew/English. FullCalendar explicitly distinguishes Hebrew from other locales.
- **Webhook delivery:** registration stores a URL; delivery is explicitly a stub.
- **Migration coverage:** `ShareLink` is not in the migration script's model list.
- **Roadmap vs implementation:** built-in ticketing/payment or registration processing,
  real campaign dispatch, push notifications, GraphQL, and domain-based tenant
  routing are not established by the current code. Stored fields or PRD entries
  should not be described as delivered features.
