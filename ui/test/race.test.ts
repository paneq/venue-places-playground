import { describe, expect, it } from "vitest";
import { VenueApiError } from "../src/api/venue-api";
import { race, seatRace, standingRush } from "../src/race";
import { FakeVenueClient, venueView } from "./fixtures";

describe("race", () => {
  it("prepares one request per person for the same seat", () => {
    const requests = seatRace("A-1-1", 3, "run");

    expect(requests.map((r) => [r.bookingId, r.customer, r.seats])).toEqual([
      ["run-1", "Racer 1", ["A-1-1"]],
      ["run-2", "Racer 2", ["A-1-1"]],
      ["run-3", "Racer 3", ["A-1-1"]],
    ]);
  });

  it.each([
    { available: 20, people: 30, quantity: 1 },
    { available: 1000, people: 100, quantity: 12 },
  ])("asks for more standing places than $available available", ({ available, people, quantity }) => {
    const requests = standingRush("FLOOR", available, "run");

    expect(requests).toHaveLength(people);
    expect(requests.every((r) => r.standing[0]?.quantity === quantity)).toBe(true);
    expect(people * quantity).toBeGreaterThan(available);
  });

  it("counts bookings and rejections by reason", async () => {
    const client = new FakeVenueClient(venueView());
    const originalBook = client.book.bind(client);
    let calls = 0;
    client.book = async (venueId, request) => {
      calls++;
      if (calls > 1) throw new VenueApiError(409, "seats already taken: A-1-1", "SEATS_ALREADY_TAKEN");
      return originalBook(venueId, request);
    };

    const result = await race(client, "v1", seatRace("A-1-1", 4, "run"));

    expect(result.attempts).toBe(4);
    expect(result.booked.map((booking) => booking.customer)).toEqual(["Racer 1"]);
    expect(result.rejections).toEqual({ SEATS_ALREADY_TAKEN: 3 });
  });
});
