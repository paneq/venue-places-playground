// JSON contract shared by both backends (Cloudflare Worker and Restate service), see ../../../docs/api.md.

export interface LayoutDefinition {
  name: string;
  sectors: SectorDefinition[];
}

export type SectorDefinition =
  | { kind: "seated"; id: string; name: string; rows: { label: string; seats: number }[] }
  | { kind: "standing"; id: string; name: string; capacity: number };

export interface StandingPlaces {
  sectorId: string;
  quantity: number;
}

export interface BookRequest {
  bookingId: string;
  customer: string;
  seats: string[];
  standing: StandingPlaces[];
}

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
  standing: StandingPlaces[];
  status: "active" | "cancelled";
}

/** Error body: Restate's ingress format, which the Cloudflare Worker reproduces. */
export interface ErrorBody {
  code: number;
  message: string;
  metadata?: { reason?: string };
}
