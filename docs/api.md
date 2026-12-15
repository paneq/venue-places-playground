# HTTP API

Both backends expose the same API, in the shape of [Restate's ingress](https://docs.restate.dev/invoke/http):

```
POST {baseUrl}/Venue/{venueId}/{handler}
```

| Backend                   | Base URL (local)        |
| ------------------------- | ----------------------- |
| Cloudflare Worker         | `http://localhost:8787` |
| Restate ingress (Go)      | `http://localhost:8080` |

`venueId` is any string (URL-encoded). Each venue is one actor: a Durable Object named `venueId`, or the
Restate virtual object `Venue` with key `venueId`.

Handlers with input take a JSON body and require `content-type: application/json`. `getState` takes no
input: call it with `GET` (or `POST` without a body and content type). Other HTTP methods get `405`.
CORS is allowed for any origin.

## Handlers

### `initialize` — set the layout of a venue

```json
{
  "name": "Arena concert",
  "sectors": [
    { "kind": "standing", "id": "FLOOR", "name": "Floor", "capacity": 1000 },
    { "kind": "seated", "id": "A", "name": "Stand A", "rows": [{ "label": "1", "seats": 12 }, { "label": "2", "seats": 12 }] }
  ]
}
```

- A **seated** sector has rows of seats numbered `1..seats`. Seat ids are `{sectorId}-{rowLabel}-{number}`, e.g. `A-2-7`.
- A **standing** sector only has a `capacity`.
- Sector ids: 1-16 letters, digits or `_`, unique. Row labels: 1-8 letters, digits or `_`, unique within a sector.
- Limits: 50 sectors, 100 rows per sector, 100 seats per row, 10 000 seats in total, standing capacity up to 100 000.
- Names are trimmed. Initializing again with the same layout is a no-op; with a different one it fails with `409`.

Returns the venue state (see `getState`).

### `book` — book places, all or nothing

```json
{
  "bookingId": "6f1c0c7e-0d0e-4c43-a1f3-2b4c5d6e7f80",
  "customer": "Alice",
  "seats": ["A-1-5", "A-1-6"],
  "standing": [{ "sectorId": "FLOOR", "quantity": 2 }]
}
```

- `bookingId` is chosen by the client (1-64 letters, digits, `-` or `_`) and makes the request idempotent:
  repeating the same booking returns it again, reusing the id for different places fails with `409`.
- Either every seat is free and every standing sector has enough places, or nothing is booked.
- `seats` and `standing` may be omitted, but the booking must contain at least one place.

Returns the booking:

```json
{
  "bookingId": "6f1c0c7e-0d0e-4c43-a1f3-2b4c5d6e7f80",
  "customer": "Alice",
  "seats": ["A-1-5", "A-1-6"],
  "standing": [{ "sectorId": "FLOOR", "quantity": 2 }],
  "status": "active"
}
```

### `cancel` — cancel a booking and free its places

```json
{ "bookingId": "6f1c0c7e-0d0e-4c43-a1f3-2b4c5d6e7f80" }
```

Returns the booking with `"status": "cancelled"`. Cancelling twice is a no-op. A cancelled booking stays in
the venue, so its `bookingId` cannot be reused.

### `getState` — read the venue

```json
{
  "venueId": "concert-2026",
  "name": "Arena concert",
  "sectors": [
    { "kind": "standing", "id": "FLOOR", "name": "Floor", "capacity": 1000, "available": 998 },
    {
      "kind": "seated", "id": "A", "name": "Stand A", "capacity": 24, "available": 22,
      "rows": [
        { "label": "1", "seats": [{ "id": "A-1-1", "number": 1, "bookingId": null }, { "id": "A-1-5", "number": 5, "bookingId": "6f1c…" }] }
      ]
    }
  ],
  "bookings": [{ "bookingId": "6f1c…", "customer": "Alice", "seats": ["A-1-5", "A-1-6"], "standing": [{ "sectorId": "FLOOR", "quantity": 2 }], "status": "active" }]
}
```

`bookings` lists all bookings in booking order, cancelled ones included.

## Errors

Errors use Restate's format. Business rule rejections carry a machine-readable `reason`:

```json
{ "code": 409, "message": "seats already taken: A-1-5", "metadata": { "reason": "SEATS_ALREADY_TAKEN" } }
```

| Status | Reason                       | When                                                                  |
| ------ | ---------------------------- | --------------------------------------------------------------------- |
| 400    | `INVALID_LAYOUT`             | the layout breaks a rule above                                        |
| 400    | `INVALID_REQUEST`            | bad bookingId, empty customer, no places, duplicates, quantity < 1    |
| 400    | `UNKNOWN_SEATS`              | a seat does not exist in the layout                                   |
| 400    | `UNKNOWN_SECTOR`             | standing places requested in a sector that is not a standing one      |
| 404    | `VENUE_NOT_FOUND`            | the venue was not initialized                                         |
| 404    | `BOOKING_NOT_FOUND`          | cancelling a booking that does not exist                              |
| 409    | `VENUE_ALREADY_INITIALIZED`  | initializing again with a different layout                            |
| 409    | `SEATS_ALREADY_TAKEN`        | a requested seat is held by another booking                           |
| 409    | `NOT_ENOUGH_STANDING_PLACES` | a standing sector has fewer places left than requested                |
| 409    | `BOOKING_ID_CONFLICT`        | the bookingId is used by a booking with different places or customer  |
| 409    | `BOOKING_CANCELLED`          | the bookingId belongs to a cancelled booking                          |

Requests that cannot be decoded (malformed JSON, wrong types) get `400` without a reason; unknown handlers
get `404`. Their messages differ slightly between the backends, the status codes do not.

## Example

```sh
API=http://localhost:8787   # or http://localhost:8080 for Restate

curl -X POST $API/Venue/demo/initialize -H 'content-type: application/json' \
  -d '{"name":"Club","sectors":[{"kind":"standing","id":"FLOOR","name":"Floor","capacity":2},
       {"kind":"seated","id":"A","name":"A","rows":[{"label":"1","seats":3}]}]}'

curl -X POST $API/Venue/demo/book -H 'content-type: application/json' \
  -d '{"bookingId":"b-1","customer":"Alice","seats":["A-1-1"],"standing":[{"sectorId":"FLOOR","quantity":2}]}'

curl -X POST $API/Venue/demo/book -H 'content-type: application/json' \
  -d '{"bookingId":"b-2","customer":"Bob","seats":["A-1-1"]}'
# 409 {"code":409,"message":"seats already taken: A-1-1","metadata":{"reason":"SEATS_ALREADY_TAKEN"}}

curl $API/Venue/demo/getState
```
