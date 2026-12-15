import { describePlaces } from "../format";
import { type Selection, selectedPlaces } from "../selection";

interface SelectionPanelProps {
  selection: Selection;
  sectorNames: ReadonlyMap<string, string>;
  customer: string;
  busy: boolean;
  onBook: () => void;
  onClear: () => void;
}

export function SelectionPanel({ selection, sectorNames, customer, busy, onBook, onClear }: SelectionPanelProps) {
  const places = selectedPlaces(selection);
  const standing = Object.entries(selection.standing).map(([sectorId, quantity]) => ({ sectorId, quantity }));

  return (
    <section className="panel" aria-label="Your selection">
      <h2>Your selection</h2>
      {places === 0 ? (
        <p className="muted">Click free seats or add standing places.</p>
      ) : (
        <p>{describePlaces({ seats: selection.seats, standing }, sectorNames)}</p>
      )}
      <div className="panel-actions">
        <button type="button" className="primary" disabled={places === 0 || busy || customer === ""} onClick={onBook}>
          Book {places > 0 ? `${places} ${places === 1 ? "place" : "places"}` : ""}
        </button>
        <button type="button" disabled={places === 0 || busy} onClick={onClear}>
          Clear
        </button>
      </div>
      {customer === "" && <p className="warning">Enter your name at the top to book.</p>}
    </section>
  );
}
