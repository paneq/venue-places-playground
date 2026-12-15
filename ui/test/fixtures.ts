import type { BookRequest, BookingView, LayoutDefinition, VenueView } from "../src/api/contract";
import { type VenueClient, VenueApiError } from "../src/api/venue-api";

/** Sector A with one row of 3 seats, and standing sector FLOOR for 5 people. */
export function venueView(
  options: { takenSeats?: Record<string, string>; floorAvailable?: number; bookings?: BookingView[] } = {},
): VenueView {
  const taken = options.takenSeats ?? {};
  const seats = ["A-1-1", "A-1-2", "A-1-3"].map((id, i) => ({ id, number: i + 1, bookingId: taken[id] ?? null }));
  return {
    venueId: "v1",
    name: "Test Arena",
    sectors: [
      {
        kind: "seated",
        id: "A",
        name: "Sector A",
        capacity: 3,
        available: seats.filter((seat) => seat.bookingId === null).length,
        rows: [{ label: "1", seats }],
      },
      { kind: "standing", id: "FLOOR", name: "Floor", capacity: 5, available: options.floorAvailable ?? 5 },
    ],
    bookings: options.bookings ?? [],
  };
}

/**
 * In-memory stand-in for a backend. It only records what it is asked and keeps the view consistent,
 * the business rules are tested in the backends.
 */
export class FakeVenueClient implements VenueClient {
  venue: VenueView | undefined;
  readonly booked: BookRequest[] = [];
  readonly cancelled: string[] = [];
  initializedWith: LayoutDefinition | undefined;
  nextError: VenueApiError | undefined;

  constructor(venue?: VenueView) {
    this.venue = venue;
  }

  async getState(): Promise<VenueView> {
    if (this.venue === undefined) {
      throw new VenueApiError(404, "venue v1 does not exist, initialize it first", "VENUE_NOT_FOUND");
    }
    return structuredClone(this.venue);
  }

  async initialize(_venueId: string, layout: LayoutDefinition): Promise<VenueView> {
    this.initializedWith = layout;
    this.venue = { ...venueView(), name: layout.name };
    return this.venue;
  }

  async book(_venueId: string, request: BookRequest): Promise<BookingView> {
    this.failIfAsked();
    this.booked.push(request);
    const booking: BookingView = { ...request, customer: request.customer.trim(), status: "active" };
    const venue = this.venue!;
    for (const sector of venue.sectors) {
      if (sector.kind === "seated") {
        for (const seat of sector.rows.flatMap((row) => row.seats)) {
          if (request.seats.includes(seat.id)) {
            seat.bookingId = request.bookingId;
            sector.available--;
          }
        }
      } else {
        sector.available -= request.standing.find((places) => places.sectorId === sector.id)?.quantity ?? 0;
      }
    }
    venue.bookings.push(booking);
    return booking;
  }

  async cancel(_venueId: string, bookingId: string): Promise<BookingView> {
    this.failIfAsked();
    this.cancelled.push(bookingId);
    const booking = this.venue!.bookings.find((candidate) => candidate.bookingId === bookingId)!;
    booking.status = "cancelled";
    return booking;
  }

  private failIfAsked() {
    const error = this.nextError;
    this.nextError = undefined;
    if (error) throw error;
  }
}
