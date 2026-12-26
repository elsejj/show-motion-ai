import { describe, expect, test } from "bun:test";
import {
  contrastRatio,
  createSceneMetrics,
  getThemeTokens,
  parseHexColor,
  resolveResponsive,
  scaleThemeValue,
  THEMES,
} from "../../src/shared/theme";

describe("SceneTheme integration in ThemeTokens", () => {
  test("all themes include shared SceneTheme config and all 11 scene configs", () => {
    for (const id of Object.keys(THEMES) as Array<keyof typeof THEMES>) {
      const theme = getThemeTokens(id);
      expect(theme.sceneTheme).toBeDefined();
      expect(theme.sceneTheme.padding).toBeDefined();
      expect(theme.sceneTheme.titleFontSize).toEqual({
        portrait: 52,
        landscape: 56,
      });
      expect(theme.sceneTheme.CoverScene).toBeDefined();
      expect(theme.sceneTheme.StatementScene).toBeDefined();
      expect(theme.sceneTheme.StepsScene).toBeDefined();
      expect(theme.sceneTheme.CompareScene).toBeDefined();
      expect(theme.sceneTheme.CodeScene).toBeDefined();
      expect(theme.sceneTheme.MetricsScene).toBeDefined();
      expect(theme.sceneTheme.MediaScene).toBeDefined();
      expect(theme.sceneTheme.ChartScene).toBeDefined();
      expect(theme.sceneTheme.TableScene).toBeDefined();
      expect(theme.sceneTheme.CardsScene).toBeDefined();
      expect(theme.sceneTheme.TimelineScene).toBeDefined();
      expect(theme.sceneTheme.glow.chart.length).toBeGreaterThan(0);
      expect(theme.sceneTheme.glow.table.length).toBeGreaterThan(0);
      expect(theme.sceneTheme.glow.cards.length).toBeGreaterThan(0);
      expect(theme.sceneTheme.glow.timeline.length).toBeGreaterThan(0);
    }
  });

  test("dark and light themes preserve distinct overlay and contrast tokens", () => {
    const dark = getThemeTokens("tech-dark");
    const light = getThemeTokens("clean-light");
    const editorial = getThemeTokens("editorial");

    expect(dark.sceneTheme.StepsScene.activeBadgeTextColor).toBe("#001E2C");
    expect(light.sceneTheme.StepsScene.activeBadgeTextColor).toBe("#FFFFFF");
    expect(editorial.sceneTheme.StepsScene.activeBadgeTextColor).toBe("#FFFFFF");

    expect(dark.sceneTheme.MediaScene.visualFrame.floatingCaptionBg).not.toBe(
      light.sceneTheme.MediaScene.visualFrame.floatingCaptionBg,
    );
  });

  test("createSceneMetrics and scaleThemeValue preserve responsive and 1.5x px parity", () => {
    const theme = getThemeTokens("tech-dark");
    const metricsTheme = theme.sceneTheme.MetricsScene;

    const landscape = createSceneMetrics(1920, 1080);
    expect(landscape.isPortrait).toBe(false);
    expect(landscape.scale).toBe(1);
    expect(landscape.s(metricsTheme.contextStrip.itemFontSize)).toBe(17);
    expect(landscape.s(metricsTheme.contextStrip.dotSize)).toBe(11);
    expect(landscape.s(metricsTheme.contextStrip.dividerHeight)).toBe(24);
    expect(landscape.s(theme.sceneTheme.padding.x)).toBe(96);

    const portrait = createSceneMetrics(1080, 1920);
    expect(portrait.isPortrait).toBe(true);
    expect(portrait.scale).toBe(1);
    expect(portrait.s(metricsTheme.contextStrip.itemFontSize)).toBe(18);
    expect(portrait.s(theme.sceneTheme.padding.x)).toBe(52);
    expect(portrait.s(theme.sceneTheme.padding.bottomWithCaptions)).toBe(200);

    const hd720 = createSceneMetrics(1280, 720);
    expect(hd720.isPortrait).toBe(false);
    expect(hd720.s(metricsTheme.contextStrip.dotSize)).toBe(7);
    expect(hd720.s(metricsTheme.contextStrip.dividerHeight)).toBe(16);

    expect(resolveResponsive({ portrait: "100%", landscape: "68%" }, true)).toBe(
      "100%",
    );
    expect(resolveResponsive({ portrait: "100%", landscape: "68%" }, false)).toBe(
      "68%",
    );
    expect(scaleThemeValue(20, false, 0.5)).toBe(10);
  });

  test("CardsScene, StepsScene, and MediaScene expose enlarged and dense typography tokens", () => {
    const theme = getThemeTokens("tech-dark");
    const landscape = createSceneMetrics(1920, 1080);
    const portrait = createSceneMetrics(1080, 1920);

    const cards = theme.sceneTheme.CardsScene.card;
    expect(landscape.s(cards.titleFontSize)).toBe(36);
    expect(landscape.s(cards.descFontSize)).toBe(28);
    expect(landscape.s(cards.metricFontSize)).toBe(23);
    expect(landscape.s(cards.denseTitleFontSize)).toBe(33);
    expect(landscape.s(cards.denseDescFontSize)).toBe(25);
    expect(portrait.s(cards.titleFontSize)).toBe(38);
    expect(portrait.s(cards.descFontSize)).toBe(29);

    const steps = theme.sceneTheme.StepsScene;
    expect(landscape.s(steps.horizontal.titleFontSize)).toBe(39);
    expect(landscape.s(steps.horizontal.descriptionFontSize)).toBe(29);
    expect(landscape.s(steps.horizontal.denseTitleFontSize)).toBe(33);
    expect(landscape.s(steps.horizontal.denseDescriptionFontSize)).toBe(25);
    expect(landscape.s(steps.vertical.titleFontSize)).toBe(38);
    expect(landscape.s(steps.vertical.descriptionFontSize)).toBe(28);
    expect(portrait.s(steps.vertical.titleFontSize)).toBe(42);
    expect(portrait.s(steps.vertical.descriptionFontSize)).toBe(33);

    const media = theme.sceneTheme.MediaScene;
    expect(landscape.s(media.points.titleFontSize)).toBe(32);
    expect(landscape.s(media.points.textFontSizeWithTitle)).toBe(26);
    expect(landscape.s(media.points.denseTitleFontSize)).toBe(27);
    expect(landscape.s(media.points.denseTextFontSizeWithTitle)).toBe(22);
    expect(landscape.s(media.splitNarrative.titleFontSize)).toBe(56);
    expect(landscape.s(media.splitNarrative.subtitleFontSize)).toBe(29);
    expect(portrait.s(media.points.titleFontSize)).toBe(36);
    expect(portrait.s(media.points.textFontSizeWithTitle)).toBe(30);
  });
});

