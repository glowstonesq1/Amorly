import type { SVGProps } from "react";
import type { CompanionKind, TileKind } from "@amorly/engine";
import type { WeatherKind } from "@/lib/weather";

type P = SVGProps<SVGSVGElement>;
const base = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export const ChoiceGlyph = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 21v-8M12 13c0-3-5-3-5-7M12 13c0-3 5-3 5-7" />
    <path d="M5 8l2-2 2 2M15 8l2-2 2 2" />
  </svg>
);
export const MomentGlyph = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 6.5C4 5.1 5.1 4 6.5 4h11C18.9 4 20 5.1 20 6.5v7c0 1.4-1.1 2.5-2.5 2.5H11l-4 3.5V16h-.5C5.1 16 4 14.9 4 13.5z" />
    <path d="M8.5 9.5h7M8.5 12h4" />
  </svg>
);
export const MilestoneGlyph = (p: P) => (
  <svg {...base} {...p}>
    <path d="M6 21V4M6 5h11l-2.5 3.5L17 12H6" />
  </svg>
);
export const CompanionGlyph = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="6.5" cy="10" r="1.8" />
    <circle cx="11" cy="6.5" r="1.8" />
    <circle cx="16.5" cy="7.5" r="1.8" />
    <circle cx="19" cy="12.5" r="1.6" />
    <path d="M7.5 18.5c0-3 2.4-5.5 5-5.5s5 2 5 4.5c0 2-2 2.5-3.6 2.3-1.5-.2-1.9-.7-3.4-.7s-2.1.9-2.9.9c-.7 0-.1-.8-.1-1.5z" />
  </svg>
);
export const StartGlyph = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
  </svg>
);
export const HeartGlyph = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
  </svg>
);
export const PenGlyph = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19z" />
  </svg>
);
export const CameraGlyph = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 8h3l1.5-2h7L17 8h3v11H4z" />
    <circle cx="12" cy="13.5" r="3.2" />
  </svg>
);
export const NoteGlyph = (p: P) => (
  <svg {...base} {...p}>
    <path d="M9 18V6l10-2v12" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="16.5" cy="16" r="2.5" />
  </svg>
);
export const BookGlyph = (p: P) => (
  <svg {...base} {...p}>
    <path d="M5 4h8a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM16 7h3v13h-3" />
  </svg>
);
export const GearGlyph = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
  </svg>
);
export const RoadGlyph = (p: P) => (
  <svg {...base} {...p}>
    <path d="M7 21c0-4 10-4 10-8S7 9 7 5.5c0-1.5 1-2.5 2.5-2.5" />
    <path d="M5 21h4M15 21h4" />
  </svg>
);

export const TILE_GLYPH: Record<TileKind | "start", (p: P) => React.JSX.Element> = {
  choice: ChoiceGlyph,
  moment: MomentGlyph,
  milestone: MilestoneGlyph,
  companion: CompanionGlyph,
  start: StartGlyph,
};

export function Weather({ kind, isDay, ...p }: P & { kind: WeatherKind; isDay: boolean }) {
  switch (kind) {
    case "clear":
      return isDay ? (
        <svg {...base} {...p}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" />
        </svg>
      ) : (
        <svg {...base} {...p}>
          <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" />
        </svg>
      );
    case "partly":
      return (
        <svg {...base} {...p}>
          <circle cx="9" cy="9" r="3" />
          <path d="M9 3v1.5M3 9h1.5M4.8 4.8l1 1" />
          <path d="M8 19h9a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 8 13.5 2.8 2.8 0 0 0 8 19z" />
        </svg>
      );
    case "fog":
      return (
        <svg {...base} {...p}>
          <path d="M4 9h16M6 13h13M4 17h12" />
        </svg>
      );
    case "rain":
      return (
        <svg {...base} {...p}>
          <path d="M7 15h9.5a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 7.5 9.5 2.8 2.8 0 0 0 7 15z" />
          <path d="M9 18l-1 2M13 18l-1 2M17 18l-1 2" />
        </svg>
      );
    case "snow":
      return (
        <svg {...base} {...p}>
          <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
        </svg>
      );
    case "storm":
      return (
        <svg {...base} {...p}>
          <path d="M7 14h9.5a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 7.5 8.5 2.8 2.8 0 0 0 7 14z" />
          <path d="M12 14l-2 4h3l-2 4" />
        </svg>
      );
    default:
      return (
        <svg {...base} {...p}>
          <path d="M7 18h10a4 4 0 0 0 .4-8A5.5 5.5 0 0 0 7 11.5 3.3 3.3 0 0 0 7 18z" />
        </svg>
      );
  }
}

