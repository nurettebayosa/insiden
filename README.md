# Insiden

Patient-safety incident deadlines for hospitals, built on Atlassian Forge for Jira Service Management, Confluence and Rovo.

Staff report an incident through a JSM portal request. The patient-safety team sees every deadline the Indonesian rules set for it, each with the article it comes from. The team can find earlier incidents like it and get an investigation draft in Confluence. A Rovo agent answers the same questions in chat.

## What it does

- **Deadlines with sources.** The issue panel shows each deadline with its due time, the hours left and the rule behind it:
  - every incident reaches the patient-safety team within 2×24 hours (Permenkes 11/2017, Article 18(1));
  - a sentinel event with wide impact is reported within 1 hour (Article 23(1));
  - a blue grading is investigated within 7 days and a green one within 14;
  - every sentinel event gets a root cause analysis within 45 days (PMKP 8, Kepdirjen Yankes HK.02.02/D/47104/2024).

  Yellow and red gradings have no national timeline, so the app shows "no deadline yet" until the hospital sets one in Settings.
- **Real times.** The team enters when the event really happened. For reports that arrived on paper, they also enter when the form arrived and when it was graded, so the clocks run from those times.
- **Queue page.** Every open incident is listed by urgency: overdue first, then high-risk incidents with no deadline yet, then the nearest deadline. New reports that nobody has verified yet sit right after the overdue ones. Times on this page show in your own browser's time; investigation drafts and the agent use the hospital's zone (WIB, WITA, WIT or UTC).
- **Access.** The panel, queue and Rovo agent only show incidents the person asking can open in Jira, and only from the incident project (set automatically the first time the queue page opens).
- **Privacy check.** New requests are scanned for patient identifiers (honorific plus name, medical record numbers, NIK, phone numbers, dates of birth). If one is found, the panel warns the team, and the investigation draft leaves it out.
- **Similar incidents.** Earlier reports from the same unit, of the same type or with the same words are ranked, with the reason each one matched.
- **Investigation draft.** One click creates a Confluence page with the facts, the deadlines with sources, the similar incidents and empty sections for causes and recommendations. For a sentinel event the page is an RCA draft. The team writes the causes.
- **Rovo agent "Patient safety analyst".** It has four actions: incident status, what is due soon, similar incidents and draft investigation.

All data stays in Forge storage on Atlassian. The app calls no outside servers and no outside AI.

## Modules

| Module | Purpose |
|---|---|
| `trigger` (`avi:jira:created:issue`) | records each new request once, even if the event arrives twice |
| `jira:issuePanel` (UI Kit) | deadlines, the verification form, similar incidents, the draft button |
| `jiraServiceManagement:queuePage` (UI Kit) | the urgency queue and facility settings |
| `rovo:agent` + 4 `action` modules | chat access to the same functions |

Scopes: `storage:app`, `read:jira-work`, `read:space:confluence`, `read:page:confluence` (to notice a deleted draft), `write:page:confluence`.

## Run the tests

The rules, privacy check, similarity and draft live in plain TypeScript with no Forge imports, so they run without a site (Node 22.15 or later):

```sh
npm install
npm test        # node:test suite, including a replay of the ten demo incidents
npm run check   # strict type check for the logic and the UI Kit components
```

## Deploy your own copy

```sh
npm install -g @forge/cli
forge login
forge register
forge deploy
forge install   # pick Jira, then again for Confluence
```

Create a JSM project with a portal request type, then set the Confluence space key under Settings on the queue page.

To load the ten fictional demo incidents, put the variables listed at the top of `scripts/seed.ts` in a local `.env.seed` file and run:

```sh
node --env-file=.env.seed --experimental-strip-types scripts/seed.ts
```

The seed script fills in `demo/triage-sheet.json` with the values to enter in each panel.

## Demo data

The hospital and all ten incidents are fictional. Two reports carry made-up identifiers on purpose, to show the privacy warning.

## Privacy

See [PRIVACY.md](PRIVACY.md).

## License

MIT, see [LICENSE](LICENSE).
