import type { BookRequest, BookingView, ErrorBody, LayoutDefinition, VenueView } from "./contract";

/** A backend rejected the request (status >= 400), or could not be reached at all (status 0). */
export class VenueApiError extends Error {
  override readonly name = "VenueApiError";

  constructor(
    readonly status: number,
    message: string,
    /** Machine-readable reason of a business rule rejection, e.g. SEATS_ALREADY_TAKEN. */
    readonly reason?: string,
  ) {
    super(message);
  }
}

/** Everything the UI needs from a backend. */
export interface VenueClient {
  getState(venueId: string, signal?: AbortSignal): Promise<VenueView>;
  initialize(venueId: string, layout: LayoutDefinition): Promise<VenueView>;
  book(venueId: string, request: BookRequest): Promise<BookingView>;
  cancel(venueId: string, bookingId: string): Promise<BookingView>;
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/**
 * Client of the shared HTTP API: `POST /Venue/{venueId}/{handler}`. Both backends expose the same
 * contract, so switching between Cloudflare and Restate only changes the base URL.
 */
export class VenueApi implements VenueClient {
  readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly fetchFn: Fetch = (input, init) => fetch(input, init),
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  getState(venueId: string, signal?: AbortSignal): Promise<VenueView> {
    return this.call(venueId, "getState", undefined, signal);
  }

  initialize(venueId: string, layout: LayoutDefinition): Promise<VenueView> {
    return this.call(venueId, "initialize", layout);
  }

  book(venueId: string, request: BookRequest): Promise<BookingView> {
    return this.call(venueId, "book", request);
  }

  cancel(venueId: string, bookingId: string): Promise<BookingView> {
    return this.call(venueId, "cancel", { bookingId });
  }

  private async call<T>(venueId: string, handler: string, input?: unknown, signal?: AbortSignal): Promise<T> {
    const url = `${this.baseUrl}/Venue/${encodeURIComponent(venueId)}/${handler}`;
    // Handlers without input are called with GET and no body, the others with a JSON body.
    const init: RequestInit =
      input === undefined
        ? { method: "GET" }
        : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) };
    if (signal !== undefined) {
      init.signal = signal;
    }

    let response: Response;
    try {
      response = await this.fetchFn(url, init);
    } catch (error) {
      if (signal?.aborted) {
        throw error;
      }
      throw new VenueApiError(0, `cannot reach ${this.baseUrl}`);
    }

    const body = await readJson(response);
    if (!response.ok) {
      const error = body as Partial<ErrorBody> | undefined;
      throw new VenueApiError(response.status, error?.message ?? `HTTP ${response.status}`, error?.metadata?.reason);
    }
    if (body === undefined) {
      throw new VenueApiError(response.status, "the backend returned an empty or invalid JSON response");
    }
    return body as T;
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === "") {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
