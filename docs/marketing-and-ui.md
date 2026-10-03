# Marketing, registration links, and UI refresh

Implemented 2026-10-03 in the existing Express/EJS application.

## Using the new features

- **Event editor → הרשמה ורכישת כרטיסים:** choose no link, registration, or ticket
  purchase. A valid HTTP(S) URL creates the corresponding primary action on the
  public event page. The public action opens the external provider in a new tab.
  Existing events without links continue to work.
- **Event list/editor → שיווק AI:** opens marketing with that event selected.
  Marketing also has a selector for one event or a filtered collection. The event's
  translated content, local date/time, price, and registration URL inform the
  message. Unpublished events can be used to prepare content, without attaching
  an inaccessible public event link.
- **Settings → AI → הנחיות נוספות לתוכן השיווקי:** defines additional tone/content
  instructions for the tenant's marketing agent, alongside the existing prompt.
- **Settings → AI → סיומת קבועה להודעות:** defines exact text such as a community
  group link. It is appended in application code, independent of the AI response,
  for both one-event and filtered messages. The footer is not translated or
  rewritten. Blank instructions/footer preserve previous behavior.
- Generated messages can be reviewed and edited before copying. Generation only
  drafts text; it does not post to social channels or message recipients.

## Data and authorization

`Event.registration` contains `type` (`''`, `registration`, `purchase`) and `url`.
Form fields are `registrationType` / `registrationUrl`; the REST events API also
accepts the nested object and returns it in serialization:

```json
{"registration":{"type":"purchase","url":"https://tickets.example/event"}}
```

`TenantSettings.aiMarketingInstructions` and `aiMarketingFooter` default to empty
strings, limited to 6000 and 2000 characters respectively. No data migration or
reseed is required. Only tenant managers/super admins can change these settings.
Marketing retains its `aiMarketing` permission gate. The event chooser, selected
record, and filtered generation enforce tenant and creator scope. A creator filter
can no longer override an enforced owner scope in `eventService.buildQuery`.

## UI/UX review and improvements

The UI UX Designer plugin's dashboard, conversion, and accessibility guidance
informed the changes. Shared CSS improves existing screens rather than introducing
a new frontend stack or design service dependency.

| Finding | Improvement |
| --- | --- |
| Weak page hierarchy and dense controls | Clear headings/help text, consistent spacing, softer surfaces, grouped marketing inputs |
| Marketing started with only a filter form | Explicit single-event / filtered selection, event entry points, informative empty state |
| Important event action was missing | Registration/purchase becomes the primary public action; calendar/share remain secondary |
| Large event tables were difficult on phones | Event rows become labelled cards below 900 px; other admin tables scroll within cards |
| Shared navigation and controls lacked clarity | Active navigation indicator, larger targets, visible focus, skip-to-content links |
| Mobile drawer lacked keyboard state | `aria-expanded`, Escape dismissal, focus containment and inert background while open |
| Corrected artwork could crop in cards/previews | Shared cover/card/media display uses `contain` to retain text/artwork |
| Copy actions lacked failure feedback | Status messages, editable output, manual selection fallback |
| Generation allowed accidental repeat submit | Disabled submit, busy label and announced status |
| Several marketing channel labels showed translation keys | Hebrew/English labels for newsletter, SMS, and custom channels |
| Transitions ignored motion preferences | Reduced-motion CSS overrides |

Accessibility review addressed keyboard/focus, labels, semantic regions, RTL,
responsive layout and common touch targets. This is not a complete WCAG
certification or assistive-technology audit. Existing rich-text editor toolbar
localization and full localization beyond Hebrew/English remain separate work.

## Verification

- `npm test`: 14 automated cases, using Node's built-in test runner and
  in-memory database/AI fixtures. Covers form/API URL input and invalid protocols,
  schema validation, creator-filter precedence, prompt facts/fallback/local time,
  exact footer behavior, own/all/foreign-tenant access, marketing permission,
  draft public-link behavior, invalid inputs, empty/scoped collections, and manager
  setting persistence.
- JavaScript syntax and EJS compilation checked.
- Browser checks use the real templates and client scripts with synthetic records
  on a local fixture server. Verified desktop and 390 px Hebrew RTL layout,
  marketing generation/result, purchase action, and registration type controls.
- No production content, accounts, integration credentials or database maintenance
  commands were changed during development/verification.

Deployment uses the existing Render service attached to repository `main`; a push
triggers deployment automatically. The deploy status and public health/UI are
checked after publishing. Live AI generation is not used as a deployment test to
avoid sending real messages/content or incurring an external model call.
