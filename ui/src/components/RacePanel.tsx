import { useState } from "react";
import type { BookRequest, VenueView } from "../api/contract";
import type { VenueClient } from "../api/venue-api";
import { errorMessage } from "../format";
import { type RaceResult, race, seatRace, standingRush } from "../race";

interface RacePanelProps {
  client: VenueClient;
  venue: VenueView;
  onFinished: () => void;
}

const RACERS = 20;

/** Fires many concurrent bookings to show that the actor never double-books. */
export function RacePanel({ client, venue, onFinished }: RacePanelProps) {
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<{ title: string; result: RaceResult } | { title: string; error: string }>();

  const freeSeat = venue.sectors
    .flatMap((sector) => (sector.kind === "seated" ? sector.rows.flatMap((row) => row.seats) : []))
    .find((seat) => seat.bookingId === null);
  const openStanding = venue.sectors.find((sector) => sector.kind === "standing" && sector.available > 0);

  const run = async (title: string, requests: BookRequest[]) => {
    setRunning(true);
    try {
      setOutcome({ title, result: await race(client, venue.venueId, requests) });
    } catch (error) {
      setOutcome({ title, error: errorMessage(error) });
    } finally {
      setRunning(false);
      onFinished();
    }
  };

  const runId = () => `race-${crypto.randomUUID().slice(0, 8)}`;

  return (
    <section className="panel" aria-label="Race">
      <h2>Race</h2>
      <p className="muted">Many people book at the same moment. The venue actor handles one command at a time.</p>
      <div className="race-actions">
        <button
          type="button"
          disabled={running || freeSeat === undefined}
          onClick={() =>
            freeSeat && void run(`${RACERS} people book seat ${freeSeat.id}`, seatRace(freeSeat.id, RACERS, runId()))
          }
        >
          {freeSeat ? `${RACERS} people → seat ${freeSeat.id}` : "No free seat"}
        </button>
        <button
          type="button"
          disabled={running || openStanding === undefined}
          onClick={() => {
            if (openStanding) {
              const requests = standingRush(openStanding.id, openStanding.available, runId());
              const places = requests.length * (requests[0]?.standing[0]?.quantity ?? 0);
              void run(
                `${requests.length} people ask for ${places} places in ${openStanding.name} (${openStanding.available} free)`,
                requests,
              );
            }
          }}
        >
          {openStanding ? `Rush ${openStanding.name}` : "No standing places left"}
        </button>
      </div>
      {running && <p className="muted">Racing…</p>}
      {outcome && (
        <div className="race-result" role="status">
          <strong>{outcome.title}</strong>
          {"error" in outcome ? (
            <p className="warning">{outcome.error}</p>
          ) : (
            <ul>
              <li>
                {outcome.result.booked.length} booked
                {outcome.result.booked.length === 1 && ` (winner: ${outcome.result.booked[0]!.customer})`}
              </li>
              {Object.entries(outcome.result.rejections).map(([reason, count]) => (
                <li key={reason}>
                  {count} rejected: <code>{reason}</code>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
