import { evictDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { BookingView, ErrorBody, SeatedSectorView, VenueView } from "../../src/contract";
import { SMALL_ARENA, call, send, uniqueVenueId } from "./client";

async function initializedVenue(layout: unknown = SMALL_ARENA): Promise<string> {
  const venueId = uniqueVenueId();
  const { status } = await call(venueId, "initialize", layout);
  expect(status).toBe(200);
  return venueId;
}

describe("Venue API", () => {
  it("initializes a venue and returns its places", async () => {
    const venueId = uniqueVenueId();

    const { status, body } = await call<VenueView>(venueId, "initialize", SMALL_ARENA);

    expect(status).toBe(200);
    expect(body).toEqual({
      venueId,
      name: "Small Arena",
      sectors: [
        {
          kind: "seated",
          id: "A",
          name: "Sector A",
          capacity: 2,
          available: 2,
          rows: [
            {
              label: "1",
              seats: [
                { id: "A-1-1", number: 1, bookingId: null },
                { id: "A-1-2", number: 2, bookingId: null },
              ],
            },
          ],
        },
        { kind: "standing", id: "FLOOR", name: "Floor", capacity: 3, available: 3 },
      ],
      bookings: [],
    });
  });

  it("books, shows and cancels places", async () => {
    const venueId = await initializedVenue();

    const booked = await call<BookingView>(venueId, "book", {
      bookingId: "b-1",
      customer: "Alice",
      seats: ["A-1-2"],
      standing: [{ sectorId: "FLOOR", quantity: 2 }],
    });
    expect(booked).toMatchObject({
      status: 200,
      body: {
        bookingId: "b-1",
        customer: "Alice",
        seats: ["A-1-2"],
        standing: [{ sectorId: "FLOOR", quantity: 2 }],
        status: "active",
      },
    });

    const afterBooking = await call<VenueView>(venueId, "getState", undefined, { method: "GET" });
    const sectorA = afterBooking.body.sectors[0] as SeatedSectorView;
    expect(sectorA.available).toBe(1);
    expect(sectorA.rows[0]!.seats.map((seat) => seat.bookingId)).toEqual([null, "b-1"]);
    expect(afterBooking.body.sectors[1]).toMatchObject({ available: 1 });

    const cancelled = await call<BookingView>(venueId, "cancel", { bookingId: "b-1" });
    expect(cancelled).toMatchObject({ status: 200, body: { bookingId: "b-1", status: "cancelled" } });

    const afterCancel = await call<VenueView>(venueId, "getState");
    expect(afterCancel.body.sectors.map((sector) => sector.available)).toEqual([2, 3]);
    expect(afterCancel.body.bookings).toEqual([cancelled.body]);
  });

  it("keeps venues independent of each other", async () => {
    const first = await initializedVenue();
    const second = await initializedVenue();

    await call(first, "book", { bookingId: "b-1", customer: "Alice", seats: ["A-1-1"] });
    const booking = await call(second, "book", { bookingId: "b-1", customer: "Bob", seats: ["A-1-1"] });

    expect(booking.status).toBe(200);
  });

  it("keeps the state when the Durable Object is evicted from memory", async () => {
    const venueId = await initializedVenue();
    await call(venueId, "book", { bookingId: "b-1", customer: "Alice", seats: ["A-1-1"] });

    await evictDurableObject(env.VENUE.getByName(venueId));

    const conflicting = await call<ErrorBody>(venueId, "book", { bookingId: "b-2", customer: "Bob", seats: ["A-1-1"] });
    expect(conflicting.status).toBe(409);
    const state = await call<VenueView>(venueId, "getState");
    expect(state.body.bookings.map((booking) => booking.bookingId)).toEqual(["b-1"]);
  });

  it("accepts any venue id, including characters that need URL encoding", async () => {
    const venueId = "Concert 2026/12 – Arena Łódź";

    const { status, body } = await call<VenueView>(venueId, "initialize", SMALL_ARENA);

    expect(status).toBe(200);
    expect(body.venueId).toBe(venueId);
  });
});

describe("no two people get the same place", () => {
  it("lets exactly one of many concurrent requests take a seat", async () => {
    const venueId = await initializedVenue();

    const responses = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        call<BookingView | ErrorBody>(venueId, "book", { bookingId: `b-${i}`, customer: `Fan ${i}`, seats: ["A-1-1"] }),
      ),
    );

    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(19);
    const state = await call<VenueView>(venueId, "getState");
    expect(state.body.bookings.filter((booking) => booking.status === "active")).toHaveLength(1);
  });

  it("never sells more standing places than the capacity", async () => {
    const venueId = await initializedVenue({
      name: "Club",
      sectors: [{ kind: "standing", id: "FLOOR", name: "Floor", capacity: 10 }],
    });

    const responses = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        call(venueId, "book", {
          bookingId: `b-${i}`,
          customer: `Fan ${i}`,
          standing: [{ sectorId: "FLOOR", quantity: 1 }],
        }),
      ),
    );

    expect(responses.filter((response) => response.status === 200)).toHaveLength(10);
    expect(responses.filter((response) => response.status === 409)).toHaveLength(15);
    const state = await call<VenueView>(venueId, "getState");
    expect(state.body.sectors[0]).toMatchObject({ capacity: 10, available: 0 });
  });
});

