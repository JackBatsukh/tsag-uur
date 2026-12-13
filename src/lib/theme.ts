/**
 * Theme preference: "auto" follows the OS, or the user picks light/dark.
 * The inline script in app/layout.tsx applies it before first paint; this
 * module changes it at runtime. Stored only in this browser.
 */
export type ThemePreference = "auto" | "light" | "dark";

export const THEME_STORAGE_KEY = "tsag-uur-theme";
export const THEME_CHANGE_EVENT = "tsag-uur-theme-change";

export function readThemePreference(): ThemePreference {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return value === "light" || value === "dark" ? value : "auto";
  } catch {
    return "auto";
  }
}

export function applyTheme(preference: ThemePreference): void {
  const dark = preference === "dark"
    || (preference === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function setThemePreference(preference: ThemePreference): void {
  try {
    if (preference === "auto") window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
  applyTheme(preference);
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}
