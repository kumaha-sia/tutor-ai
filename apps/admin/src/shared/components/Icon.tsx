const ICONS: Record<string, string[]> = {
  chart: ["M4 20V10M10 20V4M16 20v-7M22 20H2"],
  grid: ["M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"],
  users: [
    "M16 19c0-2.2-1.8-4-4-4s-4 1.8-4 4",
    "M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
    "M19 19c0-1.9-1.2-3.4-3-3.9M17.5 4.6a3.5 3.5 0 0 1 0 6.8",
  ],
  mic: ["M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z", "M5 11a7 7 0 0 0 14 0M12 18v3"],
  spark: [
    "M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z",
    "M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  ],
  book: [
    "M5 4h13a1 1 0 0 1 1 1v15H6a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1z",
    "M4 18a2 2 0 0 1 2-2h13",
    "M8 8h7",
  ],
  scroll: ["M7 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7z", "M7 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2", "M10 9h6M10 13h6"],
  headset: [
    "M4 13a8 8 0 0 1 16 0",
    "M4 13v3a2 2 0 0 0 2 2h1v-7H6a2 2 0 0 0-2 2zM20 13v3a2 2 0 0 1-2 2h-1v-7h1a2 2 0 0 1 2 2z",
    "M17 18v1a3 3 0 0 1-3 3h-2",
  ],
  search: ["M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12z", "M16 16l5 5"],
  calendar: [
    "M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z",
    "M4 10h16M8 3v4M16 3v4",
  ],
  plus: ["M12 5v14M5 12h14"],
  logout: ["M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3", "M10 8l-4 4 4 4M6 12h11"],
  crown: ["M4 18h16M4 18L3 8l6 4 3-7 3 7 6-4-1 10z"],
  dollar: [
    "M12 3v18M16.5 6.5c-.8-1.2-2.4-2-4.5-2-2.8 0-4.5 1.4-4.5 3.2 0 4.6 9.4 2.6 9.4 7 0 1.9-2 3.3-4.9 3.3-2.2 0-4-.9-4.8-2.3",
  ],
  warn: ["M12 4L2.5 20h19z", "M12 10v5M12 17.8h.01"],
  refresh: ["M20 12a8 8 0 1 1-2.3-5.6M20 3v5h-5"],
  shield: [
    "M12 3l7 2.8V11c0 4.6-3 8.6-7 10-4-1.4-7-5.4-7-10V5.8z",
    "M9 11.8l2.2 2.2L15.5 9.5",
  ],
  key: [
    "M14 10a4.5 4.5 0 1 0 4.5 4.5c-.5 0-1-.1-1.4-.3L21 18v3h-3v-3h-3v-3l-1.2-1.2c.1-.4.2-.9.2-1.3",
    "M14 10h.01",
  ],
};

export type IconName = keyof typeof ICONS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {(ICONS[name] ?? []).map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

export function Logo() {
  return (
    <div className="logo">
      <div className="logo-mark">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H9l-5 4z" fill="rgba(255,255,255,.22)" />
          <path d="M8 9v4" />
          <path d="M12 7v8" />
          <path d="M16 10v2" />
        </svg>
      </div>
      <div>
        <div className="logo-name">LERIVO</div>
        <div className="logo-sub">AI ENGLISH</div>
      </div>
      <span className="logo-dot" />
    </div>
  );
}
