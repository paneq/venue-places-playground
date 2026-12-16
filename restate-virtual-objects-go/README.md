# Venue on Restate virtual objects (Go)

One virtual object `Venue` keyed by venue id. Restate's ingress exposes its handlers as the
[shared HTTP API](../docs/api.md); this program only implements them.

```
HTTP ──▶ Restate server :8080 (ingress, journal, state, one call per key) ──▶ this Go service :9080
```

- `internal/domain/`: the rules, with no Restate imports. `ValidateBooking` checks a request against the
  layout. `Book` and `Cancel` get what is known about the places involved (who holds the seats, how many
  places are taken in the sectors) as plain data and return a `Decision` with what to store. `Venue` is the
  whole venue in memory, used to show it.
- `internal/venueobject/venue_object.go`: the handlers. `initialize`, `book` and `cancel` are exclusive:
  Restate runs one of them per key at a time and queues the others. `book` validates the request, reads
  the entries the booking touches, lets `domain.Book` decide and stores the decision. `getState` is shared
  and runs concurrently. Rejections become terminal errors with an HTTP code and a `reason` in the metadata, so
  Restate does not retry them.
- `internal/venueobject/state.go`: the object's K/V state, one small entry per thing:

  | Entry               | Value                                                   |
  | ------------------- | ------------------------------------------------------- |
  | `layout`            | the layout, written once by `initialize`                |
  | `booking/{id}`      | a booking, with its number in booking order             |
  | `bookingCount`      | how many bookings were made                             |
  | `seat/{seatId}`     | id of the booking holding the seat (no entry when free) |
  | `standing/{sector}` | places taken in a standing sector                       |

  `book` and `cancel` use lazy state: Restate sends an entry only when the handler reads it, so a command
  costs the same however many bookings the venue has. `getState` builds the venue from `layout` and the
  bookings only; each command writes one booking entry, so the view is consistent even while a command runs.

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

- `internal/domain/`: the business rules, on plain data.
- `internal/venueobject/`: API tests. The SDK's test environment starts Restate in Docker
  (testcontainers), registers the handlers served by the test process and the tests call the ingress over
  HTTP, like the UI does. Covers the full flow, status codes and error bodies, input validation, 20
  concurrent bookings of one seat (exactly one wins), a rush on a standing sector (never above capacity),
  `getState` during concurrent bookings, and which state entries a booking writes (read with Restate's SQL
  introspection).
