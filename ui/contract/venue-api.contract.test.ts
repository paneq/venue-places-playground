import { describe, expect, it } from "vitest";
import type { BookRequest, LayoutDefinition, SeatedSectorView } from "../src/api/contract";
import { VenueApi, VenueApiError } from "../src/api/venue-api";

// One suite, run against every backend: they must be interchangeable for the UI.
// Start the backends first (see README.md), then: npm run test:contract
// To test only some of them: VENUE_API_URLS=http://localhost:8080 npm run test:contract

declare const process: { env: Record<string, string | undefined> };

const BACKEND_URLS = (process.env.VENUE_API_URLS ?? "http://localhost:8787,http://localhost:8080")
  .split(",")
  .map((url) => url.trim())
  .filter((url) => url !== "");

const LAYOUT: LayoutDefinition = {
  name: "Contract Arena",
  sectors: [
    { kind: "seated", id: "A", name: "Sector A", rows: [{ label: "1", seats: 3 }] },
    { kind: "standing", id: "FLOOR", name: "Floor", capacity: 10 },
  ],
};

function booking(bookingId: string, places: Partial<BookRequest> = {}): BookRequest {
  return { bookingId, customer: `Customer ${bookingId}`, seats: [], standing: [], ...places };
}

async function rejectionOf(promise: Promise<unknown>): Promise<VenueApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof VenueApiError) return error;
    throw error;
  }
  throw new Error("expected the request to be rejected");
}

