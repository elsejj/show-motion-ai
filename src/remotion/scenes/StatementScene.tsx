import React from "react";
import type { ChapterTrackState } from "../../shared/hydration/chapters";
import type { BrandKitConfig, StatementContent, VisualCue } from "../../shared/ir/types";
import { createSceneMetrics, resolveResponsive } from "../../shared/theme/scene-theme";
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
  brandKit?: BrandKitConfig;
  chapterTrack?: ChapterTrackState | null;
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
  brandKit,
  chapterTrack,
}) => {
  const { isPortrait, s } = createSceneMetrics(width, height);
  const st = theme.sceneTheme.StatementScene;
  const isDivider = content.variant === "section-divider";

  const topChromeLeft =
    isDivider && !content.sectionLabel ? undefined : (
      <div style={{ display: "flex", alignItems: "center", gap: s(st.topChrome.gap) }}>
        <span
          style={{
            fontFamily: theme.fontMono,
            fontSize: s(st.topChrome.sectionLabelFontSize),
            letterSpacing: st.topChrome.sectionLabelLetterSpacing,
            color: theme.accentPrimaryLight,
            textTransform: "uppercase",
          }}
        >
          {content.sectionLabel ?? "CORE PRINCIPLE"}
        </span>
        {!isPortrait && !isDivider && (
          <>
            <span style={{ color: theme.borderSubtle }}>/</span>
            <span
              style={{
                fontFamily: theme.fontMono,
                fontSize: s(st.topChrome.templateTagFontSize),
                color: theme.textMuted,
              }}
            >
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
      footerTag=""
      bgPattern="dots"
      glowVariant="statement"
      topChromeLeft={topChromeLeft}
      brandKit={brandKit}
      chapterTrack={chapterTrack}
    >
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          textAlign: "center",
          maxWidth: resolveResponsive(st.contentMaxWidth, isPortrait),
          margin: "0 auto",
          width: isDivider ? "100%" : undefined,
        }}
      >
        {/* Eyebrow Pill with flanking divider lines in section-divider mode */}
        {content.eyebrow &&
          (isDivider ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: s(18),
                width: "100%",
                maxWidth: isPortrait ? "92%" : "72%",
                marginBottom: Math.round(s(st.eyebrow.marginBottom) * 1.15),
              }}
            >
              <div
                style={{
                  flex: 1,
                  height: 1,
                  background: `linear-gradient(90deg, transparent, ${theme.borderStrong})`,
                }}
              />
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: s(st.eyebrow.gap),
                  padding: `${s(st.eyebrow.paddingY)}px ${s(st.eyebrow.paddingX)}px`,
                  borderRadius: 999,
                  backgroundColor: theme.bgElevated,
                  border: `1px solid ${theme.borderStrong}`,
                  flexShrink: 0,
                }}
              >
                <span
                  style={{
                    width: s(st.eyebrow.dotSize),
                    height: s(st.eyebrow.dotSize),
                    borderRadius: "50%",
                    backgroundColor: theme.accentPrimary,
                  }}
                />
                <span
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: s(st.eyebrow.fontSize),
                    letterSpacing: st.eyebrow.letterSpacing,
                    textTransform: "uppercase",
                    color: theme.accentPrimaryLight,
                    fontWeight: st.eyebrow.fontWeight,
                  }}
                >
                  {content.eyebrow}
                </span>
              </div>
              <div
                style={{
                  flex: 1,
                  height: 1,
                  background: `linear-gradient(90deg, ${theme.borderStrong}, transparent)`,
                }}
              />
            </div>
          ) : (
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: s(st.eyebrow.gap),
                padding: `${s(st.eyebrow.paddingY)}px ${s(st.eyebrow.paddingX)}px`,
                borderRadius: 999,
                backgroundColor: theme.bgSurface,
                border: `1px solid ${theme.borderStrong}`,
                marginBottom: s(st.eyebrow.marginBottom),
              }}
            >
              <span
                style={{
                  width: s(st.eyebrow.dotSize),
                  height: s(st.eyebrow.dotSize),
                  borderRadius: "50%",
                  backgroundColor: theme.accentPositive,
                }}
              />
              <span
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: s(st.eyebrow.fontSize),
                  letterSpacing: st.eyebrow.letterSpacing,
                  textTransform: "uppercase",
                  color: theme.accentPrimaryLight,
                  fontWeight: st.eyebrow.fontWeight,
                }}
              >
                {content.eyebrow}
              </span>
            </div>
          ))}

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
              borderRadius: s(st.quote.borderRadius),
              padding: hasInlineMark
                ? `${s(st.quote.inlineMarkPaddingY)}px ${s(st.quote.inlineMarkPaddingX)}px`
                : `${s(st.quote.defaultPaddingY)}px ${s(st.quote.defaultPaddingX)}px`,
            }}
          >
            {hasGradientAccent ? (
              <div
                style={{
                  fontSize: s(st.quote.gradientAccentFontSize),
                  lineHeight: st.quote.lineHeight,
                  fontWeight: st.quote.fontWeight,
                  fontFamily: theme.fontDisplay,
                  color: theme.textHeading,
                  textAlign: "center",
                  letterSpacing: st.quote.letterSpacing,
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
                  fontSize: s(st.quote.fontSize),
                  lineHeight: st.quote.lineHeight,
                  fontWeight: st.quote.fontWeight,
                  fontFamily: theme.fontDisplay,
                  color: theme.textHeading,
                  textAlign: "center",
                  letterSpacing: st.quote.letterSpacing,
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
                baseFontSize={s(st.quote.fontSize)}
                maxWeightedLength={st.quote.maxWeightedLength}
                maxLines={st.quote.maxLines}
                lineHeight={st.quote.lineHeight}
                fontWeight={st.quote.fontWeight}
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
            width: s(st.divider.width),
            height: s(st.divider.height),
            borderRadius: 999,
            background: `linear-gradient(90deg, ${theme.accentPrimary}, ${theme.accentSecondary})`,
            marginTop: s(st.divider.marginTop),
            marginBottom: s(st.divider.marginBottom),
          }}
        />

        {/* Supporting Sub-statement */}
        {content.detail && (
          <FitText
            text={content.detail}
            baseFontSize={s(st.detail.fontSize)}
            maxWeightedLength={st.detail.maxWeightedLength}
            maxLines={st.detail.maxLines}
            lineHeight={st.detail.lineHeight}
            fontWeight={st.detail.fontWeight}
            fontFamily={theme.fontBody}
            color={theme.textSecondary}
            textAlign="center"
            style={{ maxWidth: resolveResponsive(st.detail.maxWidth, isPortrait) }}
          />
        )}

        {/* Attribution */}
        {content.attribution && (
          <FitText
            text={`— ${content.attribution}`}
            baseFontSize={s(st.attribution.fontSize)}
            maxWeightedLength={st.attribution.maxWeightedLength}
            maxLines={st.attribution.maxLines}
            fontWeight={st.attribution.fontWeight}
            fontFamily={theme.fontMono}
            color={theme.textMuted}
            textAlign="center"
            style={{ marginTop: content.detail ? s(st.attribution.marginTopWithDetail) : 0 }}
          />
        )}
      </div>
    </SceneContainer>
  );
};
