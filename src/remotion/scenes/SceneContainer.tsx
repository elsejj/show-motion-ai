import React from "react";
import { AbsoluteFill } from "remotion";
import type { SceneType } from "../../shared/ir/types";
import {
  createSceneMetrics,
  resolveResponsive,
  scaleThemeValue,
  type ResponsiveValue,
  type SceneGlowSpotlightTheme,
} from "../../shared/theme/scene-theme";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { FitText } from "../primitives/FitText";

export interface SceneContainerProps {
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
  sceneIndex?: number;
  totalScenes?: number;
  deckTitle?: string;
  badgeLabel?: string;
  templateTag?: string;
  footerTag?: string;
  bgPattern?: "grid" | "dots" | "none";
  glowVariant?: SceneType;
  hideFooter?: boolean;
  topChromeLeft?: React.ReactNode;
  children: React.ReactNode;
}

function formatSlideIndex(sceneIndex?: number, totalScenes?: number): string | null {
  if (sceneIndex === undefined || totalScenes === undefined || totalScenes <= 0) {
    return null;
  }
  const cur = String(sceneIndex + 1).padStart(2, "0");
  const tot = String(totalScenes).padStart(2, "0");
  return `${cur} / ${tot}`;
}

function resolveGlowOffset(
  value: ResponsiveValue<number> | string | undefined,
  s: (v: ResponsiveValue<number>) => number,
): number | string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string") return value;
  return s(value);
}

function resolveGlowColor(
  tone: SceneGlowSpotlightTheme["tone"],
  theme: ThemeTokens,
): string {
  if (tone === "secondary") return theme.glowSecondary;
  if (tone === "positive") return theme.glowPositive;
  return theme.glowPrimary;
}

