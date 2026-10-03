---
name: Event Calendar Platform
overview: Greenfield build of the multi-tenant City Events Calendar as a Node.js/Express monolith with EJS views, MongoDB, and platform-managed integrations (S3/iDrive e2, OpenAI, Resend email). Full v1 covers admin, public calendar, AI features, dashboard, audit, notifications, and REST API.
todos:
  - id: scaffold
    content: "Scaffold Express/EJS project: app bootstrap, env config, MongoDB connection, health route, base mobile-first layout (RTL), render.yaml"
    status: completed
  - id: platform-settings
    content: Implement PlatformSettings model (encrypted S3/OpenAI/Resend), super-admin UI with connection test actions
    status: completed
  - id: auth-rbac
    content: Sessions, User model, super_admin/manager/editor RBAC middleware, seed super admin
    status: completed
  - id: tenants-admin
    content: Tenant CRUD (super admin), TenantSettings, categories, audiences, user invite/roles
    status: completed
  - id: events
    content: Event model with i18n translations, rich text sanitization, CRUD UI, filters/sort, editor scoping
    status: completed
  - id: media-s3
    content: S3 client (iDrive e2), upload pipeline (multer/sharp), media library with folders/tags/duplicate detection
    status: completed
  - id: public-calendar
    content: Public routes /c/:slug with month/week/day/agenda/list/cards, search/filter, ICS download, branding
    status: completed
  - id: ai-features
    content: AI translation preview/save + marketing generator using platform OpenAI key and tenant prompt/model
    status: completed
  - id: dashboard-audit-notify
    content: Manager dashboard widgets, audit log on mutations, in-app + email notifications
    status: completed
  - id: rest-api
    content: REST API v1 with ApiToken auth, events/categories/audiences/users/images endpoints, webhook registration stub
    status: completed
  - id: deploy-polish
    content: Seed demo data, index migration script, WCAG/RTL polish, end-to-end verification on Render
    status: completed
isProject: false
---

# Event Calendar Platform — Full v1 Build Plan

## Context

- **Starting point:** Only [`docs/event-calender.md`](docs/event-calender.md) exists; no application code yet.
- **Stack (confirmed):** Node.js + Express, EJS templates (same process), MongoDB, S3-compatible storage (iDrive e2).
- **Integration model (confirmed):** Platform-wide only — one S3 config, one OpenAI key, one **Resend** account in **Platform Settings**. Tenants configure branding, supported languages, default AI prompt, and preferred model (from models fetched using the platform key).
- **PRD deviation to document:** Section 8 (per-tenant OpenAI API key) is replaced by platform-managed keys; tenants keep prompt + model preference only.

## Architecture

```mermaid
flowchart TB
  subgraph client [Clients]
    AdminUI[Admin EJS UI]
    PublicUI[Public Calendar EJS]
    APIClients[REST API Clients]
  end

  subgraph express [Express Monolith]
    WebRoutes[Web Routes]
    APIRoutes[API Routes v1]
    Middleware[Auth Tenant RBAC RateLimit]
    Services[Domain Services]
  end

  subgraph data [Data and Integrations]
    Mongo[(MongoDB)]
    S3[(iDrive e2 S3)]
    OpenAI[OpenAI API]
    Resend[Resend Email]
  end

  AdminUI --> WebRoutes
  PublicUI --> WebRoutes
  APIClients --> APIRoutes
  WebRoutes --> Middleware --> Services
  APIRoutes --> Middleware --> Services
  Services --> Mongo
  Services --> S3
  Services --> OpenAI
  Services --> Resend
```

**Tenant isolation:** Every tenant-scoped document includes `tenantId`. All reads/writes go through a tenant context middleware that resolves the tenant from URL slug (admin + public) and rejects cross-tenant access.

**Routing convention:**
- Platform super admin: `/platform/*`
- Tenant admin: `/admin/:tenantSlug/*`
- Public calendar: `/c/:tenantSlug/*` (month, week, day, agenda, list, cards, event detail)
- REST API: `/api/v1/*` with tenant header or scoped token

