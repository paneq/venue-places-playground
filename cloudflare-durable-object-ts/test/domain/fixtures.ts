import { type BookingRequest, type LayoutInput, Venue, VenueError, initializeVenue } from "../../src/domain";

/** Sector A: row 1 with 3 seats, row 2 with 2 seats. Standing sector FLOOR for 5 people. */
export const ARENA: LayoutInput = {
  name: "Arena",
  sectors: [
    {
      kind: "seated",
      id: "A",
      name: "Sector A",
      rows: [
        { label: "1", seats: 3 },
        { label: "2", seats: 2 },
      ],
    },
    { kind: "standing", id: "FLOOR", name: "Floor", capacity: 5 },
  ],
};

export function newArena(): Venue {
  return initializeVenue(null, "arena-1", ARENA).venue;
}

export function bookingRequest(overrides: Partial<BookingRequest> = {}): BookingRequest {
  return { bookingId: "b-1", customer: "Alice", seats: [], standing: [], ...overrides };
}

/** Runs a command that must be rejected and returns the rejection. */
export function rejectionOf(command: () => unknown): VenueError {
  try {
    command();
  } catch (error) {
    if (error instanceof VenueError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected the command to be rejected with a VenueError");
}
