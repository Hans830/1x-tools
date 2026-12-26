# Persistent results for 1x Tools

Rebuild both services from the project root using your existing Compose configuration and .env.

```bash
docker compose up -d --build backend frontend
docker compose ps
```

This uses the existing PostgreSQL synced_client_data table and account-scoped IndexedDB. No database reset or migration is needed. Leave existing volumes and browser storage intact. Sign in on older devices and let pending uploads finish before clearing browser site data.

Choose outcomes from the global results panel or a slip. Saved match results lists the current decisions independently of their original sets. Use the same team names, sport and optional kickoff across sets. Kickoff uses the entered local wall time. Without kickoff the existing team pairing shares one result. A dated fixture does not inherit an older undated decision. Use separate sets for rematches because events inside a single slip use team labels.

Changes queue offline and upload on sync. Each new decision has a separate ID and timestamp, including corrections and Not decided. The newest edit time wins per fixture, so keep device clocks accurate. Earlier versions' synchronized maps are also read. Already overwritten or deleted data cannot be recovered. The server keeps submitted changes for future statistics. The result archive shows current decisions, not a count of all edits. The account-level GET /api/match-results endpoint returns the history; loading the archive currently reads the full account history.

## Quick check

1. Set a result and reload. Confirm the outcome and slip status.
2. Wait for sync, then sign in to the same account in another browser. Open Slips and check Saved match results.
3. Edit offline, reconnect and refocus the other browser. Confirm the correction. Set Not decided and check again.
4. Save the same teams with a different kickoff in a second set. Check the original outcome stays separate.
5. On test data, delete a set or use Delete local history. Check that results remain. Clearing browser site data outside the application can destroy pending uploads.

The frontend build and tests passed, including simulated IndexedDB and gzip upload/recovery. The Java 21 tests passed with H2 using source/target 21 and the Mockito agent. A live Docker deployment and physical two-device sync were not tested.
