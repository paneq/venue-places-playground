# Venue places playground

Selling places for an event without ever selling the same place twice, implemented with two actor
platforms and one UI that talks to both:

| Directory                                                        | What                                                                   |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [`cloudflare-durable-object-ts/`](cloudflare-durable-object-ts/) | Cloudflare Worker + **Durable Object** with SQLite storage, TypeScript |
| [`restate-virtual-objects-go/`](restate-virtual-objects-go/)     | **Restate** virtual object, Go                                         |
| [`ui/`](ui/)                                                     | React UI working with either backend                                   |
| [`docs/api.md`](docs/api.md)                                     | The HTTP API both backends implement                                   |

It is a sibling of [akka-event-sourcing-venue](https://github.com/paneq/akka-event-sourcing-venue)
(Akka persistent actor). Like there, one actor holds the places of one event. Unlike there, the state is
stored as state, not as events. The Akka commands map to `initialize`, `book` and `cancel` (was `UnbookAll`).

## Quick start

Requirements: Node.js ≥ 22.19 (`nvm use` picks 24 from `.nvmrc`), Go ≥ 1.25, Docker.

```sh
make setup   # npm ci in both TypeScript projects, go mod download
make dev     # Restate + Go service, Cloudflare Worker, UI
```

Open http://localhost:5173, switch between **Cloudflare** and **Restate** at the top. Open a second tab to
act as another person (each tab has its own name). The **Race** panel fires 20 concurrent bookings at one
seat, or more people than places at a standing sector: exactly one wins the seat, the sector never goes
above its capacity.

`make help` lists all targets; `make down` stops the Restate container.

## The domain

A **venue** is the set of places of one event (e.g. `concert-2026`) and is a single actor.

- **Seated sectors** have rows of numbered seats. A seat is held by at most one booking.
- **Standing sectors** only have a capacity, e.g. 1000. Bookings take a number of places; the sector never
  holds more people than its capacity.

Commands:

- `initialize(layout)` once per venue. Repeating it with the same layout is a no-op.
- `book(bookingId, customer, seats, standing)` books all requested places or none. The client chooses the
  `bookingId`, which makes retries safe: the same booking twice is a no-op, the same id for different places
  is rejected.
- `cancel(bookingId)` frees the places. The cancelled booking is kept, so its id cannot be reused.

Plus the query `getState`. The rules, limits and error reasons are listed in [docs/api.md](docs/api.md).

The domain is plain code with no I/O in both languages (`src/domain/` in TypeScript, `internal/domain/` in
Go), with the same rules and error messages. Its shape follows how each platform keeps state:

- The Durable Object stays in memory between calls, so the TypeScript `Venue` is the whole venue: loaded once
  from SQLite, it runs a command and the object stores the one booking row that changed.
- A Restate handler starts from scratch on every call. So the Go commands (`domain.Book`, `domain.Cancel`)
  ask a `Places` port only about the booking, seats and standing sectors they touch, and return a
  `Decision` with what to store. The virtual object answers each question by reading one state entry.

## How each platform keeps places conflict-free

|                           | Cloudflare Durable Objects                                                                                                 | Restate virtual objects                                                                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Actor                     | class `VenueDurableObject`, one instance per name: `env.VENUE.getByName(venueId)`                                          | virtual object `Venue` with key `venueId`                                                                                                    |
| One at a time             | an object runs single-threaded, and every method is synchronous (SQLite API), so a command never interleaves with another  | Restate runs one exclusive handler (`initialize`, `book`, `cancel`) per key at a time and queues the rest                                    |
| Reads                     | `getState` is just another call to the object, answered from memory                                                        | `getState` is a shared handler: runs concurrently with commands, never blocks them                                                           |
| State                     | the object's own SQLite database: table `venue` (layout) and one row per booking; kept in memory between calls             | K/V state of the object, one small entry per booking, taken seat and standing sector; commands read only the entries they touch (lazy state) |
| HTTP API                  | written by hand in the Worker (`src/http.ts`), copying Restate's ingress paths and error format; calls the object over RPC | generated by Restate's ingress from the handlers                                                                                             |
| Rejections                | the object returns them as values; the Worker turns them into `{code, message, metadata.reason}`                           | terminal errors with an HTTP code and `reason` metadata                                                                                      |
| Failures and side effects | nothing built in: a side effect after writing state (e.g. an e-mail) needs an outbox (alarm) or Queues                     | durable execution: every step is journaled and retried, side effects go into `restate.Run`                                                   |

Both serialize all commands of one event. That is the whole consistency model and also the limit: one
event handles one command at a time. For a sale that needs more throughput, split the venue (e.g. one actor
per sector) and coordinate bookings that span several actors.

## Throughput

One venue, 32 concurrent clients, each booking one standing place, on a laptop (`wrangler dev`; Restate
1.8 in Docker Desktop with the Go service on the host). Absolute numbers say little about production;
the trend does.

| Bookings already in the venue | Cloudflare | Restate, whole state in 2 entries (first version) | Restate, entry per booking/seat/sector |
| ----------------------------- | ---------- | ------------------------------------------------- | -------------------------------------- |
| 0–500                         | 770/s      | 199/s                                             | 118/s                                  |
| 1000–1500                     | 905/s      | 109/s                                             | 116/s                                  |
| 2500–3000                     | 880/s      | 67/s                                              | 127/s                                  |

The first Restate version read and rewrote the list of all bookings on every command (340 KB at 3000
bookings), so it slowed down as the venue filled up. With an entry per thing and lazy state a command costs
the same at any size: a few reads of small entries. Each of those reads is a round trip to Restate, which is
why a nearly empty venue was faster before. The Durable Object keeps the venue in memory and writes one row,
so it does not slow down either.

## Tests

| Layer    | What it checks                                                                                  | Cloudflare (`npm test`)                                      | Restate (`go test ./...`)                                       |
| -------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------- |
| Domain   | business rules on the plain `Venue` object, no platform involved                                | `test/domain/`, runs in Node.js                              | `internal/domain/*_test.go`                                     |
| API      | HTTP API of one backend: status codes, error bodies, persistence, concurrent bookings of a seat | `test/api/`, Worker + Durable Object + SQLite inside workerd | `internal/venueobject/*_test.go`, real Restate server in Docker |
| UI       | components and API client against a fake backend                                                | `ui/test/` (`npm test` in `ui/`)                             |                                                                 |
| Contract | one suite run against both live backends, through the UI's API client: they are interchangeable | `ui/contract/` (`make test-contract`, needs `make dev`)      |                                                                 |

`make test` runs the domain, API and UI tests of everything.

## Repository layout

```
cloudflare-durable-object-ts/
  src/domain/                 Venue aggregate, layout validation, errors (plain TypeScript)
  src/venue-durable-object.ts the actor
  src/venue-repository.ts     SQLite persistence
  src/http.ts, decode.ts      Worker: routing, request decoding, error mapping
restate-virtual-objects-go/
  internal/domain/            Venue aggregate, layout validation, errors (plain Go)
  internal/venueobject/       the virtual object: handlers, stored state, API types
  main.go                     serves the virtual object on :9080
ui/
  src/api/                    API client and contract types
  src/components/             seat map, standing sectors, bookings, race panel
  contract/                   contract tests for both backends
scripts/dev.sh                runs everything locally
```

## Deliberately left out

- Authentication: anyone can cancel any booking (the UI only marks your own).
- Holds that expire (reserve for 10 minutes, then pay or release) and payments.
- Event sourcing: the stored state is the layout plus the list of bookings.
- Push updates: the UI polls `getState` every 1.5 s, the same way for both backends.