**Environment variables (minimal):** Only infrastructure secrets outside the app DB:
- `MONGODB_URI`, `SESSION_SECRET`, `ENCRYPTION_KEY` (AES-256 for platform settings at rest), `PORT`, `NODE_ENV`, optional `APP_BASE_URL`

Everything else (S3 endpoint/bucket/keys, OpenAI key, Resend API key + from address) is stored encrypted in MongoDB `PlatformSettings` and editable in the super-admin UI.

## Project Structure

```
event-calender/
├── package.json
├── render.yaml
├── .env.example
├── src/
│   ├── app.js                 # Express bootstrap
│   ├── server.js              # listen on 0.0.0.0:PORT
│   ├── config/env.js
│   ├── lib/
│   │   ├── crypto.js          # encrypt/decrypt platform secrets
│   │   ├── s3.js              # AWS SDK v3 S3 client (iDrive e2)
│   │   ├── openai.js
│   │   └── resend.js          # Resend SDK wrapper + email templates
│   ├── models/                # Mongoose schemas
│   ├── middleware/
│   │   ├── session.js
│   │   ├── requireAuth.js
│   │   ├── resolveTenant.js
│   │   ├── requireRole.js
│   │   └── audit.js
│   ├── services/              # business logic per domain
│   ├── routes/
│   │   ├── web/               # EJS page routes
│   │   └── api/v1/            # REST JSON routes
│   └── views/                 # EJS layouts + partials
├── public/
│   ├── css/
│   └── js/                    # admin + public client scripts
└── scripts/
    ├── seed.js                # super admin + demo tenant
    └── migrate-platform.js
```

**View engine:** EJS with a shared mobile-first layout (RTL support for Hebrew default), partials for nav, flash messages, and form components.

**Key npm packages:** `express`, `ejs`, `mongoose`, `@aws-sdk/client-s3`, `@aws-sdk/lib-storage`, `multer`, `sharp`, `openai`, `resend`, `bcrypt`, `express-session`, `connect-mongo`, `helmet`, `express-rate-limit`, `zod`, `dompurify` + `jsdom` (sanitize rich HTML server-side).

## Data Model (MongoDB)

| Collection | Purpose | Key fields |
|---|---|---|
| `PlatformSettings` | Singleton integrations | `s3`, `openai`, `resend` (`apiKey` encrypted, `fromEmail`, `fromName`), `updatedAt` |
| `Tenant` | Tenant root | `slug`, `name`, `status`, `domain?`, branding refs |
| `TenantSettings` | Calendar + AI prefs | `defaultLanguage`, `supportedLanguages[]`, `timezone`, `dateFormat`, `colors`, `logoMediaId`, `aiDefaultPrompt`, `aiPreferredModel` |
| `User` | Auth + membership | `email`, `passwordHash`, `platformRole?`, `tenantMemberships[{tenantId, role, active}]` |
| `Category` | Per tenant | `tenantId`, `name` (i18n map), `sortOrder` |
| `Audience` | Per tenant | `tenantId`, `name` (i18n map) |
| `Event` | Core entity | `tenantId`, `status`, `createdBy`, `translations{lang:{title, descriptionHtml}}`, `start/end`, `audienceIds[]`, `categoryIds[]`, `pricing`, `coverMediaId`, `galleryMediaIds[]` |
| `MediaAsset` | Media library | `tenantId`, `folder`, `tags[]`, `s3Key`, `variants{}`, `usageRefs[]`, `hash` (duplicate detection) |
| `AuditLog` | Immutable audit | `tenantId?`, `actorId`, `action`, `entityType`, `entityId`, `metadata`, `createdAt` |
| `Notification` | In-app + email queue | `userId`, `tenantId?`, `type`, `payload`, `readAt`, `emailSentAt` |
| `ApiToken` | REST auth | `tenantId`, `name`, `tokenHash`, `scopes[]`, `webhookUrl?` |

**Indexes:** `{ tenantId, status, startAt }`, `{ tenantId, "translations.he.title": "text" }` (text index per supported langs or compound text), `{ tenantId, categoryIds }`, `{ tenantId, audienceIds }`, `{ email: 1 }` unique on users.

