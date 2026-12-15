import { type ReactNode, useEffect, useState } from "react";
import type { VenueView } from "../api/contract";
import type { VenueClient } from "../api/venue-api";
import { describePlaces, errorMessage } from "../format";
import { useVenueState } from "../hooks/useVenueState";
import { EMPTY_SELECTION, type Selection, reconcile, setStandingPlaces, toBookRequest, toggleSeat } from "../selection";
import { BookingsPanel } from "./BookingsPanel";
import { CreateVenue } from "./CreateVenue";
import { Notices, useNotices } from "./Notices";
import { RacePanel } from "./RacePanel";
import { SeatedSector } from "./SeatedSector";
import { SelectionPanel } from "./SelectionPanel";
import { StandingSector } from "./StandingSector";

interface VenuePageProps {
  client: VenueClient;
  backendName: string;
  venueId: string;
  /** Name of the person using this tab; bookings are made in their name. */
  customer: string;
  newBookingId?: () => string;
}

export function VenuePage({
  client,
  backendName,
  venueId,
  customer,
  newBookingId = () => crypto.randomUUID(),
}: VenuePageProps) {
  const { state, refresh } = useVenueState(client, venueId);
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const [busy, setBusy] = useState(false);
  const { notices, notify, dismiss } = useNotices();

  const venue = state.kind === "loaded" ? state.venue : undefined;
  useEffect(() => {
    if (venue !== undefined) {
      setSelection((current) => reconcile(current, venue));
    }
  }, [venue]);

  const perform = async (action: () => Promise<string>) => {
    setBusy(true);
    try {
      notify("success", await action());
    } catch (error) {
      notify("error", errorMessage(error));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const initialize = (layout: Parameters<VenueClient["initialize"]>[1]) =>
    perform(async () => `Created “${(await client.initialize(venueId, layout)).name}”.`);

  const book = (sectorNames: ReadonlyMap<string, string>) =>
    perform(async () => {
      const booking = await client.book(venueId, toBookRequest(selection, newBookingId(), customer));
      setSelection(EMPTY_SELECTION);
      return `Booked ${describePlaces(booking, sectorNames)}.`;
    });

  const cancel = (bookingId: string) =>
    perform(async () => `Cancelled the booking of ${(await client.cancel(venueId, bookingId)).customer}.`);

  return (
    <>
      {state.kind === "loading" && <p className="status">Loading venue…</p>}
      {state.kind === "failed" && (
        <div className="panel error-panel" role="alert">
          <h2>Cannot load the venue</h2>
          <p>{state.error.message}</p>
          <p className="muted">Is the {backendName} backend running? See the README for how to start it.</p>
          <button type="button" onClick={refresh}>
            Retry
          </button>
        </div>
      )}
      {state.kind === "missing" && (
        <CreateVenue
          venueId={venueId}
          backendName={backendName}
          busy={busy}
          onCreate={(layout) => void initialize(layout)}
        />
      )}
      {venue !== undefined && (
        <VenueBoard
          venue={venue}
          customer={customer}
          selection={selection}
          busy={busy}
          onToggleSeat={(seatId) => setSelection((current) => toggleSeat(current, seatId))}
          onStandingChange={(sectorId, quantity) =>
            setSelection((current) => setStandingPlaces(current, sectorId, quantity))
          }
          onBook={(sectorNames) => void book(sectorNames)}
          onClear={() => setSelection(EMPTY_SELECTION)}
          onCancel={(bookingId) => void cancel(bookingId)}
          race={<RacePanel client={client} venue={venue} onFinished={refresh} />}
        />
      )}
      <Notices notices={notices} onDismiss={dismiss} />
    </>
  );
}

interface VenueBoardProps {
  venue: VenueView;
  customer: string;
  selection: Selection;
  busy: boolean;
  onToggleSeat: (seatId: string) => void;
  onStandingChange: (sectorId: string, quantity: number) => void;
  onBook: (sectorNames: ReadonlyMap<string, string>) => void;
  onClear: () => void;
  onCancel: (bookingId: string) => void;
  race: ReactNode;
}

function VenueBoard({ venue, customer, selection, busy, race, ...actions }: VenueBoardProps) {
  const sectorNames = new Map(venue.sectors.map((sector) => [sector.id, sector.name]));
  const customers = new Map(venue.bookings.map((booking) => [booking.bookingId, booking.customer]));
  const mine = venue.bookings.filter((booking) => booking.status === "active" && booking.customer === customer);
  const myBookings = new Set(mine.map((booking) => booking.bookingId));
  const selectedSeats = new Set(selection.seats);
  const myStandingPlaces = (sectorId: string) =>
    mine.flatMap((booking) => booking.standing).reduce((sum, p) => sum + (p.sectorId === sectorId ? p.quantity : 0), 0);

  return (
    <div className="venue">
      <section className="venue-map" aria-label="Venue map">
        <header className="venue-header">
          <h1>{venue.name}</h1>
          <Legend />
        </header>
        <div className="stage">Stage</div>
        <div className="sectors">
          {venue.sectors.map((sector) =>
            sector.kind === "seated" ? (
              <SeatedSector
                key={sector.id}
                sector={sector}
                selectedSeats={selectedSeats}
                myBookings={myBookings}
                customers={customers}
                onToggleSeat={actions.onToggleSeat}
              />
            ) : (
              <StandingSector
                key={sector.id}
                sector={sector}
                selected={selection.standing[sector.id] ?? 0}
                mine={myStandingPlaces(sector.id)}
                onChange={(quantity) => actions.onStandingChange(sector.id, quantity)}
              />
            ),
          )}
        </div>
      </section>
      <aside className="sidebar">
        <SelectionPanel
          selection={selection}
          sectorNames={sectorNames}
          customer={customer}
          busy={busy}
          onBook={() => actions.onBook(sectorNames)}
          onClear={actions.onClear}
        />
        <BookingsPanel
          bookings={venue.bookings}
          customer={customer}
          sectorNames={sectorNames}
          busy={busy}
          onCancel={actions.onCancel}
        />
        {race}
      </aside>
    </div>
  );
}

function Legend() {
  return (
    <ul className="legend" aria-label="Legend">
      <li>
        <span className="seat free" /> free
      </li>
      <li>
        <span className="seat selected" /> selected
      </li>
      <li>
        <span className="seat mine" /> yours
      </li>
      <li>
        <span className="seat taken" /> taken
      </li>
    </ul>
  );
}
