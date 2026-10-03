---
name: Granular Tenant Permissions
overview: Replace the binary manager/editor model with five tenant-level permission flags on each membership, enforce them across routes and UI, and add a platform super-admin flow to add users directly with password (no invite email).
todos:
  - id: permissions-core
    content: Add TENANT_PERMISSIONS constants, permissions.js helpers, extend User membership schema with migration from role
    status: completed
  - id: middleware-enforce
    content: Load tenantPermissions in resolveTenantAdmin; replace requireManager/editorScope with requirePermission/eventScope across routes
    status: completed
  - id: manager-users-ui
    content: Replace role dropdown with permission checkboxes in admin users invite/edit + userService setMembershipPermissions
    status: completed
  - id: platform-direct-add
    content: Add platform tenant users page + addUserDirect with password form for super admin
    status: completed
  - id: ui-nav-events
    content: Update admin-nav and events list/form to hide actions based on permissions; add Hebrew i18n strings
    status: completed
  - id: seed-migrate
    content: Update seed script and verify existing Harish users migrate correctly
    status: completed
isProject: false
---

# Granular Tenant Permissions

## Current state

Today permissions are a single `role` field on each membership (`manager` | `editor`) in [`src/models/User.js`](src/models/User.js):

```6:12:src/models/User.js
const membershipSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    role: { type: String, enum: Object.values(TENANT_ROLES), required: true },
    active: { type: Boolean, default: true },
  },
```

Enforcement is centralized in [`src/middleware/requireRole.js`](src/middleware/requireRole.js):
- `requireManager` gates settings, taxonomy, users, audit, AI marketing
- `editorScope(req)` returns `userId` for editors, `null` for managers (event/media/dashboard visibility)

There is **no platform UI** to manage tenant users; super admins only manage tenants at [`src/views/platform/tenants.ejs`](src/views/platform/tenants.ejs).

## Target permission model

Store **five booleans on each tenant membership** (tenant-level, not user-global):

| Permission key | User-facing label | Grants |
|---|---|---|
| `eventsWrite` | Add / edit events | Create events, edit events in scope, delete own drafts, AI translate on accessible events, media upload |
| `eventsPublish` | Publish events | Change status to `published` / `archived` on events in scope |
| `eventsScopeAll` | All tenant events (off = own only) | List/view/edit/publish scope widened to all tenant events + all tenant media |
| `aiMarketing` | AI marketing generation | `/ai/marketing` routes |
| `tenantManage` | Manager (all other) | Users, settings, categories, audiences, audit, API tokens, invite users, assign permissions |

**Rules:**
- `tenantManage === true` implies all other flags (checked + locked in UI).
- Super admin (`platformRole`) continues to act as full manager inside any tenant ([`resolveTenant.js`](src/middleware/resolveTenant.js)).
- **Publish is separate from write**: a user may have `eventsPublish + eventsScopeAll` without `eventsWrite` (publisher-only).
- **Scope applies to read + write + publish + delete** unless `tenantManage`.
- Prevent demoting/deactivating the **last active `tenantManage`** user in a tenant.

```mermaid
flowchart TD
  subgraph membership [TenantMembership]
    eventsWrite[eventsWrite]
    eventsPublish[eventsPublish]
    eventsScopeAll[eventsScopeAll]
    aiMarketing[aiMarketing]
    tenantManage[tenantManage]
  end

  tenantManage -->|implies| eventsWrite
  tenantManage -->|implies| eventsPublish
  tenantManage -->|implies| eventsScopeAll
  tenantManage -->|implies| aiMarketing

  eventsScopeAll -->|scope null| allEvents[All tenant events/media]
  eventsScopeAll -->|scope userId| ownEvents[Own events/media only]
```

## Migration from existing roles

Add `permissions` sub-object to membership schema with defaults derived from legacy `role`:

| Legacy role | New defaults |
|---|---|
| `manager` | all five `true` |
| `editor` | `eventsWrite: true`, all others `false` |

Keep `role` temporarily for backward compatibility in API/seed, but treat **`permissions` as source of truth**. On read, if `permissions` missing, derive from `role` once and save.

Update [`scripts/seed.js`](scripts/seed.js) Harish users to set explicit permissions (editor defaults for `revital.g@harish.muni.il`).

## Core implementation

### 1. Constants + permission helpers (new [`src/lib/permissions.js`](src/lib/permissions.js))

- Export `TENANT_PERMISSIONS` keys and preset helpers:
  - `fullManagerPermissions()`
  - `editorDefaultPermissions()`
  - `normalizePermissions(input)` — apply manager superset, ensure booleans
  - `permissionsFromRole(role)` — migration helper
- `isManager(permissions)` → `tenantManage`
- `eventScope(req)` → `null` if `tenantManage || eventsScopeAll`, else `req.user._id`
- `hasPermission(req, key)` — super admin always true

### 2. Data model ([`src/models/User.js`](src/models/User.js))

Extend `membershipSchema`:

