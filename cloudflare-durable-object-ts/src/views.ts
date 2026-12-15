import { type Booking, type Sector, type Venue, seatId } from "./domain";
import type { BookingView, RowView, SectorView, VenueView } from "./contract";

export function venueView(venue: Venue): VenueView {
  return {
    venueId: venue.id,
    name: venue.layout.name,
    sectors: venue.layout.sectors.map((sector) => sectorView(venue, sector)),
    bookings: venue.allBookings().map(bookingView),
  };
}

export function bookingView(booking: Booking): BookingView {
  return {
    bookingId: booking.bookingId,
    customer: booking.customer,
    seats: [...booking.seats],
    standing: booking.standing.map(({ sectorId, quantity }) => ({ sectorId, quantity })),
    status: booking.status,
  };
}

function sectorView(venue: Venue, sector: Sector): SectorView {
  if (sector.kind === "standing") {
    return {
      kind: "standing",
      id: sector.id,
      name: sector.name,
      capacity: sector.capacity,
      available: venue.availableStandingPlaces(sector.id),
    };
  }
  const rows: RowView[] = sector.rows.map((row) => ({
    label: row.label,
    seats: Array.from({ length: row.seats }, (_, index) => {
      const id = seatId(sector.id, row.label, index + 1);
      return { id, number: index + 1, bookingId: venue.holderOf(id) };
    }),
  }));
  const seats = rows.flatMap((row) => row.seats);
  return {
    kind: "seated",
    id: sector.id,
    name: sector.name,
    capacity: seats.length,
    available: seats.filter((seat) => seat.bookingId === null).length,
    rows,
  };
}
