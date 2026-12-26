import type { BrandFontPreset, BrandKitConfig, ThemeId } from "../ir/types";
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
  glowNegative: string;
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

export interface FontPresetStacks {
  fontDisplay: string;
  fontBody: string;
  fontMono: string;
}

export const FONT_PRESETS: Record<BrandFontPreset, FontPresetStacks> = {
  "modern-sans": {
    fontDisplay: FONT_DISPLAY,
    fontBody: FONT_SANS,
    fontMono: FONT_MONO,
  },
  "tech-mono": {
    fontDisplay:
      '"Space Grotesk", "JetBrains Mono", "Noto Sans SC", system-ui, sans-serif',
    fontBody:
      '"Space Grotesk", "Noto Sans SC", system-ui, -apple-system, sans-serif',
    fontMono:
      '"JetBrains Mono", "Noto Sans SC", ui-monospace, monospace',
  },
  "editorial-serif": {
    fontDisplay:
      '"Noto Serif", "Noto Serif CJK SC", "Source Han Serif SC", "Noto Sans SC", Georgia, serif',
    fontBody:
      '"Noto Serif", "Noto Sans SC", system-ui, -apple-system, sans-serif',
    fontMono: FONT_MONO,
  },
};

export function getFontPresetStacks(preset?: BrandFontPreset): FontPresetStacks {
  if (preset && preset in FONT_PRESETS) {
    return FONT_PRESETS[preset];
  }
  return FONT_PRESETS["modern-sans"];
}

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
    glowNegative: "rgba(255, 180, 171, 0.14)",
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
    glowNegative: "rgba(220, 38, 38, 0.09)",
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
    glowNegative: "rgba(185, 28, 28, 0.09)",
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

interface RgbColor {
  r: number;
  g: number;
  b: number;
  hex: string;
}

const WHITE_RGB: RgbColor = { r: 255, g: 255, b: 255, hex: "#FFFFFF" };
const DARK_INK_RGB: RgbColor = { r: 15, g: 23, b: 42, hex: "#0F172A" };

export function parseHexColor(input?: string): RgbColor | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(trimmed)) return null;
  const r = Number.parseInt(trimmed.slice(1, 3), 16);
  const g = Number.parseInt(trimmed.slice(3, 5), 16);
  const b = Number.parseInt(trimmed.slice(5, 7), 16);
  return { r, g, b, hex: trimmed.toUpperCase() };
}

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function mixRgb(a: RgbColor, b: RgbColor, weightA: number): RgbColor {
  const wA = Math.max(0, Math.min(1, weightA));
  const wB = 1 - wA;
  const r = Math.round(a.r * wA + b.r * wB);
  const g = Math.round(a.g * wA + b.g * wB);
  const bl = Math.round(a.b * wA + b.b * wB);
  return { r, g, b: bl, hex: rgbToHex(r, g, bl) };
}

