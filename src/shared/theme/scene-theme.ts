import type { SceneType } from "../ir/types";

/**
 * A value that can be specified uniformly or separately for portrait vs landscape.
 * Numeric layout values are expressed in 1080p reference pixels (scaled by `Math.min(width, height) / 1080`).
 */
export type ResponsiveValue<T = number> = T | { portrait: T; landscape: T };

/** Converts 720p-based HTML reference pixels into 1080p reference pixels. */
const fromHtmlPx = (htmlPx: number): number => htmlPx * 1.5;

export function resolveResponsive<T>(
  value: ResponsiveValue<T>,
  isPortrait: boolean,
): T {
  if (
    typeof value === "object" &&
    value !== null &&
    "portrait" in value &&
    "landscape" in value
  ) {
    return isPortrait ? value.portrait : value.landscape;
  }
  return value;
}

export function scaleThemeValue(
  value: ResponsiveValue<number>,
  isPortrait: boolean,
  scale: number,
): number {
  return Math.round(resolveResponsive(value, isPortrait) * scale);
}

export function createSceneMetrics(width: number, height: number) {
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;
  const s = (value: ResponsiveValue<number>): number =>
    scaleThemeValue(value, isPortrait, scale);
  return { isPortrait, scale, s };
}

export interface ScenePaddingTheme {
  x: ResponsiveValue<number>;
  top: ResponsiveValue<number>;
  bottom: ResponsiveValue<number>;
  bottomWithCaptions: ResponsiveValue<number>;
}

export interface SceneHeaderTheme {
  marginBottom: ResponsiveValue<number>;
  rowGap: ResponsiveValue<number>;
}

export interface SceneTopChromeTheme {
  gap: ResponsiveValue<number>;
  marginBottom: ResponsiveValue<number>;
  leftGap: ResponsiveValue<number>;
  badgePaddingY: ResponsiveValue<number>;
  badgePaddingX: ResponsiveValue<number>;
  badgeRadius: ResponsiveValue<number>;
  badgeFontSize: ResponsiveValue<number>;
  badgeFontWeight: number;
  badgeLetterSpacing: string;
  templateTagFontSize: ResponsiveValue<number>;
  templateTagLetterSpacing: string;
  slideCounterFontSize: ResponsiveValue<number>;
  slideCounterLetterSpacing: string;
}

export interface SceneBottomChromeTheme {
  marginTop: ResponsiveValue<number>;
  paddingTop: ResponsiveValue<number>;
  gap: ResponsiveValue<number>;
  fontSize: ResponsiveValue<number>;
  letterSpacing: string;
}

export interface ScenePatternTheme {
  gridSize: ResponsiveValue<number>;
  dotsSize: ResponsiveValue<number>;
}

export interface SceneGlowSpotlightTheme {
  top?: ResponsiveValue<number> | string;
  right?: ResponsiveValue<number> | string;
  bottom?: ResponsiveValue<number> | string;
  left?: ResponsiveValue<number> | string;
  transform?: string;
  width: ResponsiveValue<number>;
  height: ResponsiveValue<number>;
  stopPercent: number;
  tone: "primary" | "secondary" | "positive";
}

export interface CoverSceneTheme {
  topChrome: {
    gap: ResponsiveValue<number>;
    badgeGap: ResponsiveValue<number>;
    badgePaddingY: ResponsiveValue<number>;
    badgePaddingX: ResponsiveValue<number>;
    badgeFontSize: ResponsiveValue<number>;
    badgeFontWeight: number;
    badgeLetterSpacing: string;
    badgeDotSize: ResponsiveValue<number>;
    templateTagFontSize: ResponsiveValue<number>;
    templateTagLetterSpacing: string;
  };
  rings: {
    size: ResponsiveValue<number>;
    rightOffset: ResponsiveValue<number>;
    opacity: number;
    innerDashedInset: ResponsiveValue<number>;
    innerDashedOpacity: number;
    middleInset: ResponsiveValue<number>;
    middleBackground: string;
    coreInset: ResponsiveValue<number>;
    coreDotSize: ResponsiveValue<number>;
    coreDotGlowBlur: ResponsiveValue<number>;
    highlightCard: {
      paddingY: ResponsiveValue<number>;
      paddingX: ResponsiveValue<number>;
      borderRadius: ResponsiveValue<number>;
      shadow: string;
      firstTop: ResponsiveValue<number>;
      firstLeft: ResponsiveValue<number>;
      secondBottom: ResponsiveValue<number>;
      secondLeft: ResponsiveValue<number>;
      labelFontSize: ResponsiveValue<number>;
      labelLetterSpacing: string;
      valueFontSize: ResponsiveValue<number>;
      valueMarginTop: ResponsiveValue<number>;
    };
  };
  hero: {
    maxWidth: ResponsiveValue<string>;
    eyebrowGap: ResponsiveValue<number>;
    eyebrowMarginBottom: ResponsiveValue<number>;
    eyebrowBarHeight: ResponsiveValue<number>;
    eyebrowBarWidth: ResponsiveValue<number>;
    eyebrowFontSize: ResponsiveValue<number>;
    eyebrowLetterSpacing: string;
    eyebrowFontWeight: number;
    titleFontSize: ResponsiveValue<number>;
    titleMaxWeightedLength: number;
    titleMaxLines: number;
    titleLineHeight: number;
    titleFontWeight: number;
    titleAccentFontSize: ResponsiveValue<number>;
    titleAccentMaxWeightedLength: number;
    titleAccentMaxLines: number;
    titleAccentLineHeight: number;
    titleAccentFontWeight: number;
    titleAccentMarginTop: ResponsiveValue<number>;
    subtitleMarginTop: ResponsiveValue<number>;
    subtitleMaxWidth: ResponsiveValue<string>;
    subtitleFontSize: ResponsiveValue<number>;
    subtitleMaxWeightedLength: number;
    subtitleMaxLines: number;
    subtitleLineHeight: number;
    subtitleFontWeight: number;
  };
  metadataBar: {
    marginTop: ResponsiveValue<number>;
    paddingTop: ResponsiveValue<number>;
    gap: ResponsiveValue<number>;
    itemsGap: ResponsiveValue<number>;
    dividerHeight: ResponsiveValue<number>;
    labelFontSize: ResponsiveValue<number>;
    labelLetterSpacing: string;
    labelMarginBottom: ResponsiveValue<number>;
    valueFontSize: ResponsiveValue<number>;
    rightTagGap: ResponsiveValue<number>;
    rightTagFontSize: ResponsiveValue<number>;
    ratioPillPaddingY: ResponsiveValue<number>;
    ratioPillPaddingX: ResponsiveValue<number>;
    ratioPillRadius: ResponsiveValue<number>;
  };
}

export interface StatementSceneTheme {
  topChrome: {
    gap: ResponsiveValue<number>;
    sectionLabelFontSize: ResponsiveValue<number>;
    sectionLabelLetterSpacing: string;
    templateTagFontSize: ResponsiveValue<number>;
  };
  contentMaxWidth: ResponsiveValue<string>;
  eyebrow: {
    gap: ResponsiveValue<number>;
    paddingY: ResponsiveValue<number>;
    paddingX: ResponsiveValue<number>;
    marginBottom: ResponsiveValue<number>;
    dotSize: ResponsiveValue<number>;
    fontSize: ResponsiveValue<number>;
    letterSpacing: string;
    fontWeight: number;
  };
  quote: {
    borderRadius: ResponsiveValue<number>;
    inlineMarkPaddingY: ResponsiveValue<number>;
    inlineMarkPaddingX: ResponsiveValue<number>;
    defaultPaddingY: ResponsiveValue<number>;
    defaultPaddingX: ResponsiveValue<number>;
    fontSize: ResponsiveValue<number>;
    gradientAccentFontSize: ResponsiveValue<number>;
    lineHeight: number;
    fontWeight: number;
    letterSpacing: string;
    maxWeightedLength: number;
    maxLines: number;
  };
  divider: {
    width: ResponsiveValue<number>;
    height: ResponsiveValue<number>;
    marginTop: ResponsiveValue<number>;
    marginBottom: ResponsiveValue<number>;
  };
  detail: {
    fontSize: ResponsiveValue<number>;
    maxWeightedLength: number;
    maxLines: number;
    lineHeight: number;
    fontWeight: number;
    maxWidth: ResponsiveValue<string>;
  };
  attribution: {
    fontSize: ResponsiveValue<number>;
    maxWeightedLength: number;
    maxLines: number;
    fontWeight: number;
    marginTopWithDetail: ResponsiveValue<number>;
  };
}