**Event translations:** Store as `translations: { he: { title, descriptionHtml }, en: {...} }`. UI shows missing-language badges per PRD §5.

## Email (Resend)

Platform Settings stores Resend credentials (encrypted):

- `resend.apiKey` — Resend API key (`re_...`)
- `resend.fromEmail` — verified sender domain address (e.g. `events@yourdomain.com`)
- `resend.fromName` — display name (e.g. `City Events Calendar`)

**Implementation:** [`src/lib/resend.js`](src/lib/resend.js) wraps the official `resend` npm package. A thin `emailService` in `src/services/emailService.js` loads decrypted settings, sends transactional mail, and logs failures to `Notification` for retry.

**Email types in v1:**
- User invite (magic link or temp password)
- Password reset
- Event published (notify tenant managers)
- AI translation / marketing generation completed

Super-admin Platform Settings includes a **Send test email** button that calls `resend.emails.send()` to the logged-in admin’s address.

**Note:** Sender domain must be verified in the Resend dashboard before production use; document this in `.env.example` / setup notes.

## Roles and Permissions (RBAC)

| Role | Scope | Capabilities |
|---|---|---|
| `super_admin` | Platform | Tenants CRUD/suspend, platform settings, global analytics stub |
| `manager` | Tenant | Full calendar, users, categories, audiences, settings, all events, AI tools |
| `editor` | Tenant | Own events CRUD (draft delete), submit for publish, AI translate, upload images |

Enforced in [`requireRole.js`](src/middleware/requireRole.js) + service-layer checks (editors filtered by `createdBy` on list/detail/update).

## Feature Modules (mapped to PRD)

### 1. Foundation and Platform Settings (PRD §3, §18, §21)
- Express app with Helmet, rate limiting, session (Mongo store), health check `GET /health`
- Super-admin bootstrap via seed script
- Platform Settings UI: test S3 upload, test OpenAI model list fetch, test Resend send (to super-admin email)
- Encrypt secrets at rest with `ENCRYPTION_KEY`

### 2. Multi-Tenant Admin Shell (PRD §4, §7, §12)
- Super admin: create/suspend tenants
- Tenant manager: calendar settings (name, logo, colors, languages, timezone, date format, SEO fields, AI default prompt, model selector populated from platform OpenAI key)
- User invite flow (email via platform Resend), role assignment, deactivate, password reset
- Categories and audiences CRUD with i18n names

### 3. Events Admin (PRD §6, §11)
- Event form: multilingual tabs, rich text (TipTap or Quill embedded in EJS page), date/time, audiences, categories, pricing
- Status workflow: `draft` → `published` → `archived`
- Admin list with filters (date range, audience, category, status, creator, language completeness, price, text search) and sorting (newest, oldest, upcoming, alphabetical, recently updated)
- Editor scoping: only own events unless manager

### 4. Media Library (PRD §13)
- Upload via drag-and-drop (`multer` memory → `sharp` resize/optimize → S3 put)
- Tenant-prefixed keys: `{tenantSlug}/media/{uuid}.{ext}`
- Folders, search, tags, duplicate detection (perceptual hash or SHA256 of optimized buffer)
- Usage tracking on event reference; global replace updates all `MediaAsset.usageRefs`

### 5. Public Calendar (PRD §15, §16)
- Responsive views: month, week, day, agenda, list, cards
- Event detail page with share links, “Add to Calendar” (ICS download), register placeholder (future field stub)
- Search + same filters as admin (public-safe subset)
- Tenant branding from `TenantSettings` (CSS variables for primary/secondary colors, logo)

**Client calendar UI:** FullCalendar (loaded from `public/js`) with server-rendered initial data + fetch for view changes, or progressive enhancement via `/api/v1/events` public endpoints.

### 6. AI Translation (PRD §9)
- “Translate” action on event edit page
- Select source + target languages → call OpenAI using platform key + tenant preferred model
- Preview modal before save; manual edit after save
- Audit log entry + optional in-app/email notification on completion

