import type { BookRequest, BookingView } from "./api/contract";
import { type VenueClient, VenueApiError } from "./api/venue-api";

export interface RaceResult {
  attempts: number;
  booked: BookingView[];
  /** Rejection reason (e.g. SEATS_ALREADY_TAKEN) → number of requests rejected for it. */
  rejections: Record<string, number>;
}

/** Sends all booking requests at the same time and counts how they ended. */
export async function race(
  client: VenueClient,
  venueId: string,
  requests: readonly BookRequest[],
): Promise<RaceResult> {
  const results = await Promise.allSettled(requests.map((request) => client.book(venueId, request)));
  const booked: BookingView[] = [];
  const rejections: Record<string, number> = {};
  for (const result of results) {
    if (result.status === "fulfilled") {
      booked.push(result.value);
    } else {
      const error: unknown = result.reason;
      const key = error instanceof VenueApiError ? (error.reason ?? `HTTP ${error.status}`) : String(error);
      rejections[key] = (rejections[key] ?? 0) + 1;
    }
  }
  return { attempts: requests.length, booked, rejections };
}

/** Many people trying to book the same seat. */
export function seatRace(seatId: string, people: number, runId: string): BookRequest[] {
  return Array.from({ length: people }, (_, i) => ({
    bookingId: `${runId}-${i + 1}`,
    customer: `Racer ${i + 1}`,
    seats: [seatId],
    standing: [],
  }));
}

/**
 * More people than places rushing a standing sector: together they ask for ~20% (at least 10)
 * places more than are available. At most `maxPeople` requests; each asks for the same number of places.
 */
export function standingRush(sectorId: string, available: number, runId: string, maxPeople = 100): BookRequest[] {
  const wanted = available + Math.max(10, Math.ceil(available * 0.2));
  const quantity = Math.ceil(wanted / maxPeople);
  const people = Math.ceil(wanted / quantity);
  return Array.from({ length: people }, (_, i) => ({
    bookingId: `${runId}-${i + 1}`,
    customer: `Fan ${i + 1}`,
    seats: [],
    standing: [{ sectorId, quantity }],
  }));
}
