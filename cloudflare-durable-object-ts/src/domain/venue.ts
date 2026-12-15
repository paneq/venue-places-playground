import { VenueError } from "./errors";
import { type LayoutInput, type VenueLayout, sameLayout, seatId, validateLayout } from "./layout";

export interface StandingPlaces {
  readonly sectorId: string;
  readonly quantity: number;
}

export interface BookingRequest {
  readonly bookingId: string;
  readonly customer: string;
  readonly seats: readonly string[];
  readonly standing: readonly StandingPlaces[];
}

export type BookingStatus = "active" | "cancelled";

export interface Booking {
  readonly bookingId: string;
  readonly customer: string;
  readonly seats: readonly string[];
  readonly standing: readonly StandingPlaces[];
  readonly status: BookingStatus;
}

/** What a command did: the affected booking and whether state changed (false when the command was a repeat). */
export interface BookingOutcome {
  readonly booking: Booking;
  readonly changed: boolean;
}

export interface InitializeOutcome {
  readonly venue: Venue;
  readonly changed: boolean;
}

const BOOKING_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_CUSTOMER_LENGTH = 100;

/**
 * Places of a single event. The aggregate guarantees that a seat is held by at most one active
 * booking and that a standing sector never holds more people than its capacity.
 *
 * It does no I/O: the Durable Object loads it, runs one command and persists what changed.
 * Commands check every rule before mutating anything, so a rejected command (VenueError)
 * leaves the venue untouched.
 */
export class Venue {
  /** Every seat of the layout → id of the active booking holding it, or null when free. */
  private readonly seatHolders = new Map<string, string | null>();
  private readonly standingCapacity = new Map<string, number>();
  /** Standing sector id → places held by active bookings. */
  private readonly standingTaken = new Map<string, number>();
  /** All bookings in booking order. Cancelled ones stay, so their ids cannot be reused. */
  private readonly bookings = new Map<string, Booking>();

  private constructor(
    readonly id: string,
    readonly layout: VenueLayout,
  ) {
    for (const sector of layout.sectors) {
      if (sector.kind === "seated") {
        for (const row of sector.rows) {
          for (let seatNumber = 1; seatNumber <= row.seats; seatNumber++) {
            this.seatHolders.set(seatId(sector.id, row.label, seatNumber), null);
          }
        }
      } else {
        this.standingCapacity.set(sector.id, sector.capacity);
        this.standingTaken.set(sector.id, 0);
      }
    }
  }

  /** Rebuilds a venue from persisted state: its layout and all bookings in booking order. */
  static restore(id: string, layout: VenueLayout, bookings: Iterable<Booking>): Venue {
    const venue = new Venue(id, layout);
    for (const booking of bookings) {
      venue.bookings.set(booking.bookingId, booking);
      if (booking.status === "active") {
        venue.hold(booking);
      }
    }
    return venue;
  }

  /**
   * Books seats and/or standing places, all or nothing. Repeating a successful booking with the same
   * bookingId and content is a no-op that returns the existing booking.
   */
  book(request: BookingRequest): BookingOutcome {
    const booking = this.toBooking(request);
    const existing = this.bookings.get(booking.bookingId);
    if (existing !== undefined) {
      return { booking: this.repeatedBooking(existing, booking), changed: false };
    }
    this.ensureAvailable(booking);
    this.hold(booking);
    this.bookings.set(booking.bookingId, booking);
    return { booking, changed: true };
  }

  /** Cancels a booking and frees all its places. Cancelling an already cancelled booking is a no-op. */
  cancel(bookingId: string): BookingOutcome {
    const existing = this.bookings.get(bookingId);
    if (existing === undefined) {
      throw new VenueError("BOOKING_NOT_FOUND", `booking ${bookingId} does not exist`);
    }
    if (existing.status === "cancelled") {
      return { booking: existing, changed: false };
    }
    this.release(existing);
    const cancelled: Booking = { ...existing, status: "cancelled" };
    this.bookings.set(bookingId, cancelled);
    return { booking: cancelled, changed: true };
  }

  /** Id of the active booking holding the seat, or null when the seat is free. */
  holderOf(seat: string): string | null {
    return this.seatHolders.get(seat) ?? null;
  }

  availableStandingPlaces(sectorId: string): number {
    return (this.standingCapacity.get(sectorId) ?? 0) - (this.standingTaken.get(sectorId) ?? 0);
  }

  allBookings(): Booking[] {
    return [...this.bookings.values()];
  }

