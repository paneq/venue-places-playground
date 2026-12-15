import type { LayoutDefinition } from "./api/contract";

export interface Preset {
  id: string;
  label: string;
  description: string;
  layout: LayoutDefinition;
}

function rows(labels: string[], seats: number): { label: string; seats: number }[] {
  return labels.map((label) => ({ label, seats }));
}

const numbered = (count: number) => Array.from({ length: count }, (_, i) => String(i + 1));

export const PRESETS: readonly Preset[] = [
  {
    id: "arena",
    label: "Arena",
    description: "Standing floor for 1000 people, golden circle for 100 and three seated stands.",
    layout: {
      name: "Arena concert",
      sectors: [
        { kind: "standing", id: "GOLDEN", name: "Golden circle", capacity: 100 },
        { kind: "standing", id: "FLOOR", name: "Floor", capacity: 1000 },
        { kind: "seated", id: "A", name: "Stand A", rows: rows(numbered(6), 12) },
        { kind: "seated", id: "B", name: "Stand B", rows: rows(numbered(6), 16) },
        { kind: "seated", id: "C", name: "Stand C", rows: rows(numbered(6), 12) },
      ],
    },
  },
  {
    id: "theatre",
    label: "Theatre",
    description: "Stalls and a balcony, seats only.",
    layout: {
      name: "Theatre evening",
      sectors: [
        { kind: "seated", id: "STALLS", name: "Stalls", rows: rows(numbered(10), 20) },
        { kind: "seated", id: "BALCONY", name: "Balcony", rows: rows(["A", "B", "C", "D"], 16) },
      ],
    },
  },
  {
    id: "club",
    label: "Club",
    description: "A single standing area for 20 people, easy to sell out.",
    layout: {
      name: "Club night",
      sectors: [{ kind: "standing", id: "FLOOR", name: "Dance floor", capacity: 20 }],
    },
  },
];
