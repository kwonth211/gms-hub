# Party finder verification — 2026-12-01

Implementation: `/ko/party/` and `/en/party/`, existing Discord OAuth session, D1 parties/member records, existing GMS Hub bot DM delivery.

## Automated checks

- `node scripts/build.mjs`: completed.
- `node --test tests/*.test.mjs`: 525 passed, 0 failed, 0 skipped.
- 14 party tests cover persistence, login and ownership, public/private roster separation, matching requirements, duplicate requests, atomic final-slot acceptance, withdrawal, closure, expiry, editing, retention, and Discord delivery errors/mention suppression.
- The existing macOS Vision OCR test initially exceeded its 4-second cold-start timeout. After warming the native OCR process, the unchanged test and complete suite passed. No OCR code, timeout or test baseline was changed.

## Browser walkthrough

Local isolated API uses the same production handler and a real SQLite schema, without production party records or real recipient notifications.

- Signed-out visitor sees listings and a Discord login prompt when recruiting.
- Applicant submits a character and sees pending status; leader sees the private request and accepts it; roster changes from 1/4 to 2/4.
- Leader edits meeting place without losing accepted members, closes recruitment and creates a new listing through the form.
- DM failure leaves the saved request intact and reports failed delivery.
- OAuth return with the existing account module restores the create dialog. Initial account rendering no longer closes a deep-linked party.
- Category and text filters, empty results and reset all verified.
- Korean/English desktop and mobile, dark theme, native dialogs, loaded game assets and mobile horizontal overflow checked. Mobile document and dialog scroll widths do not exceed their client widths.
- Price/free wording removed from the party page, its login prompt and the shared account prompt on this page.

## Discord delivery

The actual production GMS Hub bot sent one explicitly labelled connectivity-test DM to the GMS Hub server owner. Discord accepted the message and a subsequent GET returned that same bot-authored message. No public party listing was created for this check. Local request/accept integration is covered separately above; other users can block bot DMs, in which case My parties remains authoritative.

## Release checks

Apply `worker/migrations/0040_parties.sql` before deploying the Worker. Preserve existing environment variables with `wrangler deploy --keep-vars`. Verify production GET, unauthenticated POST rejection, OAuth return URL, public page assets and deployment CI before reporting completion.