  private toBooking(request: BookingRequest): Booking {
    if (!BOOKING_ID_PATTERN.test(request.bookingId)) {
      invalidRequest('bookingId must be 1-64 letters, digits, "-" or "_"');
    }
    const customer = request.customer.trim();
    if (customer.length === 0) {
      invalidRequest("customer must not be empty");
    }
    if ([...customer].length > MAX_CUSTOMER_LENGTH) {
      invalidRequest(`customer can have at most ${MAX_CUSTOMER_LENGTH} characters`);
    }
    if (request.seats.length === 0 && request.standing.length === 0) {
      invalidRequest("booking must contain at least one seat or standing place");
    }
    const duplicateSeats = duplicatesIn(request.seats);
    if (duplicateSeats.length > 0) {
      invalidRequest(`duplicate seats in request: ${duplicateSeats.join(", ")}`);
    }
    for (const { sectorId, quantity } of request.standing) {
      if (!Number.isInteger(quantity) || quantity < 1) {
        invalidRequest(`quantity for sector ${sectorId} must be a positive integer`);
      }
    }
    const duplicateSectors = duplicatesIn(request.standing.map((places) => places.sectorId));
    if (duplicateSectors.length > 0) {
      invalidRequest(`duplicate standing sectors in request: ${duplicateSectors.join(", ")}`);
    }

    const unknownSeats = request.seats.filter((seat) => !this.seatHolders.has(seat));
    if (unknownSeats.length > 0) {
      throw new VenueError("UNKNOWN_SEATS", `unknown seats: ${unknownSeats.join(", ")}`);
    }
    for (const { sectorId } of request.standing) {
      if (!this.standingCapacity.has(sectorId)) {
        throw new VenueError("UNKNOWN_SECTOR", `${sectorId} is not a standing sector of this venue`);
      }
    }

    return {
      bookingId: request.bookingId,
      customer,
      seats: [...request.seats],
      standing: request.standing.map(({ sectorId, quantity }) => ({ sectorId, quantity })),
      status: "active",
    };
  }

  private repeatedBooking(existing: Booking, requested: Booking): Booking {
    if (existing.status === "cancelled") {
      throw new VenueError("BOOKING_CANCELLED", `booking ${existing.bookingId} was cancelled, use a new bookingId`);
    }
    if (!sameContent(existing, requested)) {
      throw new VenueError(
        "BOOKING_ID_CONFLICT",
        `bookingId ${existing.bookingId} is already used by a different booking`,
      );
    }
    return existing;
  }

  private ensureAvailable(booking: Booking): void {
    const taken = booking.seats.filter((seat) => this.seatHolders.get(seat) !== null);
    if (taken.length > 0) {
      throw new VenueError("SEATS_ALREADY_TAKEN", `seats already taken: ${taken.join(", ")}`);
    }
    for (const { sectorId, quantity } of booking.standing) {
      const available = this.availableStandingPlaces(sectorId);
      if (quantity > available) {
        throw new VenueError(
          "NOT_ENOUGH_STANDING_PLACES",
          `sector ${sectorId} has ${available} standing places left, requested ${quantity}`,
        );
      }
    }
  }

  /** Marks the booking's places as held. Commands validate first, so a failure here means corrupted state. */
  private hold(booking: Booking): void {
    for (const seat of booking.seats) {
      const holder = this.seatHolders.get(seat);
      if (holder !== null) {
        throw new Error(`invariant violated: seat ${seat} cannot be held by ${booking.bookingId} (holder: ${holder})`);
      }
      this.seatHolders.set(seat, booking.bookingId);
    }
    for (const { sectorId, quantity } of booking.standing) {
      const taken = this.standingTaken.get(sectorId);
      const capacity = this.standingCapacity.get(sectorId);
      if (taken === undefined || capacity === undefined || taken + quantity > capacity) {
        throw new Error(`invariant violated: sector ${sectorId} cannot hold ${quantity} more people`);
      }
      this.standingTaken.set(sectorId, taken + quantity);
    }
  }

  private release(booking: Booking): void {
    for (const seat of booking.seats) {
      this.seatHolders.set(seat, null);
    }
    for (const { sectorId, quantity } of booking.standing) {
      this.standingTaken.set(sectorId, (this.standingTaken.get(sectorId) ?? 0) - quantity);
    }
  }
}

/** Handles the Initialize command. Repeating it with the same layout is a no-op; a different layout is rejected. */
export function initializeVenue(existing: Venue | null, id: string, input: LayoutInput): InitializeOutcome {
  const layout = validateLayout(input);
  if (existing === null) {
    return { venue: Venue.restore(id, layout, []), changed: true };
  }
  if (sameLayout(existing.layout, layout)) {
    return { venue: existing, changed: false };
  }
  throw new VenueError("VENUE_ALREADY_INITIALIZED", `venue ${id} is already initialized with a different layout`);
}

export function requireVenue(venue: Venue | null, id: string): Venue {
  if (venue === null) {
    throw new VenueError("VENUE_NOT_FOUND", `venue ${id} does not exist, initialize it first`);
  }
  return venue;
}

function sameContent(a: Booking, b: Booking): boolean {
  const places = (booking: Booking) => booking.standing.map((p) => `${p.sectorId}:${p.quantity}`);
  return a.customer === b.customer && sameItems(a.seats, b.seats) && sameItems(places(a), places(b));
}

function sameItems(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const sortedB = [...b].sort();
  return [...a].sort().every((item, i) => item === sortedB[i]);
}

function duplicatesIn(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      duplicates.add(value);
    }
    seen.add(value);
  }
  return [...duplicates];
}

function invalidRequest(message: string): never {
  throw new VenueError("INVALID_REQUEST", message);
}
