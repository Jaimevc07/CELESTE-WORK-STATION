import { useEffect, useMemo, useRef, useState } from "react";
import { IconChatPlus, IconSplit } from "../ui/icons";

export interface SplitItem {
  key: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
}

/**
 * "Dividir" asks which tab goes in the new pane: any open tab that is not on screen, or a new chat.
 * With the view already at the maximum it only offers to undo the split.
 */
export function SplitPicker({
  items, count, max, onPick, onNewChat, onUnsplit, onClose,
}: {
  items: SplitItem[];
  count: number;
  max: number;
  onPick: (key: string) => void;
  onNewChat: () => void;
  onUnsplit: (() => void) | null;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const full = count >= max;

  useEffect(() => { input.current?.focus(); }, []);

  type Row = { id: string; label: string; hint?: string; icon: React.ReactNode; run: () => void; danger?: boolean };
  const rows: Row[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: Row[] = full
      ? []
      : [
          ...items
            .filter((i) => !q || i.label.toLowerCase().includes(q) || i.hint?.toLowerCase().includes(q))
            .map((i) => ({ id: i.key, label: i.label, hint: i.hint, icon: i.icon, run: () => onPick(i.key) })),
          ...(!q || "nuevo chat".includes(q) ? [{ id: "new", label: "Nuevo chat", hint: "Abre un chat vacío en el panel", icon: <IconChatPlus size={14} />, run: onNewChat }] : []),
        ];
    if (onUnsplit) out.push({ id: "unsplit", label: "Deshacer división", hint: "Muestra solo la pestaña activa", icon: <IconSplit size={14} />, run: onUnsplit, danger: true });
    return out;
  }, [items, query, full, onPick, onNewChat, onUnsplit]);

  useEffect(() => setSel(0), [query]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const d = e.key === "ArrowDown" ? 1 : -1;
      setSel((s) => (s + d + rows.length) % Math.max(rows.length, 1));
    } else if (e.key === "Enter" && rows[sel]) { e.preventDefault(); rows[sel].run(); onClose(); }
  };

  return (
    <div className="palette-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette split-pal">
        <div className="sp-head">
          <IconSplit size={15} />
          <span>{full ? `Ya tienes ${max} paneles en esta vista` : "¿Qué pestaña quieres mostrar al lado?"}</span>
          <span className="sp-count">{count}/{max}</span>
        </div>
        <input
          ref={input}
          value={query}
          placeholder={full ? "Quita un panel (×) para añadir otro" : "Buscar entre las pestañas abiertas…"}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
          disabled={full && !onUnsplit}
        />
        <div className="palette-list">
          {rows.map((r, i) => (
            <div
              key={r.id}
              className={`palette-item ${i === sel ? "sel" : ""} ${r.danger ? "sp-danger" : ""}`}
              onMouseEnter={() => setSel(i)}
              onMouseDown={(e) => { e.preventDefault(); r.run(); onClose(); }}
            >
              <span className="ficon">{r.icon}</span>
              <span className="pi-label">{r.label}</span>
              {r.hint && <span className="pi-hint">{r.hint}</span>}
            </div>
          ))}
          {!rows.length && <div className="palette-empty">No hay más pestañas abiertas que coincidan.</div>}
        </div>
        <div className="ntp-foot">
          <span><kbd>↑↓</kbd> elegir</span>
          <span><kbd>Enter</kbd> dividir</span>
          <span><kbd>Esc</kbd> cerrar</span>
        </div>
      </div>
    </div>
  );
}
