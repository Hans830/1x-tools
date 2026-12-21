# Bet tools: account-based local-first slip builder

**Upgrade:** See [UPDATE-NOTES.md](UPDATE-NOTES.md) for the slip editing and session renewal changes, upgrade commands, assumptions, and verification.

The frontend is a React + TypeScript app. Match and slip generation run in the browser. Spring Boot stores account-scoped records in PostgreSQL and caches lookups in Redis. Match drafts stay on the device; generated sets and catalogs sync in compressed batches every minute.

## Connect to Hans Auth and start the full stack

Hans Auth is the source of truth for Bet Tools usernames, password hashes, sessions, and roles. Start the `hans-auth-service` stack first. It creates the private Docker network `hans-auth-internal` and prints a first-admin setup key. Bet Tools sends `X-Auth-App: 1x-tools`; usernames and roles are scoped to this app. The first registration with the setup key becomes the app admin. Later registrations are regular users. Enter the key only in the first account creation form; the backend forwards it to Hans Auth over the private Docker network.

The upgrade keeps existing auth user IDs and Bet Tools data mappings. Existing email-based account names are converted to handles from the part before `@`; if that handle already exists in the same app, the account receives a short stable suffix. Old login sessions expire during the upgrade, so sign in again using the migrated handle. Newly created accounts must use usernames, not email addresses. In Settings, signed-in devices show the session’s browser/device, IP address, and last-active time. An app admin can see sessions for this app.

```bash
cp .env.example .env
# Set database and Tailscale values in .env.
docker compose up --build -d
```

The Bet Tools backend joins the existing `hans-auth-internal` Docker network and calls `http://hans-auth:8090`. Only the backend joins that network; the frontend and Tailscale container do not. Keep the authenticator's port unpublished. Each browser account has its own IndexedDB and local result cache.

The first Bet Tools boot after this update retires local password hashes and old local sessions. Existing Bet Tools account rows and saved data remain in place and continue to link by stable Hans Auth user ID.

Create a Tailscale auth key and set `TS_AUTHKEY`; enable MagicDNS, HTTPS certificates, and Funnel for this machine in your tailnet policy. The Funnel policy needs a `nodeAttrs` rule granting the `funnel` attribute to the allowed tailnet members. The client joins as `bet-tools` by default, giving it a URL like `https://bet-tools.<your-tailnet-name>.ts.net`. Set `TS_HOSTNAME` to another app-specific machine name if needed. The Serve/Funnel route is configured for public HTTPS access, so anyone can reach sign-in and create their own account. The policy must permit Funnel before that URL is public. After startup, inspect the assigned public URL with `docker compose exec tailscale tailscale funnel status`. Do not share the admin password. The Tailscale state volume preserves the machine identity across restarts.

Open `http://localhost:3000` on the host. PostgreSQL stores account-owned slip sets, sync records, and a mapping from Hans Auth identity to Bet Tools data scope; it no longer validates passwords. Redis caches generated responses and public view lookups. A view key grants read-only access to only its specific slip set.

For frontend development, start the backend, then run `npm ci && npm run dev` in `bet-frontend/`. Vite forwards `/api` to `http://127.0.0.1:8765`.

## Match input

Home and away teams use searchable selectors. Typing an unlisted team and pressing Enter asks before adding it to the saved team list on that device. The team list is also included in the compressed sync batches.

Each match starts with the editable outcomes **Home win**, **Draw**, and **Away win**. Sports and their ordered default events are editable in the Sports tab. A new team is assigned a sport; a match can pair teams from different sports. Add or remove outcomes to fit the market, such as “Away win by 2 goals.”

Odds are assigned in event order. Spaces assign consecutive outcomes; commas begin a new group; each empty comma group skips one outcome. For five outcomes, `1.80,,,,2.30` assigns the first and fifth. `1.80 3.20,3.40` assigns the first, second, and third. Multipliers must be greater than 1 and have at most three decimal places. An implied profit estimate appears next to the odds field.

New teams are saved with a sport type. Basketball, tennis, and baseball default to home/away wins; football defaults to home win/draw/away win. Other sports use the three-outcome default. Match drafts are kept locally and are not uploaded; generated slip sets and the team catalog sync in batches.

The form creates a match object with this shape:

```json
[
  {
    "id": "m1",
    "home": "Team A",
    "away": "Team B",
    "events": [
      { "name": "Home win", "multiplier": 2.4 },
      { "name": "Draw", "multiplier": 3.2 },
      { "name": "Away win", "multiplier": 3.1 }
    ],
    "outcomeNames": ["Home win", "Draw", "Away win"],
    "multiplierText": "2.4,3.2,3.1"
  }
]
```

The **Set aside for bonus slip** checkbox excludes a match from regular combinations. For bonus stake mode, the best eligible outcome from set-aside matches is added to the bonus slip.

Generated slips are sorted with those containing the most events first; matches inside slips are ordered by how frequently they occur across the set. New or changed events are highlighted green compared with the preceding slip. Cards display side by side on wide screens and stack on phones. Each slip has a bet-placed checkbox. Click **Calculate stake** on a slip to open the docked calculator: enter amounts already bet separated by spaces, and it continuously shows what remains to reach that slip’s stake. The calculator can be minimized and remembers amounts on this device. When accumulator bonus odds apply, the card shows the multiplier calculation (for example, `10 × 1.03` below `10.3×`). The summary shows profit as a percentage of stake excluding bonus and net loss as a percentage of total stake including bonus; a gain makes the net-loss percentage negative. A saved set can be locked read-only. Copy its viewing key or the full view URL to share it.

