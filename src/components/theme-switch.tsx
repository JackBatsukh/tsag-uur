"use client";

import { useEffect, useSyncExternalStore } from "react";

import { applyTheme, readThemePreference, setThemePreference, THEME_CHANGE_EVENT } from "@/lib/theme";
import type { ThemePreference } from "@/lib/theme";

const OPTIONS: readonly { readonly value: ThemePreference; readonly label: string }[] = [
  { value: "auto", label: "Авто" },
  { value: "light", label: "Цайвар" },
  { value: "dark", label: "Харанхуй" },
];

function subscribe(callback: () => void): () => void {
  window.addEventListener(THEME_CHANGE_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

/** Авто / Цайвар / Харанхуй. "Авто" also follows the OS while the page is open. */
export function ThemeSwitch() {
  const preference = useSyncExternalStore(subscribe, readThemePreference, () => "auto" as const);

  useEffect(() => {
    if (preference !== "auto") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => applyTheme("auto");
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, [preference]);

  return (
    <div className="seg" role="radiogroup" aria-label="Өнгөний горим">
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={preference === option.value}
          onClick={() => setThemePreference(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
