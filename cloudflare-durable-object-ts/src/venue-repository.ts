import { type Booking, type BookingStatus, type StandingPlaces, Venue, type VenueLayout } from "./domain";

/**
 * Persists one venue in the Durable Object's own SQLite database.
 * Only the state is stored: the layout (written once) and one row per booking.
 * Seat occupancy and standing counters are derived from active bookings when loading.
 */
export class VenueRepository {
  constructor(private readonly sql: SqlStorage) {
    sql.exec(`
      CREATE TABLE IF NOT EXISTS venue (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        venue_id  TEXT NOT NULL,
        layout    TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bookings (
        position   INTEGER PRIMARY KEY AUTOINCREMENT,
        booking_id TEXT NOT NULL UNIQUE,
        customer   TEXT NOT NULL,
        seats      TEXT NOT NULL,
        standing   TEXT NOT NULL,
        status     TEXT NOT NULL CHECK (status IN ('active', 'cancelled'))
      );
    `);
  }

  load(): Venue | null {
    const [venue] = this.sql.exec<VenueRow>("SELECT venue_id, layout FROM venue").toArray();
    if (venue === undefined) {
      return null;
    }
    const bookings = this.sql
      .exec<BookingRow>("SELECT booking_id, customer, seats, standing, status FROM bookings ORDER BY position")
      .toArray()
      .map(toBooking);
    return Venue.restore(venue.venue_id, JSON.parse(venue.layout) as VenueLayout, bookings);
  }

  insertVenue(venue: Venue): void {
    this.sql.exec(
      "INSERT INTO venue (singleton, venue_id, layout) VALUES (1, ?, ?)",
      venue.id,
      JSON.stringify(venue.layout),
    );
  }

  insertBooking(booking: Booking): void {
    this.sql.exec(
      "INSERT INTO bookings (booking_id, customer, seats, standing, status) VALUES (?, ?, ?, ?, ?)",
      booking.bookingId,
      booking.customer,
      JSON.stringify(booking.seats),
      JSON.stringify(booking.standing),
      booking.status,
    );
  }

  updateBookingStatus(booking: Booking): void {
    this.sql.exec("UPDATE bookings SET status = ? WHERE booking_id = ?", booking.status, booking.bookingId);
  }
}

type VenueRow = { venue_id: string; layout: string };

type BookingRow = { booking_id: string; customer: string; seats: string; standing: string; status: string };

function toBooking(row: BookingRow): Booking {
  return {
    bookingId: row.booking_id,
    customer: row.customer,
    seats: JSON.parse(row.seats) as string[],
    standing: JSON.parse(row.standing) as StandingPlaces[],
    status: row.status as BookingStatus,
  };
}
