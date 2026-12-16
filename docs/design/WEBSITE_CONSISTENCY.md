# Website design consistency

Reviewed September 10, 2026; public site updated December 15, 2026; audit fixes December 16, 2026. Extends [the Notes-style workspace](NOTES_WORKSPACE.md).

## Shared rules

- Use the existing sans-serif family, restrained weight, and sentence-case labels. Page headings use `manifest-page-title` (24–32px); document headings keep a readable hierarchy.
- Secondary pages use a 1200px maximum shell with one 20px desktop / 16px mobile horizontal inset. Reading content is narrower where useful. The note workspace and messaging panes remain full width with adjoining surfaces.
- Use neutral backgrounds and subtle separators. Reserve shadows for floating UI, color for status and selection, and brand colors for integration icons.
- Use `Button` for actions and `manifest-control` plus the corresponding variant for navigation links. Inputs use `manifest-field`; labels and errors must stay associated with the field. Shared touch controls are at least 44px high.
- Use `PageHeader` for simple page introductions. Avoid oversized heroes and repeated summaries on utility pages.
- Use 8px control radii and 10–12px panel/dialog radii. Avatars, status dots, and the floating voice launcher may stay circular.
- The public marketing pages (`.mf-landing` / `.mf-site`) are the one exception to the radius and neutral-colour rules: `.mf-card` tiles at 28px, pill calls to action and the brand gradient on display headings. Floating sheets (dialogs on phones, the voice overlay) may use larger radii. Everything inside the app follows the rules above.
- Dense lists (the ideas sidebar, nav pills) may draw controls smaller than 44px if `manifest-hit-area` keeps a 44px hit target; on touch screens they are drawn at 44px.
- Keep keyboard focus visible and respect reduced-motion preferences. Selected controls expose their state accessibly.
- Code samples scroll within their containers. Grid children and long account text must not force the page wider than the viewport.

## Messages, loading and confirms

One component per kind of small surface; never hand-roll another.

- **Toasts** (`setMessage` → `MessageBanner`): a neutral card with a coloured status icon, no eyebrow title. Errors use `role="alert"` and stay up 8 s; success 4 s; info 5 s. A new message replaces the old one and its timer.
- **Messages in place** (`InlineMessage`, tones `error` / `success` / `warning` / `info`): beside what they are about. Only the icon (and error text) is coloured.
- **Loading** (`LoadingState`): a spinner plus a specific label, "Loading your notes…" (the `…` character, never `...`). `block` and `page` fade in after 300 ms so fast loads don't flash. Skeletons may replace it, with a `visuallyHidden` label.
- **Confirms** (`useConfirm()`): never `window.confirm`. Title is a question ("Revoke this key?"), the description says what happens, the button is the verb ("Revoke", never "OK"), destructive actions use the danger button, focus starts on Cancel.
- **Errors shown to people** go through `userFacingError(error, fallback)`: a readable server message passes through as a sentence; status codes, stack traces and network errors become the fallback.

Voice for all of them: errors read "Couldn't <do the thing>. Try again." (no "Failed to", "Error:", "Oops" or "Please"); successes are short past tense with a full stop ("Idea deleted."); say "sign in", never "log in"; counts are spelled for one and many ("1 idea", "2 ideas"), never "idea(s)".

## Surfaces covered

| Surface | Changes |
| --- | --- |
| Public site (marketing) | December 2026: every public page (`/`, `/learn-more`, `/download`, `/docs*`, `/legal/*`, `/about`, `/contact`, `/login`) renders inside `MarketingShell`: sticky frosted header, soft aurora behind the hero, centered display headings with the brand gradient, `.mf-card` tiles with a cursor spotlight, pill calls to action and a shared footer. Styles live under `.mf-landing` / `.mf-site` in `index.css`; all motion is off under reduced motion. Copy comes from `features/marketing/brand.ts` (see `docs/brand/BRAND_AND_MESSAGING.md`); the in-app navigation and footer are hidden on these routes |
| Documentation, user guide, API, terms and privacy | Compact shared headers, lighter navigation, readable document surfaces, contained code blocks |
| Sign-in, sign-up and password recovery | One focused form column, consistent inputs and actions, visible labels and errors |
| Account, integrations and security | Compact profile and theme controls, consistent tabs, dark-mode integration cards and search |
| Billing, admin costs and idea qualification | Shared heading sizes, neutral surfaces and labels, compact card radii |
| Messaging | Adjoining inbox/thread panes, compact conversation rows, quiet composer and shared actions |
| Surveys and privacy/feedback UI | Single inset, flatter surfaces. The privacy choices popup is a compact frosted card in the bottom corner with the brand's pill buttons (Accept all as the neutral primary — black in light mode, white in dark — Essential only, Manage as a link). It stays in the bottom corner until answered, over whatever sits there, because it is a one-time choice. |
| Collaboration and history dialogs | Shared neutral dialog surface, compact corners and controls |
| iOS-style React pages | Same form and surface rules, compact account header, existing mobile navigation retained |
| Pitch Reels and voice | Consistent control/panel geometry; immersive media and state-driven voice orb retained |

## Verification

- Production frontend build and changed-file lint pass.
- The final focused run passed 159 tests across 24 suites, covering documentation, controls, workspace, navigation, account integrations, privacy, messaging, collaboration, voice, Pitch Reels and project analytics.
- Browser checks used actual public React routes and temporary synthetic-data fixtures for authenticated screens. The fixture is excluded from production and is not committed.
- Reviewed mobile (390px), tablet (768px), and desktop (1440px) layouts. Checked public routes, workspace, account, billing, admin and qualification; reviewed mobile messaging, iOS-style forms, integration search and the inactive voice surface.
- Corrected API authentication cards that overflowed on phones: code samples now scroll internally. Checked both light and dark appearance, theme selection, integration filtering, form mode switching and the sharing dialog.
- Authentication, payments, invitations, publishing, remote persistence and live microphone sessions were not exercised. Synthetic empty/error states do not verify production data access. Build output retains its existing large-chunk advisory.
