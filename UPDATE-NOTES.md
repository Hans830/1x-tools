# Betslip Generator cleanup

## Replacement

This archive contains a full checkout of the supplied main branch with a local cleanup commit. Nothing was pushed. Keep the archive private because it contains Git history.

1. Back up PostgreSQL and the current project, including its private `.env`. Preserve any newer commits or uncommitted changes separately.
2. Extract into a fresh directory. Restore your existing `.env` beside `docker-compose.yml`. Keep the original Compose project name and working directory name so Compose reuses the same volumes. Avoid extracting over an existing Git checkout because that can mix histories and leave obsolete files.
3. For an existing server checkout, you can instead push the cleanup commit and pull it on the server after checking the branch and local changes. Keep the server's own Git directory and environment.
4. With Hans Auth available, run the following from the project root.

```bash
docker compose up -d --build backend frontend
docker compose logs --tail=100 backend frontend
```

The existing Hibernate schema update adds indexes for account history, sync dates and viewing-key lookups. Initial index creation can delay startup on large tables. No data purge or volume replacement is required. Avoid removing volumes. Verify sign-in, saved sets, shared keys and synchronization after deployment.

## Performance changes

Generation evaluates subsets incrementally, avoids constructing ineligible products and calculates each ticket's base multiplier once. IndexedDB pruning checks the count and deletes only the oldest synced records in a single transaction. Admin lists fetch owner names in bulk. Catalog reads select one latest record.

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
- The edit uses the persisted original Bonus, Total or payout policy. Total mode allocates the remaining budget after unchanged tickets. Payout and Bonus mode use their respective target. Existing placed or recorded-flow tickets are protected; unmarking a placed ticket or deleting a recorded flow deliberately is required before editing it. Read-only and locked sets cannot be mutated.
- A modified set remains a local draft until you save it through the existing Modify set / Save workflow. Edited saved results are synchronized using the existing API. Older single parameter results recover the stored request where available. Older merged results lacking recoverable provenance require choosing a single editing policy explicitly.
- Identical tickets merge across combined sets. Their stakes and payouts are summed. Choose a new editing policy when the original policies cannot be recovered.
- Manual edits do not prove complete coverage of all possible real-world results; payout summaries retain the application's minimum-ticket convention, not a guarantee of winning or recovering a stake. The manual summarized families are conservative when the original match configuration lists unpriced outcomes.

## Authentication

The frontend uses a single, cross-tab serialized `GET /api/auth/me` session check (Web Locks in supported browsers; otherwise same-tab serialization). It also checks every five minutes and when becoming visible or reconnecting.

The backend verifies access credentials before any protected controller runs. On missing/expired access, it returns an explicit `SESSION_RENEW_REQUIRED` marker. The frontend asks the backend to silently renew the access cookie using Hans Auth's refresh cookie, verifies the same account and retries the rejected request once. Unmarked 401/403 responses are not replayed. Network failures, timeouts, rate limits and service outages do not sign out an active account. Explicit refresh rejection or a changed account can end the local session.

Hans Auth remains the authority for actual access/refresh TTL, revocation and password policy. This archive does not contain or change that separate service, so an exact one-hour minimum session lifetime depends on its existing configuration.

## Verification

Use Node 22.12 or later, JDK 21 and Maven 3.9.

```bash
(cd bet-frontend && npm ci && npm test && npm run build)
(cd backend && mvn clean package)
```

The repository tests use an isolated H2 database by default. Keep test runs separate from production data. Frontend coverage includes stake display precision, local pruning, shared odds, combinations, formulas, editing and authentication. Backend tests cover account isolation, date boundaries, catalogs, legacy credentials and session behavior.
