import { useEffect, useRef, useState } from "react";

/** Animation length for panels and dialogs (keep in sync with the CSS durations). */
export const ANIM_MS = 180;

/**
 * Keeps something mounted while it animates out.
 * `mounted`: render it; `closing`: play the exit animation (it unmounts `ms` later).
 */
export function usePresence(open: boolean, ms = ANIM_MS) {
  const [mounted, setMounted] = useState(open);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    clearTimeout(timer.current);
    if (open) {
      setMounted(true);
    } else if (mounted) {
      timer.current = window.setTimeout(() => setMounted(false), ms);
    }
    return () => clearTimeout(timer.current);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return { mounted: open || mounted, closing: !open && mounted };
}

/** Remembers the last non-null value, so a closing dialog keeps its content while it fades out. */
export function useLast<T>(v: T | null): T | null {
  const ref = useRef<T | null>(v);
  if (v !== null) ref.current = v;
  return v ?? ref.current;
}
