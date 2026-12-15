import type { StandingSectorView } from "../api/contract";

interface StandingSectorProps {
  sector: StandingSectorView;
  /** Places of this sector in the current selection. */
  selected: number;
  /** Places of this sector held by the current customer's bookings. */
  mine: number;
  onChange: (quantity: number) => void;
}

export function StandingSector({ sector, selected, mine, onChange }: StandingSectorProps) {
  const taken = sector.capacity - sector.available;
  const percent = (places: number) => `${(100 * places) / sector.capacity}%`;
  const setQuantity = (quantity: number) => onChange(Math.max(0, Math.min(sector.available, quantity)));

  return (
    <section className="sector standing" aria-label={sector.name}>
      <header className="sector-header">
        <h3>{sector.name}</h3>
        <span className="sector-availability">
          {sector.available} / {sector.capacity} free
          {mine > 0 && <span className="mine-note"> · {mine} yours</span>}
        </span>
      </header>
      <div
        className="capacity-bar"
        role="meter"
        aria-label={`${sector.name} occupancy`}
        aria-valuemin={0}
        aria-valuemax={sector.capacity}
        aria-valuenow={taken}
      >
        <span className="bar-taken" style={{ width: percent(taken - mine) }} />
        <span className="bar-mine" style={{ width: percent(mine) }} />
        <span className="bar-selected" style={{ width: percent(selected) }} />
      </div>
      <div className="standing-controls">
        <span>Standing places</span>
        <button
          type="button"
          aria-label={`Fewer places in ${sector.name}`}
          disabled={selected === 0}
          onClick={() => setQuantity(selected - 1)}
        >
          −
        </button>
        <input
          type="number"
          min={0}
          max={sector.available}
          value={selected}
          aria-label={`Places in ${sector.name}`}
          onChange={(event) => setQuantity(Number(event.target.value) || 0)}
        />
        <button
          type="button"
          aria-label={`More places in ${sector.name}`}
          disabled={selected >= sector.available}
          onClick={() => setQuantity(selected + 1)}
        >
          +
        </button>
      </div>
    </section>
  );
}
