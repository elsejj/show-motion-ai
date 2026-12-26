import React, { useMemo } from "react";
import { useCurrentFrame } from "remotion";
import type { ChapterTrackState } from "../../shared/hydration/chapters";
import type { BrandKitConfig, CodeContent, CodeHighlight, VisualCue } from "../../shared/ir/types";
import { createSceneMetrics } from "../../shared/theme/scene-theme";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper } from "../primitives/EmphasisWrapper";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { highlightCodeLines } from "../shiki-highlighter";
import { SceneContainer, SceneHeader } from "./SceneContainer";

const CODE_POINT_BADGES = ["A", "B", "C", "D", "E"];

export interface CodeSceneProps {
  content: CodeContent;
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

function isHighlightRevealed(
  hl: CodeHighlight,
  cues: VisualCue[],
  frame: number,
): boolean {
  const showFrames = cues
    .filter((c) => c.action === "show" && c.targetId === hl.id)
    .map((c) => c.frame);
  if (showFrames.length === 0) return true;
  return frame >= Math.min(...showFrames);
}

export const CodeScene: React.FC<CodeSceneProps> = ({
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
  const { isPortrait, scale, s } = createSceneMetrics(width, height);
  const st = theme.sceneTheme.CodeScene;

  const highlighted = useMemo(
    () => highlightCodeLines(content.code, content.language, theme.codeTheme),
    [content.code, content.language, theme.codeTheme],
  );

  // Determine the most recently triggered highlight cue
  const triggeredHighlight = useMemo(() => {
    const matching: Array<{
      frame: number;
      hlIndex: number;
    }> = [];

    for (const cue of cues) {
      if (cue.frame > frame) continue;
      const hlIndex = content.highlights.findIndex(
        (hl) => hl.id === cue.targetId || hl.emphasis?.id === cue.targetId,
      );
      if (hlIndex >= 0) {
        matching.push({ frame: cue.frame, hlIndex });
      }
    }

    if (matching.length === 0) return null;
    matching.sort((a, b) => a.frame - b.frame);
    const last = matching.at(-1)!;
    return {
      ...last,
      highlight: content.highlights[last.hlIndex]!,
    };
  }, [content.highlights, cues, frame]);

  const maxLineChars = useMemo(
    () =>
      content.code
        .split(/\r?\n/)
        .reduce((max, line) => Math.max(max, line.length), 0),
    [content.code],
  );

  const codePoints = content.points ?? [];
  const hasSideCallouts =
    !isPortrait && (content.highlights.length > 0 || codePoints.length > 0);
  const fs = st.codeWindow.fontSize;
  const codeFontSize = s(
    isPortrait
      ? maxLineChars <= 38 && highlighted.lines.length <= 12
        ? fs.portraitShort
        : maxLineChars <= 50
          ? fs.portraitMedium
          : fs.portraitLong
      : highlighted.lines.length > 13
        ? fs.landscapeDense
        : hasSideCallouts && maxLineChars > 52
          ? fs.landscapeWideCallout
          : fs.landscapeDefault,
  );

  const activeRange = triggeredHighlight?.highlight.lines ?? null;
  const visibleHighlights = content.highlights.slice(0, st.maxVisibleHighlights);
  const cw = st.codeWindow;

  const codeWindow = (
    <div
      style={{
        height: "100%",
        backgroundColor: theme.isDark ? theme.bgCode : highlighted.bg,
        border: `1px solid ${theme.borderSubtle}`,
        borderRadius: s(cw.borderRadius),
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        boxShadow: cw.shadow,
        minHeight: 0,
      }}
    >
      {/* Window chrome header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: `${s(cw.headerPaddingY)}px ${s(cw.headerPaddingX)}px`,
          borderBottom: `1px solid ${theme.borderSubtle}`,
          backgroundColor: theme.bgSurface,
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: s(cw.headerGap) }}>
          <div style={{ display: "flex", gap: s(cw.trafficLightsGap) }}>
            <span
              style={{
                width: s(cw.trafficLightSize),
                height: s(cw.trafficLightSize),
                borderRadius: "50%",
                backgroundColor: cw.trafficLightCloseColor,
              }}
            />
            <span
              style={{
                width: s(cw.trafficLightSize),
                height: s(cw.trafficLightSize),
                borderRadius: "50%",
                backgroundColor: cw.trafficLightMinimizeColor,
              }}
            />
            <span
              style={{
                width: s(cw.trafficLightSize),
                height: s(cw.trafficLightSize),
                borderRadius: "50%",
                backgroundColor: theme.accentPositive,
              }}
            />
          </div>
          <span
            style={{
              fontFamily: theme.fontMono,
              fontSize: s(cw.filenameFontSize),
              color: theme.textPrimary,
            }}
          >
            {content.filename ?? content.language}
          </span>
        </div>

        <span
          style={{
            padding: `${s(cw.langBadgePaddingY)}px ${s(cw.langBadgePaddingX)}px`,
            borderRadius: s(cw.langBadgeRadius),
            backgroundColor: theme.bgElevated,
            border: `1px solid ${theme.borderStrong}`,
            fontFamily: theme.fontMono,
            fontSize: s(cw.langBadgeFontSize),
            color: theme.accentPrimaryLight,
            textTransform: "uppercase",
          }}
        >
          {content.language}
        </span>
      </div>

      {/* Code lines */}
      <div
        style={{
          flex: 1,
          padding: `${s(cw.bodyPaddingY)}px 0`,
          fontFamily: theme.fontMono,
          fontSize: codeFontSize,
          lineHeight: cw.lineHeight,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
        }}
      >
        {highlighted.lines.map((tokens, idx) => {
          const lineNo = idx + 1;
          const isFocused =
            activeRange === null ||
            (lineNo >= activeRange[0] && lineNo <= activeRange[1]);
          const isActiveSpotlight = activeRange !== null && isFocused;
          const borderWidth = s(cw.activeBorderWidth);

          return (
            <div
              key={lineNo}
              style={{
                display: "flex",
                alignItems: "baseline",
                padding: `${s(cw.linePaddingY)}px ${s(cw.linePaddingX)}px`,
                opacity: isFocused ? 1 : cw.dimmedLineOpacity,
                backgroundColor: isActiveSpotlight
                  ? theme.highlightFill
                  : "transparent",
                borderLeft: isActiveSpotlight
                  ? `${borderWidth}px solid ${theme.accentPrimary}`
                  : `${borderWidth}px solid transparent`,
              }}
            >
              <span
                style={{
                  width: s(cw.lineNumberWidth),
                  flexShrink: 0,
                  color: isActiveSpotlight
                    ? theme.accentPrimary
                    : theme.textMuted,
                  fontWeight: isActiveSpotlight ? 700 : 400,
                  userSelect: "none",
                  fontSize: Math.round(codeFontSize * cw.lineNumberFontRatio),
                }}
              >
                {String(lineNo).padStart(2, "0")}
              </span>
              <span style={{ whiteSpace: "pre" }}>
                {tokens.length === 0 ? " " : null}
                {tokens.map((tok, tIdx) => (
                  <span
                    key={tIdx}
                    style={{ color: tok.color ?? highlighted.fg }}
                  >
                    {tok.content}
                  </span>
                ))}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );

  const cp = st.calloutPanel;
  const fn = st.footerNote;
  const bc = st.bottomCallout;

  return (
    <SceneContainer
      theme={theme}
      width={width}
      height={height}
      burnCaptions={burnCaptions}
      sceneIndex={sceneIndex}
      totalScenes={totalScenes}
      deckTitle={deckTitle}
      badgeLabel={content.badge ?? "Implementation"}
      templateTag=""
      footerTag="CODE / LINE SPOTLIGHT"
      glowVariant="code"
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

      {hasSideCallouts ? (
        <div
          style={{
            flex: 1,
            display: "grid",
            gridTemplateColumns: st.gridColumns,
            gap: s(st.gridGap),
            minHeight: 0,
            alignItems: "stretch",
          }}
        >
          {codeWindow}

          {/* Right Side Stacked Callout Cards */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              gap: s(cp.gap),
              minHeight: 0,
            }}
          >
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: s(cp.gap),
                minHeight: 0,
              }}
            >
              {visibleHighlights.map((hl, idx) => {
                const isActive = triggeredHighlight?.highlight.id === hl.id;
                const revealed = isHighlightRevealed(hl, cues, frame);
                const linesLabel = `LINES ${String(hl.lines[0]).padStart(2, "0")} – ${String(hl.lines[1]).padStart(2, "0")}`;

                return (
                  <div
                    key={hl.id}
                    style={{
                      opacity: revealed ? 1 : cp.dimmedCardOpacity,
                    }}
                  >
                    <EmphasisWrapper
                      emphasis={hl.emphasis}
                      cues={cues}
                      theme={theme}
                      style={{
                        backgroundColor: isActive
                          ? theme.bgElevated
                          : theme.bgSurface,
                        border: `1px solid ${isActive ? theme.borderStrong : theme.borderSubtle}`,
                        borderRadius: s(cp.cardRadius),
                        padding: `${s(cp.cardPaddingY)}px ${s(cp.cardPaddingX)}px`,
                        boxShadow: isActive
                          ? `0 0 ${s(cp.activeGlowBlur)}px ${theme.glowPrimary}`
                          : undefined,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: s(cp.cardHeaderGap),
                          marginBottom: s(cp.cardHeaderMarginBottom),
                        }}
                      >
                        <span
                          style={{
                            padding: `${s(cp.tagPaddingY)}px ${s(cp.tagPaddingX)}px`,
                            borderRadius: s(cp.tagRadius),
                            backgroundColor: isActive
                              ? theme.highlightFill
                              : theme.bgBadge,
                            border: isActive
                              ? `1px solid ${theme.borderStrong}`
                              : "none",
                            fontFamily: theme.fontMono,
                            fontSize: s(cp.tagFontSize),
                            fontWeight: 600,
                            color: isActive
                              ? theme.accentPrimaryLight
                              : idx === 1
                                ? theme.accentSecondaryLight
                                : theme.textSecondary,
                          }}
                        >
                          {hl.tag ? `${linesLabel} · ${hl.tag}` : linesLabel}
                        </span>
                        {hl.metric && (
                          <span
                            style={{
                              fontFamily: theme.fontMono,
                              fontSize: s(cp.metricFontSize),
                              fontWeight: 600,
                              color: theme.accentPositive,
                            }}
                          >
                            {hl.metric}
                          </span>
                        )}
                      </div>

                      {hl.label && (
                        <FitText
                          text={hl.label}
                          baseFontSize={s(cp.labelFontSize)}
                          maxWeightedLength={cp.labelMaxWeightedLength}
                          maxLines={cp.labelMaxLines}
                          fontWeight={700}
                          fontFamily={theme.fontDisplay}
                          color={theme.textHeading}
                          emphasis={hl.emphasis}
                          cues={cues}
                          theme={theme}
                        />
                      )}

                      {hl.description && (
                        <FitText
                          text={hl.description}
                          baseFontSize={s(cp.descriptionFontSize)}
                          maxWeightedLength={cp.descriptionMaxWeightedLength}
                          maxLines={cp.descriptionMaxLines}
                          lineHeight={cp.descriptionLineHeight}
                          color={isActive ? theme.textPrimary : theme.textSecondary}
                          emphasis={hl.emphasis}
                          cues={cues}
                          theme={theme}
                          style={{ marginTop: s(cp.descriptionMarginTop) }}
                        />
                      )}
                    </EmphasisWrapper>
                  </div>
                );
              })}

              {codePoints.map((pt, idx) => {
                const badgeChar =
                  pt.badge ?? CODE_POINT_BADGES[idx % CODE_POINT_BADGES.length]!;
                return (
                  <RevealSlot key={pt.id} id={pt.id} cues={cues}>
                    <EmphasisWrapper
                      emphasis={pt.emphasis}
                      cues={cues}
                      theme={theme}
                      style={{
                        backgroundColor: theme.bgSurface,
                        border: `1px solid ${theme.borderSubtle}`,
                        borderRadius: s(cp.cardRadius),
                        padding: `${s(cp.cardPaddingY)}px ${s(cp.cardPaddingX)}px`,
                        display: "flex",
                        alignItems: "flex-start",
                        gap: s(12),
                      }}
                    >
                      <div
                        style={{
                          width: s(26),
                          height: s(26),
                          borderRadius: s(7),
                          backgroundColor: theme.highlightFill,
                          border: `1px solid ${theme.borderStrong}`,
                          color: theme.accentPrimaryLight,
                          fontFamily: theme.fontMono,
                          fontSize: s(15),
                          fontWeight: 700,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          marginTop: s(2),
                        }}
                      >
                        {badgeChar}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        {pt.title && (
                          <FitText
                            text={pt.title}
                            baseFontSize={s(cp.labelFontSize)}
                            maxWeightedLength={18}
                            maxLines={1}
                            fontWeight={700}
                            fontFamily={theme.fontDisplay}
                            color={theme.textHeading}
                            emphasis={pt.emphasis}
                            cues={cues}
                            theme={theme}
                          />
                        )}
                        <FitText
                          text={pt.text}
                          baseFontSize={s(cp.descriptionFontSize)}
                          maxWeightedLength={36}
                          maxLines={3}
                          lineHeight={cp.descriptionLineHeight}
                          color={theme.textSecondary}
                          emphasis={pt.emphasis}
                          cues={cues}
                          theme={theme}
                          style={
                            pt.title ? { marginTop: s(4) } : undefined
                          }
                        />
                      </div>
                    </EmphasisWrapper>
                  </RevealSlot>
                );
              })}
            </div>

            {content.footerNote && (
              <div
                style={{
                  padding: `${s(fn.paddingY)}px ${s(fn.paddingX)}px`,
                  borderRadius: s(fn.borderRadius),
                  backgroundColor: theme.bgSurface,
                  border: `1px solid ${theme.borderSubtle}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: s(fn.gap),
                  flexShrink: 0,
                }}
              >
                <span
                  style={{
                    fontSize: s(fn.labelFontSize),
                    color: theme.textSecondary,
                  }}
                >
                  {content.footerNote.label}
                </span>
                <span
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: s(fn.valueFontSize),
                    fontWeight: 600,
                    color: theme.accentPositive,
                    flexShrink: 0,
                  }}
                >
                  {content.footerNote.value}
                </span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            gap: s(st.stackedGap),
            minHeight: 0,
          }}
        >
          <div style={{ flex: 1, minHeight: 0 }}>{codeWindow}</div>

          {triggeredHighlight?.highlight.label && (
            <EmphasisWrapper
              emphasis={triggeredHighlight.highlight.emphasis}
              cues={cues}
              theme={theme}
              style={{
                backgroundColor: theme.bgElevated,
                border: `1px solid ${theme.borderStrong}`,
                borderRadius: s(bc.borderRadius),
                padding: `${s(bc.paddingY)}px ${s(bc.paddingX)}px`,
                display: "flex",
                alignItems: "center",
                gap: s(bc.gap),
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: s(bc.badgeFontSize),
                  fontWeight: 700,
                  color: theme.accentPrimaryLight,
                  backgroundColor: theme.highlightFill,
                  padding: `${s(bc.badgePaddingY)}px ${s(bc.badgePaddingX)}px`,
                  borderRadius: s(bc.badgeRadius),
                  flexShrink: 0,
                }}
              >
                L{triggeredHighlight.highlight.lines[0]}–
                {triggeredHighlight.highlight.lines[1]}
              </span>
              <FitText
                text={triggeredHighlight.highlight.label}
                baseFontSize={s(bc.labelFontSize)}
                maxWeightedLength={bc.labelMaxWeightedLength}
                maxLines={bc.labelMaxLines}
                fontWeight={600}
                color={theme.textHeading}
                emphasis={triggeredHighlight.highlight.emphasis}
                cues={cues}
                theme={theme}
              />
            </EmphasisWrapper>
          )}

          {codePoints.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: s(8), flexShrink: 0 }}>
              {codePoints.map((pt, idx) => (
                <RevealSlot key={pt.id} id={pt.id} cues={cues}>
                  <EmphasisWrapper
                    emphasis={pt.emphasis}
                    cues={cues}
                    theme={theme}
                    style={{
                      backgroundColor: theme.bgSurface,
                      border: `1px solid ${theme.borderSubtle}`,
                      borderRadius: s(10),
                      padding: `${s(10)}px ${s(14)}px`,
                      display: "flex",
                      alignItems: "center",
                      gap: s(10),
                    }}
                  >
                    <span
                      style={{
                        fontFamily: theme.fontMono,
                        fontSize: s(14),
                        fontWeight: 700,
                        color: theme.accentPrimaryLight,
                        flexShrink: 0,
                      }}
                    >
                      {pt.badge ?? CODE_POINT_BADGES[idx % CODE_POINT_BADGES.length]!}
                    </span>
                    <FitText
                      text={pt.title ? `${pt.title}: ${pt.text}` : pt.text}
                      baseFontSize={s(20)}
                      maxWeightedLength={36}
                      maxLines={2}
                      color={theme.textPrimary}
                      emphasis={pt.emphasis}
                      cues={cues}
                      theme={theme}
                    />
                  </EmphasisWrapper>
                </RevealSlot>
              ))}
            </div>
          )}
        </div>
      )}
    </SceneContainer>
  );
};
