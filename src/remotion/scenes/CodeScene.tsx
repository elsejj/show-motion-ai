import React, { useMemo } from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CodeContent, VisualCue } from "../../shared/ir/types";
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
}

export const CodeScene: React.FC<CodeSceneProps> = ({
  content,
  cues,
  theme,
  width,
  height,
  burnCaptions,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;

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

  const codeFontSize = Math.round(
    (highlighted.lines.length > 11 ? 20 : 24) * scale,
  );

  const activeRange = triggeredHighlight?.highlight.lines ?? null;
  const cardProgress = triggeredHighlight
    ? spring({
        frame: frame - triggeredHighlight.frame,
        fps,
        config: { damping: 18, stiffness: 160 },
      })
    : 0;

  return (
    <SceneContainer
      theme={theme}
      width={width}
      height={height}
      burnCaptions={burnCaptions}
    >
      <SceneHeader
        title={content.title}
        theme={theme}
        scale={scale}
        isPortrait={isPortrait}
      />

      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          gap: Math.round(22 * scale),
          minHeight: 0,
        }}
      >
        <div
          style={{
            flex: 1,
            backgroundColor: highlighted.bg,
            border: `1px solid ${theme.borderSubtle}`,
            borderRadius: Math.round(20 * scale),
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
            boxShadow: "0 20px 50px rgba(0, 0, 0, 0.24)",
            minHeight: 0,
          }}
        >
          {/* Window chrome header */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: `${Math.round(14 * scale)}px ${Math.round(22 * scale)}px`,
              borderBottom: `1px solid ${theme.borderSubtle}`,
              backgroundColor: theme.bgElevated,
            }}
          >
            <div style={{ display: "flex", gap: Math.round(10 * scale) }}>
              <span
                style={{
                  width: Math.round(13 * scale),
                  height: Math.round(13 * scale),
                  borderRadius: "50%",
                  backgroundColor: "#FB7185",
                }}
              />
              <span
                style={{
                  width: Math.round(13 * scale),
                  height: Math.round(13 * scale),
                  borderRadius: "50%",
                  backgroundColor: "#FBBF24",
                }}
              />
              <span
                style={{
                  width: Math.round(13 * scale),
                  height: Math.round(13 * scale),
                  borderRadius: "50%",
                  backgroundColor: "#34D399",
                }}
              />
            </div>

            <div
              style={{
                fontFamily: theme.fontMono,
                fontSize: Math.round(20 * scale),
                color: theme.textSecondary,
              }}
            >
              {content.filename ?? content.language}
            </div>
          </div>

          {/* Code lines */}
          <div
            style={{
              flex: 1,
              padding: `${Math.round(22 * scale)}px 0`,
              fontFamily: theme.fontMono,
              fontSize: codeFontSize,
              lineHeight: 1.55,
              overflow: "hidden",
            }}
          >
            {highlighted.lines.map((tokens, idx) => {
              const lineNo = idx + 1;
              const isFocused =
                activeRange === null ||
                (lineNo >= activeRange[0] && lineNo <= activeRange[1]);

              return (
                <div
                  key={lineNo}
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                    padding: `${Math.round(2 * scale)}px ${Math.round(24 * scale)}px`,
                    opacity: isFocused ? 1 : 0.35,
                    backgroundColor:
                      activeRange !== null && isFocused
                        ? theme.highlightFill
                        : "transparent",
                    borderLeft:
                      activeRange !== null && isFocused
                        ? `${Math.round(4 * scale)}px solid ${theme.accentPrimary}`
                        : `${Math.round(4 * scale)}px solid transparent`,
                  }}
                >
                  <span
                    style={{
                      width: Math.round(52 * scale),
                      flexShrink: 0,
                      color: theme.textSecondary,
                      opacity: 0.6,
                      userSelect: "none",
                      fontSize: Math.round(codeFontSize * 0.85),
                    }}
                  >
                    {String(lineNo).padStart(2, " ")}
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

        {/* Active highlight annotation */}
        {triggeredHighlight?.highlight.label && (
          <div
            style={{
              opacity: interpolate(cardProgress, [0, 1], [0, 1]),
              transform: `translateY(${interpolate(cardProgress, [0, 1], [12, 0])}px)`,
            }}
          >
            <EmphasisWrapper
              emphasis={triggeredHighlight.highlight.emphasis}
              cues={cues}
              theme={theme}
              style={{
                backgroundColor: theme.bgSurface,
                border: `1px solid ${theme.accentPrimary}`,
                borderRadius: Math.round(16 * scale),
                padding: `${Math.round(16 * scale)}px ${Math.round(24 * scale)}px`,
                display: "flex",
                alignItems: "center",
                gap: Math.round(16 * scale),
              }}
            >
              <span
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: Math.round(20 * scale),
                  fontWeight: 700,
                  color: theme.accentPrimary,
                  backgroundColor: theme.bgElevated,
                  padding: `${Math.round(6 * scale)}px ${Math.round(12 * scale)}px`,
                  borderRadius: Math.round(8 * scale),
                  flexShrink: 0,
                }}
              >
                L{triggeredHighlight.highlight.lines[0]}–
                {triggeredHighlight.highlight.lines[1]}
              </span>
              <FitText
                text={triggeredHighlight.highlight.label}
                baseFontSize={Math.round(26 * scale)}
                maxWeightedLength={24}
                maxLines={2}
                fontWeight={600}
                color={theme.textPrimary}
                emphasis={triggeredHighlight.highlight.emphasis}
                cues={cues}
                theme={theme}
              />
            </EmphasisWrapper>
          </div>
        )}
      </div>
    </SceneContainer>
  );
};
