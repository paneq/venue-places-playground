import { describe, expect, it } from "vitest";
import { Venue, initializeVenue, requireVenue } from "../../src/domain";
import { ARENA, bookingRequest, newArena, rejectionOf } from "./fixtures";

const ALL_SEATS = ["A-1-1", "A-1-2", "A-1-3", "A-2-1", "A-2-2"];

describe("initializing a venue", () => {
  it("starts with every seat free and standing sectors empty", () => {
    const { venue, changed } = initializeVenue(null, "arena-1", ARENA);

    expect(changed).toBe(true);
    expect(venue.id).toBe("arena-1");
    expect(ALL_SEATS.map((seat) => venue.holderOf(seat))).toEqual([null, null, null, null, null]);
    expect(venue.availableStandingPlaces("FLOOR")).toBe(5);
    expect(venue.allBookings()).toEqual([]);
  });

  it("treats initializing again with the same layout as a no-op", () => {
    const venue = newArena();

    const outcome = initializeVenue(venue, "arena-1", ARENA);

    expect(outcome).toEqual({ venue, changed: false });
  });

  it("rejects initializing again with a different layout", () => {
    const venue = newArena();

    const rejection = rejectionOf(() => initializeVenue(venue, "arena-1", { ...ARENA, name: "Other" }));

    expect(rejection).toMatchObject({
      reason: "VENUE_ALREADY_INITIALIZED",
      kind: "conflict",
      message: "venue arena-1 is already initialized with a different layout",
    });
  });

  it("requires an initialized venue for other commands", () => {
    expect(rejectionOf(() => requireVenue(null, "arena-9"))).toMatchObject({
      reason: "VENUE_NOT_FOUND",
      kind: "not_found",
      message: "venue arena-9 does not exist, initialize it first",
    });
  });
});

describe("booking seats", () => {
  it("books free seats", () => {
    const venue = newArena();

    const outcome = venue.book(bookingRequest({ seats: ["A-1-1", "A-1-2"] }));

    expect(outcome).toEqual({
      booking: { bookingId: "b-1", customer: "Alice", seats: ["A-1-1", "A-1-2"], standing: [], status: "active" },
      changed: true,
    });
    expect(venue.holderOf("A-1-1")).toBe("b-1");
    expect(venue.holderOf("A-1-2")).toBe("b-1");
    expect(venue.holderOf("A-1-3")).toBeNull();
  });

  it("rejects seats already taken by someone else", () => {
    const venue = newArena();
    venue.book(bookingRequest({ bookingId: "alice", seats: ["A-1-2"] }));

    const rejection = rejectionOf(() =>
      venue.book(bookingRequest({ bookingId: "bob", customer: "Bob", seats: ["A-1-2"] })),
    );

    expect(rejection).toMatchObject({
      reason: "SEATS_ALREADY_TAKEN",
      kind: "conflict",
      message: "seats already taken: A-1-2",
    });
    expect(venue.holderOf("A-1-2")).toBe("alice");
  });

  it("books all requested seats or none of them", () => {
    const venue = newArena();
    venue.book(bookingRequest({ bookingId: "alice", seats: ["A-1-2"] }));

    const rejection = rejectionOf(() =>
      venue.book(bookingRequest({ bookingId: "bob", customer: "Bob", seats: ["A-1-1", "A-1-2", "A-1-3"] })),
    );

    expect(rejection.reason).toBe("SEATS_ALREADY_TAKEN");
    expect(venue.holderOf("A-1-1")).toBeNull();
    expect(venue.holderOf("A-1-3")).toBeNull();
    expect(venue.allBookings().map((b) => b.bookingId)).toEqual(["alice"]);
  });

  it("rejects seats that do not exist", () => {
    const venue = newArena();

    const rejection = rejectionOf(() => venue.book(bookingRequest({ seats: ["A-1-1", "A-9-9", "Z-1-1"] })));

    expect(rejection).toMatchObject({
      reason: "UNKNOWN_SEATS",
      kind: "invalid",
      message: "unknown seats: A-9-9, Z-1-1",
    });
  });

  it("rejects the same seat twice in one request", () => {
    const venue = newArena();

    const rejection = rejectionOf(() => venue.book(bookingRequest({ seats: ["A-1-1", "A-1-1"] })));

    expect(rejection).toMatchObject({ reason: "INVALID_REQUEST", message: "duplicate seats in request: A-1-1" });
  });
});

