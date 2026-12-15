# Bet tools: local-first frontend and slip API

## Start the full stack

```bash
cp .env.example .env
# Edit .env and set DATABASE_PASSWORD.
docker compose up --build -d
```

Open `http://localhost:3000`. Data is stored in PostgreSQL; Redis caches generated slip responses and viewing-key lookups. The app talks to the API through the same origin.

For frontend development, start the backend, then run `npm ci && npm run dev` in `bet-frontend/`. Vite forwards `/api` to `http://127.0.0.1:8765`.

## Match input

The Slips tab accepts a JSON array, for example:

```json
[
  {
    "id": "m1",
    "home": "Team A",
    "away": "Team B",
    "events": [
      { "name": "HOME_WIN", "multiplier": 2.4 },
      { "name": "DRAW", "multiplier": 3.2 },
      { "name": "AWAY_WIN", "multiplier": 3.1 }
    ]
  }
]
```

Supported event names are `HOME_WIN`, `DRAW`, `AWAY_WIN`, and `DUMMY`. Set `setAside: true` on a match to exclude it from the combinations while retaining the Java server's set-aside convention. Multipliers must be greater than 1.

## Data flow

- The browser stores matches and generated slip sets in IndexedDB. Its local response cache uses `localStorage` and is limited to 200 entries by default.
- Match changes and generated sets enter a local sync outbox. The browser sends all pending records as a gzip-compressed batch every 60 seconds, and retries when the device comes online. It marks records synced only after the backend acknowledges them.
- The default local history limit is 5,000 records (`VITE_LOCAL_RECORD_LIMIT`). When over the limit, the app removes the oldest synced records only; unsynced data is retained. The “Delete synced local history” action removes acknowledged copies from this device.
- Redis is a server-side cache. Browser code cannot connect to Redis directly, so the frontend cache is local browser storage.
- Generation requests are also gzip-compressed. The Java service uses the provided arbitrage classes, removes duplicate slips by match/event signature, and persists one unique set per canonical request hash in SQL.
- Each stored set gets a random, read-only viewing key. Anyone who has that key can view the set; no account or write access is granted by the key.

## API

- `POST /api/slips/generate` accepts a compressed `SlipGenerationRequest` and returns a structured `SlipSetResponse`.
- `GET /api/view/{viewKey}` returns a saved response to the holder of its viewing key.
- `POST /api/sync/batches` stores an idempotent gzip batch of browser records in SQL.

The sync endpoint accepts up to 10 MiB compressed and 50 MiB expanded per request. SQL tables are created/updated by Hibernate for this initial release.

## Included Java logic

The original domain and arbitrage classes are kept in the Java API service and used for slip generation. Matching TypeScript domain classes in `bet-frontend/src/domain.ts` provide the frontend's event, match, slip, combination, and gain models for validation and browser-side calculations. The server remains the source of truth for generated sets.