describe.each(BACKEND_URLS)("Venue API at %s", (baseUrl) => {
  const api = new VenueApi(baseUrl);

  async function newVenue(): Promise<string> {
    const venueId = `contract-${crypto.randomUUID()}`;
    await api.initialize(venueId, LAYOUT);
    return venueId;
  }

  it("initializes a venue and describes its places", async () => {
    const venueId = `contract-${crypto.randomUUID()}`;

    const venue = await api.initialize(venueId, LAYOUT);

    expect(venue).toEqual({
      venueId,
      name: "Contract Arena",
      sectors: [
        {
          kind: "seated",
          id: "A",
          name: "Sector A",
          capacity: 3,
          available: 3,
          rows: [
            {
              label: "1",
              seats: [
                { id: "A-1-1", number: 1, bookingId: null },
                { id: "A-1-2", number: 2, bookingId: null },
                { id: "A-1-3", number: 3, bookingId: null },
              ],
            },
          ],
        },
        { kind: "standing", id: "FLOOR", name: "Floor", capacity: 10, available: 10 },
      ],
      bookings: [],
    });
    expect(await api.getState(venueId)).toEqual(venue);
  });

  it("books seats and standing places together", async () => {
    const venueId = await newVenue();

    const booked = await api.book(
      venueId,
      booking("b-1", { customer: " Alice ", seats: ["A-1-2"], standing: [{ sectorId: "FLOOR", quantity: 4 }] }),
    );

    expect(booked).toEqual({
      bookingId: "b-1",
      customer: "Alice",
      seats: ["A-1-2"],
      standing: [{ sectorId: "FLOOR", quantity: 4 }],
      status: "active",
    });
    const venue = await api.getState(venueId);
    const sectorA = venue.sectors[0] as SeatedSectorView;
    expect(sectorA.rows[0]!.seats.map((seat) => seat.bookingId)).toEqual([null, "b-1", null]);
    expect(venue.sectors.map((sector) => sector.available)).toEqual([2, 6]);
    expect(venue.bookings).toEqual([booked]);
  });

  it("books all requested places or none", async () => {
    const venueId = await newVenue();
    await api.book(venueId, booking("b-1", { seats: ["A-1-2"] }));

    const error = await rejectionOf(api.book(venueId, booking("b-2", { seats: ["A-1-1", "A-1-2", "A-1-3"] })));

    expect(error).toMatchObject({ status: 409, reason: "SEATS_ALREADY_TAKEN", message: "seats already taken: A-1-2" });
    expect((await api.getState(venueId)).sectors[0]!.available).toBe(2);
  });

  it("gives a contested seat to exactly one of many concurrent bookings", async () => {
    const venueId = await newVenue();

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) => api.book(venueId, booking(`b-${i}`, { seats: ["A-1-1"] }))),
    );

    const winners = results.filter((result) => result.status === "fulfilled");
    const losers = results.flatMap((result) => (result.status === "rejected" ? [result.reason as VenueApiError] : []));
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(19);
    expect(losers.every((error) => error.reason === "SEATS_ALREADY_TAKEN")).toBe(true);
  });

  it("never sells more standing places than the capacity", async () => {
    const venueId = await newVenue();

    const results = await Promise.allSettled(
      Array.from({ length: 15 }, (_, i) =>
        api.book(venueId, booking(`b-${i}`, { standing: [{ sectorId: "FLOOR", quantity: 1 }] })),
      ),
    );

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(10);
    expect((await api.getState(venueId)).sectors[1]).toMatchObject({ capacity: 10, available: 0 });
  });

  it("frees places on cancel, so that someone else can book them", async () => {
    const venueId = await newVenue();
    await api.book(venueId, booking("alice", { seats: ["A-1-1"], standing: [{ sectorId: "FLOOR", quantity: 10 }] }));

    const cancelled = await api.cancel(venueId, "alice");
    const rebooked = await api.book(
      venueId,
      booking("bob", { seats: ["A-1-1"], standing: [{ sectorId: "FLOOR", quantity: 10 }] }),
    );

    expect(cancelled.status).toBe("cancelled");
    expect(rebooked.status).toBe("active");
    expect((await api.getState(venueId)).bookings.map((b) => [b.bookingId, b.status])).toEqual([
      ["alice", "cancelled"],
      ["bob", "active"],
    ]);
  });

  it("treats repeated commands as no-ops", async () => {
    const venueId = await newVenue();
    const request = booking("b-1", { seats: ["A-1-1"] });
    const first = await api.book(venueId, request);

    expect(await api.book(venueId, request)).toEqual(first);
    expect(await api.initialize(venueId, LAYOUT)).toMatchObject({ venueId, bookings: [first] });
    await api.cancel(venueId, "b-1");
    expect((await api.cancel(venueId, "b-1")).status).toBe("cancelled");
  });

  it.each([
    {
      name: "an uninitialized venue",
      initialized: false,
      call: (api: VenueApi, id: string) => api.getState(id),
      status: 404,
      reason: "VENUE_NOT_FOUND",
    },
    {
      name: "an invalid layout",
      initialized: false,
      call: (api: VenueApi, id: string) => api.initialize(id, { name: "X", sectors: [] }),
      status: 400,
      reason: "INVALID_LAYOUT",
    },
    {
      name: "a different layout",
      initialized: true,
      call: (api: VenueApi, id: string) => api.initialize(id, { ...LAYOUT, name: "Other" }),
      status: 409,
      reason: "VENUE_ALREADY_INITIALIZED",
    },
    {
      name: "an unknown seat",
      initialized: true,
      call: (api: VenueApi, id: string) => api.book(id, booking("b-1", { seats: ["Z-9-9"] })),
      status: 400,
      reason: "UNKNOWN_SEATS",
    },
    {
      name: "an unknown standing sector",
      initialized: true,
      call: (api: VenueApi, id: string) => api.book(id, booking("b-1", { standing: [{ sectorId: "A", quantity: 1 }] })),
      status: 400,
      reason: "UNKNOWN_SECTOR",
    },
    {
      name: "too many standing places",
      initialized: true,
      call: (api: VenueApi, id: string) =>
        api.book(id, booking("b-1", { standing: [{ sectorId: "FLOOR", quantity: 11 }] })),
      status: 409,
      reason: "NOT_ENOUGH_STANDING_PLACES",
    },
    {
      name: "an empty booking",
      initialized: true,
      call: (api: VenueApi, id: string) => api.book(id, booking("b-1")),
      status: 400,
      reason: "INVALID_REQUEST",
    },
    {
      name: "an unknown booking",
      initialized: true,
      call: (api: VenueApi, id: string) => api.cancel(id, "nope"),
      status: 404,
      reason: "BOOKING_NOT_FOUND",
    },
  ])("rejects $name with $status $reason", async ({ initialized, call, status, reason }) => {
    const venueId = initialized ? await newVenue() : `contract-${crypto.randomUUID()}`;

    const error = await rejectionOf(call(api, venueId));

    expect(error).toMatchObject({ status, reason });
    expect(error.message).not.toBe("");
  });

  it("reuses Restate's error body format", async () => {
    const response = await fetch(`${baseUrl}/Venue/contract-${crypto.randomUUID()}/getState`);

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      code: 404,
      message: expect.stringContaining("does not exist"),
      metadata: { reason: "VENUE_NOT_FOUND" },
    });
  });
});