export const SceneContainer: React.FC<SceneContainerProps> = ({
  theme,
  width,
  height,
  burnCaptions,
  sceneIndex,
  totalScenes,
  deckTitle,
  badgeLabel,
  templateTag,
  footerTag,
  bgPattern = "none",
  glowVariant = "cover",
  hideFooter = false,
  topChromeLeft,
  children,
}) => {
  const { isPortrait, s } = createSceneMetrics(width, height);
  const st = theme.sceneTheme;

  const padX = s(st.padding.x);
  const padTop = s(st.padding.top);
  const padBottom = s(
    burnCaptions ? st.padding.bottomWithCaptions : st.padding.bottom,
  );

  const slideCounter = formatSlideIndex(sceneIndex, totalScenes);
  const showTopChrome = Boolean(topChromeLeft || badgeLabel || templateTag || slideCounter);
  const showBottomChrome = !hideFooter && !burnCaptions && Boolean(deckTitle || footerTag);

  const gridSize = s(st.pattern.gridSize);
  const dotsSize = s(st.pattern.dotsSize);
  const patternStyle: React.CSSProperties | null =
    bgPattern === "grid"
      ? {
          backgroundImage: `linear-gradient(to right, ${theme.gridColor} 1px, transparent 1px), linear-gradient(to bottom, ${theme.gridColor} 1px, transparent 1px)`,
          backgroundSize: `${gridSize}px ${gridSize}px`,
        }
      : bgPattern === "dots"
        ? {
            backgroundImage: `radial-gradient(${theme.dotColor} 1px, transparent 1px)`,
            backgroundSize: `${dotsSize}px ${dotsSize}px`,
          }
        : null;

  const glowSpotlights = st.glow[glowVariant] ?? [];

  return (
    <AbsoluteFill
      style={{
        backgroundColor: theme.bgCanvas,
        color: theme.textPrimary,
        fontFamily: theme.fontBody,
        paddingLeft: padX,
        paddingRight: padX,
        paddingTop: padTop,
        paddingBottom: padBottom,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      {/* Background texture */}
      {patternStyle && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            ...patternStyle,
          }}
        />
      )}

      {/* Ambient radial spotlights matching each template */}
      {glowSpotlights.map((spot, idx) => (
        <div
          key={`${glowVariant}-glow-${idx}`}
          aria-hidden="true"
          style={{
            position: "absolute",
            top: resolveGlowOffset(spot.top, s),
            right: resolveGlowOffset(spot.right, s),
            bottom: resolveGlowOffset(spot.bottom, s),
            left: resolveGlowOffset(spot.left, s),
            transform: spot.transform,
            width: s(spot.width),
            height: s(spot.height),
            borderRadius: "50%",
            background: `radial-gradient(circle, ${resolveGlowColor(spot.tone, theme)} 0%, transparent ${spot.stopPercent}%)`,
            pointerEvents: "none",
          }}
        />
      ))}

      <div
        style={{
          position: "relative",
          zIndex: 1,
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          minHeight: 0,
        }}
      >
        {/* Top Chrome Bar */}
        {showTopChrome && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: s(st.topChrome.gap),
              marginBottom: s(st.topChrome.marginBottom),
              flexShrink: 0,
            }}
          >
            {topChromeLeft ? (
              topChromeLeft
            ) : (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: s(st.topChrome.leftGap),
                  minWidth: 0,
                }}
              >
                {badgeLabel && (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      padding: `${s(st.topChrome.badgePaddingY)}px ${s(st.topChrome.badgePaddingX)}px`,
                      borderRadius: s(st.topChrome.badgeRadius),
                      backgroundColor: theme.bgElevated,
                      border: `1px solid ${theme.borderStrong}`,
                      fontFamily: theme.fontMono,
                      fontSize: s(st.topChrome.badgeFontSize),
                      fontWeight: st.topChrome.badgeFontWeight,
                      color: theme.accentPrimaryLight,
                      letterSpacing: st.topChrome.badgeLetterSpacing,
                      textTransform: "uppercase",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {badgeLabel}
                  </span>
                )}
                {!isPortrait && templateTag && (
                  <span
                    style={{
                      fontFamily: theme.fontMono,
                      fontSize: s(st.topChrome.templateTagFontSize),
                      color: theme.textMuted,
                      letterSpacing: st.topChrome.templateTagLetterSpacing,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {templateTag}
                  </span>
                )}
              </div>
            )}

            {slideCounter && (
              <div
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: s(st.topChrome.slideCounterFontSize),
                  color: theme.textSecondary,
                  letterSpacing: st.topChrome.slideCounterLetterSpacing,
                  flexShrink: 0,
                }}
              >
                {slideCounter}
              </div>
            )}
          </div>
        )}

        {/* Main Content */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
          }}
        >
          {children}
        </div>

        {/* Bottom Chrome Bar */}
        {showBottomChrome && (
          <div
            style={{
              marginTop: s(st.bottomChrome.marginTop),
              paddingTop: s(st.bottomChrome.paddingTop),
              borderTop: `1px solid ${theme.borderSubtle}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: s(st.bottomChrome.gap),
              fontFamily: theme.fontMono,
              fontSize: s(st.bottomChrome.fontSize),
              color: theme.textMuted,
              letterSpacing: st.bottomChrome.letterSpacing,
              flexShrink: 0,
            }}
          >
            <span
              style={{
                textTransform: "uppercase",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {deckTitle ?? "PRESENTATION DECK"}
            </span>
            {!isPortrait && footerTag && (
              <span style={{ whiteSpace: "nowrap", flexShrink: 0 }}>{footerTag}</span>
            )}
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

export interface SceneHeaderProps {
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  theme: ThemeTokens;
  scale: number;
  isPortrait: boolean;
  eyebrow?: string;
}

export const SceneHeader: React.FC<SceneHeaderProps> = ({
  title,
  subtitle,
  rightSlot,
  theme,
  scale,
  isPortrait,
  eyebrow,
}) => {
  const st = theme.sceneTheme;
  const s = (value: ResponsiveValue<number>) => scaleThemeValue(value, isPortrait, scale);

  return (
    <div
      style={{
        marginBottom: s(st.header.marginBottom),
        flexShrink: 0,
      }}
    >
      {eyebrow && (
        <div
          style={{
            fontFamily: theme.fontMono,
            fontSize: s(st.eyebrowFontSize),
            fontWeight: st.eyebrowFontWeight,
            letterSpacing: st.eyebrowLetterSpacing,
            textTransform: "uppercase",
            color: theme.accentPrimary,
            marginBottom: s(st.eyebrowMarginBottom),
          }}
        >
          {eyebrow}
        </div>
      )}
      <div
        style={{
          display: "flex",
          flexDirection: isPortrait ? "column" : "row",
          alignItems: isPortrait ? "flex-start" : "flex-end",
          justifyContent: "space-between",
          gap: s(st.header.rowGap),
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <FitText
            text={title}
            baseFontSize={s(st.titleFontSize)}
            maxWeightedLength={st.titleMaxWeightedLength}
            maxLines={st.titleMaxLines}
            lineHeight={st.titleLineHeight}
            fontWeight={st.titleFontWeight}
            fontFamily={theme.fontDisplay}
            color={theme.textHeading}
          />
          {subtitle && (
            <FitText
              text={subtitle}
              baseFontSize={s(st.subtitleFontSize)}
              maxWeightedLength={st.subtitleMaxWeightedLength}
              maxLines={st.subtitleMaxLines}
              lineHeight={st.subtitleLineHeight}
              fontWeight={st.subtitleFontWeight}
              fontFamily={theme.fontBody}
              color={theme.textSecondary}
              style={{ marginTop: s(st.subtitleMarginTop) }}
            />
          )}
        </div>
        {rightSlot && <div style={{ flexShrink: 0 }}>{rightSlot}</div>}
      </div>
    </div>
  );
};

export { resolveResponsive };
