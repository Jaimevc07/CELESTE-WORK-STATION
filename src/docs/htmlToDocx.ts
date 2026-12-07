import {
  AlignmentType, Document, ExternalHyperlink, HeadingLevel, ImageRun, LevelFormat, Packer, Paragraph,
  Table, TableCell, TableRow, TextRun, WidthType, type ParagraphChild,
} from "docx";

type Fmt = { bold?: boolean; italics?: boolean; underline?: boolean; strike?: boolean };
type Block = Paragraph | Table;

const HEADINGS: Record<string, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = {
  H1: HeadingLevel.HEADING_1, H2: HeadingLevel.HEADING_2, H3: HeadingLevel.HEADING_3,
  H4: HeadingLevel.HEADING_4, H5: HeadingLevel.HEADING_5, H6: HeadingLevel.HEADING_6,
};
const BLOCK = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "TABLE", "BLOCKQUOTE", "PRE", "HR"]);

function align(el: HTMLElement) {
  const a = el.style.textAlign;
  return a === "center" ? AlignmentType.CENTER : a === "right" ? AlignmentType.RIGHT : a === "justify" ? AlignmentType.JUSTIFIED : undefined;
}

function image(img: HTMLImageElement): ImageRun | null {
  const m = /^data:image\/(png|jpe?g|gif|bmp);base64,(.*)$/i.exec(img.src);
  if (!m) return null;
  const bin = atob(m[2]);
  const data = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
  let w = img.naturalWidth || img.width || 300, h = img.naturalHeight || img.height || 200;
  if (w > 600) { h = Math.round(h * 600 / w); w = 600; }
  const type = m[1].toLowerCase().replace("jpeg", "jpg") as "png" | "jpg" | "gif" | "bmp";
  return new ImageRun({ type, data, transformation: { width: w, height: h } });
}

/** Inline content of an element → text runs. */
function runs(node: Node, fmt: Fmt, out: ParagraphChild[]) {
  if (node.nodeType === Node.TEXT_NODE) {
    const t = (node.textContent ?? "").replace(/\s+/g, " ");
    if (t) out.push(new TextRun({ text: t, bold: fmt.bold, italics: fmt.italics, strike: fmt.strike, underline: fmt.underline ? {} : undefined }));
    return;
  }
  if (!(node instanceof HTMLElement)) return;
  const tag = node.tagName;
  if (tag === "BR") { out.push(new TextRun({ text: "", break: 1 })); return; }
  if (tag === "IMG") { const r = image(node as HTMLImageElement); if (r) out.push(r); return; }
  const f: Fmt = { ...fmt };
  if (tag === "B" || tag === "STRONG" || +node.style.fontWeight >= 600 || node.style.fontWeight === "bold") f.bold = true;
  if (tag === "I" || tag === "EM" || node.style.fontStyle === "italic") f.italics = true;
  if (tag === "U" || node.style.textDecoration.includes("underline")) f.underline = true;
  if (tag === "S" || tag === "STRIKE" || tag === "DEL") f.strike = true;
  if (tag === "A" && (node as HTMLAnchorElement).href) {
    const kids: ParagraphChild[] = [];
    node.childNodes.forEach((c) => runs(c, f, kids));
    out.push(new ExternalHyperlink({ link: (node as HTMLAnchorElement).href, children: kids.filter((k): k is TextRun => k instanceof TextRun) }));
    return;
  }
  node.childNodes.forEach((c) => runs(c, f, out));
}

function para(el: HTMLElement, extra: Partial<ConstructorParameters<typeof Paragraph>[0] & object> = {}) {
  const children: ParagraphChild[] = [];
  el.childNodes.forEach((c) => {
    if (c instanceof HTMLElement && BLOCK.has(c.tagName)) return; // nested blocks handled by caller
    runs(c, {}, children);
  });
  return new Paragraph({ children, alignment: align(el), heading: HEADINGS[el.tagName], ...extra });
}

let olInstance = 0;

function blocks(el: Element, out: Block[], list?: { ordered: boolean; level: number; instance: number }) {
  // Collect loose inline content between block children into paragraphs.
  let inline: Node[] = [];
  const flush = () => {
    if (!inline.length) return;
    const children: ParagraphChild[] = [];
    inline.forEach((n) => runs(n, {}, children));
    if (children.length && inline.some((n) => (n.textContent ?? "").trim() || n.nodeName === "IMG")) out.push(new Paragraph({ children }));
    inline = [];
  };
  el.childNodes.forEach((n) => {
    if (!(n instanceof HTMLElement) || !BLOCK.has(n.tagName)) { inline.push(n); return; }
    flush();
    const tag = n.tagName;
    if (tag === "UL" || tag === "OL") {
      const ordered = tag === "OL";
      const level = list ? list.level + 1 : 0;
      blocks(n, out, { ordered, level, instance: ordered && !list ? ++olInstance : list?.instance ?? 0 });
    } else if (tag === "LI") {
      const l = list ?? { ordered: false, level: 0, instance: 0 };
      out.push(para(n, l.ordered ? { numbering: { reference: "celeste-ol", level: Math.min(l.level, 8), instance: l.instance } } : { bullet: { level: Math.min(l.level, 8) } }));
      n.querySelectorAll(":scope > ul, :scope > ol").forEach((sub) =>
        blocks({ childNodes: [sub] } as unknown as Element, out, l));
    } else if (tag === "TABLE") {
      const rows = Array.from(n.querySelectorAll("tr")).filter((tr) => tr.closest("table") === n);
      if (!rows.length) return;
      out.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: rows.map((tr) => new TableRow({
          children: Array.from(tr.children).map((td) => {
            const inner: Block[] = [];
            blocks(td, inner);
            return new TableCell({
              children: inner.length ? inner : [new Paragraph("")],
              columnSpan: (td as HTMLTableCellElement).colSpan > 1 ? (td as HTMLTableCellElement).colSpan : undefined,
            });
          }),
        })),
      }));
    } else if (tag === "HR") {
      out.push(new Paragraph({ thematicBreak: true, children: [] }));
    } else if (tag === "DIV" || tag === "BLOCKQUOTE") {
      if (Array.from(n.children).some((c) => BLOCK.has(c.tagName))) blocks(n, out, list);
      else out.push(para(n, tag === "BLOCKQUOTE" ? { indent: { left: 720 } } : {}));
    } else if (tag === "PRE") {
      const lines = (n.textContent ?? "").split("\n");
      out.push(new Paragraph({ children: lines.map((t, i) => new TextRun({ text: t, font: "Consolas", break: i ? 1 : undefined })) }));
    } else {
      out.push(para(n));
    }
  });
  flush();
}

/** Converts the editor's HTML into a .docx file. */
export async function htmlToDocx(root: HTMLElement): Promise<ArrayBuffer> {
  olInstance = 0;
  const children: Block[] = [];
  blocks(root, children);
  const doc = new Document({
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    numbering: {
      config: [{
        reference: "celeste-ol",
        levels: Array.from({ length: 9 }, (_, level) => ({
          level,
          format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][level % 3],
          text: `%${level + 1}.`,
          alignment: AlignmentType.START,
          style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
        })),
      }],
    },
    sections: [{ children: children.length ? children : [new Paragraph("")] }],
  });
  return (await Packer.toBlob(doc)).arrayBuffer();
}
