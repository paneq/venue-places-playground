# Venue on Restate virtual objects (Go)

One virtual object `Venue` keyed by venue id. Restate's ingress exposes its handlers as the
[shared HTTP API](../docs/api.md); this program only implements them.

```
HTTP ──▶ Restate server :8080 (ingress, journal, state, one call per key) ──▶ this Go service :9080
```

- `internal/domain/`: the `Venue` aggregate, layout validation and domain errors. No Restate imports.
- `internal/venueobject/venue_object.go`: the handlers. `initialize`, `book` and `cancel` are exclusive:
  Restate runs one of them per key at a time and queues the others. `getState` is shared and runs
  concurrently. Rejections become terminal errors with an HTTP code and a `reason` in the metadata, so
  Restate does not retry them.
- `internal/venueobject/state.go`: the object's K/V state, `layout` (written once) and `bookings`. Every
  command writes a single key, so `getState` never observes half of a change.
- `internal/venueobject/contract.go`, `views.go`: the JSON API types.

## Commands

```sh
make restate    # Restate server in Docker: ingress :8080, admin API and web UI :9070
make run        # this service on :9080
make register   # tell Restate about the service (again after changing handlers)
make test       # all tests; API tests start their own Restate container
make test-domain
make down       # stop Restate
```

Without Docker you can install the server and CLI instead: `brew install restatedev/tap/restate-server
restatedev/tap/restate`, run `restate-server` and `restate deployments register http://localhost:9080`.

## Tests

- `internal/domain/`: the business rules on the plain `Venue` object.
- `internal/venueobject/`: API tests. The SDK's test environment starts Restate in Docker
  (testcontainers), registers the handlers served by the test process and the tests call the ingress over
  HTTP, like the UI does. Covers the full flow, status codes and error bodies, input validation, 20
  concurrent bookings of one seat (exactly one wins) and a rush on a standing sector (never above capacity).
