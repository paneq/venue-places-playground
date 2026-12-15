import { useEffect, useState } from "react";

/** useState persisted in localStorage (shared by tabs) or sessionStorage (per tab). */
export function useStoredState<T>(
  key: string,
  initial: () => T,
  storage: "local" | "session" = "local",
): [T, (value: T) => void] {
  const store = storage === "local" ? globalThis.localStorage : globalThis.sessionStorage;
  const [value, setValue] = useState<T>(() => {
    const stored = store.getItem(key);
    if (stored !== null) {
      try {
        return JSON.parse(stored) as T;
      } catch {
        // Ignore a corrupted value and start over.
      }
    }
    return initial();
  });

  useEffect(() => {
    store.setItem(key, JSON.stringify(value));
  }, [store, key, value]);

  return [value, setValue];
}
