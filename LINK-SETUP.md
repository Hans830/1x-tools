# 1x Tools and Hans Ledger

These are two source projects. Keep the existing Hans Auth deployment and the original Compose project names, database volumes and private environment files. Back up both databases and commit local changes before updating. Unzip each archive from the parent of the named project directory. Review the diff before merging. Do not use docker compose down -v. The Ledger archive includes the integrated frontend and migrations. Tools uses Hibernate schema update.

## Formula library

This works with Tools alone. Sign in with the same Hans account against the same Tools server. Open the slip builder online in each browser profile that had local ranking formulas. Wait for My formulas · all devices before clearing browser data. Old formulas are merged once by direction and expression. A previously unused browser with an older library can reintroduce a deleted formula during its first import. Refresh formulas reloads changes from another session. Saved sets retain their snapshots. Cached formulas remain usable when offline. Saving and deleting require a live connection. If another tab saved first, refresh and check the new version before resubmitting your changes.

## Optional automatic recording

1. Both Compose deployments must share the private external Docker network hans-auth-internal on the same host. Keep internal service routes private.
2. Run openssl rand -hex 32 once. Add TOOLS_LEDGER_SECRET= followed by that same value in both existing Compose environment files. Never commit it or put it in a frontend variable. Leave blank for standalone Tools.
3. For automatic fixture lookup add API_SPORTS_KEY in Tools .env. SPORTS_DAILY_LIMIT defaults to 90. Coverage includes football, basketball, baseball and volleyball. Choose the fixture when several match. Unsupported markets require manual settlement.
4. From the 1x-Ledger root, if your environment is backend/.env, run
   docker compose --env-file backend/.env up -d --build ledger-service api-gateway frontend
   If using the root .env omit --env-file backend/.env.
5. From BetslipGenerator run
   docker compose up -d --build backend frontend
6. Sign in with the same Hans identity in both websites. Use a regular Ledger workspace user with Add permission on an active BETTING account. Confirm the account before marking a slip placed. The first placement locks the account for the set.

## Test on a disposable account

- Save a formula on the Surface and open it on a second device. Edit and refresh. Check another user cannot see it.
- Try Tab and Enter on a new team. Select a day with no kickoff and check the returned teams and time. Set-aside must be strictly after 09:00 device time and 7–36 hours after every regular kickoff.
- Generating a slip creates no debit. Enter two flows of 100 at 2 and 50 at 3 with no bonus. Mark placed once. Verify two BET entries of -100 and -50 XAF. Refresh both websites and check entries have not repeated. Without flows the displayed stake and slip multiplier are used.
- A final winning result for every selection triggers one gross WIN of 350 XAF in this example. Manual outcomes also trigger posting and take precedence over the feed. A loss adds no WIN. This records bookkeeping entries only. Verify against actual bookmaker settlement. Stake and payout use two decimals and UTC posting dates.
- Change a credited result and check Review correction. Reconcile manually in Ledger. No automatic reversal. Existing placed slips are not backfilled. A regenerated set has a different identity, so do not mark the same real ticket placed in a new set.
- Queued entries retry about once per minute. If placement fails before being accepted, verify status before retrying the original slip. Check docker compose logs backend and Ledger api-gateway logs for connectivity issues.