```js
permissions: {
  eventsWrite: { type: Boolean, default: false },
  eventsPublish: { type: Boolean, default: false },
  eventsScopeAll: { type: Boolean, default: false },
  aiMarketing: { type: Boolean, default: false },
  tenantManage: { type: Boolean, default: false },
}
```

Add `userSchema.methods.permissionsFor(tenantId)` returning normalized permissions.

### 3. Middleware ([`src/middleware/requireRole.js`](src/middleware/requireRole.js), [`src/middleware/resolveTenant.js`](src/middleware/resolveTenant.js))

- Load `req.tenantPermissions` + `res.locals.tenantPermissions` in `resolveTenantAdmin`
- Replace `requireManager` with `requirePermission('tenantManage')` (keep `requireManager` as alias)
- Add `requirePermission(...keys)` middleware (403 if none match)
- Replace all `editorScope(req)` call sites with `eventScope(req)`

### 4. Route enforcement

| Area | File | Change |
|---|---|---|
| Events list/get | [`events.js`](src/routes/web/admin/events.js) | Scope via `eventScope`; creator filter only if `tenantManage` |
| Events create/edit POST | `events.js` | `requirePermission('eventsWrite')` |
| Events publish/archive POST | `events.js` | `requirePermission('eventsPublish')` + scope check |
| Events delete | `events.js` | Requires `eventsWrite`; non-managers only own drafts |
| AI translate | [`ai.js`](src/routes/web/admin/ai.js) | Accessible if user can access event (`getEvent` with scope) |
| AI marketing | `ai.js` | `requirePermission('aiMarketing')` instead of `requireManager` |
| Media | [`media.js`](src/routes/web/admin/media.js) | Keep scoped to `eventScope` |
| Dashboard | [`dashboard.js`](src/routes/web/admin/dashboard.js) | Pass `eventScope` |
| Settings/taxonomy/users/audit | existing files | `requirePermission('tenantManage')` |
| API users | [`api/v1/users.js`](src/routes/api/v1/users.js) | Return `permissions` object |

### 5. User management — manager invite flow ([`src/routes/web/admin/users.js`](src/routes/web/admin/users.js), [`src/views/admin/users.ejs`](src/views/admin/users.ejs))

- Replace role `<select>` with **5 permission checkboxes** (Hebrew labels via [`ui-i18n.js`](src/lib/ui-i18n.js))
- Checking **Manager** auto-checks and disables the other four
- POST `/invite` and POST `/:userId/role` → `setMembershipPermissions(tenantId, userId, permissions)`
- Managers **must use invite flow** (existing email invite for users without password; existing-user attach unchanged)

### 6. User management — super admin direct add (new)

**Platform routes** in [`src/routes/web/platform.js`](src/routes/web/platform.js):
- `GET /platform/tenants/:id/users` — list tenant users + add form
- `POST /platform/tenants/:id/users` — direct add with **email, name, password, permissions**

**Service** in [`src/services/userService.js`](src/services/userService.js):
- `addUserDirect(tenantId, { email, name, password, permissions })`:
  - Hash password, set `active: true`, no invite token
  - Create or attach membership with permissions
  - Audit log `USER_INVITED` / new action `USER_CREATED`

**UI**: new [`src/views/platform/tenant-users.ejs`](src/views/platform/tenant-users.ejs) + link from [`tenants.ejs`](src/views/platform/tenants.ejs) ("Users" button per tenant).

### 7. Admin UI visibility

Update [`src/views/partials/admin-nav.ejs`](src/views/partials/admin-nav.ejs):
- Show nav items based on `tenantPermissions.*` instead of `tenantRole === 'manager'`
- Marketing link → `aiMarketing`
- Categories/audiences/users/settings/audit → `tenantManage`

Update [`src/views/admin/events/list.ejs`](src/views/admin/events/list.ejs):
- Hide **New event** if `!eventsWrite`
- Hide **Edit** if `!eventsWrite`
- Hide **Publish/Archive** if `!eventsPublish`
- Hide **Delete** if `!eventsWrite`

Pass `tenantPermissions` to templates via `res.locals` in `resolveTenantAdmin`.

### 8. i18n

Add Hebrew (and English) strings for permission labels, help text, flash errors (`flash.permissionDenied`, `flash.lastManager`), and platform user-add form in [`src/lib/ui-i18n.js`](src/lib/ui-i18n.js).

## Testing checklist

1. **Editor default** (`eventsWrite` only): sees own events, can save, cannot publish, no marketing/settings nav.
2. **Publisher** (`eventsPublish + eventsScopeAll`, no write): sees all events, can publish, cannot open edit form successfully.
3. **Marketing-only** (`aiMarketing`): can access marketing page, nothing else manager-only.
4. **Manager** (`tenantManage`): full access; can invite with custom permission mix.
5. **Super admin platform add**: create user with password → immediate login, correct permissions, no invite email.
6. **Safeguard**: cannot remove `tenantManage` from last manager.
7. **Migration**: existing Harish manager/editor accounts behave as before after deploy.

## Out of scope (future)

- Predefined role templates (Publisher, Translator) — can be added as UI presets atop checkboxes
- Per-user language preferences (separate from tenant language settings)
- API token scopes tied to membership permissions