/** Small friendly Companion drawings. Filled, so they read at 48px. */
export function CompanionArt({ kind, size = 64 }: { kind: CompanionKind; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 64 64", "aria-hidden": true } as const;
  const ink = "var(--ink)";
  switch (kind) {
    case "cat":
      return (
        <svg {...common}>
          <path d="M12 26 14 8l12 9h12l12-9 2 18v10c0 10-9 18-20 18S12 46 12 36z" fill="var(--p1)" stroke={ink} strokeWidth="2.5" strokeLinejoin="round" />
          <circle cx="25" cy="33" r="2.4" fill={ink} />
          <circle cx="39" cy="33" r="2.4" fill={ink} />
          <path d="M29.5 39h5l-2.5 3zM32 42c0 3-4 3-5 1M32 42c0 3 4 3 5 1" stroke={ink} strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
      );
    case "dog":
      return (
        <svg {...common}>
          <path d="M16 20c-6 0-9 8-8 18 1 5 6 6 8 2z" fill="var(--p0)" stroke={ink} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M48 20c6 0 9 8 8 18-1 5-6 6-8 2z" fill="var(--p0)" stroke={ink} strokeWidth="2.5" strokeLinejoin="round" />
          <ellipse cx="32" cy="34" rx="17" ry="19" fill="var(--paper-2)" stroke={ink} strokeWidth="2.5" />
          <circle cx="25" cy="30" r="2.4" fill={ink} />
          <circle cx="39" cy="30" r="2.4" fill={ink} />
          <ellipse cx="32" cy="38" rx="4" ry="3" fill={ink} />
          <path d="M32 41v3M28 45c2 2 6 2 8 0" stroke={ink} strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
      );
    case "baby":
      return (
        <svg {...common}>
          <circle cx="32" cy="34" r="19" fill="var(--paper-2)" stroke={ink} strokeWidth="2.5" />
          <path d="M32 15c-4-4 0-8 4-6" stroke={ink} strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <circle cx="25" cy="33" r="2.2" fill={ink} />
          <circle cx="39" cy="33" r="2.2" fill={ink} />
          <circle cx="21" cy="40" r="3" fill="var(--p0)" opacity=".35" />
          <circle cx="43" cy="40" r="3" fill="var(--p0)" opacity=".35" />
          <path d="M28 42c2.5 3 5.5 3 8 0" stroke={ink} strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
      );
    case "plant":
      return (
        <svg {...common}>
          <path d="M20 44h24l-3 14H23z" fill="var(--p0)" stroke={ink} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M32 44V26" stroke={ink} strokeWidth="2.5" strokeLinecap="round" />
          <path d="M32 32C22 32 16 26 16 18c9 0 16 4 16 14z" fill="var(--leaf)" stroke={ink} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M32 28c0-8 5-13 14-13 0 8-5 13-14 13z" fill="var(--leaf)" stroke={ink} strokeWidth="2.5" strokeLinejoin="round" />
        </svg>
      );
  }
}

export const CalendarGlyph = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
    <path d="M8 14h2M14 14h2M8 17h2" />
  </svg>
);
export const MoonGlyph = (p: P) => (
  <svg {...base} {...p}>
    <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" />
  </svg>
);
export const SunGlyph = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
  </svg>
);
