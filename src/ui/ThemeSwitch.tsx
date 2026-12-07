import type React from "react";
import { useTheme, type Theme } from "../lib/theme";

const Sun = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);
const Moon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />
  </svg>
);

const OPTIONS: { id: Theme; label: string; icon: React.ReactNode }[] = [
  { id: "light", label: "Modo claro", icon: <Sun /> },
  { id: "dark", label: "Modo oscuro", icon: <Moon /> },
];

/** Two round swatches (light / dark); the active one gets the blue ring. */
export function ThemeSwitch({ size = "md", className = "" }: { size?: "sm" | "md"; className?: string }) {
  const [theme, setTheme] = useTheme();
  return (
    <div className={`theme-switch ${size === "sm" ? "sm" : ""} ${className}`} role="radiogroup" aria-label="Tema">
      {OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={theme === o.id}
          title={o.label}
          className={`theme-sw ${o.id} ${theme === o.id ? "on" : ""}`}
          onClick={() => setTheme(o.id)}
        >
          <span className="orb" />
          <span className="badge">{o.icon}</span>
        </button>
      ))}
    </div>
  );
}