export interface StepsSceneTheme {
  activeBadgeTextColor: string;
  summaryPill: {
    fontSize: ResponsiveValue<number>;
    paddingY: ResponsiveValue<number>;
    paddingX: ResponsiveValue<number>;
    borderRadius: ResponsiveValue<number>;
  };
  horizontal: {
    gridGap: ResponsiveValue<number>;
    cardHeight: {
      withCaptionsAndMetrics: ResponsiveValue<number>;
      withCaptionsNoMetrics: ResponsiveValue<number>;
      noCaptionsWithMetrics: ResponsiveValue<number>;
      noCaptionsNoMetrics: ResponsiveValue<number>;
    };
    trackTop: ResponsiveValue<number>;
    trackInsetX: ResponsiveValue<number>;
    trackHeight: ResponsiveValue<number>;
    trackOpacity: number;
    cardRadius: ResponsiveValue<number>;
    cardPadding: ResponsiveValue<number>;
    cardHighlightGlowBlur: ResponsiveValue<number>;
    headerGap: ResponsiveValue<number>;
    headerMarginBottom: ResponsiveValue<number>;
    badgeSize: ResponsiveValue<number>;
    badgePaddingX: ResponsiveValue<number>;
    badgeRadius: ResponsiveValue<number>;
    badgeFontSize: ResponsiveValue<number>;
    badgeFontWeight: number;
    badgeHighlightGlowBlur: ResponsiveValue<number>;
    badgeShadowBlur: ResponsiveValue<number>;
    tagPaddingY: ResponsiveValue<number>;
    tagPaddingX: ResponsiveValue<number>;
    tagRadius: ResponsiveValue<number>;
    tagFontSize: ResponsiveValue<number>;
    tagLetterSpacing: string;
    titleFontSize: ResponsiveValue<number>;
    denseTitleFontSize: ResponsiveValue<number>;
    titleMaxWeightedLength: number;
    titleMaxLines: number;
    titleLineHeight: number;
    titleFontWeight: number;
    descriptionFontSize: ResponsiveValue<number>;
    denseDescriptionFontSize: ResponsiveValue<number>;
    descriptionMaxWeightedLength: number;
    descriptionMaxLines: number;
    descriptionLineHeight: number;
    descriptionMarginTop: ResponsiveValue<number>;
    footerPaddingTop: ResponsiveValue<number>;
    footerMarginTop: ResponsiveValue<number>;
    footerGap: ResponsiveValue<number>;
    metricLabelFontSize: ResponsiveValue<number>;
    denseMetricLabelFontSize: ResponsiveValue<number>;
    metricValueFontSize: ResponsiveValue<number>;
    denseMetricValueFontSize: ResponsiveValue<number>;
  };
  vertical: {
    listGap: ResponsiveValue<number>;
    denseListGap: ResponsiveValue<number>;
    cardRadius: ResponsiveValue<number>;
    cardPaddingY: ResponsiveValue<number>;
    denseCardPaddingY: ResponsiveValue<number>;
    cardPaddingX: ResponsiveValue<number>;
    cardGap: ResponsiveValue<number>;
    cardHighlightGlowBlur: ResponsiveValue<number>;
    badgeMinWidth: ResponsiveValue<number>;
    badgeHeight: ResponsiveValue<number>;
    denseBadgeHeight: ResponsiveValue<number>;
    badgePaddingX: ResponsiveValue<number>;
    badgeRadius: ResponsiveValue<number>;
    badgeFontSize: ResponsiveValue<number>;
    badgeFontWeight: number;
    badgeHighlightGlowBlur: ResponsiveValue<number>;
    badgeShadowBlur: ResponsiveValue<number>;
    titleRowGap: ResponsiveValue<number>;
    titleFontSize: ResponsiveValue<number>;
    titleMaxWeightedLength: number;
    titleMaxLines: number;
    titleFontWeight: number;
    tagFontSize: ResponsiveValue<number>;
    tagLetterSpacing: string;
    descriptionFontSize: ResponsiveValue<number>;
    descriptionMaxWeightedLength: number;
    descriptionMaxLines: number;
    descriptionMarginTop: ResponsiveValue<number>;
    metricBoxPaddingLeft: ResponsiveValue<number>;
    metricBoxMinWidth: ResponsiveValue<number>;
    metricBoxMaxWidth: ResponsiveValue<number>;
    metricLabelFontSize: ResponsiveValue<number>;
    metricValueFontSize: ResponsiveValue<number>;
  };
}

export interface CompareSceneTheme {
  gridGap: ResponsiveValue<number>;
  vsBadge: {
    size: ResponsiveValue<number>;
    fontSize: ResponsiveValue<number>;
    fontWeight: number;
    borderWidth: number;
    shadow: string;
  };
  columnCard: {
    borderRadius: ResponsiveValue<number>;
    paddingY: ResponsiveValue<number>;
    paddingX: ResponsiveValue<number>;
    gap: ResponsiveValue<number>;
    highlightGlowBlur: ResponsiveValue<number>;
    positiveDividerColor: string;
    neutralSummaryBg: string;
    headerGap: ResponsiveValue<number>;
    headerMarginBottom: ResponsiveValue<number>;
    eyebrowFontSize: ResponsiveValue<number>;
    eyebrowLetterSpacing: string;
    eyebrowMarginBottom: ResponsiveValue<number>;
    titleFontSize: ResponsiveValue<number>;
    titleMaxWeightedLength: number;
    titleMaxLines: number;
    titleFontWeight: number;
    badgePaddingY: ResponsiveValue<number>;
    badgePaddingX: ResponsiveValue<number>;
    badgeFontSize: ResponsiveValue<number>;
    badgeFontWeight: number;
    itemPaddingY: ResponsiveValue<number>;
    itemPaddingX: ResponsiveValue<number>;
    itemRadius: ResponsiveValue<number>;
    itemRowGap: ResponsiveValue<number>;
    itemTextWithValueFontSize: ResponsiveValue<number>;
    itemValueFontSize: ResponsiveValue<number>;
    itemValueMaxWeightedLength: number;
    itemBulletRowGap: ResponsiveValue<number>;
    itemBulletSize: ResponsiveValue<number>;
    itemBulletMarginTop: ResponsiveValue<number>;
    itemTextFontSize: ResponsiveValue<number>;
    itemMaxWeightedLength: number;
    itemMaxLines: number;
    summaryPaddingY: ResponsiveValue<number>;
    summaryPaddingX: ResponsiveValue<number>;
    summaryRadius: ResponsiveValue<number>;
    summaryFontSize: ResponsiveValue<number>;
    summaryMaxWeightedLength: number;
    summaryMaxLines: number;
    summaryLineHeight: number;
  };
}