describe("booking standing places", () => {
  it("counts places against the sector capacity", () => {
    const venue = newArena();

    venue.book(bookingRequest({ bookingId: "alice", standing: [{ sectorId: "FLOOR", quantity: 2 }] }));
    venue.book(bookingRequest({ bookingId: "bob", customer: "Bob", standing: [{ sectorId: "FLOOR", quantity: 3 }] }));

    expect(venue.availableStandingPlaces("FLOOR")).toBe(0);
  });

  it("rejects more places than are left", () => {
    const venue = newArena();
    venue.book(bookingRequest({ bookingId: "alice", standing: [{ sectorId: "FLOOR", quantity: 4 }] }));

    const rejection = rejectionOf(() =>
      venue.book(bookingRequest({ bookingId: "bob", customer: "Bob", standing: [{ sectorId: "FLOOR", quantity: 2 }] })),
    );

    expect(rejection).toMatchObject({
      reason: "NOT_ENOUGH_STANDING_PLACES",
      kind: "conflict",
      message: "sector FLOOR has 1 standing places left, requested 2",
    });
    expect(venue.availableStandingPlaces("FLOOR")).toBe(1);
  });

  it.each(["A", "NOPE"])("rejects %s, which is not a standing sector", (sectorId) => {
    const venue = newArena();

    const rejection = rejectionOf(() => venue.book(bookingRequest({ standing: [{ sectorId, quantity: 1 }] })));

    expect(rejection).toMatchObject({
      reason: "UNKNOWN_SECTOR",
      kind: "invalid",
      message: `${sectorId} is not a standing sector of this venue`,
    });
  });

  it.each([0, -1, 1.5])("rejects quantity %s", (quantity) => {
    const venue = newArena();

    const rejection = rejectionOf(() => venue.book(bookingRequest({ standing: [{ sectorId: "FLOOR", quantity }] })));

    expect(rejection).toMatchObject({
      reason: "INVALID_REQUEST",
      message: "quantity for sector FLOOR must be a positive integer",
    });
  });

  it("rejects the same sector twice in one request", () => {
    const venue = newArena();

    const rejection = rejectionOf(() =>
      venue.book(
        bookingRequest({
          standing: [
            { sectorId: "FLOOR", quantity: 1 },
            { sectorId: "FLOOR", quantity: 2 },
          ],
        }),
      ),
    );

    expect(rejection).toMatchObject({
      reason: "INVALID_REQUEST",
      message: "duplicate standing sectors in request: FLOOR",
    });
  });
});

describe("booking seats and standing places together", () => {
  it("books both in one booking", () => {
    const venue = newArena();

    const { booking } = venue.book(
      bookingRequest({ seats: ["A-2-1"], standing: [{ sectorId: "FLOOR", quantity: 2 }] }),
    );

    expect(booking).toMatchObject({ seats: ["A-2-1"], standing: [{ sectorId: "FLOOR", quantity: 2 }] });
    expect(venue.holderOf("A-2-1")).toBe("b-1");
    expect(venue.availableStandingPlaces("FLOOR")).toBe(3);
  });

  it("takes no seat when the standing places are not available", () => {
    const venue = newArena();

    const rejection = rejectionOf(() =>
      venue.book(bookingRequest({ seats: ["A-2-1"], standing: [{ sectorId: "FLOOR", quantity: 6 }] })),
    );

    expect(rejection.reason).toBe("NOT_ENOUGH_STANDING_PLACES");
    expect(venue.holderOf("A-2-1")).toBeNull();
  });
});

describe("validating booking requests", () => {
  it.each([
    [
      "an empty bookingId",
      bookingRequest({ bookingId: "", seats: ["A-1-1"] }),
      'bookingId must be 1-64 letters, digits, "-" or "_"',
    ],
    [
      "a bookingId with spaces",
      bookingRequest({ bookingId: "b 1", seats: ["A-1-1"] }),
      'bookingId must be 1-64 letters, digits, "-" or "_"',
    ],
    ["an empty customer", bookingRequest({ customer: "  ", seats: ["A-1-1"] }), "customer must not be empty"],
    ["no places", bookingRequest(), "booking must contain at least one seat or standing place"],
  ])("rejects %s", (_, request, message) => {
    expect(rejectionOf(() => newArena().book(request))).toMatchObject({ reason: "INVALID_REQUEST", message });
  });

  it("trims the customer name", () => {
    const { booking } = newArena().book(bookingRequest({ customer: "  Alice ", seats: ["A-1-1"] }));

    expect(booking.customer).toBe("Alice");
  });
});