function rgbaString(rgb: RgbColor, alpha: number): string {
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

export function relativeLuminance(rgb: Pick<RgbColor, "r" | "g" | "b">): number {
  const linear = [rgb.r, rgb.g, rgb.b].map((ch) => {
    const s = ch / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

export function contrastRatio(
  a: Pick<RgbColor, "r" | "g" | "b">,
  b: Pick<RgbColor, "r" | "g" | "b">,
): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function ensureContrastWithBackground(
  fg: RgbColor,
  bg: RgbColor,
  isDark: boolean,
  minRatio: number,
  initialWeightTowardTarget = 0,
): RgbColor {
  const target = isDark ? WHITE_RGB : DARK_INK_RGB;
  let candidate =
    initialWeightTowardTarget > 0
      ? mixRgb(fg, target, 1 - initialWeightTowardTarget)
      : fg;

  if (contrastRatio(candidate, bg) >= minRatio) {
    return candidate;
  }

  for (let step = 1; step <= 10; step++) {
    const mixWeight = Math.min(
      1,
      initialWeightTowardTarget + (1 - initialWeightTowardTarget) * (step / 10),
    );
    candidate = mixRgb(fg, target, 1 - mixWeight);
    if (contrastRatio(candidate, bg) >= minRatio) {
      return candidate;
    }
  }

  return candidate;
}

export function getThemeTokens(
  themeId: ThemeId,
  brandKit?: BrandKitConfig,
): ThemeTokens {
  const base = THEMES[themeId] ?? THEMES["tech-dark"];
  if (!brandKit) return base;

  const rawCanvas = parseHexColor(brandKit.canvasColor);
  const baseTextPrimary = parseHexColor(base.textPrimary) ?? DARK_INK_RGB;
  let bgCanvas = base.bgCanvas;
  if (rawCanvas) {
    const lum = relativeLuminance(rawCanvas);
    const textContrast = contrastRatio(rawCanvas, baseTextPrimary);
    const isValidDarkCanvas = base.isDark && lum <= 0.18 && textContrast >= 4.5;
    const isValidLightCanvas = !base.isDark && lum >= 0.55 && textContrast >= 4.5;
    if (isValidDarkCanvas || isValidLightCanvas) {
      bgCanvas = rawCanvas.hex;
    }
  }

  const rawPrimary = parseHexColor(brandKit.primaryColor);
  const rawSecondary = parseHexColor(brandKit.secondaryColor);
  const isCnFinance = brandKit.financeColorScheme === "cn";
  const hasFontOverride = Boolean(
    brandKit.fontPreset &&
      brandKit.fontPreset !== "modern-sans" &&
      brandKit.fontPreset in FONT_PRESETS,
  );
  if (
    !rawPrimary &&
    !rawSecondary &&
    bgCanvas === base.bgCanvas &&
    !hasFontOverride &&
    !isCnFinance
  ) {
    return base;
  }

  const fontStacks = hasFontOverride
    ? getFontPresetStacks(brandKit.fontPreset)
    : {
        fontDisplay: base.fontDisplay,
        fontBody: base.fontBody,
        fontMono: base.fontMono,
      };

  const bgCanvasRgb = parseHexColor(bgCanvas)!;
  const bgSurfaceRgb = parseHexColor(base.bgSurface) ?? bgCanvasRgb;

  let accentPrimary = base.accentPrimary;
  let accentPrimaryLight = base.accentPrimaryLight;
  let highlightFill = base.highlightFill;
  let glowPrimary = base.glowPrimary;
  let borderStrong = base.borderStrong;
  let dotColor = base.dotColor;

  if (rawPrimary) {
    const safePrimary = ensureContrastWithBackground(
      rawPrimary,
      bgCanvasRgb,
      base.isDark,
      3.0,
    );
    const safePrimaryLight = ensureContrastWithBackground(
      safePrimary,
      bgSurfaceRgb,
      base.isDark,
      4.5,
      base.isDark ? 0.42 : 0.24,
    );
    accentPrimary = safePrimary.hex;
    accentPrimaryLight = safePrimaryLight.hex;
    highlightFill = rgbaString(safePrimary, base.isDark ? 0.2 : 0.14);
    glowPrimary = rgbaString(safePrimary, base.isDark ? 0.14 : 0.09);
    borderStrong = rgbaString(safePrimary, base.isDark ? 0.55 : 0.48);
    dotColor = rgbaString(safePrimary, 0.09);
  }

  let accentSecondary = base.accentSecondary;
  let accentSecondaryLight = base.accentSecondaryLight;
  let glowSecondary = base.glowSecondary;

  if (rawSecondary) {
    const safeSecondary = ensureContrastWithBackground(
      rawSecondary,
      bgCanvasRgb,
      base.isDark,
      3.0,
    );
    const safeSecondaryLight = ensureContrastWithBackground(
      safeSecondary,
      bgSurfaceRgb,
      base.isDark,
      4.5,
      base.isDark ? 0.42 : 0.24,
    );
    accentSecondary = safeSecondary.hex;
    accentSecondaryLight = safeSecondaryLight.hex;
    glowSecondary = rgbaString(safeSecondary, base.isDark ? 0.12 : 0.08);
  }

  const titleGradient =
    rawPrimary || rawSecondary
      ? `linear-gradient(90deg, ${accentPrimary} 0%, ${accentPrimaryLight} 55%, ${accentSecondaryLight} 100%)`
      : base.titleGradient;

  const polarityOverrides = isCnFinance
    ? base.id === "tech-dark"
      ? {
          accentPositive: "#F87171",
          accentNegative: "#34D399",
          glowPositive: "rgba(248, 113, 113, 0.14)",
          glowNegative: "rgba(52, 211, 153, 0.12)",
        }
      : base.id === "editorial"
        ? {
            accentPositive: "#B91C1C",
            accentNegative: "#15803D",
            glowPositive: "rgba(185, 28, 28, 0.09)",
            glowNegative: "rgba(21, 128, 61, 0.08)",
          }
        : {
            accentPositive: "#DC2626",
            accentNegative: "#047857",
            glowPositive: "rgba(220, 38, 38, 0.09)",
            glowNegative: "rgba(4, 120, 87, 0.09)",
          }
    : {};

  return {
    ...base,
    bgCanvas,
    accentPrimary,
    accentPrimaryLight,
    accentSecondary,
    accentSecondaryLight,
    ...polarityOverrides,
    highlightFill,
    glowPrimary,
    glowSecondary,
    borderStrong,
    dotColor,
    titleGradient,
    ...fontStacks,
  };
}
