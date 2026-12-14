# Bet tools frontend

Strict TypeScript + Vite, no runtime dependencies.

- **Stake**: payout ÷ multiplier, rounded up to the cent (exact BigInt maths), plus a tracker for bets placed. Runs fully in the browser.
- **Profit**: gain for each line of multipliers. Runs fully in the browser.
- **Slips**: load/save matches, create slips, browse slip files. Talks to SlipCreateServer.

## Run
    npm install
    npm run dev          # http://localhost:5173, forwards /api to http://127.0.0.1:8765
    npm run build        # typecheck + production build into dist/
    npm run preview      # serve dist/ with the same /api proxy

Start SlipCreateServer first. To use another server address, edit `target` in `vite.config.ts`.

## Caching (src/cache.ts, src/api.ts), stored in localStorage
- Matches text per date and set (use "Refresh from server" if it changed outside this page).
- Slip files, kept for good: their names contain a hash of their inputs.
- Create-slips results, keyed by date, set, a SHA-256 of the matches and the parameters. An identical request is answered locally.
- "Clear local cache" empties all of it.

## Profit formula
`calculateGain` in `src/calc.ts` assumes 1 / sum(1 / multiplier) - 1. Port ArbitrageMixer.calculateGain there if it differs.
