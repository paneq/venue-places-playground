import { describe, expect, it } from "vitest";
import { type LayoutInput, LAYOUT_LIMITS, type SectorInput, validateLayout } from "../../src/domain";
import { rejectionOf } from "./fixtures";

const standing = (id: string, capacity = 10): SectorInput => ({ kind: "standing", id, name: `Sector ${id}`, capacity });

const layoutWith = (...sectors: SectorInput[]): LayoutInput => ({ name: "Arena", sectors });

describe("venue layout", () => {
  it("accepts seated and standing sectors and trims names", () => {
    const layout = validateLayout({
      name: "  Arena  ",
      sectors: [
        { kind: "seated", id: "A", name: " Sector A ", rows: [{ label: "1", seats: 2 }] },
        { kind: "standing", id: "FLOOR", name: "Floor", capacity: 1000 },
      ],
    });

    expect(layout).toEqual({
      name: "Arena",
      sectors: [
        { kind: "seated", id: "A", name: "Sector A", rows: [{ label: "1", seats: 2 }] },
        { kind: "standing", id: "FLOOR", name: "Floor", capacity: 1000 },
      ],
    });
  });

  it.each<[string, LayoutInput, string]>([
    ["an empty venue name", { name: "  ", sectors: [standing("A")] }, "venue name must not be empty"],
    ["no sectors", layoutWith(), "layout must contain at least one sector"],
    ["a sector id with a dash", layoutWith(standing("A-1")), 'sector id "A-1" must be 1-16 letters, digits or "_"'],
    ["duplicate sector ids", layoutWith(standing("A"), standing("A")), 'duplicate sector id "A"'],
    [
      "an unknown sector kind",
      layoutWith({ kind: "vip", id: "V", name: "VIP" }),
      'sector V has unknown kind "vip", expected "seated" or "standing"',
    ],
    ["a sector without a name", layoutWith({ ...standing("A"), name: "" }), "name of sector A must not be empty"],
    [
      "a seated sector without rows",
      layoutWith({ kind: "seated", id: "S", name: "S", rows: [] }),
      "seated sector S must have at least one row",
    ],
    [
      "duplicate row labels",
      layoutWith({
        kind: "seated",
        id: "S",
        name: "S",
        rows: [
          { label: "1", seats: 1 },
          { label: "1", seats: 2 },
        ],
      }),
      'duplicate row label "1" in sector S',
    ],
    [
      "a row label with a dash",
      layoutWith({ kind: "seated", id: "S", name: "S", rows: [{ label: "1-2", seats: 1 }] }),
      'row label "1-2" in sector S must be 1-8 letters, digits or "_"',
    ],
    [
      "a row without seats",
      layoutWith({ kind: "seated", id: "S", name: "S", rows: [{ label: "1", seats: 0 }] }),
      `row 1 in sector S must have between 1 and ${LAYOUT_LIMITS.maxSeatsPerRow} seats`,
    ],
    [
      "a standing sector without capacity",
      layoutWith({ kind: "standing", id: "F", name: "Floor" }),
      `capacity of sector F must be an integer between 1 and ${LAYOUT_LIMITS.maxStandingCapacity}`,
    ],
    [
      "a fractional capacity",
      layoutWith(standing("F", 2.5)),
      `capacity of sector F must be an integer between 1 and ${LAYOUT_LIMITS.maxStandingCapacity}`,
    ],
  ])("rejects %s", (_, input, message) => {
    expect(rejectionOf(() => validateLayout(input))).toMatchObject({ reason: "INVALID_LAYOUT", message });
  });

  it("limits the total number of seats", () => {
    const rows = Array.from({ length: LAYOUT_LIMITS.maxRowsPerSector }, (_, i) => ({
      label: `R${i}`,
      seats: LAYOUT_LIMITS.maxSeatsPerRow,
    }));
    const oneSeatTooMany = layoutWith(
      { kind: "seated", id: "A", name: "A", rows },
      { kind: "seated", id: "B", name: "B", rows: [{ label: "1", seats: 1 }] },
    );

    expect(rejectionOf(() => validateLayout(oneSeatTooMany))).toMatchObject({
      reason: "INVALID_LAYOUT",
      message: `layout can contain at most ${LAYOUT_LIMITS.maxTotalSeats} seats, got ${LAYOUT_LIMITS.maxTotalSeats + 1}`,
    });
  });
});
