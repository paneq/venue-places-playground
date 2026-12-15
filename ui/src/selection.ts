import type { BookRequest, VenueView } from "./api/contract";

/** Places picked on the map but not booked yet. */
export interface Selection {
  readonly seats: readonly string[];
  /** Standing sector id → number of places. */
  readonly standing: Readonly<Record<string, number>>;
}

export const EMPTY_SELECTION: Selection = { seats: [], standing: {} };

export function toggleSeat(selection: Selection, seatId: string): Selection {
  const seats = selection.seats.includes(seatId)
    ? selection.seats.filter((seat) => seat !== seatId)
    : [...selection.seats, seatId];
  return { ...selection, seats };
}

export function setStandingPlaces(selection: Selection, sectorId: string, quantity: number): Selection {
  const { [sectorId]: _previous, ...others } = selection.standing;
  const places = Math.floor(quantity);
  return { ...selection, standing: places > 0 ? { ...others, [sectorId]: places } : others };
}

export function selectedPlaces(selection: Selection): number {
  return selection.seats.length + Object.values(selection.standing).reduce((sum, quantity) => sum + quantity, 0);
}

export function toBookRequest(selection: Selection, bookingId: string, customer: string): BookRequest {
  return {
    bookingId,
    customer,
    seats: [...selection.seats],
    standing: Object.entries(selection.standing).map(([sectorId, quantity]) => ({ sectorId, quantity })),
  };
}

/**
 * Keeps only what can still be booked after the venue changed: drops seats someone else took
 * meanwhile and caps standing places at what is left. Returns the same object when nothing changed.
 */
export function reconcile(selection: Selection, venue: VenueView): Selection {
  const freeSeats = new Set<string>();
  const availableStanding = new Map<string, number>();
  for (const sector of venue.sectors) {
    if (sector.kind === "standing") {
      availableStanding.set(sector.id, sector.available);
      continue;
    }
    for (const row of sector.rows) {
      for (const seat of row.seats) {
        if (seat.bookingId === null) {
          freeSeats.add(seat.id);
        }
      }
    }
  }

  const seats = selection.seats.filter((seat) => freeSeats.has(seat));
  const standing = Object.fromEntries(
    Object.entries(selection.standing)
      .map(([sectorId, quantity]) => [sectorId, Math.min(quantity, availableStanding.get(sectorId) ?? 0)] as const)
      .filter(([, quantity]) => quantity > 0),
  );
  const unchanged =
    seats.length === selection.seats.length &&
    Object.keys(standing).length === Object.keys(selection.standing).length &&
    Object.entries(standing).every(([sectorId, quantity]) => selection.standing[sectorId] === quantity);
  return unchanged ? selection : { seats, standing };
}
