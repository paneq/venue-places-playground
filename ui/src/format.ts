import type { StandingPlaces } from "./api/contract";

export function describePlaces(
  places: { seats: readonly string[]; standing: readonly StandingPlaces[] },
  sectorNames: ReadonlyMap<string, string> = new Map(),
): string {
  const parts: string[] = [];
  if (places.seats.length > 0) {
    parts.push(`${places.seats.length === 1 ? "seat" : "seats"} ${places.seats.join(", ")}`);
  }
  for (const { sectorId, quantity } of places.standing) {
    parts.push(`${quantity} standing (${sectorNames.get(sectorId) ?? sectorId})`);
  }
  return parts.join(" + ");
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function randomCustomerName(): string {
  return `Fan ${Math.floor(1000 + Math.random() * 9000)}`;
}