describe("repeating a booking request", () => {
  it("returns the existing booking unchanged for the same places in any order", () => {
    const venue = newArena();
    const first = venue.book(
      bookingRequest({ seats: ["A-1-1", "A-1-2"], standing: [{ sectorId: "FLOOR", quantity: 1 }] }),
    );

    const repeated = venue.book(
      bookingRequest({ seats: ["A-1-2", "A-1-1"], standing: [{ sectorId: "FLOOR", quantity: 1 }] }),
    );

    expect(repeated).toEqual({ booking: first.booking, changed: false });
    expect(venue.availableStandingPlaces("FLOOR")).toBe(4);
  });

  it("rejects reusing a bookingId for different places", () => {
    const venue = newArena();
    venue.book(bookingRequest({ seats: ["A-1-1"] }));

    const rejection = rejectionOf(() => venue.book(bookingRequest({ seats: ["A-1-3"] })));

    expect(rejection).toMatchObject({
      reason: "BOOKING_ID_CONFLICT",
      kind: "conflict",
      message: "bookingId b-1 is already used by a different booking",
    });
    expect(venue.holderOf("A-1-3")).toBeNull();
  });

  it("rejects reusing the bookingId of a cancelled booking", () => {
    const venue = newArena();
    venue.book(bookingRequest({ seats: ["A-1-1"] }));
    venue.cancel("b-1");

    const rejection = rejectionOf(() => venue.book(bookingRequest({ seats: ["A-1-1"] })));

    expect(rejection).toMatchObject({
      reason: "BOOKING_CANCELLED",
      kind: "conflict",
      message: "booking b-1 was cancelled, use a new bookingId",
    });
  });
});

describe("cancelling a booking", () => {
  it("frees its seats and standing places", () => {
    const venue = newArena();
    venue.book(bookingRequest({ seats: ["A-1-1", "A-2-2"], standing: [{ sectorId: "FLOOR", quantity: 3 }] }));

    const outcome = venue.cancel("b-1");

    expect(outcome).toEqual({
      booking: {
        bookingId: "b-1",
        customer: "Alice",
        seats: ["A-1-1", "A-2-2"],
        standing: [{ sectorId: "FLOOR", quantity: 3 }],
        status: "cancelled",
      },
      changed: true,
    });
    expect(venue.holderOf("A-1-1")).toBeNull();
    expect(venue.holderOf("A-2-2")).toBeNull();
    expect(venue.availableStandingPlaces("FLOOR")).toBe(5);
  });

  it("lets someone else book the freed places", () => {
    const venue = newArena();
    venue.book(bookingRequest({ bookingId: "alice", seats: ["A-1-1"] }));
    venue.cancel("alice");

    venue.book(bookingRequest({ bookingId: "bob", customer: "Bob", seats: ["A-1-1"] }));

    expect(venue.holderOf("A-1-1")).toBe("bob");
  });

  it("only frees places of the cancelled booking", () => {
    const venue = newArena();
    venue.book(
      bookingRequest({ bookingId: "alice", seats: ["A-1-1"], standing: [{ sectorId: "FLOOR", quantity: 1 }] }),
    );
    venue.book(
      bookingRequest({
        bookingId: "bob",
        customer: "Bob",
        seats: ["A-1-2"],
        standing: [{ sectorId: "FLOOR", quantity: 2 }],
      }),
    );

    venue.cancel("alice");

    expect(venue.holderOf("A-1-2")).toBe("bob");
    expect(venue.availableStandingPlaces("FLOOR")).toBe(3);
  });

  it("treats cancelling twice as a no-op", () => {
    const venue = newArena();
    venue.book(bookingRequest({ seats: ["A-1-1"] }));
    const first = venue.cancel("b-1");

    expect(venue.cancel("b-1")).toEqual({ booking: first.booking, changed: false });
  });

  it("rejects an unknown booking", () => {
    expect(rejectionOf(() => newArena().cancel("nope"))).toMatchObject({
      reason: "BOOKING_NOT_FOUND",
      kind: "not_found",
      message: "booking nope does not exist",
    });
  });
});

describe("restoring a venue from stored state", () => {
  it("rebuilds seat holders and standing places from active bookings", () => {
    const original = newArena();
    original.book(
      bookingRequest({ bookingId: "alice", seats: ["A-1-1"], standing: [{ sectorId: "FLOOR", quantity: 2 }] }),
    );
    original.book(bookingRequest({ bookingId: "bob", customer: "Bob", seats: ["A-1-2"] }));
    original.book(
      bookingRequest({ bookingId: "carol", customer: "Carol", standing: [{ sectorId: "FLOOR", quantity: 1 }] }),
    );
    original.cancel("bob");

    const restored = Venue.restore(original.id, original.layout, original.allBookings());

    expect(ALL_SEATS.map((seat) => restored.holderOf(seat))).toEqual(ALL_SEATS.map((seat) => original.holderOf(seat)));
    expect(restored.availableStandingPlaces("FLOOR")).toBe(2);
    expect(restored.allBookings()).toEqual(original.allBookings());
  });

  it("refuses state in which two bookings hold the same seat", () => {
    const venue = newArena();
    const alice = venue.book(bookingRequest({ bookingId: "alice", seats: ["A-1-1"] })).booking;
    const corrupted = [alice, { ...alice, bookingId: "bob" }];

    expect(() => Venue.restore(venue.id, venue.layout, corrupted)).toThrow(/invariant violated: seat A-1-1/);
  });
});
