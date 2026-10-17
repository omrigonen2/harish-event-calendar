# Free advance registration, event page links, and empty calendar deletion

Added on 2026-10-17 in the existing Express/EJS application.

## Event form and public behavior

Pricing offers three options: free, **ללא עלות, ברישום מראש**, and paid. The new
option persists `pricing.isFree: true`, `pricing.requiresRegistration: true`, and
zero price. It does not force an online registration URL, so offline registration
is possible. A registration link can be supplied separately as before.

The optional **קישור לדף האירוע** field persists `eventPageUrl`. It points to an
external information page, distinct from both the calendar's own detail URL and
the registration/purchase URL. The public detail page provides a separate external
link with `noopener noreferrer`. Only HTTP(S) URLs without embedded credentials are
accepted; empty values clear the link. Rich descriptions remain sanitized.

The free-registration label appears on public details, cards, lists and calendar
event information. Both free variants continue matching the free price filter.
Marketing receives the advance-registration condition and both independent links.
The event REST API returns the new fields; omitted fields on older-client updates
preserve the link and registration condition. Form pricing selections explicitly
set the condition, and paid events cannot retain the free-registration flag.

## Safe deletion of empty suspended calendars

The MongoDB connector refused direct deletion even after user confirmation. A
protected application action now provides an authorized, narrow administrative
operation instead: `/platform/tenants/:id/delete`, restricted to platform super
admins and protected by the existing CSRF middleware.

The operator must confirm the exact slug. The calendar must be suspended and have
no user memberships (including inactive ones), events (including archived ones),
media, categories, audiences, event characters, API tokens, share links or
notifications. Any reference prevents deletion. The tenant and its one settings
record are deleted together in a MongoDB transaction. No content is cascade-deleted;
existing audit history is retained and the action records `tenant.deleted`.

This is suitable for removing the two known empty release-check calendars. It
does not allow deleting active Harish, or an occupied calendar, through this action.
No seed, data sync, or new index is needed.

## Verification

Tests cover scoped deletion, occupied and active-calendar rejection, exact slug
confirmation, transaction rollback, super-admin permissions, new event fields,
independent public links, unsafe URL rejection and old API-client compatibility.
Production verification uses an existing isolated release-check calendar, then
deletes its test event and removes only the two confirmed empty test calendars.
