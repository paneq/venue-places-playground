import { exports } from "cloudflare:workers";

export interface ApiResponse<T = unknown> {
  status: number;
  body: T;
  headers: Headers;
}

/** Sends a request to the Worker under test, as an HTTP client would: JSON body, or none when undefined. */
export function call<T = unknown>(
  venueId: string,
  handler: string,
  body?: unknown,
  init: RequestInit = {},
): Promise<ApiResponse<T>> {
  const jsonBody =
    body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } };
  return send<T>(`/Venue/${encodeURIComponent(venueId)}/${handler}`, { method: "POST", ...jsonBody, ...init });
}

export async function send<T = unknown>(path: string, init: RequestInit): Promise<ApiResponse<T>> {
  const response = await exports.default.fetch(`https://venue.test${path}`, init);
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : undefined) as T, headers: response.headers };
}

export function uniqueVenueId(): string {
  return `venue-${crypto.randomUUID()}`;
}

export const SMALL_ARENA = {
  name: "Small Arena",
  sectors: [
    { kind: "seated", id: "A", name: "Sector A", rows: [{ label: "1", seats: 2 }] },
    { kind: "standing", id: "FLOOR", name: "Floor", capacity: 3 },
  ],
};
