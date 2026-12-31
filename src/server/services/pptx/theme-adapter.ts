import { computeFitFontSize } from "../../../remotion/primitives/FitText";
import type {
  BrandFontPreset,
  BrandKitConfig,
  ThemeId,
} from "../../../shared/ir/types";
import {
  getThemeTokens,
  parseHexColor,
  type ShikiThemeName,
} from "../../../shared/theme/tokens";
import { computePptxSlideDimensionsIn } from "./snapshot-exporter";

export interface PptxPalette {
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
  codeTheme: ShikiThemeName;
}

export interface PptxFonts {
  display: string;
  body: string;
  mono: string;
}

export interface NativeSlideMetrics {
  w: number;
  h: number;
  isPortrait: boolean;
  padX: number;
  padTop: number;
  padBottom: number;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function byteToHex(n: number): string {
  return clampByte(n).toString(16).padStart(2, "0").toUpperCase();
}

function parseRgba(
  input: string,
): { r: number; g: number; b: number; a: number } | null {
  const m =
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)$/i.exec(
      input.trim(),
    );
  if (!m) return null;
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] !== undefined ? Math.max(0, Math.min(1, Number(m[4]))) : 1,
  };
}

/**
 * Convert a CSS hex or rgba() color string to a PowerPoint-safe 6-digit uppercase hex (no '#').
 * When rgba() is passed, blends over `bgHex` so borders and fills stay consistent across Office/WPS/Keynote.
 */