describe("errors", () => {
  it.each([
    {
      name: "getState of a venue that was not initialized",
      venue: "fresh",
      handler: "getState",
      body: undefined,
      code: 404,
      reason: "VENUE_NOT_FOUND",
    },
    {
      name: "booking in a venue that was not initialized",
      venue: "fresh",
      handler: "book",
      body: { bookingId: "b-1", customer: "Alice", seats: ["A-1-1"] },
      code: 404,
      reason: "VENUE_NOT_FOUND",
    },
    {
      name: "an invalid layout",
      venue: "fresh",
      handler: "initialize",
      body: { name: "Arena", sectors: [] },
      code: 400,
      reason: "INVALID_LAYOUT",
    },
    {
      name: "initializing again with another layout",
      venue: "initialized",
      handler: "initialize",
      body: { ...SMALL_ARENA, name: "Other" },
      code: 409,
      reason: "VENUE_ALREADY_INITIALIZED",
    },
    {
      name: "an unknown seat",
      venue: "initialized",
      handler: "book",
      body: { bookingId: "b-1", customer: "Alice", seats: ["B-1-1"] },
      code: 400,
      reason: "UNKNOWN_SEATS",
    },
    {
      name: "too many standing places",
      venue: "initialized",
      handler: "book",
      body: { bookingId: "b-1", customer: "Alice", standing: [{ sectorId: "FLOOR", quantity: 4 }] },
      code: 409,
      reason: "NOT_ENOUGH_STANDING_PLACES",
    },
    {
      name: "a booking without customer",
      venue: "initialized",
      handler: "book",
      body: { bookingId: "b-1", seats: ["A-1-1"] },
      code: 400,
      reason: "INVALID_REQUEST",
    },
    {
      name: "cancelling an unknown booking",
      venue: "initialized",
      handler: "cancel",
      body: { bookingId: "nope" },
      code: 404,
      reason: "BOOKING_NOT_FOUND",
    },
  ])("rejects $name with $code $reason", async ({ venue, handler, body, code, reason }) => {
    const venueId = venue === "initialized" ? await initializedVenue() : uniqueVenueId();

    const response = await call<ErrorBody>(venueId, handler, body);

    expect(response.status).toBe(code);
    expect(response.body).toEqual({ code, message: expect.any(String), metadata: { reason } });
    expect(response.headers.get("content-type")).toBe("application/json");
  });

  it("explains which seats are taken", async () => {
    const venueId = await initializedVenue();
    await call(venueId, "book", { bookingId: "b-1", customer: "Alice", seats: ["A-1-1"] });

    const response = await call<ErrorBody>(venueId, "book", {
      bookingId: "b-2",
      customer: "Bob",
      seats: ["A-1-1", "A-1-2"],
    });

    expect(response).toMatchObject({
      status: 409,
      body: { code: 409, message: "seats already taken: A-1-1", metadata: { reason: "SEATS_ALREADY_TAKEN" } },
    });
  });

  it.each([
    ["malformed JSON", "{oops"],
    ["a field of the wrong type", JSON.stringify({ bookingId: "b-1", customer: "Alice", seats: "A-1-1" })],
    [
      "a fractional quantity",
      JSON.stringify({ bookingId: "b-1", customer: "A", standing: [{ sectorId: "FLOOR", quantity: 1.5 }] }),
    ],
  ])("rejects %s with 400", async (_, rawBody) => {
    const venueId = await initializedVenue();

    const response = await call<ErrorBody>(venueId, "book", undefined, {
      body: rawBody,
      headers: { "content-type": "application/json" },
    });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ code: 400, message: expect.stringContaining("request could not be decoded") });
  });

  // The same input validation as Restate's ingress.
  it.each([
    ["no content type", {}, "input validation error: Empty content-type"],
    [
      "a content type other than JSON",
      { "content-type": "text/plain" },
      "input validation error: Content-type 'text/plain' does not match 'application/json'",
    ],
  ])("rejects input with %s", async (_, headers, message) => {
    const venueId = await initializedVenue();

    // A byte body, because fetch() would label a string body as text/plain.
    const response = await call<ErrorBody>(venueId, "book", undefined, {
      body: new TextEncoder().encode("{}"),
      headers,
    });

    expect(response).toMatchObject({ status: 400, body: { code: 400, message } });
  });

  it("rejects an empty body for handlers that take input", async () => {
    const response = await call<ErrorBody>(uniqueVenueId(), "book", undefined, {
      headers: { "content-type": "application/json; charset=utf-8" },
    });

    expect(response).toMatchObject({
      status: 400,
      body: { message: "input validation error: Empty body not allowed" },
    });
  });

  it("rejects a body sent to getState", async () => {
    const venueId = await initializedVenue();

    const response = await call<ErrorBody>(venueId, "getState", {});

    expect(response).toMatchObject({
      status: 400,
      body: { message: "input validation error: Expected body and content-type to be empty" },
    });
  });

  it.each([
    ["an unknown handler", "/Venue/v1/teleport", 404],
    ["an unknown service", "/Stadium/v1/getState", 404],
    ["a path that is not /Service/key/handler", "/Venue/v1", 404],
  ])("rejects %s", async (_, path, code) => {
    const response = await send<ErrorBody>(path, { method: "POST" });

    expect(response).toEqual(expect.objectContaining({ status: code, body: { code, message: expect.any(String) } }));
  });

  it.each(["PUT", "DELETE", "PATCH"])("rejects method %s", async (method) => {
    const response = await send<ErrorBody>("/Venue/v1/getState", { method });

    expect(response).toMatchObject({ status: 405, body: { code: 405, message: "method not allowed" } });
  });
});

describe("CORS", () => {
  it("answers preflight requests", async () => {
    const { status, headers } = await send("/Venue/v1/book", {
      method: "OPTIONS",
      headers: {
        origin: "http://localhost:5173",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
      },
    });

    expect(status).toBe(204);
    expect(headers.get("access-control-allow-origin")).toBe("*");
    expect(headers.get("access-control-allow-methods")).toContain("POST");
    expect(headers.get("access-control-allow-headers")).toBe("content-type");
  });

  it("allows any origin to read responses", async () => {
    const response = await call(uniqueVenueId(), "getState");

    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });
});
