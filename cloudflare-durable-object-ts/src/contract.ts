/**
 * JSON contract of the HTTP API. Both backends (this Worker and the Restate service in Go)
 * expose exactly the same shapes, documented in ../../../docs/api.md.
 */

export interface VenueView {
  venueId: string;
  name: string;
  sectors: SectorView[];
  /** All bookings in booking order, cancelled ones included. */
  bookings: BookingView[];
}

export type SectorView = SeatedSectorView | StandingSectorView;

export interface SeatedSectorView {
  kind: "seated";
  id: string;
  name: string;
  capacity: number;
  available: number;
  rows: RowView[];
}

export interface RowView {
  label: string;
  seats: SeatView[];
}

export interface SeatView {
  id: string;
  number: number;
  /** Booking holding the seat, null when free. */
  bookingId: string | null;
}

export interface StandingSectorView {
  kind: "standing";
  id: string;
  name: string;
  capacity: number;
  available: number;
}

export interface BookingView {
  bookingId: string;
  customer: string;
  seats: string[];
  standing: { sectorId: string; quantity: number }[];
  status: "active" | "cancelled";
}

/** Error body, identical to what Restate's ingress returns for a terminal error. */
export interface ErrorBody {
  code: number;
  message: string;
  metadata?: { reason: string };
}
