import type { ThemeId } from "../ir/types";
import {
  DEFAULT_DARK_SCENE_THEME,
  DEFAULT_LIGHT_SCENE_THEME,
  type SceneTheme,
} from "./scene-theme";

export type ShikiThemeName = "github-dark" | "github-light" | "vitesse-light";
export type MermaidThemeName = "dark" | "neutral" | "base";

export interface ThemeTokens {
  id: ThemeId;
  isDark: boolean;
  bgCanvas: string;
  bgSurface: string;
  bgElevated: string;
  bgCode: string;
  bgBadge: string;
  borderSubtle: string;
  borderStrong: string;
  textHeading: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accentPrimary: string;
  accentPrimaryLight: string;
  accentSecondary: string;
  accentSecondaryLight: string;
  accentPositive: string;
  accentNegative: string;
  highlightFill: string;
  strokeEmphasis: string;
  titleGradient: string;
  glowPrimary: string;
  glowSecondary: string;
  glowPositive: string;
  gridColor: string;
  dotColor: string;
  codeTheme: ShikiThemeName;
  mermaidTheme: MermaidThemeName;
  fontDisplay: string;
  fontBody: string;
  fontMono: string;
  sceneTheme: SceneTheme;
}

const FONT_DISPLAY =
  '"Red Hat Display", "Noto Sans SC", system-ui, -apple-system, sans-serif';
const FONT_SANS =
  '"Instrument Sans", "Noto Sans SC", system-ui, -apple-system, sans-serif';
const FONT_MONO =
  '"Geist Mono", "JetBrains Mono", "Noto Sans SC", ui-monospace, monospace';

export const THEMES: Record<ThemeId, ThemeTokens> = {
  "tech-dark": {
    id: "tech-dark",
    isDark: true,
    bgCanvas: "#031427",
    bgSurface: "#0B1C30",
    bgElevated: "#102034",
    bgCode: "#000F21",
    bgBadge: "#1B2B3F",
    borderSubtle: "rgba(56, 72, 93, 0.65)",
    borderStrong: "rgba(56, 189, 248, 0.55)",
    textHeading: "#EAF1FF",
    textPrimary: "#D3E4FE",
    textSecondary: "#9CACC5",
    textMuted: "#68788F",
    accentPrimary: "#38BDF8",
    accentPrimaryLight: "#8ED5FF",
    accentSecondary: "#818CF8",
    accentSecondaryLight: "#BDC2FF",
    accentPositive: "#4EE6AA",
    accentNegative: "#FFB4AB",
    highlightFill: "rgba(56, 189, 248, 0.20)",
    strokeEmphasis: "#4EE6AA",
    titleGradient: "linear-gradient(90deg, #38BDF8 0%, #8ED5FF 50%, #BDC2FF 100%)",
    glowPrimary: "rgba(56, 189, 248, 0.14)",
    glowSecondary: "rgba(129, 140, 248, 0.12)",
    glowPositive: "rgba(78, 230, 170, 0.10)",
    gridColor: "rgba(142, 213, 255, 0.05)",
    dotColor: "rgba(142, 213, 255, 0.09)",
    codeTheme: "github-dark",
    mermaidTheme: "dark",
    fontDisplay: FONT_DISPLAY,
    fontBody: FONT_SANS,
    fontMono: FONT_MONO,
    sceneTheme: DEFAULT_DARK_SCENE_THEME,
  },
  "clean-light": {
    id: "clean-light",
    isDark: false,
    bgCanvas: "#F8FAFC",
    bgSurface: "#FFFFFF",
    bgElevated: "#EEF4FF",
    bgCode: "#F1F5F9",
    bgBadge: "#E2E8F0",
    borderSubtle: "rgba(15, 23, 42, 0.11)",
    borderStrong: "rgba(37, 99, 235, 0.48)",
    textHeading: "#0F172A",
    textPrimary: "#1E293B",
    textSecondary: "#475569",
    textMuted: "#64748B",
    accentPrimary: "#2563EB",
    accentPrimaryLight: "#1D4ED8",
    accentSecondary: "#6366F1",
    accentSecondaryLight: "#4F46E5",
    accentPositive: "#059669",
    accentNegative: "#DC2626",
    highlightFill: "rgba(37, 99, 235, 0.14)",
    strokeEmphasis: "#EA580C",
    titleGradient: "linear-gradient(90deg, #2563EB 0%, #0EA5E9 55%, #6366F1 100%)",
    glowPrimary: "rgba(37, 99, 235, 0.09)",
    glowSecondary: "rgba(99, 102, 241, 0.08)",
    glowPositive: "rgba(5, 150, 105, 0.08)",
    gridColor: "rgba(15, 23, 42, 0.04)",
    dotColor: "rgba(37, 99, 235, 0.09)",
    codeTheme: "github-light",
    mermaidTheme: "neutral",
    fontDisplay: FONT_DISPLAY,
    fontBody: FONT_SANS,
    fontMono: FONT_MONO,
    sceneTheme: DEFAULT_LIGHT_SCENE_THEME,
  },
  editorial: {
    id: "editorial",
    isDark: false,
    bgCanvas: "#F6F2EA",
    bgSurface: "#FFFDF8",
    bgElevated: "#F1E8DA",
    bgCode: "#F5EFE4",
    bgBadge: "#E8DEC9",
    borderSubtle: "rgba(41, 37, 36, 0.14)",
    borderStrong: "rgba(194, 65, 12, 0.45)",
    textHeading: "#1C1917",
    textPrimary: "#292524",
    textSecondary: "#57534E",
    textMuted: "#78716C",
    accentPrimary: "#C2410C",
    accentPrimaryLight: "#9A3412",
    accentSecondary: "#B45309",
    accentSecondaryLight: "#92400E",
    accentPositive: "#15803D",
    accentNegative: "#B91C1C",
    highlightFill: "rgba(251, 146, 60, 0.28)",
    strokeEmphasis: "#B45309",
    titleGradient: "linear-gradient(90deg, #C2410C 0%, #EA580C 55%, #B45309 100%)",
    glowPrimary: "rgba(194, 65, 12, 0.08)",
    glowSecondary: "rgba(180, 83, 9, 0.07)",
    glowPositive: "rgba(21, 128, 61, 0.07)",
    gridColor: "rgba(41, 37, 36, 0.045)",
    dotColor: "rgba(194, 65, 12, 0.09)",
    codeTheme: "vitesse-light",
    mermaidTheme: "base",
    fontDisplay: FONT_DISPLAY,
    fontBody: FONT_SANS,
    fontMono: FONT_MONO,
    sceneTheme: DEFAULT_LIGHT_SCENE_THEME,
  },
};

export function getThemeTokens(themeId: ThemeId): ThemeTokens {
  return THEMES[themeId] ?? THEMES["tech-dark"];
}