export interface CodeSceneTheme {
  gridColumns: string;
  gridGap: ResponsiveValue<number>;
  stackedGap: ResponsiveValue<number>;
  maxVisibleHighlights: number;
  codeWindow: {
    borderRadius: ResponsiveValue<number>;
    shadow: string;
    headerPaddingY: ResponsiveValue<number>;
    headerPaddingX: ResponsiveValue<number>;
    headerGap: ResponsiveValue<number>;
    trafficLightsGap: ResponsiveValue<number>;
    trafficLightSize: ResponsiveValue<number>;
    trafficLightCloseColor: string;
    trafficLightMinimizeColor: string;
    filenameFontSize: ResponsiveValue<number>;
    langBadgePaddingY: ResponsiveValue<number>;
    langBadgePaddingX: ResponsiveValue<number>;
    langBadgeRadius: ResponsiveValue<number>;
    langBadgeFontSize: ResponsiveValue<number>;
    bodyPaddingY: ResponsiveValue<number>;
    lineHeight: number;
    fontSize: {
      portraitShort: number;
      portraitMedium: number;
      portraitLong: number;
      landscapeDense: number;
      landscapeWideCallout: number;
      landscapeDefault: number;
    };
    linePaddingY: ResponsiveValue<number>;
    linePaddingX: ResponsiveValue<number>;
    activeBorderWidth: ResponsiveValue<number>;
    dimmedLineOpacity: number;
    lineNumberWidth: ResponsiveValue<number>;
    lineNumberFontRatio: number;
  };
  calloutPanel: {
    gap: ResponsiveValue<number>;
    dimmedCardOpacity: number;
    cardRadius: ResponsiveValue<number>;
    cardPaddingY: ResponsiveValue<number>;
    cardPaddingX: ResponsiveValue<number>;
    activeGlowBlur: ResponsiveValue<number>;
    cardHeaderGap: ResponsiveValue<number>;
    cardHeaderMarginBottom: ResponsiveValue<number>;
    tagPaddingY: ResponsiveValue<number>;
    tagPaddingX: ResponsiveValue<number>;
    tagRadius: ResponsiveValue<number>;
    tagFontSize: ResponsiveValue<number>;
    metricFontSize: ResponsiveValue<number>;
    labelFontSize: ResponsiveValue<number>;
    labelMaxWeightedLength: number;
    labelMaxLines: number;
    descriptionFontSize: ResponsiveValue<number>;
    descriptionMaxWeightedLength: number;
    descriptionMaxLines: number;
    descriptionLineHeight: number;
    descriptionMarginTop: ResponsiveValue<number>;
  };
  footerNote: {
    paddingY: ResponsiveValue<number>;
    paddingX: ResponsiveValue<number>;
    borderRadius: ResponsiveValue<number>;
    gap: ResponsiveValue<number>;
    labelFontSize: ResponsiveValue<number>;
    valueFontSize: ResponsiveValue<number>;
  };
  bottomCallout: {
    borderRadius: ResponsiveValue<number>;
    paddingY: ResponsiveValue<number>;
    paddingX: ResponsiveValue<number>;
    gap: ResponsiveValue<number>;
    badgeFontSize: ResponsiveValue<number>;
    badgePaddingY: ResponsiveValue<number>;
    badgePaddingX: ResponsiveValue<number>;
    badgeRadius: ResponsiveValue<number>;
    labelFontSize: ResponsiveValue<number>;
    labelMaxWeightedLength: number;
    labelMaxLines: number;
  };
}

export interface MetricsSceneTheme {
  gridGap: ResponsiveValue<number>;
  card: {
    minHeight: ResponsiveValue<number>;
    borderRadius: ResponsiveValue<number>;
    padding: ResponsiveValue<number>;
    gap: ResponsiveValue<number>;
    highlightGlowBlur: ResponsiveValue<number>;
    defaultShadow: string;
    topRowGap: ResponsiveValue<number>;
    eyebrowFontSize: ResponsiveValue<number>;
    eyebrowLetterSpacing: string;
    deltaGap: ResponsiveValue<number>;
    deltaPaddingY: ResponsiveValue<number>;
    deltaPaddingX: ResponsiveValue<number>;
    deltaFontSize: ResponsiveValue<number>;
    valueGroupGap: ResponsiveValue<number>;
    valueFontSize: ResponsiveValue<number>;
    valueMaxWeightedLength: number;
    valueMaxLines: number;
    valueLineHeight: number;
    unitFontSize: ResponsiveValue<number>;
    labelFontSize: ResponsiveValue<number>;
    labelMaxWeightedLength: number;
    labelMaxLines: number;
    labelMarginTop: ResponsiveValue<number>;
    captionPaddingTop: ResponsiveValue<number>;
    captionFontSize: ResponsiveValue<number>;
    captionMaxWeightedLength: number;
    captionMaxLines: number;
    captionLineHeight: number;
  };
  contextStrip: {
    marginTop: ResponsiveValue<number>;
    paddingY: ResponsiveValue<number>;
    paddingX: ResponsiveValue<number>;
    borderRadius: ResponsiveValue<number>;
    gap: ResponsiveValue<number>;
    itemsGap: ResponsiveValue<number>;
    dividerHeight: ResponsiveValue<number>;
    itemGap: ResponsiveValue<number>;
    itemFontSize: ResponsiveValue<number>;
    dotSize: ResponsiveValue<number>;
    rightTagFontSize: ResponsiveValue<number>;
  };
}

export interface MediaSceneTheme {
  layout: {
    heroGap: ResponsiveValue<number>;
    heroRows: string;
    splitGap: ResponsiveValue<number>;
    splitLeftColumns: string;
    splitRightColumns: string;
  };
  visualFrame: {
    borderRadius: ResponsiveValue<number>;
    fallbackPadding: ResponsiveValue<number>;
    shadow: string;
    mermaidRadius: ResponsiveValue<number>;
    captionScrimGradient: string;
    degradedRadius: ResponsiveValue<number>;
    degradedPadding: ResponsiveValue<number>;
    degradedGap: ResponsiveValue<number>;
    degradedLabelFontSize: ResponsiveValue<number>;
    degradedLabelLetterSpacing: string;
    degradedTextFontSize: ResponsiveValue<number>;
    degradedTextMaxWeightedLength: number;
    degradedTextMaxLines: number;
    mockRadius: ResponsiveValue<number>;
    mockPadding: ResponsiveValue<number>;
    mockGap: ResponsiveValue<number>;
    mockBadgePaddingY: ResponsiveValue<number>;
    mockBadgePaddingX: ResponsiveValue<number>;
    mockBadgeFontSize: ResponsiveValue<number>;
    mockPromptFontSize: ResponsiveValue<number>;
    mockPromptLineHeight: number;
    mockPromptMaxLines: number;
    floatingCaptionOffset: ResponsiveValue<number>;
    floatingCaptionGap: ResponsiveValue<number>;
    floatingCaptionPaddingY: ResponsiveValue<number>;
    floatingCaptionPaddingX: ResponsiveValue<number>;
    floatingCaptionRadius: ResponsiveValue<number>;
    floatingCaptionBg: string;
    floatingCaptionInnerGap: ResponsiveValue<number>;
    floatingCaptionDotSize: ResponsiveValue<number>;
    floatingCaptionFontSize: ResponsiveValue<number>;
    floatingCaptionMaxWeightedLength: number;
    floatingCaptionTagFontSize: ResponsiveValue<number>;
  };
  points: {
    listGap: ResponsiveValue<number>;
    rowGap: ResponsiveValue<number>;
    rowPaddingY: ResponsiveValue<number>;
    rowPaddingX: ResponsiveValue<number>;
    rowRadius: ResponsiveValue<number>;
    badgeMarginTop: ResponsiveValue<number>;
    badgeSize: ResponsiveValue<number>;
    denseBadgeSize: ResponsiveValue<number>;
    badgeRadius: ResponsiveValue<number>;
    badgeFontSize: ResponsiveValue<number>;
    titleFontSize: ResponsiveValue<number>;
    denseTitleFontSize: ResponsiveValue<number>;
    titleMaxWeightedLength: number;
    titleMaxLines: number;
    textFontSizeWithTitle: ResponsiveValue<number>;
    denseTextFontSizeWithTitle: ResponsiveValue<number>;
    textFontSizeWithoutTitle: ResponsiveValue<number>;
    denseTextFontSizeWithoutTitle: ResponsiveValue<number>;
    textMaxWeightedLength: number;
    textMaxLines: number;
    textLineHeight: number;
    textMarginTopWithTitle: ResponsiveValue<number>;
  };
  splitNarrative: {
    headerMarginBottomWithSubtitle: ResponsiveValue<number>;
    headerMarginBottomWithoutSubtitle: ResponsiveValue<number>;
    titleFontSize: ResponsiveValue<number>;
    titleMaxWeightedLength: number;
    titleMaxLines: number;
    titleLineHeight: number;
    titleFontWeight: number;
    titleAccentFontSize: ResponsiveValue<number>;
    titleAccentMaxWeightedLength: number;
    titleAccentMaxLines: number;
    titleAccentLineHeight: number;
    subtitleFontSize: ResponsiveValue<number>;
    subtitleMaxWeightedLength: number;
    subtitleMaxLines: number;
    subtitleLineHeight: number;
    subtitleMarginBottom: ResponsiveValue<number>;
  };
}

