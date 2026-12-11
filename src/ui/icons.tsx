/** Small stroke icons (16px, currentColor). */
const base = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const IconChatPlus = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M20 12.5a7.5 7.5 0 0 1-11.1 6.6L4 20l1-4.4A7.5 7.5 0 1 1 20 12.5Z" />
    <path d="M12.5 9.5v6M9.5 12.5h6" />
  </svg>
);

export const IconPencil = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 14} height={p.size ?? 14}>
    <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" />
    <path d="M13.5 6.5l4 4" />
  </svg>
);

export const IconTerminal = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <rect x="3" y="4.5" width="18" height="15" rx="3" />
    <path d="M7.5 10l3 2.5-3 2.5M13 15.5h4" />
  </svg>
);

export const IconFile = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8Z" />
    <path d="M14 3.5V8h4.5M9 13h6M9 16.5h4" />
  </svg>
);

export const IconChat = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M20 12a8 8 0 0 1-11.8 7L4 20l1-4.2A8 8 0 1 1 20 12Z" />
  </svg>
);

/** Permission mode icons. */
export const IconAsk = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 15} height={p.size ?? 15}>
    <path d="M12 3.5 5 6.5v5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9v-5Z" />
    <path d="M10 10a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.2v.5M12 16.2v.1" />
  </svg>
);
export const IconAutoEdit = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 15} height={p.size ?? 15}>
    <path d="M4 20h4L18.5 9.5a2.5 2.5 0 0 0-3.5-3.5L4.5 16.5 4 20Z" />
    <path d="M14.5 20.5 16.5 22.5 21 18" />
  </svg>
);
export const IconPlan = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 15} height={p.size ?? 15}>
    <rect x="5" y="4" width="14" height="17" rx="2.5" />
    <path d="M9 4V3h6v1M8.5 10h7M8.5 13.5h7M8.5 17h4" />
  </svg>
);
export const IconBypass = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 15} height={p.size ?? 15}>
    <path d="M13 3 5 13.5h6L10 21l8-10.5h-6Z" />
  </svg>
);

export const IconFolder = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M3.5 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />
  </svg>
);

export const IconSearch = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4 4" />
  </svg>
);

export const IconGit = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <circle cx="6.5" cy="6" r="2.2" />
    <circle cx="6.5" cy="18" r="2.2" />
    <circle cx="17.5" cy="9" r="2.2" />
    <path d="M6.5 8.2v7.6M17.5 11.2c0 3.3-4 3.3-9.2 5.2" />
  </svg>
);

export const IconHome = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M4 11l8-6.5 8 6.5M6 9.5V19h12V9.5" />
  </svg>
);

export const IconGoto = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-10Z" />
    <path d="M14 3.5v5h5" />
    <circle cx="11.5" cy="14" r="2.5" />
    <path d="M13.3 15.8l1.8 1.8" />
  </svg>
);

/** Sidebar toggle: a panel with its left column; `open` points the chevron inward. */
export const IconSidebar = (p: { size?: number; open?: boolean }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <path d="M9 4.5v15" />
    <path d={p.open ? "M15.5 10l-2 2 2 2" : "M13.5 10l2 2-2 2"} />
  </svg>
);

export const IconSplit = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <path d="M9.2 4.5v15M14.8 4.5v15" />
  </svg>
);

export const IconGear = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
  </svg>
);

export const IconHistory = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
    <path d="M12 7v5l3 2" />
  </svg>
);

export const IconGlobe = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.1 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.1-3.6-8.5s1.2-6.2 3.6-8.5Z" />
  </svg>
);

export const IconNotes = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M6 3.5h9l4 4v13H6z" />
    <path d="M14.5 3.5v4.5h4.5M9 12h7M9 15.5h7M9 19h4" />
  </svg>
);

export const IconFolderOpen = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M3.5 17V7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v1" />
    <path d="M3.5 17l2.3-6a1.6 1.6 0 0 1 1.5-1H20a1 1 0 0 1 .95 1.3l-2 6.4A1.9 1.9 0 0 1 17.1 19H5.5a2 2 0 0 1-2-2Z" />
  </svg>
);

export const IconFolderPlus = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M3.5 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />
    <path d="M12 10.5v5M9.5 13h5" />
  </svg>
);

/** A page with a folded corner and text lines. */
export const IconNote = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M7 3.5h7l4.5 4.5v10.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" />
    <path d="M13.5 3.5V8.5h5M8.5 12.5h7M8.5 16h4.5" />
  </svg>
);

export const IconNotePlus = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M12 20.5H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h7l4.5 4.5V12" />
    <path d="M13.5 3.5V8.5h5M18 15v6M15 18h6" />
  </svg>
);

export const IconImage = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="M20.5 15.5l-4.6-4.6a1.2 1.2 0 0 0-1.7 0L6 19.5" />
  </svg>
);

export const IconTrash = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M4.5 7h15M9.5 7V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v2M6.5 7l.8 11.6a2 2 0 0 0 2 1.9h5.4a2 2 0 0 0 2-1.9L17.5 7M10.5 11v5.5M13.5 11v5.5" />
  </svg>
);

export const IconSend = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <path d="M20.5 3.5 10 14M20.5 3.5l-6.5 17-4-6.5-6.5-4z" />
  </svg>
);

/** Right sidebar toggle (panel on the right edge, filled when open). */
export const IconRightbar = (p: { size?: number; open?: boolean }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <path d="M15 4.5v15" />
    {p.open && <path d="M15 4.5h3a2.5 2.5 0 0 1 2.5 2.5v10a2.5 2.5 0 0 1-2.5 2.5h-3z" fill="currentColor" fillOpacity=".25" />}
  </svg>
);

/** Friendly face for the notes assistant. */
export const IconSmile = (p: { size?: number }) => (
  <svg {...base} width={p.size ?? 16} height={p.size ?? 16}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M8.5 14.2c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2" />
    <path d="M9.2 9.6v.6M14.8 9.6v.6" strokeWidth="2.4" />
  </svg>
);
