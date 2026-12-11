import React from "react";
import type { StatementContent, VisualCue } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper, InlineEmphasisText } from "../primitives/EmphasisWrapper";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { SceneContainer } from "./SceneContainer";

export interface StatementSceneProps {
  content: StatementContent;
  cues: VisualCue[];
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
  sceneIndex?: number;
  totalScenes?: number;
  deckTitle?: string;
}

const GradientAccentText: React.FC<{
  text: string;
  accentText: string;
  gradient: string;
  fallbackColor: string;
}> = ({ text, accentText, gradient, fallbackColor }) => {
  const idx = text.indexOf(accentText);
  if (idx < 0) return <>{text}</>;
  const before = text.slice(0, idx);
  const after = text.slice(idx + accentText.length);
  return (
    <>
      {before}
      <span
        style={{
          backgroundImage: gradient,
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          WebkitTextFillColor: "transparent",
          color: fallbackColor,
        }}
      >
        {accentText}
      </span>
      {after}
    </>
  );
};

export const StatementScene: React.FC<StatementSceneProps> = ({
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
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;
  const px = (htmlPx: number) => Math.round(htmlPx * 1.5 * scale);

  const topChromeLeft = (
    <div style={{ display: "flex", alignItems: "center", gap: px(10) }}>
      <span
        style={{
          fontFamily: theme.fontMono,
          fontSize: Math.round((isPortrait ? 22 : 18) * scale),
          letterSpacing: "0.1em",
          color: theme.accentPrimaryLight,
          textTransform: "uppercase",
        }}
      >
        {content.sectionLabel ?? "CORE PRINCIPLE"}
      </span>
      {!isPortrait && (
        <>
          <span style={{ color: theme.borderSubtle }}>/</span>
          <span
            style={{
              fontFamily: theme.fontMono,
              fontSize: Math.round(17 * scale),
              color: theme.textMuted,
            }}
          >
            TEMPLATE // STATEMENT
          </span>
        </>
      )}
    </div>
  );

  const stmt = content.statement;
  const hasInlineMark = Boolean(stmt.emphasis?.targetText && stmt.text.includes(stmt.emphasis.targetText));
  const hasGradientAccent = Boolean(
    !hasInlineMark && stmt.accentText && stmt.text.includes(stmt.accentText),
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
      footerTag="STATEMENT / SINGLE FOCUS"
      bgPattern="dots"
      glowVariant="statement"
      topChromeLeft={topChromeLeft}
    >
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          textAlign: "center",
          maxWidth: isPortrait ? "100%" : "86%",
          margin: "0 auto",
        }}
      >
        {/* Eyebrow Pill with Mint Green Dot */}
        {content.eyebrow && (
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: px(10),
              padding: `${px(7)}px ${px(16)}px`,
              borderRadius: 999,
              backgroundColor: theme.bgSurface,
              border: `1px solid ${theme.borderStrong}`,
              marginBottom: Math.round((isPortrait ? 32 : 42) * scale),
            }}
          >
            <span
              style={{
                width: px(6),
                height: px(6),
                borderRadius: "50%",
                backgroundColor: theme.accentPositive,
              }}
            />
            <span
              style={{
                fontFamily: theme.fontMono,
                fontSize: Math.round((isPortrait ? 22 : 18) * scale),
                letterSpacing: "0.18em",
                textTransform: "uppercase",
                color: theme.accentPrimaryLight,
                fontWeight: 600,
              }}
            >
              {content.eyebrow}
            </span>
          </div>
        )}

        {/* Spotlight Statement Quote */}
        <RevealSlot
          id={stmt.id}
          cues={cues}
          style={{
            width: "100%",
          }}
        >
          <EmphasisWrapper
            emphasis={stmt.emphasis}
            cues={cues}
            theme={theme}
            style={{
              borderRadius: px(20),
              padding: hasInlineMark
                ? `${px(8)}px ${px(12)}px`
                : `${px(18)}px ${px(28)}px`,
            }}
          >
            {hasGradientAccent ? (
              <div
                style={{
                  fontSize: Math.round((isPortrait ? 56 : 74) * scale),
                  lineHeight: 1.24,
                  fontWeight: 800,
                  fontFamily: theme.fontDisplay,
                  color: theme.textHeading,
                  textAlign: "center",
                  letterSpacing: "-0.015em",
                  overflowWrap: "anywhere",
                  wordBreak: "break-word",
                }}
              >
                <GradientAccentText
                  text={stmt.text}
                  accentText={stmt.accentText!}
                  gradient={theme.titleGradient}
                  fallbackColor={theme.accentPrimaryLight}
                />
              </div>
            ) : hasInlineMark ? (
              <div
                style={{
                  fontSize: Math.round((isPortrait ? 56 : 72) * scale),
                  lineHeight: 1.24,
                  fontWeight: 800,
                  fontFamily: theme.fontDisplay,
                  color: theme.textHeading,
                  textAlign: "center",
                  letterSpacing: "-0.015em",
                  overflowWrap: "anywhere",
                  wordBreak: "break-word",
                }}
              >
                <InlineEmphasisText
                  text={stmt.text}
                  emphasis={stmt.emphasis}
                  cues={cues}
                  theme={theme}
                />
              </div>
            ) : (
              <FitText
                text={stmt.text}
                baseFontSize={Math.round((isPortrait ? 56 : 72) * scale)}
                maxWeightedLength={45}
                maxLines={4}
                lineHeight={1.24}
                fontWeight={800}
                fontFamily={theme.fontDisplay}
                color={theme.textHeading}
                textAlign="center"
              />
            )}
          </EmphasisWrapper>
        </RevealSlot>

        {/* Gradient Accent Divider */}
        <div
          style={{
            width: px(96),
            height: px(4),
            borderRadius: 999,
            background: `linear-gradient(90deg, ${theme.accentPrimary}, ${theme.accentSecondary})`,
            marginTop: Math.round((isPortrait ? 30 : 38) * scale),
            marginBottom: Math.round((isPortrait ? 28 : 34) * scale),
          }}
        />

        {/* Supporting Sub-statement */}
        {content.detail && (
          <FitText
            text={content.detail}
            baseFontSize={Math.round((isPortrait ? 32 : 31) * scale)}
            maxWeightedLength={55}
            maxLines={3}
            lineHeight={1.55}
            fontWeight={400}
            fontFamily={theme.fontBody}
            color={theme.textSecondary}
            textAlign="center"
            style={{ maxWidth: isPortrait ? "100%" : "80%" }}
          />
        )}

        {/* Attribution */}
        {content.attribution && (
          <FitText
            text={`— ${content.attribution}`}
            baseFontSize={Math.round((isPortrait ? 28 : 24) * scale)}
            maxWeightedLength={32}
            maxLines={2}
            fontWeight={500}
            fontFamily={theme.fontMono}
            color={theme.textMuted}
            textAlign="center"
            style={{ marginTop: Math.round((content.detail ? 18 : 0) * scale) }}
          />
        )}
      </div>
    </SceneContainer>
  );
};
