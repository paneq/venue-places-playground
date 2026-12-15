# Venue UI

React + Vite. Works with both backends because they implement the same [HTTP API](../docs/api.md):
switching backend only changes the base URL.

| Backend    | Default URL             | Override              |
| ---------- | ----------------------- | --------------------- |
| Cloudflare | `http://localhost:8787` | `VITE_CLOUDFLARE_URL` |
| Restate    | `http://localhost:8080` | `VITE_RESTATE_URL`    |

- `src/api/`: the API client (`VenueApi`) and contract types.
- `src/selection.ts`: picked seats and standing places; drops what others booked meanwhile.
- `src/hooks/useVenueState.ts`: polls `getState` every 1.5 s.
- `src/race.ts`, `src/components/RacePanel.tsx`: many concurrent bookings, to see the actors at work.

## Commands

Use Node.js ≥ 22.19 (`nvm use`).

```sh
npm ci
npm run dev             # http://localhost:5173
npm test                # components and client against a fake backend
npm run test:contract   # the API contract against running backends
npm run build
```

`npm run test:contract` tests both local backends; pick others with
`VENUE_API_URLS=http://localhost:8080 npm run test:contract`.
