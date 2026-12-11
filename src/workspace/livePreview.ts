/**
 * Obsidian-style "live preview" for CodeMirror 6: Markdown is shown formatted and its
 * syntax (##, **, [ ], links…) is hidden everywhere except on the lines being edited.
 * It is still one plain-text document, so selection, Ctrl+A, copy/paste and arrows work normally.
 */
import { RangeSetBuilder, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

export interface LivePreviewOptions {
  /** Turns an image path from the note (e.g. "adjuntos/x.png") into a URL the webview can load. */
  imageUrl: (src: string) => string | undefined;
  /** Ctrl+click (or click on a rendered link) on [[Nota]]. */
  openNote: (title: string) => void;
  openUrl: (url: string) => void;
  zoomImage: (src: string, alt: string) => void;
}

class BulletWidget extends WidgetType {
  eq() { return true; }
  toDOM() {
    const s = document.createElement("span");
    s.className = "cm-lp-bullet";
    s.textContent = "•";
    return s;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean, readonly pos: number) { super(); }
  eq(o: CheckboxWidget) { return o.checked === this.checked && o.pos === this.pos; }
  toDOM(view: EditorView) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "cm-lp-task";
    box.checked = this.checked;
    box.addEventListener("mousedown", (e) => {
      e.preventDefault();
      view.dispatch({ changes: { from: this.pos + 1, to: this.pos + 2, insert: this.checked ? " " : "x" } });
    });
    return box;
  }
  ignoreEvent() { return true; }
}

class ImageWidget extends WidgetType {
  constructor(readonly url: string, readonly alt: string, readonly zoom: LivePreviewOptions["zoomImage"]) { super(); }
  eq(o: ImageWidget) { return o.url === this.url && o.alt === this.alt; }
  toDOM() {
    const wrap = document.createElement("span");
    wrap.className = "cm-lp-img";
    const img = document.createElement("img");
    img.src = this.url;
    img.alt = this.alt;
    img.draggable = false;
    img.addEventListener("dblclick", (e) => { e.preventDefault(); this.zoom(this.url, this.alt); });
    wrap.appendChild(img);
    return wrap;
  }
  ignoreEvent(e: Event) { return e.type === "dblclick"; }
}

class RuleWidget extends WidgetType {
  eq() { return true; }
  toDOM() {
    const hr = document.createElement("span");
    hr.className = "cm-lp-hr";
    return hr;
  }
}

const hide = Decoration.replace({});
const bullet = Decoration.replace({ widget: new BulletWidget() });

/** Line numbers touched by the selection (shown as raw Markdown) — only while the editor has focus. */
function activeLines(state: EditorState, focused: boolean) {
  const set = new Set<number>();
  if (!focused) return set;
  for (const r of state.selection.ranges) {
    const a = state.doc.lineAt(r.from).number, b = state.doc.lineAt(r.to).number;
    for (let n = a; n <= b; n++) set.add(n);
  }
  return set;
}

