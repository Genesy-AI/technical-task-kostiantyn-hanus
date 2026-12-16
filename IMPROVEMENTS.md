# TinyEnginy: codebase analysis and roadmap

| | |
|---|---|
| **Status** | Draft, for team review |
| **Last updated** | 2026-12-16 |
| **Code analysed** | `main` at `c5899d9` (after PRs #13 and #14) |
| **Owner** | Unassigned |

## Summary

The base is sound. Background work runs on Temporal with bounded retries, the utility code is well tested, and both packages type-check. The weak points are around that core: how we identify a lead, what the API accepts, and what stands between a change and production.

Do these three things first:

1. **Stop losing leads on import (ENG-1).** A new person who shares a name with an existing lead is silently skipped.
2. **Add CI (ENG-2).** There is none, `main` is unprotected, and `pnpm lint` does not run.
3. **Do not expose the app publicly until it has authentication (ENG-3).** Anyone who can reach the API can read or delete every lead.

We also need a product decision on email verification. The current check is a placeholder, but users see "✅ Email verified" (ENG-4).

## What works well

Keep these as they are:

- **Phone enrichment.** Each provider has its own timeout, retries and rate-limited queue. Adding a provider means a small adapter, not a new workflow.
- **One workflow per lead.** Fixed workflow IDs prevent duplicate runs.
- **Tests on the logic.** 154 backend and 71 frontend tests pass, including workflow tests against a real Temporal test server.
- **Field registry.** `frontend/src/utils/leadFields.ts` drives both CSV import and the template picker.

## Roadmap

Ordered by risk and dependency, not by date. Items in a phase can run in parallel unless noted.

| Phase | Goal | Items | Done when |
|---|---|---|---|
| **Now** | Trust the data, and make changes safe | ENG-1, 2, 4, 5, 6, 7, 8 | No known way to lose or corrupt a lead; every PR is checked automatically |
| **Next** | Be ready for real customers | ENG-3, 9, 10, 11, 12, 13 | Several customers can use one deployment without seeing each other's data |
| **Later** | Scale the product | ENG-14, 15, 16, 17 | A new enrichment type needs no new lead columns or polling code |

**Dependencies**

- ENG-2 comes first, so the other changes are checked.
- ENG-10 (Postgres) comes before ENG-3 (authentication), so the ownership migration is written once.
- ENG-14 (enrichment runs) comes before any third enrichment type, including gender guessing if PR #1 can wait.

## Backlog

**Priority:** P0 = data loss or security, P1 = broken or misleading for users, P2 = slows us down or limits growth.
**Size:** S = one PR, M = a few PRs, L = needs a short design document first.
**Evidence:** "Reproduced" means I ran it against an isolated copy of `main`. Everything else comes from reading the code.

| ID | Title | Priority | Size | Phase |
|---|---|---|---|---|
| ENG-1 | Identify leads by email, not by name | P0 | M | Now |
| ENG-2 | Add CI, fix lint, protect `main` | P0 | S | Now |
| ENG-3 | Add authentication and data ownership | P0 | L | Next, and before any public deployment |
| ENG-4 | Replace the placeholder email check | P1 | M | Now |
| ENG-5 | Fix leads stuck on "Verifying email…" | P1 | S | Now |
| ENG-6 | Support larger CSV files and show import errors | P1 | M | Now |
| ENG-7 | Fix the create and update endpoints | P1 | S | Now |
| ENG-8 | Rotate provider keys and update dependencies | P1 | S | Now |
| ENG-9 | Run the API and the worker separately | P2 | M | Next |
| ENG-10 | Move from SQLite to Postgres | P2 | M | Next |
| ENG-11 | Paginate the lead list | P2 | M | Next |
| ENG-12 | Share one lead definition between frontend and backend | P2 | M | Next |
| ENG-13 | Add logs, metrics and HTTP tests | P2 | M | Next |
| ENG-14 | Store enrichment runs in their own table | P2 | L | Later |
| ENG-15 | Preview messages before generating them | P1 | M | Later |
| ENG-16 | Export or send generated messages | P1 | L | Later |
| ENG-17 | Define personal data retention and deletion | P1 | M | Later, and before EU customer data |

---

### ENG-1: Identify leads by email, not by name

**P0 · M · Reproduced**

Import matches existing leads by first and last name (`backend/src/index.ts:215-253`). This fails in three ways:

| Import | Expected | Actual |
|---|---|---|
| John Same, `j@two.co`, when John Same, `j@one.co` exists | New lead | Skipped as a "duplicate" |
| Johnny Same, `j@one.co` | Matches the existing lead | Second lead with the same email |
| john same, `j@one.co` (lower case) | Matches the existing lead | Second lead with the same email |

The database does not prevent this either, because `email` has no unique constraint. Duplicate leads mean the same person can be contacted twice and paid lookups can be repeated.

**Proposal:** Store a normalised email (trimmed, lower case), match on it, and make it unique. Merge existing duplicates in a migration first.

**Acceptance criteria**
- [ ] All three rows above give the expected result, with tests.
- [ ] The database rejects a second lead with the same normalised email.
- [ ] The import preview counts duplicates by the same rule (`CsvImportModal.tsx` also uses names today).

### ENG-2: Add CI, fix lint, protect `main`

**P0 · S · Reproduced**

The repository has no CI workflow and `main` is unprotected. `pnpm lint` fails at once: ESLint 9 needs `eslint.config.js`, but we have `.eslintrc.cjs`. The backend has no lint script.

**Proposal:** Migrate the ESLint config, then run install, type check, lint, tests and build for both packages on every PR.

**Acceptance criteria**
- [ ] A PR with a failing test, type error or lint error cannot be merged.
- [ ] Both packages have a working `lint` script.

### ENG-3: Add authentication and data ownership

**P0 before any public deployment · L**

No endpoint checks who is calling, and CORS allows every origin (`backend/src/index.ts:20-31`). `DELETE /leads` accepts any list of IDs. Leads have no owner, so we cannot separate customers.

**Proposal:** Add a `workspace` that owns leads, resolve it from the session, and filter every query by it. Prefer an existing identity provider to building our own.

**Acceptance criteria**
- [ ] Requests without a valid session get `401`.
- [ ] Tests prove that one workspace cannot read, change or enrich another's leads.
- [ ] CORS allows only configured origins.
- [ ] Bulk actions that cost money have a per-workspace limit.

### ENG-4: Replace the placeholder email check

**P1 · M · Needs a product decision**

`verifyEmail` (`backend/src/workflows/activities/utils.ts`) contacts no provider. It rejects addresses containing `john.doe` or `+`, waits 20 seconds for `jane.smith`, and accepts everything else. `+` addresses are valid, so some good leads are marked invalid.

**Proposal:** Integrate a real provider behind an adapter, as phone enrichment does. Until then, hide the action or label it as a demo.

**Acceptance criteria**
- [ ] "Verified" is shown only after a real check.
- [ ] "Unknown" is a separate result, because mail servers do not always give a clear answer.

### ENG-5: Fix leads stuck on "Verifying email…"

**P1 · S · Reproduced**

`POST /leads/verify-emails` marks leads `PENDING` before it connects to Temporal (`backend/src/index.ts:299-306`). If the connection fails, the API returns `500` and the leads stay `PENDING`. The table then polls every 2 seconds until someone retries successfully. A workflow lost or terminated midway has the same effect, for phone enrichment too.

**Proposal:** Connect first, as phone enrichment already does. Add a scheduled job that marks `PENDING` leads without a running workflow as `FAILED`.

**Acceptance criteria**
- [ ] With Temporal down, the request fails and no lead changes status.
- [ ] A lead whose workflow was terminated becomes `FAILED` without user action.

### ENG-6: Support larger CSV files and show import errors

**P1 · M · Reproduced**

The whole file is sent as one JSON request, and Express rejects bodies over 100 KB. 1,100 leads with only a name and an email worked (79 KB); 1,500 failed (109 KB) with `413`. Leads with every column filled will reach the limit sooner. The user only sees "Error importing leads. Please try again.", and trying again cannot help.

When individual rows fail to save, the API returns them in `errors`, but the UI ignores them and shows a success message (`CsvImportModal.tsx:105-125`).

**Proposal:** First, send leads in batches and show a result screen. If customers need much larger files, upload the file and import it in a Temporal workflow.

**Acceptance criteria**
- [ ] A 10,000-row file imports, with visible progress.
- [ ] The result lists created, updated, skipped and failed rows, with reasons.
- [ ] Importing the same file twice creates no duplicates (needs ENG-1).

### ENG-7: Fix the create and update endpoints

**P1 · S · Reproduced**

The UI does not call these endpoints yet, so users are not affected. The first feature that does will be:

- `POST /leads` reads `name`, but the API client sends `firstName`, so it always gets `400`.
- `PATCH /leads/:id` with only an email **overwrites the first name with the text `"undefined"`**.
- The API client updates with `PUT`, which does not exist (`404`). CORS does not allow `PATCH`, so a browser could not call it either.
- `GET /leads/:id` returns `200` and `null` for a missing lead. Invalid IDs return `500` with a stack trace in the body.

**Proposal:** Validate every request against a schema and handle errors in one place. If we do not plan manual create and edit soon, delete these endpoints instead.

**Acceptance criteria**
- [ ] A partial update changes only the fields that were sent.
- [ ] Invalid input returns `400`, missing leads return `404`, and no response contains a stack trace.

### ENG-8: Rotate provider keys and update dependencies

**P1 · S**

- **Keys:** The three phone provider keys have been in `README.md` since the first commit. Removing them from the file is not enough, because they stay in git history.
- **Dependencies:** `pnpm audit --prod` reports 31 issues in the backend (1 critical, 11 high) and 3 high in the frontend. The critical one is in `proxy-addr`, used by Express. It concerns trusted proxy subnets, which we do not configure today, but we might behind a load balancer. Dependabot has opened a separate PR for each update, and none is merged yet.

**Acceptance criteria**
- [ ] The providers have issued new keys, stored only in a secret manager or a local `.env`.
- [ ] No critical or high production issues remain, or each exception has a written reason.
- [ ] Dependabot updates are grouped, and CI (ENG-2) checks them.

### ENG-9: Run the API and the worker separately

**P2 · M**

`backend/src/index.ts` starts both in one process. If Temporal is down at startup, the process exits, and users cannot even view their leads. We also cannot scale or deploy the two separately. Temporal's address and the API port are hard-coded, and each bulk request opens a new Temporal connection.

**Proposal:** Create separate entry points from the same codebase. Read the configuration once and validate it at startup. Reuse one Temporal client, and shut down gracefully.

**Acceptance criteria**
- [ ] The lead list works while Temporal is down.
- [ ] Deploying the worker does not break running workflows. Replay tests cover workflow changes, such as a new provider order.

### ENG-10: Move from SQLite to Postgres

**P2 · M**

SQLite is a file on one machine and allows one writer at a time. That rules out several API or worker instances. Two related problems:

- `dev.db` is committed, so it shows up as modified during normal local work.
- `.env.sample` offers a MySQL `DATABASE_URL`, but the Prisma schema ignores it and hard-codes the SQLite file.

**Proposal:** Use Postgres everywhere, with Docker Compose for local development. Replace `dev.db` with a seed script. Use enums for the status columns, which are free text today.

**Acceptance criteria**
- [ ] One documented command starts Postgres and Temporal locally.
- [ ] `git status` stays clean after running the app.

### ENG-11: Paginate the lead list

**P2 · M · Reproduced**

`GET /leads` returns every lead with every column, and the table renders them all. With about 2,500 mostly empty leads the response was 1 MB. While any lead is pending, the browser downloads it again every 2 seconds.

**Proposal:** Add cursor pagination with search and filters on the server. Poll a small status endpoint for pending leads only. "Select all" must then mean "all that match this filter", so bulk endpoints need to accept a filter as well as IDs.

**Acceptance criteria**
- [ ] Response size does not depend on the total number of leads.
- [ ] Users can filter by verification and phone status.
- [ ] Bulk actions state how many leads they will affect. Delete asks for confirmation; today it does not.

### ENG-12: Share one lead definition between frontend and backend

**P2 · M**

Validation rules for countries, phones, websites and LinkedIn URLs exist twice, kept aligned by "keep in sync" comments. Response types are written by hand. The mismatches in ENG-7 are a direct result.

**Proposal:** Turn the repository into a pnpm workspace with a small shared package for schemas, types and the field registry. Split `backend/src/index.ts` (382 lines) into routes and services along the way.

**Acceptance criteria**
- [ ] A new text field needs a migration and one registry entry. It then works in import, templates and the table.
- [ ] A contract mismatch fails the type check.

### ENG-13: Add logs, metrics and HTTP tests

**P2 · M**

Errors go to `console.error` with no request or lead ID. We cannot tell which phone provider finds the most numbers, or what it costs. No test calls an HTTP endpoint or renders a component; such tests could have caught ENG-1, 5 and 7.

**Acceptance criteria**
- [ ] Logs are structured and carry a request, workflow and lead ID, but no names, emails or phone numbers.
- [ ] A dashboard shows each provider's hit rate, error rate and response time.
- [ ] Every endpoint has at least one success and one failure test.
- [ ] One browser test covers import, enrichment and message generation.

### ENG-14: Store enrichment runs in their own table

**P2 · L**

Each enrichment type adds its own columns to `lead`, its own endpoint, and its own progress code in `LeadsList.tsx`. Only the latest run is kept, so we cannot answer "where did this phone number come from?". Email verification also stores its result twice, in `emailVerified` and `emailVerificationStatus`.

**Proposal:** Add an `enrichment_run` table (lead, type, status, provider, steps, timestamps) with one shared endpoint and one progress component. Record the source of each value: imported, enriched or edited.

**Acceptance criteria**
- [ ] Phone and email enrichment both use the new table, and existing results are migrated.
- [ ] A user can see when and where a value came from.

### ENG-15: Preview messages before generating them

**P1 · M**

The wireframes show a warning *before* generation, such as "Field {gender} is missing in 2 leads". Today users find out afterwards, and a new message replaces the old one without warning.

**Proposal:** Show a live preview for a selected lead and count the missing fields up front. Support fallbacks, such as `{jobTitle|your role}`.

**Acceptance criteria**
- [ ] Users see which leads lack a field before they click Generate.
- [ ] A fallback is used when a value is missing.
- [ ] Replacing existing messages requires confirmation.

### ENG-16: Export or send generated messages

**P1 · L · Needs product discovery**

Messages can be generated but not exported, sent or edited, so the user's job stops one step short. CSV export is a small first step that shows whether people use the messages. Sending email also brings unsubscribe handling, sending limits and domain reputation, so it needs its own design.

**Acceptance criteria for the first step**
- [ ] Users can export selected leads and messages as CSV.
- [ ] Values that a spreadsheet would run as a formula are escaped.

### ENG-17: Define personal data retention and deletion

**P1 · M · Needs legal input**

We store names, emails and phone numbers, and send some of them to third parties. Deleting a lead does not remove its data from Temporal: email verification passes the address as a workflow argument, and found phone numbers are recorded in the workflow history. PR #1 would also send first names to a gender-guessing service.

**Acceptance criteria**
- [ ] Workflows receive lead IDs only, or their payloads are encrypted.
- [ ] Retention periods are written down and configured, including in Temporal.
- [ ] There is a list of every third party that receives lead data, and why.

## Smaller fixes

Good first tickets:

- Remove the "Guess Gender" menu item until PR #1 is merged. It only shows a "not yet implemented" error.
- Store phone numbers in one international format. Imported numbers are kept as typed.
- Label the row checkboxes in the lead table for screen readers.
- Build the production backend without test files; `tsc` currently compiles them into `dist`.

## Decisions needed

| # | Question | Who | Recommendation | Blocks |
|---|---|---|---|---|
| 1 | Does one email address always mean one lead? | Product | Yes, within a workspace | ENG-1 |
| 2 | What do we do with email verification until a provider is chosen? | Product | Hide it | ENG-4 |
| 3 | Do users need to create and edit leads by hand? | Product | Yes, editing first | ENG-7 |
| 4 | Are messages sent from this product or exported to another? | Product | Start with export | ENG-16 |
| 5 | May we send lead data to the current providers? | Legal | Decide before adding more | ENG-17, PR #1 |

## What I would not do now

- **Split the backend into microservices.** Two processes from one codebase (ENG-9) give us the isolation we need.
- **Replace Temporal.** It fits this work well. The problems are in how we start workflows, not in the tool.
- **Rewrite the frontend or add a state library.** React Query is enough. The large components can be split as ENG-11 and ENG-14 touch them.
- **Build a general plugin system for providers.** Three adapters in one file are still easy to read.

## How we will know it worked

We have no baseline for most of these, so ENG-13 should start measuring them.

| Measure | Today | Target |
|---|---|---|
| Valid leads lost or duplicated on import | Happens (ENG-1) | 0 |
| Largest import | Under 1,500 rows | 10,000 rows |
| Leads pending with no running workflow | Not measured | 0 |
| PRs checked automatically | None | All |
| Critical or high production vulnerabilities | 15 | 0 |
| Phone hit rate and cost per provider | Not measured | Visible on a dashboard |

## Limits of this analysis

I ran the tests, build, lint and dependency audit, and reproduced the issues marked above. I did not run load tests, check accessibility with tools, or call the phone providers. Sizes are relative and should be confirmed by whoever picks up the work.
