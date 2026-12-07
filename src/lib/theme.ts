import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

export type Theme = "light" | "dark";
const KEY = "celeste.theme";
const EVT = "celeste-theme";

function initial(): Theme {
  const saved = localStorage.getItem(KEY);
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

let current: Theme = initial();

function apply(t: Theme) {
  current = t;
  document.documentElement.dataset.theme = t;
  // Native title bar follows the app theme (ignored if the platform can't).
  getCurrentWindow().setTheme(t).catch(() => {});
  window.dispatchEvent(new CustomEvent<Theme>(EVT, { detail: t }));
}

export const getTheme = () => current;

export function setTheme(t: Theme) {
  localStorage.setItem(KEY, t);
  apply(t);
}

/** Call once at startup, before rendering. Keeps every window in sync. */
export function initTheme() {
  apply(current);
  // localStorage is shared by all windows of the app; "storage" fires in the other ones.
  window.addEventListener("storage", (e) => {
    if (e.key === KEY && (e.newValue === "light" || e.newValue === "dark") && e.newValue !== current) apply(e.newValue);
  });
}

/** Subscribe to theme changes outside React (Monaco, xterm). Returns an unsubscribe fn. */
export function onTheme(cb: (t: Theme) => void) {
  const h = (e: Event) => cb((e as CustomEvent<Theme>).detail);
  window.addEventListener(EVT, h);
  return () => window.removeEventListener(EVT, h);
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const [t, setT] = useState(current);
  useEffect(() => onTheme(setT), []);
  return [t, setTheme];
}
