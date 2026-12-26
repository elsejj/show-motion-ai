import React, { useMemo } from "react";
import type { ChapterTrackState } from "../../shared/hydration/chapters";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type {
  BrandKitConfig,
  TableColumn,
  TableContent,
  TableHighlight,
  TableHighlightTone,
  VisualCue,
} from "../../shared/ir/types";
import { createSceneMetrics } from "../../shared/theme/scene-theme";
import { parseHexColor, type ThemeTokens } from "../../shared/theme/tokens";
import { FitText } from "../primitives/FitText";
import { SceneContainer, SceneHeader } from "./SceneContainer";

export interface TableSceneProps {
  content: TableContent;
  cues: VisualCue[];
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
  sceneIndex?: number;
  totalScenes?: number;
  deckTitle?: string;
  brandKit?: BrandKitConfig;
  chapterTrack?: ChapterTrackState | null;
}

function getShowCueFrame(cues: VisualCue[], targetId: string): number | null {
  const frames = cues
    .filter((cue) => cue.action === "show" && cue.targetId === targetId)
    .map((cue) => cue.frame);
  return frames.length > 0 ? Math.min(...frames) : null;
}

function hexToRgba(hex: string, alpha: number, fallback: string): string {
  const rgb = parseHexColor(hex);
  if (!rgb) return fallback;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

function resolveHighlightTone(
  tone: TableHighlightTone | undefined,
  theme: ThemeTokens,
): {
  accent: string;
  accentText: string;
  fill: string;
  fillStrong: string;
  glow: string;
} {
  if (tone === "secondary") {
    return {
      accent: theme.accentSecondary,
      accentText: theme.accentSecondaryLight,
      fill: theme.isDark
        ? "rgba(129, 140, 248, 0.16)"
        : "rgba(99, 102, 241, 0.11)",
      fillStrong: theme.isDark
        ? "rgba(129, 140, 248, 0.24)"
        : "rgba(99, 102, 241, 0.16)",
      glow: theme.glowSecondary,
    };
  }
  if (tone === "positive") {
    return {
      accent: theme.accentPositive,
      accentText: theme.accentPositive,
      fill: hexToRgba(
        theme.accentPositive,
        theme.isDark ? 0.15 : 0.11,
        theme.glowPositive,
      ),
      fillStrong: hexToRgba(
        theme.accentPositive,
        theme.isDark ? 0.24 : 0.16,
        theme.glowPositive,
      ),
      glow: theme.glowPositive,
    };
  }
  if (tone === "negative") {
    return {
      accent: theme.accentNegative,
      accentText: theme.accentNegative,
      fill: hexToRgba(
        theme.accentNegative,
        theme.isDark ? 0.15 : 0.11,
        theme.glowNegative,
      ),
      fillStrong: hexToRgba(
        theme.accentNegative,
        theme.isDark ? 0.24 : 0.16,
        theme.glowNegative,
      ),
      glow: theme.glowNegative,
    };
  }
  return {
    accent: theme.accentPrimary,
    accentText: theme.accentPrimaryLight,
    fill: theme.highlightFill,
    fillStrong: theme.isDark
      ? "rgba(56, 189, 248, 0.26)"
      : "rgba(14, 165, 233, 0.16)",
    glow: theme.glowPrimary,
  };
}

function resolveTextAlign(col: TableColumn): "left" | "center" | "right" {
  return col.align ?? "left";
}

function resolveJustify(align: "left" | "center" | "right"): string {
  if (align === "center") return "center";
  if (align === "right") return "flex-end";
  return "flex-start";
}

export const TableScene: React.FC<TableSceneProps> = ({
  content,
  cues,
  theme,
  width,
  height,
  burnCaptions,
  sceneIndex,
  totalScenes,
  deckTitle,
  brandKit,
  chapterTrack,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { isPortrait, scale, s } = createSceneMetrics(width, height);
  const tt = theme.sceneTheme.TableScene;

  const highlightFirstCol = content.highlightFirstColumn ?? true;

  // Determine the most recently triggered highlight cue
  const triggered = useMemo(() => {
    const matching: Array<{ frame: number; highlight: TableHighlight }> = [];
    for (const cue of cues) {
      if (cue.frame > frame || cue.action !== "mark") continue;
      const hl = content.highlights.find((h) => h.id === cue.targetId);
      if (hl) {
        matching.push({ frame: cue.frame, highlight: hl });
      }
    }
    if (matching.length === 0) return null;
    matching.sort((a, b) => a.frame - b.frame);
    return matching.at(-1)!;
  }, [content.highlights, cues, frame]);

  const activeHl = triggered?.highlight ?? null;
  const hlSpring = triggered
    ? spring({
        frame: frame - triggered.frame,
        fps,
        config: { damping: 16, stiffness: 150 },
      })
    : 0;

  const toneColors = resolveHighlightTone(activeHl?.tone, theme);

  const isManyRows = content.rows.length >= 6;
  const isManyCols = content.columns.length >= 5;
  const colCount = content.columns.length;

  const headerFontSize = s(
    isManyCols
      ? tt.headerRow.wideFontSize
      : isManyRows
        ? tt.headerRow.denseFontSize
        : tt.headerRow.fontSize,
  );
  const cellFontSize = s(
    isManyCols
      ? tt.cell.wideFontSize
      : isManyRows
        ? tt.cell.denseFontSize
        : tt.cell.fontSize,
  );

  const headerPadY = s(
    isManyRows ? tt.headerRow.densePaddingY : tt.headerRow.paddingY,
  );
  const headerPadX = s(
    isManyCols ? tt.headerRow.widePaddingX : tt.headerRow.paddingX,
  );
  const cellPadY = s(isManyRows ? tt.cell.densePaddingY : tt.cell.paddingY);
  const cellPadX = s(isManyCols ? tt.cell.widePaddingX : tt.cell.paddingX);

  const headerMaxWeightedLength =
    colCount <= 3
      ? isPortrait
        ? 16
        : 20
      : colCount === 4
        ? isPortrait
          ? 14
          : 18
        : isPortrait
          ? 12
          : 14;
  const cellMaxWeightedLength =
    colCount <= 3
      ? isPortrait
        ? 20
        : 24
      : colCount === 4
        ? isPortrait
          ? 18
          : 22
        : isPortrait
          ? 16
          : 18;

  const hasAnyCalloutText = content.highlights.some(
    (h) => Boolean(h.tag || h.label || h.note),
  );
  const showFooterBar = hasAnyCalloutText || Boolean(content.sourceNote);

  // Column reveal progress (1 if not referenced by [show:colId])
  const colReveals = content.columns.map((col) => {
    const triggerFrame = getShowCueFrame(cues, col.id);
    if (triggerFrame === null) return 1;
    if (frame < triggerFrame) return 0;
    return spring({
      frame: frame - triggerFrame,
      fps,
      config: { damping: 18, stiffness: 160 },
    });
  });

  // Row reveal progress (1 if not referenced by [show:rowId])
  const rowReveals = content.rows.map((row) => {
    const triggerFrame = getShowCueFrame(cues, row.id);
    if (triggerFrame === null) return 1;
    if (frame < triggerFrame) return 0;
    return spring({
      frame: frame - triggerFrame,
      fps,
      config: { damping: 18, stiffness: 160 },
    });
  });

  const gridColsTemplate = content.columns
    .map((_, cIdx) => (cIdx === 0 && highlightFirstCol ? "1.15fr" : "1fr"))
    .join(" ");

  const dimmed = tt.dimmedOpacity;
  const borderHairline = theme.borderSubtle;

  return (
    <SceneContainer
      theme={theme}
      width={width}
      height={height}
      burnCaptions={burnCaptions}
      sceneIndex={sceneIndex}
      totalScenes={totalScenes}
      deckTitle={deckTitle}
      badgeLabel={content.badge ?? "Data Table"}
      templateTag=""
      footerTag={content.sourceNote ?? ""}
      bgPattern="grid"
      glowVariant="table"
      brandKit={brandKit}
      chapterTrack={chapterTrack}
    >
      <SceneHeader
        title={content.title}
        subtitle={content.subtitle}
        theme={theme}
        scale={scale}
        isPortrait={isPortrait}
      />

      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          gap: s(tt.card.gap),
        }}
      >
        {/* Main Table Card */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            backgroundColor: theme.bgSurface,
            border: `1px solid ${theme.borderSubtle}`,
            borderRadius: s(tt.card.borderRadius),
            padding: s(tt.card.padding),
            boxShadow: tt.card.shadow,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              borderRadius: s(10),
              border: `1px solid ${borderHairline}`,
              overflow: "hidden",
            }}
          >
            {/* Header Row */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: gridColsTemplate,
                backgroundColor: theme.bgElevated,
                borderBottom: `2px solid ${theme.borderStrong}`,
                flexShrink: 0,
              }}
            >
              {content.columns.map((col, cIdx) => {
                const align = resolveTextAlign(col);
                const colReveal = colReveals[cIdx] ?? 1;

                const isColHighlighted =
                  activeHl?.scope === "column" && activeHl.colId === col.id;
                const isCellColContext =
                  activeHl?.scope === "cell" && activeHl.colId === col.id;

                let headerOpacity = 1;
                if (activeHl) {
                  if (activeHl.scope === "column") {
                    headerOpacity = isColHighlighted
                      ? 1
                      : interpolate(hlSpring, [0, 1], [1, dimmed]);
                  } else if (activeHl.scope === "cell") {
                    headerOpacity = isCellColContext
                      ? 1
                      : interpolate(hlSpring, [0, 1], [1, 0.55]);
                  } else if (activeHl.scope === "row") {
                    headerOpacity = interpolate(hlSpring, [0, 1], [1, 0.72]);
                  }
                }

                return (
                  <div
                    key={col.id}
                    style={{
                      padding: `${headerPadY}px ${headerPadX}px`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: resolveJustify(align),
                      textAlign: align,
                      borderRight:
                        cIdx < content.columns.length - 1
                          ? `1px solid ${borderHairline}`
                          : undefined,
                      backgroundColor: isColHighlighted
                        ? toneColors.fillStrong
                        : isCellColContext
                          ? toneColors.fill
                          : "transparent",
                      boxShadow: isColHighlighted
                        ? `inset 0 3px 0 ${toneColors.accent}`
                        : undefined,
                      opacity: colReveal * headerOpacity,
                      transform:
                        colReveal < 1
                          ? `translateY(${interpolate(colReveal, [0, 1], [10, 0])}px)`
                          : undefined,
                    }}
                  >
                    <FitText
                      text={col.label}
                      baseFontSize={headerFontSize}
                      maxWeightedLength={headerMaxWeightedLength}
                      maxLines={2}
                      lineHeight={1.25}
                      fontWeight={700}
                      fontFamily={theme.fontDisplay}
                      color={
                        isColHighlighted || isCellColContext
                          ? toneColors.accentText
                          : theme.textHeading
                      }
                      style={{ width: "100%", textAlign: align }}
                    />
                  </div>
                );
              })}
            </div>

            {/* Data Rows */}
            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: "flex",
                flexDirection: "column",
              }}
            >
              {content.rows.map((row, rIdx) => {
                const rowReveal = rowReveals[rIdx] ?? 1;
                const isRowHighlighted =
                  activeHl?.scope === "row" && activeHl.rowId === row.id;

                const rowZebraBg =
                  rIdx % 2 === 1
                    ? theme.isDark
                      ? "rgba(255, 255, 255, 0.025)"
                      : "rgba(15, 23, 42, 0.025)"
                    : "transparent";

                let rowBaseOpacity = 1;
                if (activeHl?.scope === "row") {
                  rowBaseOpacity = isRowHighlighted
                    ? 1
                    : interpolate(hlSpring, [0, 1], [1, dimmed]);
                }

                const rowScale = isRowHighlighted
                  ? interpolate(hlSpring, [0, 1], [1, 1.012])
                  : 1;

                return (
                  <div
                    key={row.id}
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: "grid",
                      gridTemplateColumns: gridColsTemplate,
                      backgroundColor: isRowHighlighted
                        ? toneColors.fill
                        : rowZebraBg,
                      borderBottom:
                        rIdx < content.rows.length - 1
                          ? `1px solid ${borderHairline}`
                          : undefined,
                      boxShadow: isRowHighlighted
                        ? `inset 4px 0 0 ${toneColors.accent}, inset 0 1px 0 ${toneColors.accent}, inset 0 -1px 0 ${toneColors.accent}`
                        : undefined,
                      opacity: rowReveal * rowBaseOpacity,
                      transform: [
                        rowReveal < 1
                          ? `translateY(${interpolate(rowReveal, [0, 1], [14, 0])}px)`
                          : "",
                        rowScale !== 1 ? `scale(${rowScale})` : "",
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined,
                      transformOrigin: "center center",
                      position: "relative",
                      zIndex: isRowHighlighted ? 2 : 1,
                    }}
                  >
                    {content.columns.map((col, cIdx) => {
                      const cellText = row.cells[cIdx] ?? "";
                      const align = resolveTextAlign(col);
                      const colReveal = colReveals[cIdx] ?? 1;
                      const isFirstCol = cIdx === 0 && highlightFirstCol;

                      const isColHighlighted =
                        activeHl?.scope === "column" && activeHl.colId === col.id;
                      const isCellHighlighted =
                        activeHl?.scope === "cell" &&
                        activeHl.rowId === row.id &&
                        activeHl.colId === col.id;
                      const isRowContextOfCell =
                        activeHl?.scope === "cell" &&
                        activeHl.rowId === row.id &&
                        isFirstCol;

                      let cellOpacity = 1;
                      if (activeHl) {
                        if (activeHl.scope === "column") {
                          cellOpacity = isColHighlighted
                            ? 1
                            : interpolate(hlSpring, [0, 1], [1, dimmed]);
                        } else if (activeHl.scope === "cell") {
                          cellOpacity = isCellHighlighted
                            ? 1
                            : isRowContextOfCell
                              ? interpolate(hlSpring, [0, 1], [1, 0.72])
                              : interpolate(hlSpring, [0, 1], [1, dimmed]);
                        }
                      }

                      const cellScale = isCellHighlighted
                        ? interpolate(hlSpring, [0, 1], [1, 1.035])
                        : 1;

                      let cellBg = "transparent";
                      if (isCellHighlighted) {
                        cellBg = toneColors.fillStrong;
                      } else if (isColHighlighted) {
                        cellBg = toneColors.fill;
                      }

                      let cellShadow: string | undefined;
                      if (isCellHighlighted) {
                        cellShadow = `inset 0 0 0 2px ${toneColors.accent}, 0 0 ${s(18)}px ${toneColors.glow}`;
                      } else if (isColHighlighted) {
                        cellShadow = `inset 1px 0 0 ${toneColors.accent}, inset -1px 0 0 ${toneColors.accent}${
                          rIdx === content.rows.length - 1
                            ? `, inset 0 -2px 0 ${toneColors.accent}`
                            : ""
                        }`;
                      }

                      const cellColor = isCellHighlighted
                        ? theme.textHeading
                        : isRowHighlighted || isColHighlighted
                          ? theme.textHeading
                          : isFirstCol
                            ? theme.textPrimary
                            : theme.textSecondary;

                      return (
                        <div
                          key={`${row.id}_${col.id}`}
                          style={{
                            padding: `${cellPadY}px ${cellPadX}px`,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: resolveJustify(align),
                            textAlign: align,
                            borderRight:
                              cIdx < content.columns.length - 1
                                ? `1px solid ${borderHairline}`
                                : undefined,
                            backgroundColor: cellBg,
                            boxShadow: cellShadow,
                            borderRadius: isCellHighlighted ? s(6) : undefined,
                            opacity: colReveal * cellOpacity,
                            transform:
                              cellScale !== 1
                                ? `scale(${cellScale})`
                                : undefined,
                            transformOrigin: "center center",
                            position: "relative",
                            zIndex: isCellHighlighted ? 3 : 1,
                          }}
                        >
                          <FitText
                            text={cellText}
                            baseFontSize={cellFontSize}
                            maxWeightedLength={cellMaxWeightedLength}
                            maxLines={2}
                            lineHeight={1.3}
                            fontWeight={
                              isCellHighlighted || isFirstCol || isRowHighlighted || isColHighlighted
                                ? 700
                                : 500
                            }
                            fontFamily={theme.fontBody}
                            color={cellColor}
                            style={{ width: "100%", textAlign: align }}
                          />
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Highlight Callout & Source Bar */}
        {showFooterBar && (
          <div
            style={{
              flexShrink: 0,
              minHeight: s(54),
              borderRadius: s(tt.calloutBar.borderRadius),
              padding: `${s(tt.calloutBar.paddingY)}px ${s(tt.calloutBar.paddingX)}px`,
              backgroundColor:
                activeHl && (activeHl.tag || activeHl.label || activeHl.note)
                  ? theme.bgElevated
                  : theme.bgSurface,
              border: `1px solid ${
                activeHl && (activeHl.tag || activeHl.label || activeHl.note)
                  ? toneColors.accent
                  : theme.borderSubtle
              }`,
              boxShadow:
                activeHl && (activeHl.tag || activeHl.label || activeHl.note)
                  ? `0 0 ${s(16)}px ${toneColors.glow}`
                  : undefined,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: s(16),
            }}
          >
            {activeHl && (activeHl.tag || activeHl.label || activeHl.note) ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: s(12),
                  minWidth: 0,
                  flex: 1,
                  opacity: interpolate(hlSpring, [0, 1], [0.25, 1]),
                  transform: `translateY(${interpolate(hlSpring, [0, 1], [6, 0])}px)`,
                }}
              >
                {activeHl.tag && (
                  <span
                    style={{
                      padding: `${s(4)}px ${s(10)}px`,
                      borderRadius: s(6),
                      backgroundColor: toneColors.fillStrong,
                      border: `1px solid ${toneColors.accent}`,
                      fontFamily: theme.fontMono,
                      fontSize: s(tt.calloutBar.tagFontSize),
                      fontWeight: 700,
                      color: toneColors.accentText,
                      flexShrink: 0,
                    }}
                  >
                    {activeHl.tag}
                  </span>
                )}
                {activeHl.label && (
                  <span
                    style={{
                      fontFamily: theme.fontDisplay,
                      fontSize: s(tt.calloutBar.labelFontSize),
                      fontWeight: 700,
                      color: theme.textHeading,
                      flexShrink: 0,
                    }}
                  >
                    {activeHl.label}
                  </span>
                )}
                {activeHl.note && (
                  <span
                    style={{
                      fontFamily: theme.fontBody,
                      fontSize: s(tt.calloutBar.noteFontSize),
                      color: theme.textSecondary,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {activeHl.note}
                  </span>
                )}
              </div>
            ) : (
              <span
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: s(tt.calloutBar.tagFontSize),
                  color: theme.textMuted,
                }}
              >
                {`${content.rows.length} ROWS × ${content.columns.length} COLUMNS`}
              </span>
            )}

            {content.sourceNote && (
              <span
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: s(tt.calloutBar.sourceFontSize),
                  color: theme.textMuted,
                  flexShrink: 0,
                }}
              >
                {content.sourceNote}
              </span>
            )}
          </div>
        )}
      </div>
    </SceneContainer>
  );
};
