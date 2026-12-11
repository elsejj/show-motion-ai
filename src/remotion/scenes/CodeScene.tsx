import React, { useMemo } from "react";
import { useCurrentFrame } from "remotion";
import type { CodeContent, CodeHighlight, VisualCue } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper } from "../primitives/EmphasisWrapper";
import { FitText } from "../primitives/FitText";
import { highlightCodeLines } from "../shiki-highlighter";
import { SceneContainer, SceneHeader } from "./SceneContainer";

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
}) => {
  const frame = useCurrentFrame();
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;
  const px = (htmlPx: number) => Math.round(htmlPx * 1.5 * scale);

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

  const hasSideCallouts = !isPortrait && content.highlights.length > 0;
  const codeFontSize = Math.round(
    (isPortrait
      ? maxLineChars <= 38 && highlighted.lines.length <= 12
        ? 26
        : maxLineChars <= 50
          ? 22
          : 18
      : highlighted.lines.length > 13
        ? 18
        : hasSideCallouts && maxLineChars > 52
          ? 18
          : 21) * scale,
  );

  const activeRange = triggeredHighlight?.highlight.lines ?? null;
  const visibleHighlights = content.highlights.slice(0, 4);

  const codeWindow = (
    <div
      style={{
        height: "100%",
        backgroundColor: theme.isDark ? theme.bgCode : highlighted.bg,
        border: `1px solid ${theme.borderSubtle}`,
        borderRadius: px(16),
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        boxShadow: "0 24px 56px rgba(0, 0, 0, 0.32)",
        minHeight: 0,
      }}
    >
      {/* Window chrome header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: `${px(12)}px ${px(20)}px`,
          borderBottom: `1px solid ${theme.borderSubtle}`,
          backgroundColor: theme.bgSurface,
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: px(14) }}>
          <div style={{ display: "flex", gap: px(8) }}>
            <span
              style={{
                width: px(11),
                height: px(11),
                borderRadius: "50%",
                backgroundColor: "#FB7185",
              }}
            />
            <span
              style={{
                width: px(11),
                height: px(11),
                borderRadius: "50%",
                backgroundColor: "#FBBF24",
              }}
            />
            <span
              style={{
                width: px(11),
                height: px(11),
                borderRadius: "50%",
                backgroundColor: theme.accentPositive,
              }}
            />
          </div>
          <span
            style={{
              fontFamily: theme.fontMono,
              fontSize: Math.round((isPortrait ? 22 : 18) * scale),
              color: theme.textPrimary,
            }}
          >
            {content.filename ?? content.language}
          </span>
        </div>

        <span
          style={{
            padding: `${px(3)}px ${px(8)}px`,
            borderRadius: px(6),
            backgroundColor: theme.bgElevated,
            border: `1px solid ${theme.borderStrong}`,
            fontFamily: theme.fontMono,
            fontSize: Math.round((isPortrait ? 18 : 16) * scale),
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
          padding: `${px(16)}px 0`,
          fontFamily: theme.fontMono,
          fontSize: codeFontSize,
          lineHeight: 1.72,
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

          return (
            <div
              key={lineNo}
              style={{
                display: "flex",
                alignItems: "baseline",
                padding: `${px(1)}px ${px(20)}px`,
                opacity: isFocused ? 1 : 0.4,
                backgroundColor: isActiveSpotlight
                  ? theme.highlightFill
                  : "transparent",
                borderLeft: isActiveSpotlight
                  ? `${px(3)}px solid ${theme.accentPrimary}`
                  : `${px(3)}px solid transparent`,
              }}
            >
              <span
                style={{
                  width: px(36),
                  flexShrink: 0,
                  color: isActiveSpotlight
                    ? theme.accentPrimary
                    : theme.textMuted,
                  fontWeight: isActiveSpotlight ? 700 : 400,
                  userSelect: "none",
                  fontSize: Math.round(codeFontSize * 0.88),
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
            gridTemplateColumns: "1.35fr 1fr",
            gap: px(28),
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
              gap: px(16),
              minHeight: 0,
            }}
          >
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: px(16),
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
                      opacity: revealed ? 1 : 0.32,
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
                        borderRadius: px(16),
                        padding: `${px(18)}px ${px(22)}px`,
                        boxShadow: isActive
                          ? `0 0 ${px(28)}px ${theme.glowPrimary}`
                          : undefined,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: px(10),
                          marginBottom: px(10),
                        }}
                      >
                        <span
                          style={{
                            padding: `${px(4)}px ${px(10)}px`,
                            borderRadius: px(6),
                            backgroundColor: isActive
                              ? theme.highlightFill
                              : theme.bgBadge,
                            border: isActive
                              ? `1px solid ${theme.borderStrong}`
                              : "none",
                            fontFamily: theme.fontMono,
                            fontSize: Math.round(17 * scale),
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
                              fontSize: Math.round(18 * scale),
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
                          baseFontSize={Math.round(29 * scale)}
                          maxWeightedLength={24}
                          maxLines={2}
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
                          baseFontSize={Math.round(21 * scale)}
                          maxWeightedLength={52}
                          maxLines={3}
                          lineHeight={1.55}
                          color={isActive ? theme.textPrimary : theme.textSecondary}
                          emphasis={hl.emphasis}
                          cues={cues}
                          theme={theme}
                          style={{ marginTop: px(8) }}
                        />
                      )}
                    </EmphasisWrapper>
                  </div>
                );
              })}
            </div>

            {content.footerNote && (
              <div
                style={{
                  padding: `${px(14)}px ${px(18)}px`,
                  borderRadius: px(12),
                  backgroundColor: theme.bgSurface,
                  border: `1px solid ${theme.borderSubtle}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: px(12),
                  flexShrink: 0,
                }}
              >
                <span
                  style={{
                    fontSize: Math.round(21 * scale),
                    color: theme.textSecondary,
                  }}
                >
                  {content.footerNote.label}
                </span>
                <span
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: Math.round(18 * scale),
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
            gap: px(18),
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
                borderRadius: px(14),
                padding: `${px(14)}px ${px(20)}px`,
                display: "flex",
                alignItems: "center",
                gap: px(14),
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: Math.round((isPortrait ? 23 : 19) * scale),
                  fontWeight: 700,
                  color: theme.accentPrimaryLight,
                  backgroundColor: theme.highlightFill,
                  padding: `${px(5)}px ${px(10)}px`,
                  borderRadius: px(8),
                  flexShrink: 0,
                }}
              >
                L{triggeredHighlight.highlight.lines[0]}–
                {triggeredHighlight.highlight.lines[1]}
              </span>
              <FitText
                text={triggeredHighlight.highlight.label}
                baseFontSize={Math.round((isPortrait ? 30 : 26) * scale)}
                maxWeightedLength={24}
                maxLines={2}
                fontWeight={600}
                color={theme.textHeading}
                emphasis={triggeredHighlight.highlight.emphasis}
                cues={cues}
                theme={theme}
              />
            </EmphasisWrapper>
          )}
        </div>
      )}
    </SceneContainer>
  );
};
