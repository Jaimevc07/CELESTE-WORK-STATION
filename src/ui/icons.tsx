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