The retractable right panel contains shared-key viewing and saved sets with date filters. Saved sets are grouped by day; selecting one opens a dedicated saved-slip page. Settings contains the action to delete this account’s local records and result cache.

## Data flow

- The browser stores drafts, account-specific team/sport catalogs, and generated slip sets in account-scoped IndexedDB. Its local response cache is account-keyed, uses `localStorage`, and is limited to 200 entries by default.
- Generated sets and the team catalog enter a local sync outbox; match drafts are device-local and excluded. The browser sends pending records as a gzip-compressed batch every 60 seconds, and retries when the device comes online. It marks records synced only after the backend acknowledges them.
- The default local history limit is 5,000 records (`VITE_LOCAL_RECORD_LIMIT`). When over the limit, the app removes the oldest synced records only; unsynced data is retained. Settings can delete the account’s local records and cache.
- The service worker caches the frontend shell, static assets, manifest, and app icon after the first visit so the app does not download all its files again on later visits. First use still requires loading the site once.
- Before calculating, the frontend asks the backend for a matching request hash, then falls back to its local response cache. A stored result is returned directly; only on a cache miss does TypeScript generate the slips locally.
- The backend does not generate slips. It accepts compressed sync batches, stores slip sets and local records in SQL, serves saved results by request hash or viewing key, and uses Redis for server-side lookup caching. Browser code uses local browser storage because it cannot connect directly to Redis.
- The TypeScript domain models port the relevant match, event, bet-slip, betting-set, subset, arbitrage, and summarization behavior from the supplied Java classes. The frontend removes duplicate slips by match/event signature and stores one unique set per canonical request hash.
- Each newly generated set gets a random, read-only viewing key in the browser, which is stored with the result when its sync batch is acknowledged. Anyone with the key can view the set; the key grants no write access.

## API

- `GET /api/slip-cache/{requestHash}` returns an existing stored result, or 404 when the frontend should calculate it.
- `GET /api/view/{viewKey}` returns a saved response to the holder of its viewing key.
- `POST /api/sync/batches` stores an idempotent gzip batch of browser records in SQL.
- `/api/auth/*` proxies registration, sign-in, refresh, sign-out, and current-account lookup to Hans Auth. Hans Auth owns the HttpOnly access and refresh cookies; Bet Tools verifies the access token with `/internal/verify` before any private API operation.
- `/api/sets` returns only the signed-in user’s saved sets; `/api/sets/{id}` opens a saved set in its dedicated view; `/api/admin/*` is restricted to the first account registered for this app with the setup key.

The sync endpoint accepts up to 10 MiB compressed and 50 MiB expanded per request. SQL tables are created/updated by Hibernate for this initial release.

## Code locations

- `bet-frontend/src/domain.ts`: TypeScript match, event, bet-slip, arbitrage, subset selection, summarization, and stake calculations.
- `bet-frontend/src/views/SlipsView.tsx`: React match editor and generation, result, viewing-key, and sync UI.
- `backend/src/main/java/com/hans/bet/api/BetApiController.java`: cache lookup, account-scoped sync and sets, view keys, and admin queries.
- `tailscale/config/serve.json`: HTTPS routing and Funnel availability for the app-specific Tailscale machine name.

## Team management and ranking formula language

Open **Manage teams** in the slip builder to search, rename, change sport or delete a catalog entry. Changes affect future selections only; existing drafts and saved slips retain their original names. The catalog syncs as a whole snapshot: pending local changes take priority on load, otherwise the server snapshot is used. Concurrent edits on different devices are not merged.

The ranking formula guide is available in the formula picker. Existing formulas remain valid: `events` and `slip.events` are numeric counts. Use `slip.selections` (alias `slip.eventList`) for selected event objects, and `slip.matches` for distinct selected matches. `slip.eventCount` is an explicit count alias. Collection calls such as `slip.events.any(...)` also work directly.

- Event fields: `event.name`, `event.multiplier`, `event.bonusMatch`, `event.match`.
- Match fields: `match.home`, `match.away`, `match.name`, `match.id`, `match.sport`, `match.startTime`, `match.setAside`, `match.events` (selected events only).
- All collections support `filter`, `any`, `all`, `none`, `count`, `sum`, `avg`, `minBy`, `maxBy`, `nthLargest`, `nthSmallest`. Empty `any` is false, empty `all` and `none` are true.
- Double-quoted strings support `==`, `!=`, `.contains(text)`, `.startsWith(text)`, `.endsWith(text)`, `.lower()`, `.upper()`. Boolean literals are `true` and `false`. Missing historical metadata defaults to empty strings or false.

```text
return set.slips.filter(slip.selections.any(match.home == "Leipzig" && event.name == "Home win" && event.multiplier >= 2)).count()
```

```text
return set.slips.sum(slip.matches.filter(match.sport == "Football").count())
```

The return value remains numeric and ranks candidate sets; it does not remove individual slips from the generated result.
