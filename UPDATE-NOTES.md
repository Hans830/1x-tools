# 1x-tools — slip editing and session renewal update

This is a full source snapshot based on the provided 1x-tools ZIP. Existing database schema, Docker service names, volumes, Tailscale configuration and shared Hans Auth app ID are preserved.

## Upgrade without deleting existing data

Back up the existing project and PostgreSQL data before upgrading. Copy the contents of the archive's `1x-tools/` directory over the existing project directory (retain its existing `.env` and Git repository). Do not run `docker compose down -v` or change the Compose project name. From the existing directory run:

```bash
docker compose up -d --build backend frontend
docker compose logs -f backend frontend
```

Hans Auth and the other original Compose services must be available. The archive excludes the original secret-bearing .env, Git history, local IDE files, dependencies and generated build output; .env.example and package-lock.json are included. Reload the page after the new frontend is deployed (the service-worker cache is versioned).

## Generation

1. Generate each candidate subset of regular matches as before.
2. Select the original slip with the lowest multiplier among slips whose individual event odds meet the minimum. If summarization is requested, reserve it temporarily, summarize the remaining complete outcome families, then restore it. No accumulator flag is changed during that operation.
3. Only Bonus stake mode marks the reserved original slip as a bonus slip, even when summarization is disabled or no set-aside event is available. The designated slip never receives the 3% accumulator bonus. Total and payout modes do not automatically designate a bonus slip.
4. Calculate stakes with the designated bonus slip's regular-match multiplier, then append the lowest eligible set-aside outcome only to that bonus slip, following the original set-aside stake convention.
5. The existing default comparator (raw subset arbitrage multiplier) and custom ranking formula behavior are preserved. Ineligible candidates are skipped when the mode requires a reserved slip. Formula candidates are evaluated after preparation as before.

Request hashes now include a generation version to prevent older cached results from hiding the fix. Generate New uses a separate identity.

## Modify generated or saved slips

- Select ordinary, unplaced slips in the result view using the **Summarize** checkboxes; click **Summarize selected**. Only complete mutually exclusive outcome families within a single original stake-policy group collapse. An empty ticket is never produced. Unselected slips remain unchanged. Your original bonus slip is protected.
- **Set as bonus slip** disables the accumulator bonus. There is one designated bonus slip per original parameter group. In Bonus mode, moving the designation transfers the original set-aside bonus event (if present) and recalculates the affected group's editable slips against the new anchor. The designated anchor cannot be removed in Bonus mode without choosing a replacement. In other modes the designation can be removed.
- **Edit events** opens the add/remove controls. Select an existing priced outcome or enter a custom match/outcome/odds. Duplicate outcomes for the same match and empty slips are rejected. Adding/removing events recalculates the affected odds, stakes, payout and set totals.
- The edit uses the persisted original Bonus, Total or payout policy. Total mode allocates the remaining budget after unchanged tickets (rounding stakes up to cents, like the existing generator). Payout and Bonus mode use their respective target. Existing placed or recorded-flow tickets are protected; unmarking a placed ticket or deleting a recorded flow deliberately is required before editing it. Read-only and locked sets cannot be mutated.
- A modified set remains a local draft until you save it through the existing Modify set / Save workflow. Edited saved results are synchronized using the existing API. Older single parameter results recover the stored request where available. Older merged results lacking recoverable provenance require choosing a single editing policy explicitly.
- Newly combined parameter groups retain separate ticket rows even when their events are identical, rather than losing the original stake policy by merging them into one row.
- Manual edits do not prove complete coverage of all possible real-world results; payout summaries retain the application's minimum-ticket convention, not a guarantee of winning or recovering a stake. The manual summarized families are conservative when the original match configuration lists unpriced outcomes.

## Authentication

The frontend uses a single, cross-tab serialized `GET /api/auth/me` session check (Web Locks in supported browsers; otherwise same-tab serialization). It also checks every five minutes and when becoming visible or reconnecting.

The backend verifies access credentials before any protected controller runs. On missing/expired access, it returns an explicit `SESSION_RENEW_REQUIRED` marker. The frontend asks the backend to silently renew the access cookie using Hans Auth's refresh cookie, verifies the same account and retries the rejected request once. Unmarked 401/403 responses are not replayed. Network failures, timeouts, rate limits and service outages do not sign out an active account. Explicit refresh rejection or a changed account can end the local session.

Hans Auth remains the authority for actual access/refresh TTL, revocation and password policy. This archive does not contain or change that separate service, so an exact one-hour minimum session lifetime depends on its existing configuration.

## Verification

Run the frontend regression tests and production build:

```bash
cd bet-frontend
npm ci
npm test
npm run build
```

31 frontend test groups passed in the supplied environment (13 original ranking, 12 generation/editing, 6 session renewal). Production build and TypeScript checks passed. Six backend authentication unit tests are added but were not run here: Maven and Docker are not available in the execution environment. After deployment, test an expired access token against the live Hans Auth stack; it should renew without exiting the app while a refresh token is still valid. No live browser or Docker integration test was performed.
