import { describe, expect, it, vi } from "vitest";
import { VenueApi, VenueApiError } from "../src/api/venue-api";

function respondWith(status: number, body?: unknown) {
  return vi.fn(
    async (_url: string, _init: RequestInit) =>
      new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );
}

describe("VenueApi", () => {
  it("reads the state with GET and no body", async () => {
    const fetch = respondWith(200, { venueId: "v1", name: "Arena", sectors: [], bookings: [] });

    const venue = await new VenueApi("http://localhost:8080/", fetch).getState("v1");

    expect(venue.name).toBe("Arena");
    expect(fetch).toHaveBeenCalledWith("http://localhost:8080/Venue/v1/getState", { method: "GET" });
  });

  it("sends commands as POST with a JSON body", async () => {
    const fetch = respondWith(200, { bookingId: "b-1" });
    const request = { bookingId: "b-1", customer: "Alice", seats: ["A-1-1"], standing: [] };

    await new VenueApi("http://localhost:8787", fetch).book("v1", request);

    expect(fetch).toHaveBeenCalledWith("http://localhost:8787/Venue/v1/book", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
    });
  });

  it("cancels by booking id", async () => {
    const fetch = respondWith(200, { bookingId: "b-1", status: "cancelled" });

    await new VenueApi("http://api", fetch).cancel("v1", "b-1");

    expect(fetch.mock.calls[0]![0]).toBe("http://api/Venue/v1/cancel");
    expect(fetch.mock.calls[0]![1].body).toBe(JSON.stringify({ bookingId: "b-1" }));
  });

  it("URL-encodes the venue id", async () => {
    const fetch = respondWith(200, {});

    await new VenueApi("http://api", fetch).getState("Concert 2026/12");

    expect(fetch.mock.calls[0]![0]).toBe("http://api/Venue/Concert%202026%2F12/getState");
  });

  it("turns error responses into VenueApiError with the reason", async () => {
    const fetch = respondWith(409, {
      code: 409,
      message: "seats already taken: A-1-1",
      metadata: { reason: "SEATS_ALREADY_TAKEN" },
    });

    const error = await new VenueApi("http://api", fetch)
      .book("v1", { bookingId: "b-2", customer: "Bob", seats: ["A-1-1"], standing: [] })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(VenueApiError);
    expect(error).toMatchObject({ status: 409, message: "seats already taken: A-1-1", reason: "SEATS_ALREADY_TAKEN" });
  });

  it("handles error responses without a JSON body", async () => {
    const fetch = vi.fn(async () => new Response("Bad Gateway", { status: 502 }));

    const error = await new VenueApi("http://api", fetch).getState("v1").catch((e: unknown) => e);

    expect(error).toMatchObject({ status: 502, message: "HTTP 502", reason: undefined });
  });

  it("reports an unreachable backend as status 0", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    const error = await new VenueApi("http://localhost:8787", fetch).getState("v1").catch((e: unknown) => e);

    expect(error).toMatchObject({ status: 0, message: "cannot reach http://localhost:8787" });
  });
});
