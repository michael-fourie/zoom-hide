# Zoom Hide

Hide and seek on one continuous zoom, from a forest canopy (400 m across) down to an atomic nucleus (20 fm across).
Host a lobby, let friends join from the open list or by link, and pick a searcher. Hiders get two minutes to choose a scale,
stick a blank body to any surface, pose it and paint it to match. Then the searcher starts looking.

Everything you see is generated in code: no image or model files.

## Run it locally

    npm install
    npm run preview        # builds, then serves the game and lobby server on http://localhost:8787

For live reload, run `npm run dev:worker` and `npm run dev` side by side and open the Vite address.

## Deploy to Cloudflare

Fits the Workers free plan (SQLite-backed Durable Objects, static assets).

- From the dashboard: Workers & Pages, Create, import this repository. Build command `npm run build`, deploy command
  `npx wrangler deploy`. Every push to `main` then deploys itself.
- From a terminal: `npx wrangler login`, then `npm run deploy`.

## Play

| | Touch | Mouse and keyboard |
|---|---|---|
| Move | one finger | drag, WASD |
| Zoom | pinch | wheel, R / F |
| Turn and tilt | twist, two fingers up or down | right-drag, Q / E |
| Change scale | tap the ladder, or keep zooming in over the centre feature | same |

Hiders: tap a surface to place the body, drag it to move, then Paint. "Pick from scene" copies a colour exactly as lit.
Searchers: tap a body to catch it. A wrong tap costs time. "Scan this scale" tells you how many hide there.

## Tests

    npm test                          # game rules and paint replay
    node scripts/smoke-server.mjs     # full rounds over real WebSockets
    npm run build && node scripts/e2e.mjs   # three browsers play a round

See `AGENTS.md` for the architecture and the rules for building levels.
