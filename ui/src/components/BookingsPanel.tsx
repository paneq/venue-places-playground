import type { BookingView } from "../api/contract";
import { describePlaces } from "../format";

interface BookingsPanelProps {
  bookings: readonly BookingView[];
  customer: string;
  sectorNames: ReadonlyMap<string, string>;
  busy: boolean;
  onCancel: (bookingId: string) => void;
}

export function BookingsPanel({ bookings, customer, sectorNames, busy, onCancel }: BookingsPanelProps) {
  const active = bookings.filter((booking) => booking.status === "active");
  const mine = active.filter((booking) => booking.customer === customer);
  const others = active.filter((booking) => booking.customer !== customer);
  const cancelled = bookings.length - active.length;

  const row = (booking: BookingView) => (
    <li key={booking.bookingId} className="booking">
      <div>
        <strong>{booking.customer}</strong>
        <span className="booking-places">{describePlaces(booking, sectorNames)}</span>
      </div>
      <button type="button" disabled={busy} onClick={() => onCancel(booking.bookingId)}>
        Cancel
      </button>
    </li>
  );

  return (
    <section className="panel" aria-label="Bookings">
      <h2>Your bookings</h2>
      {mine.length === 0 ? (
        <p className="muted">No bookings yet.</p>
      ) : (
        <ul className="bookings mine" aria-label="Your bookings">
          {mine.map(row)}
        </ul>
      )}
      <h2>
        Everyone else <span className="count">{others.length}</span>
      </h2>
      {others.length === 0 ? (
        <p className="muted">Nobody else has booked.</p>
      ) : (
        <ul className="bookings" aria-label="Other bookings">
          {others.map(row)}
        </ul>
      )}
      {cancelled > 0 && <p className="muted">{cancelled} cancelled.</p>}
    </section>
  );
}
