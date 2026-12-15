import { useState } from "react";
import type { LayoutDefinition } from "../api/contract";
import { PRESETS } from "../presets";

interface CreateVenueProps {
  venueId: string;
  backendName: string;
  busy: boolean;
  onCreate: (layout: LayoutDefinition) => void;
}

export function CreateVenue({ venueId, backendName, busy, onCreate }: CreateVenueProps) {
  const [presetId, setPresetId] = useState(PRESETS[0]!.id);
  const preset = PRESETS.find((candidate) => candidate.id === presetId) ?? PRESETS[0]!;
  const [name, setName] = useState(preset.layout.name);

  const choose = (id: string) => {
    const chosen = PRESETS.find((candidate) => candidate.id === id) ?? PRESETS[0]!;
    setPresetId(chosen.id);
    setName(chosen.layout.name);
  };

  return (
    <form
      className="panel create-venue"
      onSubmit={(event) => {
        event.preventDefault();
        onCreate({ ...preset.layout, name });
      }}
    >
      <h2>
        Venue <code>{venueId}</code> does not exist on {backendName} yet
      </h2>
      <p className="muted">Pick a layout to initialize it.</p>
      <fieldset className="presets">
        <legend>Layout</legend>
        {PRESETS.map((candidate) => (
          <label key={candidate.id} className={candidate.id === presetId ? "preset chosen" : "preset"}>
            <input
              type="radio"
              name="preset"
              value={candidate.id}
              checked={candidate.id === presetId}
              onChange={() => choose(candidate.id)}
            />
            <strong>{candidate.label}</strong>
            <span>{candidate.description}</span>
          </label>
        ))}
      </fieldset>
      <label className="field">
        Event name
        <input value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <button type="submit" className="primary" disabled={busy || name.trim() === ""}>
        Create venue
      </button>
    </form>
  );
}
