import type { ThemeId } from "../ir/types";

export type ShikiThemeName = "github-dark" | "github-light" | "vitesse-light";
export type MermaidThemeName = "dark" | "neutral" | "base";

export interface ThemeTokens {
  id: ThemeId;
  bgCanvas: string;
  bgSurface: string;
  bgElevated: string;
  borderSubtle: string;
  textPrimary: string;
  textSecondary: string;
  accentPrimary: string;
  accentPositive: string;
  accentNegative: string;
  highlightFill: string;
  strokeEmphasis: string;
  codeTheme: ShikiThemeName;
  mermaidTheme: MermaidThemeName;
  fontDisplay: string;
  fontBody: string;
  fontMono: string;
}

const FONT_SANS = '"Noto Sans SC", system-ui, -apple-system, sans-serif';
const FONT_MONO = '"JetBrains Mono", "Noto Sans SC", ui-monospace, monospace';

export const THEMES: Record<ThemeId, ThemeTokens> = {
  "tech-dark": {
    id: "tech-dark",
    bgCanvas: "#0B1020",
    bgSurface: "#131B33",
    bgElevated: "#1C2747",
    borderSubtle: "rgba(148,163,184,0.22)",
    textPrimary: "#F1F5F9",
    textSecondary: "#94A3B8",
    accentPrimary: "#38BDF8",
    accentPositive: "#34D399",
    accentNegative: "#FB7185",
    highlightFill: "rgba(56,189,248,0.28)",
    strokeEmphasis: "#FACC15",
    codeTheme: "github-dark",
    mermaidTheme: "dark",
    fontDisplay: FONT_SANS,
    fontBody: FONT_SANS,
    fontMono: FONT_MONO,
  },
  "clean-light": {
    id: "clean-light",
    bgCanvas: "#F8FAFC",
    bgSurface: "#FFFFFF",
    bgElevated: "#EEF2F7",
    borderSubtle: "rgba(15,23,42,0.10)",
    textPrimary: "#0F172A",
    textSecondary: "#475569",
    accentPrimary: "#2563EB",
    accentPositive: "#059669",
    accentNegative: "#DC2626",
    highlightFill: "rgba(250,204,21,0.45)",
    strokeEmphasis: "#EA580C",
    codeTheme: "github-light",
    mermaidTheme: "neutral",
    fontDisplay: FONT_SANS,
    fontBody: FONT_SANS,
    fontMono: FONT_MONO,
  },
  editorial: {
    id: "editorial",
    bgCanvas: "#F6F2EA",
    bgSurface: "#FFFDF8",
    bgElevated: "#ECE5D8",
    borderSubtle: "rgba(41,37,36,0.14)",
    textPrimary: "#1C1917",
    textSecondary: "#57534E",
    accentPrimary: "#C2410C",
    accentPositive: "#15803D",
    accentNegative: "#B91C1C",
    highlightFill: "rgba(251,146,60,0.34)",
    strokeEmphasis: "#B45309",
    codeTheme: "vitesse-light",
    mermaidTheme: "base",
    fontDisplay: FONT_SANS,
    fontBody: FONT_SANS,
    fontMono: FONT_MONO,
  },
};

export function getThemeTokens(themeId: ThemeId): ThemeTokens {
  return THEMES[themeId] ?? THEMES["tech-dark"];
}
