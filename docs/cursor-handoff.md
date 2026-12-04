# Cursor to Codex handoff

Completed on 2026-10-03. Codex project instructions now live in
[AGENTS.md](../AGENTS.md), with implementation navigation in
[project-map.md](project-map.md).

The October 17 local update adds recurring events as one stored series with
on-demand occurrences, preserves local times across DST and improves the shared
interface/editor. Series edits/status/deletion affect every occurrence; skip
dates cancel individual dates. See [recurrence and UI](recurrence-and-ui.md).
The user authorized publication and production verification on 2026-10-17.

The subsequent October 17 update adds free advance-registration labels, a separate
external event-page URL, and super-admin deletion of confirmed empty suspended
calendars. See [behavior and cleanup safeguards](registration-and-calendar-cleanup.md).

The October 11 update adds SendGrid provider selection and tenant-manager direct
creation of new accounts. Existing global accounts retain their credentials and
use invitations; reset actions are tenant-scoped. See
[email and user changes](email-and-users.md) for setup and verification limits.

## What was recovered

- The original PRD at `docs/event-calender.md` and current README.
- Cursor's original **Event Calendar Platform** plan, archived as
  [cursor-build-plan.md](archive/cursor-build-plan.md).
- Cursor's **Granular Tenant Permissions** plan, archived as
  [cursor-permissions-plan.md](archive/cursor-permissions-plan.md).
- The project-specific Cursor conversations: initial build and subsequent feature
  work, branding/taxonomy/deployment/image work, and the deployment helper history.
- Git history, GitHub remote/default branch, deployment URL/service reference,
  and current Atlas cluster inventory.

No `.cursor/rules`, `.cursorrules`, or existing `AGENTS.md` was found in this
repository, its applicable ancestors, or its Git history. Cursor rules found in
the sibling MuniCRM project belong to that separate application and were not
imported. No explicit global user-rule text was found in the inspected Cursor
settings/rule-related storage entries.

The guidance here comes from project-specific historical requests and plans,
checked against current code. Old transcripts are reference material, not current
authorization to deploy, publish, create users, change infrastructure, or use the
old editor's tools. The current user's instructions remain authoritative.

## Durable decisions carried forward

| Topic | Decision |
| --- | --- |
| Stack | Node/Express templates in one process, MongoDB, S3-compatible iDrive e2 |
| Email | Resend |
| Integration ownership | Platform defaults; super-admin-controlled overrides per tenant/integration |
| Harish identity | **לוח התרבות והאירועים של חריש**, not an official municipal board |
| Brand seed | Harish Hayom primary `#D41C24` and secondary `#191919`. The original seed colors were `#1F54F4` and `#16191B`. |
| Permissions | Separate write, publish, own/all scope, marketing, and manager flags on each membership |
| Editor visibility | Own events/media and scoped dashboard; wider access only when granted |
| User creation | Managers invite; platform super admin may add directly |
| Languages | Tenant-wide settings preserved across reseeding; complete Hebrew interface and RTL |
| Translation | Automatic missing content translations on save, context-aware taxonomy translation, one bulk-fill action per screen |
| Taxonomy UI | Main-language summary, expandable translations, drag-and-drop order |
| Event character | אופי האירוע with localized כללי / תורני / חרדי, visible publicly |
| Public filters | Automatic updates, retained view/language/filters across event navigation |
| Sharing | `/s/{8-character-code}`, marketing links retain filters, filtered views offer all-events action |
| Event media | Upload inside the event form; use an accessible scoped library |
| AI aspect correction | Optional suggestion, hidden internal prompt, original/preview choice and remake comment |
| Cover preservation | Keep text/artwork intact, loader during generation, supported API sizes then non-cropping normalization |

The original PRD's per-tenant API-key proposal was superseded by platform-managed
integration defaults and later super-admin-controlled tenant overrides. The
permissions plan superseded the simple binary manager/editor permission model.

## Historical plans and recent work

The two plan copies preserve the original text and completed task markers. These
markers are historical claims, not current test results. Some planned details were
implemented differently, including title regex search, middleware organization,
permission fallback without the plan's proposed automatic write-back, and interface
language coverage. Use the project map and actual code for current behavior.

Recent commits at takeover:

| Commit | Change |
| --- | --- |
| `7949158` | Prevent cover cropping after AI aspect correction |
| `90931a5` | Use supported OpenAI edit request dimensions |
| `bd7396d` | AI preview, original comparison, and remake flow |
| `0ef12b5` | Cover aspect warning and system-managed outpaint prompt |
| `cb6b989` | Render service rename |
| `3c29f24` | Initial platform implementation |

The last image complaint in Cursor concerned remaining cropping after AI edits.
The latest commit addresses normalization and the detail view; thumbnail/card
presentation still needs separate visual verification. No unfinished task list
was assumed from old conversation text.

## Local source locations and handling

For reference on this machine:

- Cursor project history:
  `C:/Users/omrig/.cursor/projects/c-Files-Dropbox-omrigonen-Projects-Harish-event-calender/agent-transcripts/`
- Original build plan:
  `C:/Users/omrig/.cursor/plans/event_calendar_platform_b420007d.plan.md`
- Original permission plan:
  `C:/Users/omrig/.cursor/plans/granular_tenant_permissions_59c173ea.plan.md`

Only relevant decisions and the two plans were brought into the repository. Raw
conversations and terminal logs can contain passwords/API keys, account data, and
tool output; they were not copied. Cursor caches, browser state, MCP credentials,
editor preferences, generated canvases, and unrelated project instructions were
not imported. Existing Cursor files were preserved on disk.

GitHub, MongoDB Atlas, and Render capabilities are available in this Codex session.
Atlas project/cluster metadata was read successfully; the Render connector needs
a confirmed workspace before account inventory. Application integrations continue
to resolve from encrypted database settings; this migration did not alter secrets,
database contents, infrastructure, or runtime code.
