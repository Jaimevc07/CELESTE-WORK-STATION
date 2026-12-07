import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Workbook, Worksheet, Cell, CellValue } from "exceljs";
import type { DocEditProps } from "./DocumentView";

const PAGE = 300;
const colName = (n: number) => {
  let s = "";
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const argb = (c?: { argb?: string }) => (c?.argb && c.argb.length === 8 ? "#" + c.argb.slice(2) : undefined);

/** Text shown for a cell (formula results, rich text, dates…). */
const num = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(12))));

function display(cell: Cell): string {
  const v = cell.value as any;
  if (typeof v === "number") return num(v);
  if (v == null) return "";
  if (v instanceof Date) return v.toLocaleDateString();
  if (typeof v === "object") {
    if ("formula" in v || "sharedFormula" in v) return v.result == null ? "" : typeof v.result === "number" ? num(v.result) : typeof v.result === "object" ? String(v.result.error ?? "") : String(v.result);
    if ("richText" in v) return v.richText.map((r: any) => r.text).join("");
    if ("text" in v) return String(v.text);
    if ("error" in v) return String(v.error);
  }
  return String(v);
}

/** What the formula bar / cell editor shows. */
function raw(cell: Cell): string {
  const v = cell.value as any;
  if (v && typeof v === "object" && ("formula" in v || "sharedFormula" in v)) return "=" + (cell.formula ?? v.formula ?? "");
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return display(cell);
}

function parse(input: string): CellValue {
  const s = input.trim();
  if (s === "") return null;
  if (s.startsWith("=") && s.length > 1) return { formula: s.slice(1) } as CellValue;
  if (/^-?\d+([.,]\d+)?$/.test(s)) return Number(s.replace(",", "."));
  if (/^(true|false|verdadero|falso)$/i.test(s)) return /^(true|verdadero)$/i.test(s);
  return input;
}

