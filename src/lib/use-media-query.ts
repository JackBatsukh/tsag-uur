"use client";

import { useSyncExternalStore } from "react";

/** The phone/desktop breakpoint used by the shell (900 px). */
export const WIDE_QUERY = "(min-width: 56.25rem)";

/** Live media-query match; `false` during server rendering and hydration. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (callback) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", callback);
      return () => list.removeEventListener("change", callback);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
