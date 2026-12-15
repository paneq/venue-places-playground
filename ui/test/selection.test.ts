import { describe, expect, it } from "vitest";
import {
  EMPTY_SELECTION,
  reconcile,
  selectedPlaces,
  setStandingPlaces,
  toBookRequest,
  toggleSeat,
} from "../src/selection";
import { venueView } from "./fixtures";

describe("selection", () => {
  it("toggles seats", () => {
    const once = toggleSeat(EMPTY_SELECTION, "A-1-1");
    const twice = toggleSeat(toggleSeat(once, "A-1-2"), "A-1-1");

    expect(once.seats).toEqual(["A-1-1"]);
    expect(twice.seats).toEqual(["A-1-2"]);
  });

  it("sets and removes standing places", () => {
    const withPlaces = setStandingPlaces(EMPTY_SELECTION, "FLOOR", 3);

    expect(withPlaces.standing).toEqual({ FLOOR: 3 });
    expect(setStandingPlaces(withPlaces, "FLOOR", 0).standing).toEqual({});
  });

  it("counts selected places", () => {
    const selection = setStandingPlaces(toggleSeat(EMPTY_SELECTION, "A-1-1"), "FLOOR", 4);

    expect(selectedPlaces(selection)).toBe(5);
  });

  it("builds a booking request", () => {
    const selection = setStandingPlaces(toggleSeat(EMPTY_SELECTION, "A-1-1"), "FLOOR", 2);

    expect(toBookRequest(selection, "b-1", "Alice")).toEqual({
      bookingId: "b-1",
      customer: "Alice",
      seats: ["A-1-1"],
      standing: [{ sectorId: "FLOOR", quantity: 2 }],
    });
  });

  describe("after the venue changed", () => {
    it("drops seats someone else took and caps standing places at what is left", () => {
      const selection = setStandingPlaces(toggleSeat(toggleSeat(EMPTY_SELECTION, "A-1-1"), "A-1-2"), "FLOOR", 3);
      const venue = venueView({ takenSeats: { "A-1-2": "b-9" }, floorAvailable: 1 });

      expect(reconcile(selection, venue)).toEqual({ seats: ["A-1-1"], standing: { FLOOR: 1 } });
    });

    it("keeps the same selection object when everything is still available", () => {
      const selection = setStandingPlaces(toggleSeat(EMPTY_SELECTION, "A-1-1"), "FLOOR", 1);

      expect(reconcile(selection, venueView())).toBe(selection);
    });
  });
});