describe("Brand Kit palette derivation in getThemeTokens", () => {
  test("derives primary/secondary accent tokens and preserves readability on dark & light themes", () => {
    const darkBranded = getThemeTokens("tech-dark", {
      primaryColor: "#FF6B00",
      secondaryColor: "#14B8A6",
    });
    expect(darkBranded.accentPrimary).toBe("#FF6B00");
    expect(darkBranded.accentSecondary).toBe("#14B8A6");
    expect(darkBranded.accentPrimaryLight).not.toBe("#FF6B00");
    expect(darkBranded.highlightFill).toContain("rgba(255, 107, 0");
    expect(darkBranded.glowPrimary).toContain("rgba(255, 107, 0");
    expect(darkBranded.glowSecondary).toContain("rgba(20, 184, 166");
    expect(darkBranded.borderStrong).toContain("rgba(255, 107, 0");
    expect(darkBranded.titleGradient).toContain("#FF6B00");

    // Derived accentPrimaryLight must have >= 4.5:1 contrast against dark bgSurface
    const lightInk = parseHexColor(darkBranded.accentPrimaryLight)!;
    const darkSurface = parseHexColor(darkBranded.bgSurface)!;
    expect(contrastRatio(lightInk, darkSurface)).toBeGreaterThanOrEqual(4.5);

    // Extremely dark user-supplied primary on dark theme gets lifted automatically
    const liftedDark = getThemeTokens("tech-dark", {
      primaryColor: "#040812",
    });
    const liftedPrimary = parseHexColor(liftedDark.accentPrimary)!;
    const darkCanvas = parseHexColor(liftedDark.bgCanvas)!;
    expect(contrastRatio(liftedPrimary, darkCanvas)).toBeGreaterThanOrEqual(3.0);

    // Light theme derives darker accentPrimaryLight for readable text/badges
    const lightBranded = getThemeTokens("clean-light", {
      primaryColor: "#0EA5E9",
      secondaryColor: "#EC4899",
    });
    const lightBadgeInk = parseHexColor(lightBranded.accentPrimaryLight)!;
    const lightSurface = parseHexColor(lightBranded.bgSurface)!;
    expect(contrastRatio(lightBadgeInk, lightSurface)).toBeGreaterThanOrEqual(4.5);
  });

  test("falls back safely on invalid hex colors and incompatible canvasColor luminance", () => {
    const fallback = getThemeTokens("tech-dark", {
      primaryColor: "not-hex",
      secondaryColor: "#123",
      canvasColor: "#FFFFFF", // Light canvas rejected on dark theme
    });
    expect(fallback).toEqual(THEMES["tech-dark"]);

    const lightFallback = getThemeTokens("clean-light", {
      canvasColor: "#050A14", // Dark canvas rejected on light theme
    });
    expect(lightFallback).toEqual(THEMES["clean-light"]);

    const validDarkCanvas = getThemeTokens("tech-dark", {
      canvasColor: "#091122",
    });
    expect(validDarkCanvas.bgCanvas).toBe("#091122");

    const validLightCanvas = getThemeTokens("clean-light", {
      canvasColor: "#F1F5F9",
    });
    expect(validLightCanvas.bgCanvas).toBe("#F1F5F9");
  });

  test("applies Brand Kit fontPreset overrides even without color overrides", () => {
    const techMono = getThemeTokens("tech-dark", { fontPreset: "tech-mono" });
    expect(techMono.fontDisplay).toContain("Space Grotesk");
    expect(techMono.fontMono).toContain("JetBrains Mono");
    expect(techMono.bgCanvas).toBe(THEMES["tech-dark"].bgCanvas);

    const editorialSerif = getThemeTokens("editorial", {
      fontPreset: "editorial-serif",
    });
    expect(editorialSerif.fontDisplay).toContain("Noto Serif");
    expect(editorialSerif.fontBody).toContain("Noto Serif");

    const modernSans = getThemeTokens("clean-light", {
      fontPreset: "modern-sans",
    });
    expect(modernSans.fontDisplay).toBe(THEMES["clean-light"].fontDisplay);
  });

  test("defines glowNegative on all themes and supports A-share cn financeColorScheme with readable contrast", () => {
    for (const id of Object.keys(THEMES) as Array<keyof typeof THEMES>) {
      const base = getThemeTokens(id);
      expect(base.glowNegative).toBeTruthy();

      const intl = getThemeTokens(id, { financeColorScheme: "intl" });
      expect(intl.accentPositive).toBe(base.accentPositive);
      expect(intl.accentNegative).toBe(base.accentNegative);

      const cn = getThemeTokens(id, { financeColorScheme: "cn" });
      expect(cn.accentPositive).not.toBe(cn.accentNegative);
      expect(cn.accentPositive).not.toBe(base.accentPositive);
      expect(cn.accentNegative).not.toBe(base.accentNegative);
      expect(cn.glowPositive).not.toBe(base.glowPositive);
      expect(cn.glowNegative).not.toBe(base.glowNegative);

      const surface = parseHexColor(cn.bgSurface)!;
      const pos = parseHexColor(cn.accentPositive)!;
      const neg = parseHexColor(cn.accentNegative)!;
      // Red channel dominates positive (red-up), green channel dominates negative (green-down)
      expect(pos.r).toBeGreaterThan(pos.g);
      expect(neg.g).toBeGreaterThan(neg.r);
      expect(contrastRatio(pos, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(neg, surface)).toBeGreaterThanOrEqual(4.5);
    }

    // Ensure tech-dark cn positive is a true red, not pale pink #FFB4AB
    const darkCn = getThemeTokens("tech-dark", { financeColorScheme: "cn" });
    expect(darkCn.accentPositive).toBe("#F87171");
    expect(darkCn.accentNegative).toBe("#34D399");
  });
});
