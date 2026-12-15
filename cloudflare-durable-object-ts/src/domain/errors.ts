/** Broad category of a domain rejection; the API layer maps it to an HTTP status. */
export type VenueErrorKind = "invalid" | "not_found" | "conflict";

const KIND_OF_REASON = {
  INVALID_LAYOUT: "invalid",
  INVALID_REQUEST: "invalid",
  UNKNOWN_SEATS: "invalid",
  UNKNOWN_SECTOR: "invalid",
  VENUE_NOT_FOUND: "not_found",
  BOOKING_NOT_FOUND: "not_found",
  VENUE_ALREADY_INITIALIZED: "conflict",
  SEATS_ALREADY_TAKEN: "conflict",
  NOT_ENOUGH_STANDING_PLACES: "conflict",
  BOOKING_ID_CONFLICT: "conflict",
  BOOKING_CANCELLED: "conflict",
} as const satisfies Record<string, VenueErrorKind>;

/** Machine-readable reason of a rejection. Part of the public API contract. */
export type VenueErrorReason = keyof typeof KIND_OF_REASON;

/** A business rule rejected a command. The venue state is left unchanged. */
export class VenueError extends Error {
  override readonly name = "VenueError";
  readonly kind: VenueErrorKind;

  constructor(
    readonly reason: VenueErrorReason,
    message: string,
  ) {
    super(message);
    this.kind = KIND_OF_REASON[reason];
  }
}
