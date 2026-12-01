# Party finder references and applied UX — 2026-12-01

## Public adoption signals

These are different measures, not a ranked traffic comparison. No comparable competitor DAU, MAU, recruitment conversion or active-server rate was publicly available in the pages checked. Counts are a dated snapshot, not independent audits.

| Service | Public signal on 1 December | What it tells us |
| --- | --- | --- |
| [Maple Classic Party Finder](https://discordbotlist.com/bots/maple-classic-party-finder) | Server and user counts are “unknown” | We cannot infer adoption. Monthly upvotes are votes, not usage. |
| [the100](https://www.the100.io/) | Site reports 176 players active this week; 5 games with sessions in the last 7 days | A self-reported activity measure, narrower than registered users or site visits. |
| [the100 Destiny 2](https://www.the100.io/destiny-2/lfg) | Site reports 17 scheduled sessions and 30 active groups over 30 days, but no upcoming public sessions at inspection | Historical activity and present public availability differ. The page explicitly notes members-only sessions. |
| [Raid-Helper on Upbot](https://directory.upbot.app/bots/579155972115660803) | Directory reports approximately 281,000 server installations | Distribution footprint; not 281,000 active communities and not a user count. |
| [FFXIV Party Finder](https://eu.finalfantasyxiv.com/game_manual/pp/) | No separate Party Finder usage count in the official manual | Useful interaction reference, not adoption evidence. |

The Semrush raid-helper.dev results returned different report months (search snippet: August 2026; opened report: April 2026), so they are excluded from current traffic comparisons. Browser inspection also revealed that raid-helper.dev is the development site; its explicit production link leads to [raid-helper.xyz](https://raid-helper.xyz/).

## UX findings and decisions

- [Maple Classic Party Finder's own site](https://maple-party-hunter.fly.dev/) describes a button-led short form, class/level matching, full/reopened parties and local-time events. Browser inspection confirmed its public explanation and labelled sample board, not a live two-party activity count. We retained GMS Hub's existing button/modal flow and added level/class discovery. We did not install the competing bot or test private Discord interactions.
- The100's public LFG UI exposes a **Not Full** filter and gives a clear creation action when empty. GMS Hub now offers open-spots filtering, reset, and carries the chosen world, category, language, level and class into creation. The existing empty-state creation action is retained.
- The100 emphasizes scheduled play. GMS Hub now exposes **Start now / Pick a time** before advanced settings, identifies the viewer's timezone, and shows a countdown alongside an absolute local date/time. Default sorting is starting soon, with a newest-first option.
- FFXIV's official manual separates activity, objective, roles and language, and shows filled roles before joining. GMS Hub retains category/requirements/roster separation and makes remaining slots explicit. Editable, optional post examples explain play style without inventing a location for training, bosses or material quests.
- Raid-Helper's official public site presents web event creation alongside Discord organization. GMS Hub adds a copyable Discord recruitment post with world, channel, place, requirements, remaining slots, time and a direct application link. Sharing stays a deliberate player action; no new channel broadcast or permission is introduced.

[Classic World player discussion from October 2026](https://www.reddit.com/r/MSClassicWorld/comments/1xhc4g8/maplestory_classic_doesnt_need_to_stay_outdated/) asks for easier party discovery without standing and repeating chat messages. [Older FFXIV web-finder launch feedback](https://www.reddit.com/r/ffxiv/comments/133wsvh/browserbased_party_finder_ffxivpfcom/) questions why a second finder is needed while valuing scheduling outside the game. These are qualitative examples, not representative survey results. Our product inference: make discovery, timing and sharing save effort; keep the leader's decision and in-game invitation intact.

Do not infer that these changes increase retention or conversion before collecting actual results. Existing party creation, request, acceptance and view events remain; new events distinguish example use, filter choice, link copy and post copy. No nicknames, search text or character details are sent in the new analytics parameters. Copy success is not a confirmed Discord publication, and acceptance is not proof of an in-game session.

## Implementation boundaries

- Website KO/EN only; no Worker schema or authorization change.
- The server still enforces level/class requirements and atomic final-seat acceptance.
- My parties ignores the new character/open-seat filters so users can still manage a full party or an existing request.
- The server returns at most 100 recent public listings; client filtering/sorting applies to that returned set. The existing limit notice remains.
- Examples fill only empty fields; changing category updates placeholders and never silently overwrites a written title/note.
- Discord copy neutralizes user-entered mentions and formatting. Closed/full listings do not offer the recruitment-post button; plain link copying remains.
- No new pricing/free messaging, subscriptions, automatic matching, waitlist, recurring groups or unrequested notifications.

## Verification

- Targeted model, real SQLite handler and writing tests: 22 passed, no failures/skips.
- Browser: Korean desktop and English 375px mobile/dark layout, no horizontal overflow.
- Zenith + PQ + level 30 + Magician empty result → new listing inherited all four choices.
- Example filled blank fields, preserved edited title on second click, then scheduled listing saved through the actual local API handler.
- Countdown, timezone and copied Discord text checked; edit restored scheduled date and switching to Start now saved correctly.
- English level 20 filter removed PQ listings; reset restored them. English examples and scheduled-time control worked on mobile.
- Applicant submitted a join request; leader accepted it; roster updated from 1/4 to 2/4. Local QA intentionally has no bot token, so the saved-state/DM-delivery-failure notice was also exercised. Production Discord transport was not changed or re-sent for this UX release.
- `node scripts/build.mjs` completed; `node --test tests/*.test.mjs`: **530 passed, 0 failed, 0 skipped**. The unchanged macOS native OCR test needed the same cold-start warm-up as the previous release; no OCR code or timeout changed.
- Added the discovery tests to deployment CI. Production page/asset checks follow the GitHub Pages deployment.
