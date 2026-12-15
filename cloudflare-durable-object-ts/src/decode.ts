import type { BookingRequest, LayoutInput, RowInput, SectorInput, StandingPlaces } from "./domain";

/** The request body cannot be decoded into the handler's input (HTTP 400). */
export class DecodeError extends Error {
  override readonly name = "DecodeError";
}

// Decoding follows Go's encoding/json used by the Restate backend, so both APIs accept the same
// bodies: missing or null fields become zero values, unknown fields are ignored and a value of the
// wrong type is an error. Business rules (empty ids, unknown seats, ...) are checked by the domain.

export function decodeLayout(body: unknown): LayoutInput {
  const layout = object(body, "body");
  return {
    name: string(layout.name, "name"),
    sectors: array(layout.sectors, "sectors", decodeSector),
  };
}

export function decodeBookingRequest(body: unknown): BookingRequest {
  const request = object(body, "body");
  return {
    bookingId: string(request.bookingId, "bookingId"),
    customer: string(request.customer, "customer"),
    seats: array(request.seats, "seats", string),
    standing: array(request.standing, "standing", decodeStandingPlaces),
  };
}

export function decodeCancelRequest(body: unknown): { bookingId: string } {
  const request = object(body, "body");
  return { bookingId: string(request.bookingId, "bookingId") };
}

function decodeSector(value: unknown, path: string): SectorInput {
  const sector = object(value, path);
  return {
    kind: string(sector.kind, `${path}.kind`),
    id: string(sector.id, `${path}.id`),
    name: string(sector.name, `${path}.name`),
    rows: array(sector.rows, `${path}.rows`, decodeRow),
    capacity: integer(sector.capacity, `${path}.capacity`),
  };
}

function decodeRow(value: unknown, path: string): RowInput {
  const row = object(value, path);
  return { label: string(row.label, `${path}.label`), seats: integer(row.seats, `${path}.seats`) };
}

function decodeStandingPlaces(value: unknown, path: string): StandingPlaces {
  const places = object(value, path);
  return {
    sectorId: string(places.sectorId, `${path}.sectorId`),
    quantity: integer(places.quantity, `${path}.quantity`),
  };
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (value === undefined || value === null) {
    return {};
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new DecodeError(`${path} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

function string(value: unknown, path: string): string {
  if (value === undefined || value === null) {
    return "";
  }
  if (typeof value !== "string") {
    throw new DecodeError(`${path} must be a string`);
  }
  return value;
}

function integer(value: unknown, path: string): number {
  if (value === undefined || value === null) {
    return 0;
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new DecodeError(`${path} must be an integer`);
  }
  return value;
}

function array<T>(value: unknown, path: string, decodeItem: (item: unknown, path: string) => T): T[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new DecodeError(`${path} must be an array`);
  }
  return value.map((item, index) => decodeItem(item, `${path}[${index}]`));
}