export default function XlsxView({ data, version, save, dirty, setDirty }: DocEditProps) {
  const [wb, setWb] = useState<Workbook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [sel, setSel] = useState<{ r: number; c: number }>({ r: 1, c: 1 });
  const [editing, setEditing] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [tick, setTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    (async () => {
      const ExcelJS: any = (await import("exceljs")).default ?? (await import("exceljs"));
      const book: Workbook = new ExcelJS.Workbook();
      await book.xlsx.load(data.slice(0));
      if (!cancelled) { setWb(book); setSheetIdx((i) => Math.min(i, Math.max(0, book.worksheets.length - 1))); }
    })().catch((e) => !cancelled && setError(String(e?.message ?? e)));
    return () => { cancelled = true; };
  }, [data, version]);

  const ws: Worksheet | undefined = wb?.worksheets[sheetIdx];
  const rows = Math.max(ws?.rowCount ?? 0, 60);
  const cols = Math.max(ws?.columnCount ?? 0, 16);
  const shown = Math.min(rows, limit);

  const colW = useMemo(() => {
    const w: number[] = [];
    for (let c = 1; c <= cols; c++) {
      const cw = ws?.getColumn(c).width;
      w.push(cw ? Math.max(28, Math.round(cw * 7.2 + 8)) : 92);
    }
    return w;
  }, [ws, cols, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const cell = ws ? ws.getCell(sel.r, sel.c) : null;

  const doSave = useCallback(async () => {
    if (!wb || saving) return;
    setSaving(true);
    try {
      wb.calcProperties = { ...(wb.calcProperties ?? {}), fullCalcOnLoad: true };
      const buf = await wb.xlsx.writeBuffer();
      await save(buf as ArrayBuffer);
    } catch { /* toast shown by DocumentView */ }
    finally { setSaving(false); }
  }, [wb, save, saving]);

  const commit = (text: string, move?: { dr: number; dc: number }) => {
    if (!ws) return;
    const c = ws.getCell(sel.r, sel.c);
    if (raw(c) !== text) {
      c.value = parse(text);
      setDirty(true);
      setTick((t) => t + 1);
    }
    setEditing(null);
    if (move) go(move.dr, move.dc);
    grid.current?.focus();
  };

  const go = (dr: number, dc: number) => {
    setSel((s) => {
      const r = Math.max(1, s.r + dr), c = Math.max(1, Math.min(cols + 50, s.c + dc));
      if (r > limit - 5) setLimit((l) => l + PAGE);
      requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-rc="${r}:${c}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" }));
      return { r, c };
    });
  };

  const onGridKey = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); doSave(); return; }
    if (editing !== null) return;
    const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Enter: [1, 0], Tab: [0, e.shiftKey ? -1 : 1] };
    if (moves[e.key]) { e.preventDefault(); go(...moves[e.key]); return; }
    if (e.key === "F2") { e.preventDefault(); setEditing(cell ? raw(cell) : ""); return; }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (cell && cell.value != null) { cell.value = null; setDirty(true); setTick((t) => t + 1); }
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setEditing(e.key); }
  };

  if (error) return <div className="doc-empty">No se pudo abrir el Excel: {error}</div>;
  if (!wb || !ws) return <div className="doc-empty">Cargando hoja…</div>;

  const merges = (ws as any)._merges as Record<string, { model: { top: number; left: number; bottom: number; right: number } }> | undefined;
  const mergeAt = new Map<string, { rs: number; cs: number } | "hidden">();
  if (merges) for (const m of Object.values(merges)) {
    const { top, left, bottom, right } = m.model;
    for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) mergeAt.set(`${r}:${c}`, "hidden");
    mergeAt.set(`${top}:${left}`, { rs: bottom - top + 1, cs: right - left + 1 });
  }

  return (
    <div className="doc-body">
      <div className="doc-toolbar">
        <span className="xl-ref mono">{colName(sel.c)}{sel.r}</span>
        <span className="xl-fx">fx</span>
        <input
          ref={bar}
          className="xl-bar mono"
          value={editing ?? (cell ? raw(cell) : "")}
          onChange={(e) => setEditing(e.target.value)}
          onFocus={() => editing === null && setEditing(cell ? raw(cell) : "")}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); commit(e.currentTarget.value, { dr: 1, dc: 0 }); }
            else if (e.key === "Escape") { setEditing(null); grid.current?.focus(); }
          }}
          onBlur={(e) => editing !== null && commit(e.currentTarget.value)}
          placeholder="Valor o fórmula (=SUMA…)"
          spellCheck={false}
        />
        <button className="doc-btn solid" disabled={!dirty || saving} onClick={doSave} title="Guardar (Ctrl+S)">
          {saving ? "Guardando…" : "Guardar"}
        </button>
      </div>
      <div className="xl-grid" ref={grid} tabIndex={0} onKeyDown={onGridKey}>
        <table className="xl-table" style={{ width: 44 + colW.reduce((a, b) => a + b, 0) }}>
          <colgroup>
            <col style={{ width: 44 }} />
            {colW.map((w, i) => <col key={i} style={{ width: w }} />)}
          </colgroup>
          <thead>
            <tr>
              <th className="xl-corner" />
              {colW.map((_, i) => <th key={i} className={sel.c === i + 1 ? "on" : ""}>{colName(i + 1)}</th>)}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: shown }, (_, ri) => {
              const r = ri + 1;
              const row = ws.getRow(r);
              return (
                <tr key={r} style={row.height ? { height: Math.round(row.height * 1.33) } : undefined}>
                  <th className={sel.r === r ? "on" : ""}>{r}</th>
                  {colW.map((_, ci) => {
                    const c = ci + 1;
                    const m = mergeAt.get(`${r}:${c}`);
                    if (m === "hidden") return null;
                    const cl = row.getCell(c);
                    const isSel = sel.r === r && sel.c === c;
                    const st: React.CSSProperties = {};
                    const f = cl.font, fill = cl.fill as any, al = cl.alignment;
                    if (f?.bold) st.fontWeight = 600;
                    if (f?.italic) st.fontStyle = "italic";
                    if (f?.underline) st.textDecoration = "underline";
                    const bg = fill?.type === "pattern" && fill.pattern === "solid" ? argb(fill.fgColor) : undefined;
                    const fg = argb(f?.color);
                    if (bg) { st.background = bg; st.color = fg ?? "#111"; }
                    else if (fg && fg !== "#000000") st.color = fg;
                    if (al?.horizontal) st.textAlign = al.horizontal as any;
                    else if (typeof cl.value === "number" || (cl.value as any)?.result != null && typeof (cl.value as any).result === "number") st.textAlign = "right";
                    if (al?.wrapText) st.whiteSpace = "pre-wrap";
                    return (
                      <td
                        key={c}
                        data-rc={`${r}:${c}`}
                        rowSpan={m ? m.rs : undefined}
                        colSpan={m ? m.cs : undefined}
                        className={isSel ? "sel" : ""}
                        style={st}
                        onMouseDown={() => { if (editing !== null) commit(editing); setSel({ r, c }); }}
                        onDoubleClick={() => { setSel({ r, c }); setEditing(raw(cl)); }}
                      >
                        {isSel && editing !== null && document.activeElement !== bar.current ? (
                          <input
                            autoFocus
                            className="xl-edit mono"
                            value={editing}
                            onChange={(e) => setEditing(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") { e.preventDefault(); commit(editing, { dr: e.shiftKey ? -1 : 1, dc: 0 }); }
                              else if (e.key === "Tab") { e.preventDefault(); commit(editing, { dr: 0, dc: e.shiftKey ? -1 : 1 }); }
                              else if (e.key === "Escape") { e.preventDefault(); setEditing(null); grid.current?.focus(); }
                              else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); commit(editing); setTimeout(doSave); }
                            }}
                            onBlur={() => editing !== null && commit(editing)}
                          />
                        ) : display(cl)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown < rows && (
          <button className="doc-btn xl-more" onClick={() => setLimit((l) => l + PAGE * 2)}>
            Mostrar más filas ({rows - shown} restantes)
          </button>
        )}
      </div>
      <div className="xl-tabs">
        {wb.worksheets.map((s, i) => (
          <button key={s.id} className={i === sheetIdx ? "on" : ""} onClick={() => { setSheetIdx(i); setSel({ r: 1, c: 1 }); setEditing(null); setLimit(PAGE); }}>
            {s.name}
          </button>
        ))}
        <span className="spacer" />
        <span className="xl-hint">Las fórmulas se recalculan al abrir en Excel</span>
      </div>
    </div>
  );
}
