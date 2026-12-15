import { useCallback, useEffect, useState } from "react";
import type { VenueView } from "../api/contract";
import { type VenueClient, VenueApiError } from "../api/venue-api";

export type VenueState =
  | { kind: "loading" }
  | { kind: "loaded"; venue: VenueView }
  /** The venue was not initialized on this backend yet. */
  | { kind: "missing" }
  | { kind: "failed"; error: VenueApiError };

/**
 * Keeps the venue fresh by polling getState. Neither backend pushes changes to clients, and polling
 * keeps the UI identical for both. `refresh` reloads immediately (e.g. after booking).
 */
export function useVenueState(client: VenueClient, venueId: string, intervalMs = 1500) {
  const [state, setState] = useState<VenueState>({ kind: "loading" });
  const [refreshes, setRefreshes] = useState(0);

  useEffect(() => {
    setState({ kind: "loading" });
  }, [client, venueId]);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();

    const poll = async () => {
      if (!document.hidden) {
        try {
          const venue = await client.getState(venueId, controller.signal);
          if (!stopped) setState({ kind: "loaded", venue });
        } catch (error) {
          if (!stopped) setState(stateForError(error));
        }
      }
      if (!stopped) timer = setTimeout(() => void poll(), intervalMs);
    };
    void poll();

    return () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [client, venueId, intervalMs, refreshes]);

  const refresh = useCallback(() => setRefreshes((n) => n + 1), []);
  return { state, refresh };
}

function stateForError(error: unknown): VenueState {
  if (error instanceof VenueApiError) {
    return error.reason === "VENUE_NOT_FOUND" ? { kind: "missing" } : { kind: "failed", error };
  }
  return { kind: "failed", error: new VenueApiError(0, String(error)) };
}
