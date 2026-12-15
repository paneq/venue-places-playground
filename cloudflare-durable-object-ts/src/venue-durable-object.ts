import { DurableObject } from "cloudflare:workers";
import {
  type BookingRequest,
  type LayoutInput,
  type Venue,
  VenueError,
  type VenueErrorKind,
  type VenueErrorReason,
  initializeVenue,
  requireVenue,
} from "./domain";
import type { BookingView, VenueView } from "./contract";
import { VenueRepository } from "./venue-repository";
import { bookingView, venueView } from "./views";

/** Domain rejections are returned as values: RPC would not preserve a custom error class. */
export type CommandResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: CommandError };

export interface CommandError {
  readonly reason: VenueErrorReason;
  readonly kind: VenueErrorKind;
  readonly message: string;
}

/**
 * The actor: one instance per venue (event), addressed by venue id via `VENUE.getByName(venueId)`.
 *
 * Cloudflare runs at most one instance of a given object worldwide and delivers its calls one at a
 * time. Every method below is synchronous (the SQLite API is synchronous), so a command reads, checks
 * and writes without any interleaving: two people can never take the same seat.
 */
export class VenueDurableObject extends DurableObject<Env> {
  private readonly repository: VenueRepository;
  /** In-memory copy of the stored venue: null = not initialized, undefined = not loaded yet. */
  private venue: Venue | null | undefined;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.repository = new VenueRepository(ctx.storage.sql);
  }

  initialize(layout: LayoutInput): CommandResult<VenueView> {
    return this.execute(() => {
      const { venue, changed } = initializeVenue(this.loadVenue(), this.venueId, layout);
      if (changed) {
        this.persist(() => this.repository.insertVenue(venue));
        this.venue = venue;
      }
      return venueView(venue);
    });
  }

  book(request: BookingRequest): CommandResult<BookingView> {
    return this.execute(() => {
      const { booking, changed } = this.requireVenue().book(request);
      if (changed) {
        this.persist(() => this.repository.insertBooking(booking));
      }
      return bookingView(booking);
    });
  }

  cancel(bookingId: string): CommandResult<BookingView> {
    return this.execute(() => {
      const { booking, changed } = this.requireVenue().cancel(bookingId);
      if (changed) {
        this.persist(() => this.repository.updateBookingStatus(booking));
      }
      return bookingView(booking);
    });
  }

  getState(): CommandResult<VenueView> {
    return this.execute(() => venueView(this.requireVenue()));
  }

  private get venueId(): string {
    const name = this.ctx.id.name;
    if (name === undefined) {
      throw new Error("VenueDurableObject must be addressed by name (VENUE.getByName(venueId))");
    }
    return name;
  }

  private loadVenue(): Venue | null {
    if (this.venue === undefined) {
      this.venue = this.repository.load();
    }
    return this.venue;
  }

  private requireVenue(): Venue {
    return requireVenue(this.loadVenue(), this.venueId);
  }

  /** Writes a change already applied to the in-memory venue; on failure the cache is dropped and reloaded later. */
  private persist(write: () => void): void {
    try {
      write();
    } catch (error) {
      this.venue = undefined;
      throw error;
    }
  }

  private execute<T>(command: () => T): CommandResult<T> {
    try {
      return { ok: true, value: command() };
    } catch (error) {
      if (error instanceof VenueError) {
        return { ok: false, error: { reason: error.reason, kind: error.kind, message: error.message } };
      }
      throw error;
    }
  }
}
