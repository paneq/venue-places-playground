import { VenueError } from "./errors";

export const LAYOUT_LIMITS = {
  maxNameLength: 100,
  maxSectors: 50,
  maxRowsPerSector: 100,
  maxSeatsPerRow: 100,
  maxTotalSeats: 10_000,
  maxStandingCapacity: 100_000,
} as const;

const SECTOR_ID_PATTERN = /^[A-Za-z0-9_]{1,16}$/;
const ROW_LABEL_PATTERN = /^[A-Za-z0-9_]{1,8}$/;

/** Layout as submitted by a client: shape-checked by the API layer, not validated yet. */
export interface LayoutInput {
  readonly name: string;
  readonly sectors: readonly SectorInput[];
}

export interface SectorInput {
  readonly kind: string;
  readonly id: string;
  readonly name: string;
  /** Used by seated sectors only. */
  readonly rows?: readonly RowInput[] | undefined;
  /** Used by standing sectors only. */
  readonly capacity?: number | undefined;
}

export interface RowInput {
  readonly label: string;
  readonly seats: number;
}

/** Validated layout of a venue. It never changes after the venue is initialized. */
export interface VenueLayout {
  readonly name: string;
  readonly sectors: readonly Sector[];
}

export type Sector = SeatedSector | StandingSector;

/** Numbered chairs: one booking at a time can hold a given seat. */
export interface SeatedSector {
  readonly kind: "seated";
  readonly id: string;
  readonly name: string;
  readonly rows: readonly Row[];
}

/** A row of chairs numbered 1..seats. */
export interface Row {
  readonly label: string;
  readonly seats: number;
}

/** Standing area: only the number of people is limited. */
export interface StandingSector {
  readonly kind: "standing";
  readonly id: string;
  readonly name: string;
  readonly capacity: number;
}

/** Seat ids look like `A-3-12` (sector A, row 3, seat 12). Sector ids and row labels cannot contain "-". */
export function seatId(sectorId: string, rowLabel: string, seatNumber: number): string {
  return `${sectorId}-${rowLabel}-${seatNumber}`;
}

export function seatsInSector(sector: SeatedSector): number {
  return sector.rows.reduce((sum, row) => sum + row.seats, 0);
}

/** Validates and normalizes (trims names) a layout. Throws `VenueError` with reason INVALID_LAYOUT. */
export function validateLayout(input: LayoutInput): VenueLayout {
  const name = requireText(input.name, "venue name");
  if (input.sectors.length === 0) {
    invalidLayout("layout must contain at least one sector");
  }
  if (input.sectors.length > LAYOUT_LIMITS.maxSectors) {
    invalidLayout(`layout can contain at most ${LAYOUT_LIMITS.maxSectors} sectors`);
  }

  const sectorIds = new Set<string>();
  const sectors = input.sectors.map((sector) => {
    if (!SECTOR_ID_PATTERN.test(sector.id)) {
      invalidLayout(`sector id "${sector.id}" must be 1-16 letters, digits or "_"`);
    }
    if (sectorIds.has(sector.id)) {
      invalidLayout(`duplicate sector id "${sector.id}"`);
    }
    sectorIds.add(sector.id);
    return validateSector(sector);
  });

  const totalSeats = sectors.reduce((sum, sector) => sum + (sector.kind === "seated" ? seatsInSector(sector) : 0), 0);
  if (totalSeats > LAYOUT_LIMITS.maxTotalSeats) {
    invalidLayout(`layout can contain at most ${LAYOUT_LIMITS.maxTotalSeats} seats, got ${totalSeats}`);
  }
  return { name, sectors };
}

export function sameLayout(a: VenueLayout, b: VenueLayout): boolean {
  return (
    a.name === b.name &&
    a.sectors.length === b.sectors.length &&
    a.sectors.every((sector, i) => sameSector(sector, b.sectors[i]!))
  );
}

function sameSector(a: Sector, b: Sector): boolean {
  if (a.id !== b.id || a.name !== b.name) {
    return false;
  }
  if (a.kind === "standing") {
    return b.kind === "standing" && a.capacity === b.capacity;
  }
  return (
    b.kind === "seated" &&
    a.rows.length === b.rows.length &&
    a.rows.every((row, i) => row.label === b.rows[i]!.label && row.seats === b.rows[i]!.seats)
  );
}

function validateSector(sector: SectorInput): Sector {
  const name = requireText(sector.name, `name of sector ${sector.id}`);
  switch (sector.kind) {
    case "seated":
      return { kind: "seated", id: sector.id, name, rows: validateRows(sector.id, sector.rows ?? []) };
    case "standing": {
      const capacity = sector.capacity ?? 0;
      if (!isIntegerBetween(capacity, 1, LAYOUT_LIMITS.maxStandingCapacity)) {
        invalidLayout(
          `capacity of sector ${sector.id} must be an integer between 1 and ${LAYOUT_LIMITS.maxStandingCapacity}`,
        );
      }
      return { kind: "standing", id: sector.id, name, capacity };
    }
    default:
      return invalidLayout(`sector ${sector.id} has unknown kind "${sector.kind}", expected "seated" or "standing"`);
  }
}

function validateRows(sectorId: string, rows: readonly RowInput[]): Row[] {
  if (rows.length === 0) {
    invalidLayout(`seated sector ${sectorId} must have at least one row`);
  }
  if (rows.length > LAYOUT_LIMITS.maxRowsPerSector) {
    invalidLayout(`seated sector ${sectorId} can have at most ${LAYOUT_LIMITS.maxRowsPerSector} rows`);
  }
  const labels = new Set<string>();
  return rows.map((row) => {
    if (!ROW_LABEL_PATTERN.test(row.label)) {
      invalidLayout(`row label "${row.label}" in sector ${sectorId} must be 1-8 letters, digits or "_"`);
    }
    if (labels.has(row.label)) {
      invalidLayout(`duplicate row label "${row.label}" in sector ${sectorId}`);
    }
    labels.add(row.label);
    if (!isIntegerBetween(row.seats, 1, LAYOUT_LIMITS.maxSeatsPerRow)) {
      invalidLayout(
        `row ${row.label} in sector ${sectorId} must have between 1 and ${LAYOUT_LIMITS.maxSeatsPerRow} seats`,
      );
    }
    return { label: row.label, seats: row.seats };
  });
}

function requireText(value: string, what: string): string {
  const text = value.trim();
  if (text.length === 0) {
    invalidLayout(`${what} must not be empty`);
  }
  if ([...text].length > LAYOUT_LIMITS.maxNameLength) {
    invalidLayout(`${what} can have at most ${LAYOUT_LIMITS.maxNameLength} characters`);
  }
  return text;
}

function isIntegerBetween(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

function invalidLayout(message: string): never {
  throw new VenueError("INVALID_LAYOUT", message);
}
