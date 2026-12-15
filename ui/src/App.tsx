import { useMemo, useState } from "react";
import { BACKENDS } from "./api/backends";
import { VenueApi } from "./api/venue-api";
import { VenuePage } from "./components/VenuePage";
import { randomCustomerName } from "./format";
import { useStoredState } from "./hooks/useStoredState";

export function App() {
  const [backendId, setBackendId] = useStoredState("venue.backend", () => BACKENDS[0]!.id);
  const backend = BACKENDS.find((candidate) => candidate.id === backendId) ?? BACKENDS[0]!;
  const client = useMemo(() => new VenueApi(backend.url), [backend.url]);

  const [venueId, setVenueId] = useStoredState("venue.id", () => "concert-2026");
  const [venueIdDraft, setVenueIdDraft] = useState(venueId);
  // Per tab, so that two tabs act as two different people.
  const [customer, setCustomer] = useStoredState("venue.customer", randomCustomerName, "session");

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          Venue places <span>playground</span>
        </div>
        <div className="backend-switch" role="radiogroup" aria-label="Backend">
          {BACKENDS.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              role="radio"
              aria-checked={candidate.id === backend.id}
              className={candidate.id === backend.id ? "active" : ""}
              onClick={() => setBackendId(candidate.id)}
            >
              <strong>{candidate.name}</strong>
              <span>{candidate.technology}</span>
            </button>
          ))}
        </div>
        <form
          className="venue-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (venueIdDraft.trim() !== "") setVenueId(venueIdDraft.trim());
          }}
        >
          <label>
            Venue
            <input value={venueIdDraft} onChange={(event) => setVenueIdDraft(event.target.value)} />
          </label>
          <button type="submit">Open</button>
        </form>
        <label className="customer">
          You are
          <input value={customer} onChange={(event) => setCustomer(event.target.value)} />
        </label>
      </header>
      <main>
        <VenuePage
          key={`${backend.id}|${venueId}`}
          client={client}
          backendName={backend.name}
          venueId={venueId}
          customer={customer.trim()}
        />
      </main>
      <footer className="footer">
        {backend.name} API at <code>{backend.url}</code> · open a second tab to act as another person
      </footer>
    </div>
  );
}