export interface ChartSceneTheme {
  card: {
    borderRadius: ResponsiveValue<number>;
    padding: ResponsiveValue<number>;
    gap: ResponsiveValue<number>;
    shadow: string;
  };
  insightCard: {
    width: ResponsiveValue<number>;
    borderRadius: ResponsiveValue<number>;
    padding: ResponsiveValue<number>;
    labelFontSize: ResponsiveValue<number>;
    valueFontSize: ResponsiveValue<number>;
  };
  axis: {
    fontSize: number;
    labelMaxLen: number;
  };
}

export interface TableSceneTheme {
  card: {
    borderRadius: ResponsiveValue<number>;
    padding: ResponsiveValue<number>;
    gap: ResponsiveValue<number>;
    shadow: string;
  };
  headerRow: {
    paddingY: ResponsiveValue<number>;
    densePaddingY: ResponsiveValue<number>;
    paddingX: ResponsiveValue<number>;
    widePaddingX: ResponsiveValue<number>;
    fontSize: ResponsiveValue<number>;
    denseFontSize: ResponsiveValue<number>;
    wideFontSize: ResponsiveValue<number>;
  };
  cell: {
    paddingY: ResponsiveValue<number>;
    densePaddingY: ResponsiveValue<number>;
    paddingX: ResponsiveValue<number>;
    widePaddingX: ResponsiveValue<number>;
    fontSize: ResponsiveValue<number>;
    denseFontSize: ResponsiveValue<number>;
    wideFontSize: ResponsiveValue<number>;
  };
  dimmedOpacity: number;
  calloutBar: {
    borderRadius: ResponsiveValue<number>;
    paddingY: ResponsiveValue<number>;
    paddingX: ResponsiveValue<number>;
    tagFontSize: ResponsiveValue<number>;
    labelFontSize: ResponsiveValue<number>;
    noteFontSize: ResponsiveValue<number>;
    sourceFontSize: ResponsiveValue<number>;
  };
}

export interface CardsSceneTheme {
  gridGap: ResponsiveValue<number>;
  card: {
    borderRadius: ResponsiveValue<number>;
    padding: ResponsiveValue<number>;
    densePadding: ResponsiveValue<number>;
    gap: ResponsiveValue<number>;
    denseGap: ResponsiveValue<number>;
    highlightGlowBlur: ResponsiveValue<number>;
    shadow: string;
    badgeFontSize: ResponsiveValue<number>;
    tagFontSize: ResponsiveValue<number>;
    titleFontSize: ResponsiveValue<number>;
    denseTitleFontSize: ResponsiveValue<number>;
    titleMaxWeightedLength: number;
    titleMaxLines: number;
    descFontSize: ResponsiveValue<number>;
    denseDescFontSize: ResponsiveValue<number>;
    descMaxWeightedLength: number;
    descMaxLines: number;
    metricFontSize: ResponsiveValue<number>;
    denseMetricFontSize: ResponsiveValue<number>;
  };
}

export interface TimelineSceneTheme {
  railColorOpacity: number;
  nodeSize: ResponsiveValue<number>;
  card: {
    borderRadius: ResponsiveValue<number>;
    padding: ResponsiveValue<number>;
    gap: ResponsiveValue<number>;
    highlightGlowBlur: ResponsiveValue<number>;
    timeFontSize: ResponsiveValue<number>;
    tagFontSize: ResponsiveValue<number>;
    titleFontSize: ResponsiveValue<number>;
    titleMaxWeightedLength: number;
    titleMaxLines: number;
    descFontSize: ResponsiveValue<number>;
    descMaxWeightedLength: number;
    descMaxLines: number;
  };
}

export interface SceneTheme {
  // Shared scene config
  titleFontSize: ResponsiveValue<number>;
  titleMaxWeightedLength: number;
  titleMaxLines: number;
  titleLineHeight: number;
  titleFontWeight: number;
  subtitleFontSize: ResponsiveValue<number>;
  subtitleMaxWeightedLength: number;
  subtitleMaxLines: number;
  subtitleLineHeight: number;
  subtitleFontWeight: number;
  subtitleMarginTop: ResponsiveValue<number>;
  eyebrowFontSize: ResponsiveValue<number>;
  eyebrowFontWeight: number;
  eyebrowLetterSpacing: string;
  eyebrowMarginBottom: ResponsiveValue<number>;
  padding: ScenePaddingTheme;
  header: SceneHeaderTheme;
  topChrome: SceneTopChromeTheme;
  bottomChrome: SceneBottomChromeTheme;
  pattern: ScenePatternTheme;
  glow: Record<SceneType, SceneGlowSpotlightTheme[]>;

  // Per-scene theme configs
  CoverScene: CoverSceneTheme;
  StatementScene: StatementSceneTheme;
  StepsScene: StepsSceneTheme;
  CompareScene: CompareSceneTheme;
  CodeScene: CodeSceneTheme;
  MetricsScene: MetricsSceneTheme;
  MediaScene: MediaSceneTheme;
  ChartScene: ChartSceneTheme;
  TableScene: TableSceneTheme;
  CardsScene: CardsSceneTheme;
  TimelineScene: TimelineSceneTheme;
}

