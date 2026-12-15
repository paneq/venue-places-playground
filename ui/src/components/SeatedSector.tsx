import type { SeatView, SeatedSectorView } from "../api/contract";

export type SeatState = "free" | "selected" | "mine" | "taken";

interface SeatedSectorProps {
  sector: SeatedSectorView;
  selectedSeats: ReadonlySet<string>;
  /** Ids of the current customer's active bookings. */
  myBookings: ReadonlySet<string>;
  /** Booking id → customer, to show who holds a seat. */
  customers: ReadonlyMap<string, string>;
  onToggleSeat: (seatId: string) => void;
}

export function seatState(
  seat: SeatView,
  selectedSeats: ReadonlySet<string>,
  myBookings: ReadonlySet<string>,
): SeatState {
  if (seat.bookingId === null) {
    return selectedSeats.has(seat.id) ? "selected" : "free";
  }
  return myBookings.has(seat.bookingId) ? "mine" : "taken";
}

export function SeatedSector({ sector, selectedSeats, myBookings, customers, onToggleSeat }: SeatedSectorProps) {
  return (
    <section className="sector seated" aria-label={sector.name}>
      <header className="sector-header">
        <h3>{sector.name}</h3>
        <span className="sector-availability">
          {sector.available} / {sector.capacity} free
        </span>
      </header>
      <div className="seat-rows">
        {sector.rows.map((row) => (
          <div className="seat-row" key={row.label}>
            <span className="row-label">{row.label}</span>
            {row.seats.map((seat) => {
              const state = seatState(seat, selectedSeats, myBookings);
              const holder = seat.bookingId === null ? undefined : customers.get(seat.bookingId);
              const description = `Seat ${seat.id}: ${describeState(state, holder)}`;
              return (
                <button
                  key={seat.id}
                  type="button"
                  className={`seat ${state}`}
                  title={description}
                  aria-label={description}
                  aria-pressed={state === "selected"}
                  disabled={state === "taken" || state === "mine"}
                  onClick={() => onToggleSeat(seat.id)}
                >
                  {seat.number}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

function describeState(state: SeatState, holder: string | undefined): string {
  switch (state) {
    case "free":
      return "free";
    case "selected":
      return "selected";
    case "mine":
      return "booked by you";
    case "taken":
      return `taken by ${holder ?? "someone else"}`;
  }
}
