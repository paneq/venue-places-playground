# Venue on Cloudflare Durable Objects (TypeScript)

One Durable Object per venue (event). The Worker exposes the [shared HTTP API](../docs/api.md) and forwards
each call to the object over RPC.

```
HTTP ──▶ Worker (src/http.ts) ──RPC──▶ VenueDurableObject "concert-2026" ──▶ its own SQLite database
```

- `src/domain/`: the `Venue` aggregate, layout validation and domain errors. No Cloudflare imports.
- `src/venue-durable-object.ts`: the actor. Methods are synchronous, so a command reads, checks and writes
  without interleaving with any other call. The venue stays in memory between calls and is restored from
  SQLite when the object starts.
- `src/venue-repository.ts`: tables `venue` (the layout, written once) and `bookings` (one row per booking).
- `src/http.ts` and `src/decode.ts`: routing `/Venue/{venueId}/{handler}`, request decoding and validation the
  way Restate's ingress does it, mapping rejections to `{code, message, metadata: {reason}}`, CORS.
- `src/views.ts`, `src/contract.ts`: the JSON returned to clients.

## Commands

Use Node.js ≥ 22.19 (`nvm use`).

```sh
npm ci
npm run dev           # wrangler dev on http://localhost:8787
npm test              # domain tests (Node.js) and API tests (workerd)
npm run typecheck
npm run format        # prettier
npm run types         # regenerate worker-configuration.d.ts after changing wrangler.jsonc
npm run deploy        # wrangler deploy, needs a Cloudflare account
```

## Tests

- `test/domain/`: the business rules on the plain `Venue` object, in Node.js.
- `test/api/`: HTTP requests to the Worker running in workerd with real Durable Objects and SQLite
  (`@cloudflare/vitest-plugin`). Covers the full flow, status codes and error bodies, input validation,
  20 concurrent bookings of one seat (exactly one wins), a rush on a standing sector (never above capacity)
  and state surviving the eviction of the object from memory.