export function toHex6(
  color: string | undefined,
  fallbackHex: string,
  bgHex?: string,
): string {
  const safeFallback = fallbackHex.replace(/^#/, "").slice(0, 6).toUpperCase();
  if (!color) return safeFallback;
  const trimmed = color.trim();

  if (/^#?[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.replace(/^#/, "").toUpperCase();
  }
  if (/^#?[0-9a-fA-F]{3}$/.test(trimmed)) {
    const h = trimmed.replace(/^#/, "");
    return `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toUpperCase();
  }

  const rgba = parseRgba(trimmed);
  if (rgba) {
    if (bgHex && rgba.a < 1) {
      const bg = parseHexColor(`#${bgHex.replace(/^#/, "")}`);
      if (bg) {
        const r = rgba.r * rgba.a + bg.r * (1 - rgba.a);
        const g = rgba.g * rgba.a + bg.g * (1 - rgba.a);
        const b = rgba.b * rgba.a + bg.b * (1 - rgba.a);
        return `${byteToHex(r)}${byteToHex(g)}${byteToHex(b)}`;
      }
    }
    return `${byteToHex(rgba.r)}${byteToHex(rgba.g)}${byteToHex(rgba.b)}`;
  }

  return safeFallback;
}

export function blendHex(hexA: string, hexB: string, weightA: number): string {
  const a = parseHexColor(`#${toHex6(hexA, "000000")}`)!;
  const b = parseHexColor(`#${toHex6(hexB, "FFFFFF")}`)!;
  const w = Math.max(0, Math.min(1, weightA));
  return `${byteToHex(a.r * w + b.r * (1 - w))}${byteToHex(a.g * w + b.g * (1 - w))}${byteToHex(a.b * w + b.b * (1 - w))}`;
}

export function rgbaToFill(
  color: string | undefined,
  fallbackHex: string,
): { color: string; transparency?: number } {
  if (color) {
    const rgba = parseRgba(color);
    if (rgba && rgba.a < 1) {
      return {
        color: `${byteToHex(rgba.r)}${byteToHex(rgba.g)}${byteToHex(rgba.b)}`,
        transparency: Math.round((1 - rgba.a) * 100),
      };
    }
  }
  return { color: toHex6(color, fallbackHex) };
}

export function resolvePptxPalette(
  themeId: ThemeId,
  brandKit?: BrandKitConfig,
): PptxPalette {
  const t = getThemeTokens(themeId, brandKit);
  const bgCanvas = toHex6(t.bgCanvas, t.isDark ? "031427" : "F8FAFC");
  const bgSurface = toHex6(t.bgSurface, t.isDark ? "0B1C30" : "FFFFFF");

  return {
    id: t.id,
    isDark: t.isDark,
    bgCanvas,
    bgSurface,
    bgElevated: toHex6(t.bgElevated, t.isDark ? "102034" : "EEF4FF"),
    bgCode: toHex6(t.bgCode, t.isDark ? "000F21" : "F1F5F9"),
    bgBadge: toHex6(t.bgBadge, t.isDark ? "1B2B3F" : "E2E8F0"),
    borderSubtle: toHex6(
      t.borderSubtle,
      t.isDark ? "334155" : "CBD5E1",
      bgCanvas,
    ),
    borderStrong: toHex6(
      t.borderStrong,
      t.isDark ? "38BDF8" : "2563EB",
      bgSurface,
    ),
    textHeading: toHex6(t.textHeading, t.isDark ? "EAF1FF" : "0F172A"),
    textPrimary: toHex6(t.textPrimary, t.isDark ? "D3E4FE" : "1E293B"),
    textSecondary: toHex6(t.textSecondary, t.isDark ? "9CACC5" : "475569"),
    textMuted: toHex6(t.textMuted, t.isDark ? "68788F" : "64748B"),
    accentPrimary: toHex6(t.accentPrimary, "38BDF8"),
    accentPrimaryLight: toHex6(t.accentPrimaryLight, "8ED5FF"),
    accentSecondary: toHex6(t.accentSecondary, "818CF8"),
    accentSecondaryLight: toHex6(t.accentSecondaryLight, "BDC2FF"),
    accentPositive: toHex6(t.accentPositive, "059669"),
    accentNegative: toHex6(t.accentNegative, "DC2626"),
    highlightFill: toHex6(t.highlightFill, t.isDark ? "1E3A5F" : "DBEAFE", bgSurface),
    strokeEmphasis: toHex6(t.strokeEmphasis, "EA580C"),
    codeTheme: t.codeTheme,
  };
}

export function resolveToneColor(
  tone: "primary" | "secondary" | "positive" | "negative" | "neutral" | undefined,
  palette: PptxPalette,
): string {
  switch (tone) {
    case "secondary":
      return palette.accentSecondary;
    case "positive":
      return palette.accentPositive;
    case "negative":
      return palette.accentNegative;
    case "neutral":
      return palette.textSecondary;
    case "primary":
    default:
      return palette.accentPrimary;
  }
}

export function resolvePptxFonts(
  language: string | undefined,
  fontPreset?: BrandFontPreset,
): PptxFonts {
  const isEnglishOnly = (language ?? "").toLowerCase().startsWith("en");
  if (fontPreset === "editorial-serif") {
    return {
      display: isEnglishOnly ? "Georgia" : "SimSun",
      body: isEnglishOnly ? "Georgia" : "Microsoft YaHei",
      mono: "Consolas",
    };
  }
  if (fontPreset === "tech-mono") {
    return {
      display: isEnglishOnly ? "Consolas" : "Microsoft YaHei",
      body: isEnglishOnly ? "Segoe UI" : "Microsoft YaHei",
      mono: "Consolas",
    };
  }
  return {
    display: isEnglishOnly ? "Segoe UI" : "Microsoft YaHei",
    body: isEnglishOnly ? "Segoe UI" : "Microsoft YaHei",
    mono: "Consolas",
  };
}

export function fitPptxFontSize(
  text: string,
  basePt: number,
  maxWeightedLength: number,
  minPt = 9,
): number {
  const fitted = computeFitFontSize(text, basePt, maxWeightedLength);
  return Math.max(minPt, Math.round(fitted * 0.9 * 2) / 2);
}

export function computeNativeSlideMetrics(
  width: number,
  height: number,
): NativeSlideMetrics {
  const { w, h } = computePptxSlideDimensionsIn(width, height);
  const isPortrait = height > width;
  return {
    w,
    h,
    isPortrait,
    padX: isPortrait ? 0.5 : 0.65,
    padTop: isPortrait ? 0.42 : 0.36,
    padBottom: isPortrait ? 0.38 : 0.32,
  };
}

export function makeElName(
  elementId: string | undefined,
  part: string,
): string | undefined {
  if (!elementId) return undefined;
  return `sm:el:${elementId}:${part}`;
}

export interface StyledTextRun {
  text: string;
  options?: {
    color?: string;
    bold?: boolean;
    italic?: boolean;
    underline?: { style?: "sng" };
    highlight?: string;
    fontFace?: string;
    fontSize?: number;
  };
}

/**
 * Split text into rich runs highlighting an optional accent substring and/or inline emphasis substring.
 */
export function buildHighlightedTextRuns(input: {
  text: string;
  baseColor: string;
  accentText?: string;
  accentColor?: string;
  emphasisTarget?: string;
  emphasisColor?: string;
  emphasisHighlight?: string;
  emphasisMark?: "highlight" | "underline" | "circle" | "zoom";
  bold?: boolean;
}): StyledTextRun[] {
  const { text, baseColor, bold } = input;
  if (!text) return [{ text: "", options: { color: baseColor, bold } }];

  const target =
    input.emphasisTarget && text.includes(input.emphasisTarget)
      ? input.emphasisTarget
      : undefined;
  const accent =
    input.accentText && text.includes(input.accentText)
      ? input.accentText
      : undefined;

  if (!target && !accent) {
    return [{ text, options: { color: baseColor, bold } }];
  }

  // Build character style flags (simple, overlap-safe)
  const chars = [...text];
  const flags = chars.map(() => ({ isAccent: false, isEmphasis: false }));
  if (accent) {
    const start = text.indexOf(accent);
    const prefixLen = [...text.slice(0, start)].length;
    const len = [...accent].length;
    for (let i = prefixLen; i < Math.min(chars.length, prefixLen + len); i++) {
      flags[i]!.isAccent = true;
    }
  }
  if (target) {
    const start = text.indexOf(target);
    const prefixLen = [...text.slice(0, start)].length;
    const len = [...target].length;
    for (let i = prefixLen; i < Math.min(chars.length, prefixLen + len); i++) {
      flags[i]!.isEmphasis = true;
    }
  }

  const runs: StyledTextRun[] = [];
  let i = 0;
  while (i < chars.length) {
    const cur = flags[i]!;
    let j = i + 1;
    while (
      j < chars.length &&
      flags[j]!.isAccent === cur.isAccent &&
      flags[j]!.isEmphasis === cur.isEmphasis
    ) {
      j += 1;
    }
    const seg = chars.slice(i, j).join("");
    const color = cur.isEmphasis
      ? input.emphasisColor ?? input.accentColor ?? baseColor
      : cur.isAccent
        ? input.accentColor ?? baseColor
        : baseColor;
    const options: NonNullable<StyledTextRun["options"]> = {
      color,
      bold: bold || cur.isEmphasis || cur.isAccent,
    };
    if (cur.isEmphasis && input.emphasisMark === "highlight" && input.emphasisHighlight) {
      options.highlight = input.emphasisHighlight;
    }
    if (cur.isEmphasis && (input.emphasisMark === "underline" || input.emphasisMark === "circle")) {
      options.underline = { style: "sng" };
    }
    runs.push({ text: seg, options });
    i = j;
  }

  return runs;
}