export function createSceneTheme(options: { isDark: boolean }): SceneTheme {
  const { isDark } = options;

  return {
    titleFontSize: { portrait: 52, landscape: 56 },
    titleMaxWeightedLength: 20,
    titleMaxLines: 2,
    titleLineHeight: 1.2,
    titleFontWeight: 800,
    subtitleFontSize: { portrait: 28, landscape: 25 },
    subtitleMaxWeightedLength: 42,
    subtitleMaxLines: 2,
    subtitleLineHeight: 1.4,
    subtitleFontWeight: 400,
    subtitleMarginTop: 8,
    eyebrowFontSize: { portrait: 24, landscape: 20 },
    eyebrowFontWeight: 700,
    eyebrowLetterSpacing: "0.1em",
    eyebrowMarginBottom: 8,
    padding: {
      x: { portrait: 52, landscape: 96 },
      top: 56,
      bottom: { portrait: 64, landscape: 56 },
      bottomWithCaptions: { portrait: 200, landscape: 150 },
    },
    header: {
      marginBottom: { portrait: 24, landscape: 26 },
      rowGap: { portrait: 12, landscape: 24 },
    },
    topChrome: {
      gap: fromHtmlPx(16),
      marginBottom: { portrait: 20, landscape: 18 },
      leftGap: fromHtmlPx(12),
      badgePaddingY: fromHtmlPx(4),
      badgePaddingX: fromHtmlPx(10),
      badgeRadius: fromHtmlPx(6),
      badgeFontSize: { portrait: 22, landscape: 17 },
      badgeFontWeight: 600,
      badgeLetterSpacing: "0.08em",
      templateTagFontSize: 17,
      templateTagLetterSpacing: "0.06em",
      slideCounterFontSize: { portrait: 22, landscape: 18 },
      slideCounterLetterSpacing: "0.1em",
    },
    bottomChrome: {
      marginTop: 18,
      paddingTop: 16,
      gap: fromHtmlPx(16),
      fontSize: { portrait: 20, landscape: 17 },
      letterSpacing: "0.06em",
    },
    pattern: {
      gridSize: fromHtmlPx(48),
      dotsSize: fromHtmlPx(28),
    },
    glow: {
      cover: [
        {
          top: -fromHtmlPx(160),
          right: -fromHtmlPx(120),
          width: fromHtmlPx(680),
          height: fromHtmlPx(680),
          stopPercent: 68,
          tone: "primary",
        },
        {
          bottom: -fromHtmlPx(190),
          left: fromHtmlPx(64),
          width: fromHtmlPx(520),
          height: fromHtmlPx(520),
          stopPercent: 68,
          tone: "secondary",
        },
      ],
      statement: [
        {
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          width: fromHtmlPx(780),
          height: fromHtmlPx(460),
          stopPercent: 70,
          tone: "primary",
        },
        {
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          width: fromHtmlPx(480),
          height: fromHtmlPx(280),
          stopPercent: 70,
          tone: "secondary",
        },
      ],
      steps: [
        {
          top: -fromHtmlPx(60),
          right: "20%",
          width: fromHtmlPx(540),
          height: fromHtmlPx(380),
          stopPercent: 70,
          tone: "primary",
        },
      ],
      compare: [
        {
          bottom: -fromHtmlPx(130),
          right: fromHtmlPx(96),
          width: fromHtmlPx(520),
          height: fromHtmlPx(520),
          stopPercent: 70,
          tone: "primary",
        },
      ],
      code: [
        {
          top: "25%",
          left: "20%",
          width: fromHtmlPx(540),
          height: fromHtmlPx(380),
          stopPercent: 70,
          tone: "primary",
        },
      ],
      metrics: [
        {
          top: -fromHtmlPx(100),
          left: "30%",
          width: fromHtmlPx(560),
          height: fromHtmlPx(380),
          stopPercent: 70,
          tone: "positive",
        },
      ],
      media: [
        {
          top: "50%",
          right: fromHtmlPx(64),
          transform: "translateY(-50%)",
          width: fromHtmlPx(560),
          height: fromHtmlPx(460),
          stopPercent: 70,
          tone: "primary",
        },
      ],
      chart: [
        {
          top: -fromHtmlPx(100),
          right: "18%",
          width: fromHtmlPx(580),
          height: fromHtmlPx(420),
          stopPercent: 70,
          tone: "primary",
        },
        {
          bottom: -fromHtmlPx(120),
          left: "12%",
          width: fromHtmlPx(460),
          height: fromHtmlPx(360),
          stopPercent: 70,
          tone: "secondary",
        },
      ],
      table: [
        {
          top: -fromHtmlPx(90),
          left: "16%",
          width: fromHtmlPx(560),
          height: fromHtmlPx(400),
          stopPercent: 70,
          tone: "primary",
        },
        {
          bottom: -fromHtmlPx(110),
          right: "14%",
          width: fromHtmlPx(480),
          height: fromHtmlPx(360),
          stopPercent: 70,
          tone: "secondary",
        },
      ],
      cards: [
        {
          top: -fromHtmlPx(90),
          right: "12%",
          width: fromHtmlPx(560),
          height: fromHtmlPx(420),
          stopPercent: 70,
          tone: "primary",
        },
        {
          bottom: -fromHtmlPx(120),
          left: "10%",
          width: fromHtmlPx(480),
          height: fromHtmlPx(360),
          stopPercent: 70,
          tone: "positive",
        },
      ],
      timeline: [
        {
          top: "12%",
          left: "8%",
          width: fromHtmlPx(560),
          height: fromHtmlPx(380),
          stopPercent: 70,
          tone: "primary",
        },
        {
          bottom: -fromHtmlPx(100),
          right: "10%",
          width: fromHtmlPx(520),
          height: fromHtmlPx(380),
          stopPercent: 70,
          tone: "secondary",
        },
      ],
    },

    CoverScene: {
      topChrome: {
        gap: fromHtmlPx(12),
        badgeGap: fromHtmlPx(8),
        badgePaddingY: fromHtmlPx(6),
        badgePaddingX: fromHtmlPx(14),
        badgeFontSize: { portrait: 22, landscape: 18 },
        badgeFontWeight: 600,
        badgeLetterSpacing: "0.08em",
        badgeDotSize: fromHtmlPx(7),
        templateTagFontSize: 17,
        templateTagLetterSpacing: "0.06em",
      },
      rings: {
        size: fromHtmlPx(540),
        rightOffset: -fromHtmlPx(160),
        opacity: 0.9,
        innerDashedInset: fromHtmlPx(40),
        innerDashedOpacity: 0.35,
        middleInset: fromHtmlPx(96),
        middleBackground: isDark
          ? "rgba(11, 28, 48, 0.55)"
          : "rgba(255, 255, 255, 0.55)",
        coreInset: fromHtmlPx(160),
        coreDotSize: fromHtmlPx(16),
        coreDotGlowBlur: fromHtmlPx(24),
        highlightCard: {
          paddingY: fromHtmlPx(9),
          paddingX: fromHtmlPx(14),
          borderRadius: fromHtmlPx(10),
          shadow: "0 16px 36px rgba(0, 0, 0, 0.25)",
          firstTop: fromHtmlPx(64),
          firstLeft: fromHtmlPx(24),
          secondBottom: fromHtmlPx(96),
          secondLeft: fromHtmlPx(48),
          labelFontSize: fromHtmlPx(10),
          labelLetterSpacing: "0.14em",
          valueFontSize: fromHtmlPx(16),
          valueMarginTop: fromHtmlPx(2),
        },
      },
      hero: {
        maxWidth: { portrait: "100%", landscape: "68%" },
        eyebrowGap: fromHtmlPx(12),
        eyebrowMarginBottom: { portrait: 24, landscape: 28 },
        eyebrowBarHeight: fromHtmlPx(2),
        eyebrowBarWidth: fromHtmlPx(40),
        eyebrowFontSize: { portrait: 26, landscape: 21 },
        eyebrowLetterSpacing: "0.16em",
        eyebrowFontWeight: 600,
        titleFontSize: { portrait: 78, landscape: 88 },
        titleMaxWeightedLength: 20,
        titleMaxLines: 3,
        titleLineHeight: 1.2,
        titleFontWeight: 800,
        titleAccentFontSize: { portrait: 72, landscape: 84 },
        titleAccentMaxWeightedLength: 18,
        titleAccentMaxLines: 2,
        titleAccentLineHeight: 1.22,
        titleAccentFontWeight: 800,
        titleAccentMarginTop: 4,
        subtitleMarginTop: { portrait: 28, landscape: 30 },
        subtitleMaxWidth: { portrait: "100%", landscape: "90%" },
        subtitleFontSize: { portrait: 36, landscape: 33 },
        subtitleMaxWeightedLength: 40,
        subtitleMaxLines: 3,
        subtitleLineHeight: 1.48,
        subtitleFontWeight: 400,
      },
      metadataBar: {
        marginTop: 18,
        paddingTop: 22,
        gap: fromHtmlPx(18),
        itemsGap: { portrait: fromHtmlPx(18), landscape: fromHtmlPx(32) },
        dividerHeight: fromHtmlPx(28),
        labelFontSize: { portrait: 18, landscape: 15 },
        labelLetterSpacing: "0.12em",
        labelMarginBottom: fromHtmlPx(3),
        valueFontSize: { portrait: 24, landscape: 21 },
        rightTagGap: fromHtmlPx(10),
        rightTagFontSize: 17,
        ratioPillPaddingY: fromHtmlPx(4),
        ratioPillPaddingX: fromHtmlPx(10),
        ratioPillRadius: fromHtmlPx(6),
      },
    },

    StatementScene: {
      topChrome: {
        gap: fromHtmlPx(10),
        sectionLabelFontSize: { portrait: 22, landscape: 18 },
        sectionLabelLetterSpacing: "0.1em",
        templateTagFontSize: 17,
      },
      contentMaxWidth: { portrait: "100%", landscape: "86%" },
      eyebrow: {
        gap: fromHtmlPx(10),
        paddingY: fromHtmlPx(7),
        paddingX: fromHtmlPx(16),
        marginBottom: { portrait: 32, landscape: 42 },
        dotSize: fromHtmlPx(6),
        fontSize: { portrait: 22, landscape: 18 },
        letterSpacing: "0.18em",
        fontWeight: 600,
      },
      quote: {
        borderRadius: fromHtmlPx(20),
        inlineMarkPaddingY: fromHtmlPx(8),
        inlineMarkPaddingX: fromHtmlPx(12),
        defaultPaddingY: fromHtmlPx(18),
        defaultPaddingX: fromHtmlPx(28),
        fontSize: { portrait: 56, landscape: 72 },
        gradientAccentFontSize: { portrait: 56, landscape: 74 },
        lineHeight: 1.24,
        fontWeight: 800,
        letterSpacing: "-0.015em",
        maxWeightedLength: 45,
        maxLines: 4,
      },
      divider: {
        width: fromHtmlPx(96),
        height: fromHtmlPx(4),
        marginTop: { portrait: 30, landscape: 38 },
        marginBottom: { portrait: 28, landscape: 34 },
      },
      detail: {
        fontSize: { portrait: 32, landscape: 31 },
        maxWeightedLength: 55,
        maxLines: 3,
        lineHeight: 1.55,
        fontWeight: 400,
        maxWidth: { portrait: "100%", landscape: "80%" },
      },
      attribution: {
        fontSize: { portrait: 28, landscape: 24 },
        maxWeightedLength: 32,
        maxLines: 2,
        fontWeight: 500,
        marginTopWithDetail: 18,
      },
    },

    StepsScene: {
      activeBadgeTextColor: isDark ? "#001E2C" : "#FFFFFF",
      summaryPill: {
        fontSize: { portrait: 22, landscape: 20 },
        paddingY: fromHtmlPx(8),
        paddingX: fromHtmlPx(14),
        borderRadius: fromHtmlPx(8),
      },
      horizontal: {
        gridGap: fromHtmlPx(22),
        cardHeight: {
          withCaptionsAndMetrics: fromHtmlPx(315),
          withCaptionsNoMetrics: fromHtmlPx(275),
          noCaptionsWithMetrics: fromHtmlPx(350),
          noCaptionsNoMetrics: fromHtmlPx(305),
        },
        trackTop: fromHtmlPx(24 + 25),
        trackInsetX: fromHtmlPx(48),
        trackHeight: fromHtmlPx(2),
        trackOpacity: 0.42,
        cardRadius: fromHtmlPx(16),
        cardPadding: fromHtmlPx(24),
        cardHighlightGlowBlur: fromHtmlPx(36),
        headerGap: fromHtmlPx(10),
        headerMarginBottom: fromHtmlPx(18),
        badgeSize: fromHtmlPx(50),
        badgePaddingX: fromHtmlPx(12),
        badgeRadius: fromHtmlPx(12),
        badgeFontSize: 31,
        badgeFontWeight: 800,
        badgeHighlightGlowBlur: fromHtmlPx(22),
        badgeShadowBlur: fromHtmlPx(14),
        tagPaddingY: fromHtmlPx(3),
        tagPaddingX: fromHtmlPx(8),
        tagRadius: fromHtmlPx(6),
        tagFontSize: 19,
        tagLetterSpacing: "0.1em",
        titleFontSize: 39,
        denseTitleFontSize: 33,
        titleMaxWeightedLength: 16,
        titleMaxLines: 2,
        titleLineHeight: 1.25,
        titleFontWeight: 700,
        descriptionFontSize: 29,
        denseDescriptionFontSize: 25,
        descriptionMaxWeightedLength: 32,
        descriptionMaxLines: 4,
        descriptionLineHeight: 1.48,
        descriptionMarginTop: fromHtmlPx(14),
        footerPaddingTop: fromHtmlPx(14),
        footerMarginTop: fromHtmlPx(12),
        footerGap: fromHtmlPx(8),
        metricLabelFontSize: 21,
        denseMetricLabelFontSize: 18,
        metricValueFontSize: 25,
        denseMetricValueFontSize: 21,
      },
      vertical: {
        listGap: { portrait: 22, landscape: 18 },
        denseListGap: 12,
        cardRadius: fromHtmlPx(14),
        cardPaddingY: { portrait: 24, landscape: 20 },
        denseCardPaddingY: 14,
        cardPaddingX: { portrait: 28, landscape: 26 },
        cardGap: 20,
        cardHighlightGlowBlur: fromHtmlPx(28),
        badgeMinWidth: { portrait: 94, landscape: 82 },
        badgeHeight: { portrait: 64, landscape: 58 },
        denseBadgeHeight: 50,
        badgePaddingX: 14,
        badgeRadius: fromHtmlPx(11),
        badgeFontSize: { portrait: 31, landscape: 27 },
        badgeFontWeight: 800,
        badgeHighlightGlowBlur: fromHtmlPx(20),
        badgeShadowBlur: fromHtmlPx(12),
        titleRowGap: fromHtmlPx(10),
        titleFontSize: { portrait: 42, landscape: 38 },
        titleMaxWeightedLength: 16,
        titleMaxLines: 2,
        titleFontWeight: 700,
        tagFontSize: { portrait: 21, landscape: 19 },
        tagLetterSpacing: "0.08em",
        descriptionFontSize: { portrait: 33, landscape: 28 },
        descriptionMaxWeightedLength: 32,
        descriptionMaxLines: 2,
        descriptionMarginTop: 6,
        metricBoxPaddingLeft: fromHtmlPx(16),
        metricBoxMinWidth: 150,
        metricBoxMaxWidth: 360,
        metricLabelFontSize: 19,
        metricValueFontSize: 24,
      },
    },

    CompareScene: {
      gridGap: { portrait: 22, landscape: 42 },
      vsBadge: {
        size: fromHtmlPx(48),
        fontSize: 21,
        fontWeight: 700,
        borderWidth: 2,
        shadow: "0 14px 32px rgba(0, 0, 0, 0.35)",
      },
      columnCard: {
        borderRadius: fromHtmlPx(16),
        paddingY: { portrait: 30, landscape: 34 },
        paddingX: { portrait: 32, landscape: 38 },
        gap: fromHtmlPx(16),
        highlightGlowBlur: fromHtmlPx(40),
        positiveDividerColor: "rgba(56, 189, 248, 0.2)",
        neutralSummaryBg: isDark ? "rgba(3, 20, 39, 0.72)" : "",
        headerGap: fromHtmlPx(12),
        headerMarginBottom: { portrait: 18, landscape: 22 },
        eyebrowFontSize: { portrait: 18, landscape: 16 },
        eyebrowLetterSpacing: "0.14em",
        eyebrowMarginBottom: fromHtmlPx(4),
        titleFontSize: { portrait: 38, landscape: 39 },
        titleMaxWeightedLength: 14,
        titleMaxLines: 2,
        titleFontWeight: 700,
        badgePaddingY: fromHtmlPx(4),
        badgePaddingX: fromHtmlPx(12),
        badgeFontSize: { portrait: 17, landscape: 16 },
        badgeFontWeight: 600,
        itemPaddingY: { portrait: 14, landscape: 15 },
        itemPaddingX: fromHtmlPx(6),
        itemRadius: fromHtmlPx(8),
        itemRowGap: fromHtmlPx(14),
        itemTextWithValueFontSize: { portrait: 32, landscape: 30 },
        itemValueFontSize: { portrait: 32, landscape: 30 },
        itemValueMaxWeightedLength: 30,
        itemBulletRowGap: fromHtmlPx(12),
        itemBulletSize: fromHtmlPx(7),
        itemBulletMarginTop: { portrait: 12, landscape: 10 },
        itemTextFontSize: { portrait: 28, landscape: 25 },
        itemMaxWeightedLength: 25,
        itemMaxLines: 2,
        summaryPaddingY: fromHtmlPx(12),
        summaryPaddingX: fromHtmlPx(16),
        summaryRadius: fromHtmlPx(12),
        summaryFontSize: { portrait: 23, landscape: 21 },
        summaryMaxWeightedLength: 36,
        summaryMaxLines: 2,
        summaryLineHeight: 1.45,
      },
    },

    CodeScene: {
      gridColumns: "1.35fr 1fr",
      gridGap: fromHtmlPx(28),
      stackedGap: fromHtmlPx(18),
      maxVisibleHighlights: 4,
      codeWindow: {
        borderRadius: fromHtmlPx(16),
        shadow: "0 24px 56px rgba(0, 0, 0, 0.32)",
        headerPaddingY: fromHtmlPx(12),
        headerPaddingX: fromHtmlPx(20),
        headerGap: fromHtmlPx(14),
        trafficLightsGap: fromHtmlPx(8),
        trafficLightSize: fromHtmlPx(11),
        trafficLightCloseColor: "#FB7185",
        trafficLightMinimizeColor: "#FBBF24",
        filenameFontSize: { portrait: 22, landscape: 18 },
        langBadgePaddingY: fromHtmlPx(3),
        langBadgePaddingX: fromHtmlPx(8),
        langBadgeRadius: fromHtmlPx(6),
        langBadgeFontSize: { portrait: 18, landscape: 16 },
        bodyPaddingY: fromHtmlPx(16),
        lineHeight: 1.72,
        fontSize: {
          portraitShort: 26,
          portraitMedium: 22,
          portraitLong: 18,
          landscapeDense: 18,
          landscapeWideCallout: 18,
          landscapeDefault: 21,
        },
        linePaddingY: fromHtmlPx(1),
        linePaddingX: fromHtmlPx(20),
        activeBorderWidth: fromHtmlPx(3),
        dimmedLineOpacity: 0.4,
        lineNumberWidth: fromHtmlPx(36),
        lineNumberFontRatio: 0.88,
      },
      calloutPanel: {
        gap: fromHtmlPx(16),
        dimmedCardOpacity: 0.32,
        cardRadius: fromHtmlPx(16),
        cardPaddingY: fromHtmlPx(18),
        cardPaddingX: fromHtmlPx(22),
        activeGlowBlur: fromHtmlPx(28),
        cardHeaderGap: fromHtmlPx(10),
        cardHeaderMarginBottom: fromHtmlPx(10),
        tagPaddingY: fromHtmlPx(4),
        tagPaddingX: fromHtmlPx(10),
        tagRadius: fromHtmlPx(6),
        tagFontSize: 17,
        metricFontSize: 18,
        labelFontSize: 29,
        labelMaxWeightedLength: 24,
        labelMaxLines: 2,
        descriptionFontSize: 21,
        descriptionMaxWeightedLength: 52,
        descriptionMaxLines: 3,
        descriptionLineHeight: 1.55,
        descriptionMarginTop: fromHtmlPx(8),
      },
      footerNote: {
        paddingY: fromHtmlPx(14),
        paddingX: fromHtmlPx(18),
        borderRadius: fromHtmlPx(12),
        gap: fromHtmlPx(12),
        labelFontSize: 21,
        valueFontSize: 18,
      },
      bottomCallout: {
        borderRadius: fromHtmlPx(14),
        paddingY: fromHtmlPx(14),
        paddingX: fromHtmlPx(20),
        gap: fromHtmlPx(14),
        badgeFontSize: { portrait: 23, landscape: 19 },
        badgePaddingY: fromHtmlPx(5),
        badgePaddingX: fromHtmlPx(10),
        badgeRadius: fromHtmlPx(8),
        labelFontSize: { portrait: 30, landscape: 26 },
        labelMaxWeightedLength: 24,
        labelMaxLines: 2,
      },
    },

    MetricsScene: {
      gridGap: fromHtmlPx(24),
      card: {
        minHeight: { portrait: fromHtmlPx(240), landscape: fromHtmlPx(290) },
        borderRadius: fromHtmlPx(16),
        padding: fromHtmlPx(28),
        gap: fromHtmlPx(16),
        highlightGlowBlur: fromHtmlPx(32),
        defaultShadow: "0 14px 36px rgba(0, 0, 0, 0.16)",
        topRowGap: fromHtmlPx(8),
        eyebrowFontSize: { portrait: 18, landscape: 17 },
        eyebrowLetterSpacing: "0.1em",
        deltaGap: fromHtmlPx(4),
        deltaPaddingY: fromHtmlPx(4),
        deltaPaddingX: fromHtmlPx(10),
        deltaFontSize: { portrait: 18, landscape: 17 },
        valueGroupGap: fromHtmlPx(6),
        valueFontSize: { portrait: 64, landscape: 92 },
        valueMaxWeightedLength: 12,
        valueMaxLines: 1,
        valueLineHeight: 1.0,
        unitFontSize: { portrait: 32, landscape: 42 },
        labelFontSize: { portrait: 28, landscape: 27 },
        labelMaxWeightedLength: 14,
        labelMaxLines: 2,
        labelMarginTop: fromHtmlPx(12),
        captionPaddingTop: fromHtmlPx(14),
        captionFontSize: { portrait: 23, landscape: 21 },
        captionMaxWeightedLength: 24,
        captionMaxLines: 2,
        captionLineHeight: 1.45,
      },
      contextStrip: {
        marginTop: fromHtmlPx(18),
        paddingY: fromHtmlPx(14),
        paddingX: fromHtmlPx(22),
        borderRadius: fromHtmlPx(12),
        gap: fromHtmlPx(16),
        itemsGap: { portrait: fromHtmlPx(16), landscape: fromHtmlPx(24) },
        dividerHeight: fromHtmlPx(16),
        itemGap: fromHtmlPx(8),
        itemFontSize: { portrait: 18, landscape: 17 },
        dotSize: fromHtmlPx(7),
        rightTagFontSize: 17,
      },
    },

    MediaScene: {
      layout: {
        heroGap: 22,
        heroRows: "minmax(0, 1.15fr) auto",
        splitGap: fromHtmlPx(38),
        splitLeftColumns: "5fr 7fr",
        splitRightColumns: "7fr 5fr",
      },
      visualFrame: {
        borderRadius: fromHtmlPx(16),
        fallbackPadding: fromHtmlPx(18),
        shadow: "0 24px 60px rgba(0, 0, 0, 0.45)",
        mermaidRadius: fromHtmlPx(10),
        captionScrimGradient: isDark
          ? "linear-gradient(to top, rgba(3, 20, 39, 0.85) 0%, transparent 45%)"
          : "linear-gradient(to top, rgba(15, 23, 42, 0.55) 0%, transparent 45%)",
        degradedRadius: fromHtmlPx(12),
        degradedPadding: fromHtmlPx(28),
        degradedGap: fromHtmlPx(14),
        degradedLabelFontSize: { portrait: 24, landscape: 20 },
        degradedLabelLetterSpacing: "0.08em",
        degradedTextFontSize: { portrait: 32, landscape: 28 },
        degradedTextMaxWeightedLength: 36,
        degradedTextMaxLines: 4,
        mockRadius: fromHtmlPx(12),
        mockPadding: fromHtmlPx(24),
        mockGap: fromHtmlPx(14),
        mockBadgePaddingY: fromHtmlPx(5),
        mockBadgePaddingX: fromHtmlPx(12),
        mockBadgeFontSize: { portrait: 24, landscape: 20 },
        mockPromptFontSize: { portrait: 26, landscape: 22 },
        mockPromptLineHeight: 1.5,
        mockPromptMaxLines: 6,
        floatingCaptionOffset: fromHtmlPx(14),
        floatingCaptionGap: fromHtmlPx(12),
        floatingCaptionPaddingY: fromHtmlPx(9),
        floatingCaptionPaddingX: fromHtmlPx(14),
        floatingCaptionRadius: fromHtmlPx(10),
        floatingCaptionBg: isDark
          ? "rgba(3, 20, 39, 0.88)"
          : "rgba(255, 255, 255, 0.92)",
        floatingCaptionInnerGap: fromHtmlPx(10),
        floatingCaptionDotSize: fromHtmlPx(7),
        floatingCaptionFontSize: { portrait: 25, landscape: 22 },
        floatingCaptionMaxWeightedLength: 28,
        floatingCaptionTagFontSize: 19,
      },
      points: {
        listGap: { portrait: 18, landscape: 20 },
        rowGap: fromHtmlPx(16),
        rowPaddingY: fromHtmlPx(6),
        rowPaddingX: fromHtmlPx(8),
        rowRadius: fromHtmlPx(12),
        badgeMarginTop: fromHtmlPx(3),
        badgeSize: fromHtmlPx(32),
        denseBadgeSize: fromHtmlPx(26),
        badgeRadius: fromHtmlPx(8),
        badgeFontSize: { portrait: 24, landscape: 22 },
        titleFontSize: { portrait: 36, landscape: 32 },
        denseTitleFontSize: { portrait: 31, landscape: 27 },
        titleMaxWeightedLength: 18,
        titleMaxLines: 1,
        textFontSizeWithTitle: { portrait: 30, landscape: 26 },
        denseTextFontSizeWithTitle: { portrait: 26, landscape: 22 },
        textFontSizeWithoutTitle: { portrait: 34, landscape: 30 },
        denseTextFontSizeWithoutTitle: { portrait: 29, landscape: 26 },
        textMaxWeightedLength: 26,
        textMaxLines: 3,
        textLineHeight: 1.48,
        textMarginTopWithTitle: fromHtmlPx(4),
      },
      splitNarrative: {
        headerMarginBottomWithSubtitle: fromHtmlPx(14),
        headerMarginBottomWithoutSubtitle: fromHtmlPx(26),
        titleFontSize: 56,
        titleMaxWeightedLength: 20,
        titleMaxLines: 2,
        titleLineHeight: 1.22,
        titleFontWeight: 800,
        titleAccentFontSize: 56,
        titleAccentMaxWeightedLength: 16,
        titleAccentMaxLines: 1,
        titleAccentLineHeight: 1.22,
        subtitleFontSize: 29,
        subtitleMaxWeightedLength: 48,
        subtitleMaxLines: 3,
        subtitleLineHeight: 1.48,
        subtitleMarginBottom: fromHtmlPx(24),
      },
    },

    ChartScene: {
      card: {
        borderRadius: fromHtmlPx(16),
        padding: { portrait: 20, landscape: 24 },
        gap: { portrait: 14, landscape: 18 },
        shadow: isDark
          ? "0 18px 44px rgba(0, 0, 0, 0.35)"
          : "0 12px 32px rgba(15, 23, 42, 0.08)",
      },
      insightCard: {
        width: { portrait: 0, landscape: 290 },
        borderRadius: fromHtmlPx(14),
        padding: { portrait: 16, landscape: 20 },
        labelFontSize: { portrait: 20, landscape: 17 },
        valueFontSize: { portrait: 36, landscape: 34 },
      },
      axis: {
        fontSize: 15,
        labelMaxLen: 12,
      },
    },

    TableScene: {
      card: {
        borderRadius: fromHtmlPx(16),
        padding: { portrait: 18, landscape: 20 },
        gap: { portrait: 12, landscape: 14 },
        shadow: isDark
          ? "0 18px 44px rgba(0, 0, 0, 0.35)"
          : "0 12px 32px rgba(15, 23, 42, 0.08)",
      },
      headerRow: {
        paddingY: { portrait: 16, landscape: 16 },
        densePaddingY: { portrait: 14, landscape: 11 },
        paddingX: { portrait: 16, landscape: 24 },
        widePaddingX: { portrait: 10, landscape: 14 },
        fontSize: { portrait: 30, landscape: 32 },
        denseFontSize: { portrait: 29, landscape: 29 },
        wideFontSize: { portrait: 23, landscape: 25 },
      },
      cell: {
        paddingY: { portrait: 14, landscape: 15 },
        densePaddingY: { portrait: 12, landscape: 8 },
        paddingX: { portrait: 16, landscape: 24 },
        widePaddingX: { portrait: 10, landscape: 14 },
        fontSize: { portrait: 28, landscape: 30 },
        denseFontSize: { portrait: 27, landscape: 27 },
        wideFontSize: { portrait: 22, landscape: 24 },
      },
      dimmedOpacity: 0.34,
      calloutBar: {
        borderRadius: fromHtmlPx(12),
        paddingY: { portrait: 12, landscape: 12 },
        paddingX: { portrait: 16, landscape: 18 },
        tagFontSize: { portrait: 19, landscape: 18 },
        labelFontSize: { portrait: 24, landscape: 22 },
        noteFontSize: { portrait: 22, landscape: 21 },
        sourceFontSize: { portrait: 19, landscape: 17 },
      },
    },

    CardsScene: {
      gridGap: { portrait: 16, landscape: 24 },
      card: {
        borderRadius: fromHtmlPx(16),
        padding: { portrait: 26, landscape: 30 },
        densePadding: 24,
        gap: { portrait: 14, landscape: 16 },
        denseGap: 12,
        highlightGlowBlur: fromHtmlPx(28),
        shadow: isDark
          ? "0 14px 36px rgba(0, 0, 0, 0.28)"
          : "0 10px 28px rgba(15, 23, 42, 0.08)",
        badgeFontSize: { portrait: 23, landscape: 21 },
        tagFontSize: { portrait: 20, landscape: 19 },
        titleFontSize: { portrait: 38, landscape: 36 },
        denseTitleFontSize: 33,
        titleMaxWeightedLength: 18,
        titleMaxLines: 2,
        descFontSize: { portrait: 29, landscape: 28 },
        denseDescFontSize: 25,
        descMaxWeightedLength: 42,
        descMaxLines: 3,
        metricFontSize: { portrait: 24, landscape: 23 },
        denseMetricFontSize: 21,
      },
    },

    TimelineScene: {
      railColorOpacity: 0.45,
      nodeSize: { portrait: 22, landscape: 24 },
      card: {
        borderRadius: fromHtmlPx(14),
        padding: { portrait: 18, landscape: 20 },
        gap: { portrait: 8, landscape: 10 },
        highlightGlowBlur: fromHtmlPx(28),
        timeFontSize: { portrait: 21, landscape: 18 },
        tagFontSize: { portrait: 18, landscape: 15 },
        titleFontSize: { portrait: 28, landscape: 24 },
        titleMaxWeightedLength: 16,
        titleMaxLines: 2,
        descFontSize: { portrait: 22, landscape: 19 },
        descMaxWeightedLength: 36,
        descMaxLines: 3,
      },
    },
  };
}

export const DEFAULT_DARK_SCENE_THEME: SceneTheme = createSceneTheme({ isDark: true });
export const DEFAULT_LIGHT_SCENE_THEME: SceneTheme = createSceneTheme({ isDark: false });
