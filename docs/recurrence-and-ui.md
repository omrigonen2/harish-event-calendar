# Recurring events and interface improvements

Implemented on 2026-10-17 in Express/EJS. Production release was authorized on
2026-10-17 after local verification. No seed or destructive data migration is
needed for this change.

## Using recurring events

In the event editor, open **מועד וחזרתיות** and choose daily, weekly or monthly.
Intervals support every 1–52 days/weeks/months. Weekly schedules allow several
weekdays; weeks start Sunday. Monthly schedules support a fixed date or the
first/second/third/fourth/fifth/last occurrence of a weekday, including
**יום ראשון האחרון**. Months without the chosen date or fifth weekday are skipped.

Choose no end, an inclusive final date, or 1–1000 scheduled occurrences including
the first. Optional skip dates cancel individual dates and still consume the count.
Nonexistent spring DST times are skipped without consuming the count; ambiguous
autumn times use the earlier instant. The first date must match the rule. The
editor previews six dates and offers **התאמת ההתחלה למועד הבא** to move start/end
dates together to a matching date. The preview looks ahead up to three years.

Saving, publishing, archiving and deletion affect the entire series, including
historical dates. Individual occurrences do not have separate content overrides;
cancel one with a skip date.

## Storage, dates and API

- A series is one tenant-owned `Event` with optional `recurrence` and a stored
  `timezone`. Existing events remain nonrecurring. No cloning or background jobs.
- `public/js/recurrence.js` is the shared validator/expander used by the server and
  browser preview. New events use the trusted tenant zone; existing events retain
  their zone. Local start/end times and civil-date spans remain stable across DST.
- Admin rows and their date filters address the stored event/series anchor.
  Public date filters address actual occurrences. Dashboard upcoming/month totals
  count occurrences; published/draft totals still count stored events/series.
- Month/week/day fetch `/c/:slug/calendar-events` for the visible period. Lists,
  cards and agenda default to today through the coming year, with 24 items per page.
  Explicit ranges can
  span up to three years. Responses retain the earliest 2000 occurrences and show
  a notice if truncated; no arbitrary cap excludes later series definitions.
- Public links use `?occurrence=YYYY-MM-DD`. Detail and ICS revalidate the selected
  date, exclusions, tenant and publication state. ICS exports one selected date,
  rather than subscribing to the full series. All-day ICS end dates are exclusive,
  following [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545).
- REST CRUD includes `timezone` and `recurrence`. Timezone comes from trusted
  settings/existing records. Omitting recurrence on update preserves the rule;
  `{ "recurrence": { "frequency": "none" } }` explicitly clears it.
- `GET /api/v1/events/occurrences?from=2026-11-01&to=2026-11-30&status=published`
  requires `events:read`. It returns `data`, `truncated`, `from`, `to`; items include
  series `id`, distinct `occurrenceId`, `occurrenceDate`, and actual start/end.
  API reads retain the trusted token's tenant-wide scope.
- Date-filtered marketing expands occurrences and retains creator scope. Marketing
  without date filters and the single-event chooser still use stored series.

Example: last Sunday of each month, twelve scheduled dates, one exclusion:

```json
{
  "startDate": "2026-10-25",
  "startTime": "18:00",
  "recurrence": {
    "frequency": "monthly", "interval": 1, "monthlyMode": "ordinal",
    "weekday": 0, "ordinal": -1, "endMode": "count", "count": 12,
    "exceptions": ["2026-12-27"]
  }
}
```

## Interface and verification

Shared styles improve navigation, spacing, hierarchy, inputs, tables, cards, focus
indicators and 44px touch controls across admin, platform, authentication and public
layouts, retaining tenant branding. The editor separates content/schedule/details,
collapses advanced translation, tracks unsaved changes, prevents duplicate submits
and retains sanitized input after validation errors. Language tabs support keyboard
navigation; media selection supports keyboard controls and modal focus trapping.

Public navigation preserves dates, views, languages and filters. Filter requests
are cancellable, with loading/empty/retry/limit states. Mobile month views show
event counts opening the full daily event list. Scoped and publish-only controls
match server permissions. UI catalogs remain Hebrew/English; content supports four
languages.

Automated tests cover recurrence arithmetic, DST, malformed inputs, create/update,
public detail/ICS, API compatibility and own/all/cross-tenant/publish-only scope,
using isolated model doubles. Syntax checks and EJS compilation cover source,
public and tests. Chrome checks use fixture data at desktop and 390px Hebrew RTL,
covering repeat previews, exclusions, navigation, calendar loading and filtering.
Local screenshots are under ignored `tmp/`.

Verification on 2026-10-17: **52 tests passed**, **101 JavaScript files passed syntax
checks**, and **38 EJS templates compiled**. Ten browser checks passed without page
errors; the mobile event list also fit without horizontal overflow.

Before release, live MongoDB persistence, production UI, email, storage and paid AI
integrations were not exercised. Release verification checks the deployed revision,
health, real admin/public UI and temporary recurring series in a separate test
calendar, followed by cleanup. Email/storage/paid AI calls are outside this check.
Existing CDN dependencies remain; the editor falls back to a
plain rich-content source textarea if Quill fails. No new indexes/infrastructure
are required. Render auto-deploys the configured main branch on push.