function build(view: EditorView, opts: LivePreviewOptions): DecorationSet {
  const { state } = view;
  const active = activeLines(state, view.hasFocus);
  const isActive = (pos: number) => active.has(state.doc.lineAt(pos).number);
  type D = { from: number; to: number; deco: Decoration; line?: boolean };
  const marks: D[] = [];
  const lines = new Map<number, string>(); // line start → classes
  const lineClass = (pos: number, cls: string) => {
    const l = state.doc.lineAt(pos);
    lines.set(l.from, ((lines.get(l.from) ?? "") + " " + cls).trim());
  };

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from, to,
      enter: (n) => {
        const name = n.name;
        const h = /^ATXHeading(\d)$/.exec(name);
        if (h) { lineClass(n.from, `cm-lp-h cm-lp-h${h[1]}`); return; }
        if (name === "Blockquote") {
          for (let p = n.from; p <= n.to;) { const l = state.doc.lineAt(p); lineClass(l.from, "cm-lp-quote"); p = l.to + 1; }
          return;
        }
        if (name === "FencedCode") {
          for (let p = n.from; p <= n.to;) {
            const l = state.doc.lineAt(p);
            lineClass(l.from, `cm-lp-code${l.from === state.doc.lineAt(n.from).from ? " cm-lp-code-first" : ""}${l.to >= n.to ? " cm-lp-code-last" : ""}`);
            p = l.to + 1;
          }
          return;
        }
        if (isActive(n.from)) return;
        switch (name) {
          case "HeaderMark": {
            // "## " → hide the hashes and the space after them.
            const end = state.sliceDoc(n.to, n.to + 1) === " " ? n.to + 1 : n.to;
            marks.push({ from: n.from, to: end, deco: hide });
            break;
          }
          case "EmphasisMark":
          case "StrikethroughMark":
            marks.push({ from: n.from, to: n.to, deco: hide });
            break;
          case "CodeMark":
            if (n.node.parent?.name === "InlineCode") marks.push({ from: n.from, to: n.to, deco: hide });
            break;
          case "QuoteMark": {
            const end = state.sliceDoc(n.to, n.to + 1) === " " ? n.to + 1 : n.to;
            marks.push({ from: n.from, to: end, deco: hide });
            break;
          }
          case "ListMark": {
            const item = n.node.parent;
            const ordered = item?.parent?.name === "OrderedList";
            const task = item?.getChild("Task");
            if (task) {
              // "- [ ] " → just the checkbox.
              marks.push({ from: n.from, to: Math.min(n.to + 1, task.from), deco: hide });
            } else if (!ordered) {
              marks.push({ from: n.from, to: n.to, deco: bullet });
            }
            break;
          }
          case "TaskMarker": {
            const checked = /x/i.test(state.sliceDoc(n.from, n.to));
            marks.push({ from: n.from, to: n.to, deco: Decoration.replace({ widget: new CheckboxWidget(checked, n.from) }) });
            if (checked) {
              const l = state.doc.lineAt(n.from);
              if (n.to + 1 < l.to) marks.push({ from: n.to + 1, to: l.to, deco: Decoration.mark({ class: "cm-lp-done" }) });
            }
            break;
          }
          case "Image": {
            const src = n.node.getChild("URL");
            const text = state.sliceDoc(n.from, n.to);
            const alt = /^!\[([^\]]*)\]/.exec(text)?.[1] ?? "";
            const url = src ? opts.imageUrl(state.sliceDoc(src.from, src.to).replace(/^<|>$/g, "")) : undefined;
            if (url) marks.push({ from: n.from, to: n.to, deco: Decoration.replace({ widget: new ImageWidget(url, alt, opts.zoomImage) }) });
            return false;
          }
          case "Link": {
            const url = n.node.getChild("URL");
            const linkMarks = n.node.getChildren("LinkMark");
            if (linkMarks.length >= 2) {
              const textEnd = linkMarks[1].from;
              marks.push({ from: n.from, to: linkMarks[0].to, deco: hide });
              marks.push({
                from: linkMarks[0].to, to: textEnd,
                deco: Decoration.mark({ class: "cm-lp-link", attributes: { "data-href": url ? state.sliceDoc(url.from, url.to) : "" } }),
              });
              marks.push({ from: textEnd, to: n.to, deco: hide });
            }
            return false;
          }
          case "HorizontalRule":
            marks.push({ from: n.from, to: n.to, deco: Decoration.replace({ widget: new RuleWidget() }) });
            break;
        }
      },
    });
    // [[Nota]] links (not part of standard Markdown).
    const text = state.sliceDoc(from, to);
    for (const m of text.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
      const a = from + m.index!, b = a + m[0].length;
      const title = m[1].split("|")[0];
      if (isActive(a)) {
        marks.push({ from: a, to: b, deco: Decoration.mark({ class: "cm-lp-wiki raw", attributes: { "data-note": title } }) });
      } else {
        marks.push({ from: a, to: a + 2, deco: hide });
        marks.push({ from: a + 2, to: b - 2, deco: Decoration.mark({ class: "cm-lp-wiki", attributes: { "data-note": title } }) });
        marks.push({ from: b - 2, to: b, deco: hide });
      }
    }
  }

  // RangeSetBuilder needs everything sorted by position (line decorations first at a given point).
  const all: D[] = [...[...lines].map(([pos, cls]) => ({ from: pos, to: pos, deco: Decoration.line({ class: cls }), line: true })), ...marks];
  all.sort((x, y) => x.from - y.from || (x.deco.startSide - y.deco.startSide) || x.to - y.to);
  const b = new RangeSetBuilder<Decoration>();
  let lastTo = -1;
  for (const d of all) {
    // Replacements/marks must not overlap each other.
    if (!d.line && d.from < lastTo) continue;
    b.add(d.from, d.to, d.deco);
    if (!d.line) lastTo = Math.max(lastTo, d.to);
  }
  return b.finish();
}

export function livePreview(opts: LivePreviewOptions): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) { this.decorations = build(view, opts); }
      update(u: ViewUpdate) {
        if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state))
          this.decorations = build(u.view, opts);
      }
    },
    { decorations: (v) => v.decorations },
  );
  const clicks = EditorView.domEventHandlers({
    mousedown(e) {
      const el = e.target as HTMLElement;
      const wiki = el.closest<HTMLElement>(".cm-lp-wiki");
      const link = el.closest<HTMLElement>(".cm-lp-link");
      // Rendered links open on click; raw ones (line being edited) need Ctrl+click.
      if (wiki && (e.ctrlKey || !wiki.classList.contains("raw"))) { e.preventDefault(); opts.openNote(wiki.dataset.note!); return true; }
      if (link && link.dataset.href && (e.ctrlKey || e.metaKey)) { e.preventDefault(); opts.openUrl(link.dataset.href); return true; }
      return false;
    },
  });
  return [plugin, clicks, syntaxHighlighting(noteHighlight)];
}

const noteHighlight = HighlightStyle.define([
  { tag: t.heading1, fontSize: "1.6em", fontWeight: "700" },
  { tag: t.heading2, fontSize: "1.32em", fontWeight: "700" },
  { tag: t.heading3, fontSize: "1.14em", fontWeight: "700" },
  { tag: [t.heading4, t.heading5, t.heading6], fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: t.monospace, fontFamily: "ui-monospace, 'Cascadia Code', Consolas, monospace", fontSize: ".92em", color: "var(--accent2)" },
  { tag: [t.processingInstruction, t.punctuation, t.meta], color: "var(--faint)" },
  { tag: t.url, color: "var(--faint)" },
  { tag: t.link, color: "var(--blue2)" },
  { tag: t.quote, color: "var(--text2)" },
]);