### 7. AI Marketing Generator (PRD §10)
- Manager page: date range, audience, categories, keywords, language, platform (Facebook, Instagram, WhatsApp, newsletter, website, SMS, custom)
- Compose prompt from tenant default prompt + structured event summary
- Generate multiple versions; copy-to-clipboard UI (no auto-posting in v1)

### 8. Dashboard (PRD §14)
- Manager dashboard widgets: upcoming/draft/published counts, events this month, top categories, translation completion %, AI usage count (from audit), editor activity, content completion score

### 9. Notifications (PRD §17)
- In-app notification bell in admin layout
- Email via **Resend** for: user invited, event published (manager), translation/AI completed
- `src/lib/resend.js` centralizes send + HTML/text templates (invite, password reset, notification digest)
- Background send inline on action (no separate worker in v1; queue in `Notification` collection for retry on Resend failure)

### 10. Audit Log (PRD §19)
- Middleware/service helper `audit(action, entity, metadata)` on all mutating operations listed in PRD
- Manager + super admin read-only audit views with filters

### 11. REST API (PRD §20)
- Versioned `/api/v1` with Bearer token auth (`ApiToken`)
- Endpoints: events, categories, audiences, users (manager only), images, translations (AI trigger), calendar settings (read), webhooks registration stub
- Rate limiting per token; tenant scoped
- JSON schema aligned with internal models; pagination + same filters as admin

## Security Checklist (PRD §18)

- Tenant isolation enforced in every service method
- bcrypt passwords, HTTP-only secure sessions
- CSRF tokens on all admin POST forms
- DOMPurify sanitization on rich text save
- Rate limit login, AI endpoints, API
- Audit log for sensitive changes
- S3 objects served via presigned URLs or proxy route (no public bucket ACL)
- Platform secrets never returned decrypted to client (mask in UI)

## UI Approach (mobile-first, same process)

- **CSS:** Single design system in `public/css/app.css` — mobile-first breakpoints, RTL `dir="rtl"` when Hebrew active
- **Admin:** Sidebar collapses to bottom nav on mobile; touch-friendly forms
- **Public:** Card-first list view default on mobile; calendar grid on tablet+
- **Accessibility:** semantic HTML, focus states, ARIA on modals, WCAG AA color contrast using tenant colors with validation

## Deployment (Render)

[`render.yaml`](render.yaml) web service:
- `buildCommand`: `npm install`
- `startCommand`: `node src/server.js`
- Bind `0.0.0.0:$PORT`
- Env: `MONGODB_URI`, `SESSION_SECRET`, `ENCRYPTION_KEY`
- `healthCheckPath: /health`
- Pre-deploy: `node scripts/migrate-platform.js` (ensure indexes + platform settings doc)
- **No local filesystem for uploads** — all media to S3 (ephemeral disk on Render)

## Implementation Order

Build vertically in this sequence so each step is testable:

```mermaid
flowchart LR
  S1[Scaffold and PlatformSettings]
  S2[Auth RBAC Tenants]
  S3[Categories Audiences Settings Users]
  S4[Events CRUD Filters]
  S5[Media S3 Library]
  S6[Public Calendar]
  S7[AI Translate Marketing]
  S8[Dashboard Audit Notifications]
  S9[REST API Webhooks stub]
  S10[Seed Render deploy polish]

  S1 --> S2 --> S3 --> S4 --> S5 --> S6 --> S7 --> S8 --> S9 --> S10
```

## Out of Scope for v1 (PRD future items)

Recurring/multi-day events, venues/GPS, ticket URLs, native apps, push/WhatsApp/Slack notifications, GraphQL, white-label domains, approval workflow reviewer role, favorites, analytics dashboard beyond basic widgets, marketing auto-posting.

## Verification Plan

- Seed script creates super admin + demo tenant with sample categories/events
- Manual test matrix: each role login, editor isolation, tenant A cannot access tenant B, platform settings test buttons (S3, OpenAI, **Resend test email**), S3 upload + public image display, AI translate preview/save, marketing generator output, public calendar views + ICS, API token CRUD on events, audit entries for each action
- Health check passes for Render deploy
