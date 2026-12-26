import React from "react";
import { AbsoluteFill, Img } from "remotion";
import type { ChapterTrackState } from "../../shared/hydration/chapters";
import type { BrandKitConfig, SceneType } from "../../shared/ir/types";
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
  decorLayer?: React.ReactNode;
  brandKit?: BrandKitConfig;
  chapterTrack?: ChapterTrackState | null;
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
  decorLayer,
  brandKit,
  chapterTrack,
  children,
}) => {
  const { isPortrait, s } = createSceneMetrics(width, height);
  const st = theme.sceneTheme;

  const padX = s(st.padding.x);
  const padTop = s(st.padding.top);
  const padBottom = s(
    burnCaptions ? st.padding.bottomWithCaptions : st.padding.bottom,
  );

  const logoUrl = brandKit?.logoUrl?.trim();
  const isCover = glowVariant === "cover";
  const shouldShowLogo = Boolean(logoUrl) && !(isCover && brandKit?.hideLogoOnCover);
  const logoPosition = brandKit?.logoPosition ?? "top-right";
  const logoOpacity = Math.max(0.2, Math.min(1, brandKit?.logoOpacity ?? 0.85));

  const brandLogoNode =
    shouldShowLogo && logoUrl ? (
      <div
        data-brand-logo={logoPosition}
        style={{
          display: "inline-flex",
          alignItems: "center",
          flexShrink: 0,
          opacity: logoOpacity,
        }}
      >
        <Img
          src={logoUrl}
          alt={brandKit?.name ?? "Brand Logo"}
          style={{
            maxHeight: s(isPortrait ? 32 : 36),
            maxWidth: s(isPortrait ? 110 : 140),
            width: "auto",
            height: "auto",
            objectFit: "contain",
            display: "block",
          }}
        />
      </div>
    ) : null;

  const slideCounter = formatSlideIndex(sceneIndex, totalScenes);
  const showTopChrome = Boolean(
    topChromeLeft ||
      badgeLabel ||
      templateTag ||
      slideCounter ||
      ((logoPosition === "top-left" || logoPosition === "top-right") && brandLogoNode),
  );
  const showChapterBar = Boolean(
    chapterTrack && chapterTrack.chapters.length > 0 && !isCover,
  );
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
      data-scene-root="true"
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
      {/* Decorative Background Layer (clipped to viewport so negative offsets never inflate scene-root scroll bounds) */}
      {(patternStyle || glowSpotlights.length > 0 || decorLayer) && (
        <div
          aria-hidden="true"
          data-scene-decor="true"
          style={{
            position: "absolute",
            inset: 0,
            overflow: "hidden",
            pointerEvents: "none",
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

          {decorLayer}
        </div>
      )}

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
        {/* Global Chapter Progress Bar */}
        {showChapterBar && chapterTrack && (
          <div
            data-chapter-bar="true"
            style={{
              marginBottom: s(isPortrait ? 12 : 14),
              flexShrink: 0,
            }}
          >
            {isPortrait ? (
              <div style={{ display: "flex", flexDirection: "column", gap: s(6) }}>
                <div style={{ display: "flex", alignItems: "center", gap: s(6) }}>
                  {chapterTrack.chapters.map((ch, idx) => {
                    const isActive = idx === chapterTrack.activeChapterIndex;
                    const isReached = idx <= chapterTrack.activeChapterIndex;
                    return (
                      <div
                        key={`ch-${idx}-${ch.label}`}
                        style={{
                          flex: 1,
                          height: s(4),
                          borderRadius: 999,
                          backgroundColor: isReached
                            ? theme.accentPrimary
                            : theme.borderSubtle,
                          opacity: isActive ? 1 : isReached ? 0.65 : 0.45,
                        }}
                      />
                    );
                  })}
                </div>
                {chapterTrack.activeChapterIndex >= 0 && (
                  <div
                    style={{
                      fontFamily: theme.fontMono,
                      fontSize: s(15),
                      fontWeight: 600,
                      color: theme.textSecondary,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {`${String(chapterTrack.activeChapterIndex + 1).padStart(2, "0")}/${String(chapterTrack.chapters.length).padStart(2, "0")} · ${chapterTrack.chapters[chapterTrack.activeChapterIndex]!.label}`}
                  </div>
                )}
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "flex-start", gap: s(10) }}>
                {chapterTrack.chapters.map((ch, idx) => {
                  const isActive = idx === chapterTrack.activeChapterIndex;
                  const isDone = idx < chapterTrack.activeChapterIndex;
                  const isReached = idx <= chapterTrack.activeChapterIndex;
                  return (
                    <div
                      key={`ch-${idx}-${ch.label}`}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        flexDirection: "column",
                        gap: s(5),
                      }}
                    >
                      <div
                        style={{
                          height: s(3),
                          borderRadius: 999,
                          backgroundColor: isReached
                            ? theme.accentPrimary
                            : theme.borderSubtle,
                          opacity: isActive ? 1 : isDone ? 0.6 : 0.45,
                          boxShadow: isActive
                            ? `0 0 ${s(8)}px ${theme.glowPrimary}`
                            : undefined,
                        }}
                      />
                      <div
                        style={{
                          fontFamily: theme.fontMono,
                          fontSize: s(13),
                          fontWeight: isActive ? 700 : 500,
                          color: isActive
                            ? theme.textHeading
                            : isDone
                              ? theme.textSecondary
                              : theme.textMuted,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {ch.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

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
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: s(st.topChrome.leftGap),
                minWidth: 0,
              }}
            >
              {logoPosition === "top-left" && brandLogoNode}
              {topChromeLeft ? (
                topChromeLeft
              ) : (
                <>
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
                </>
              )}
            </div>

            {(slideCounter || (logoPosition === "top-right" && brandLogoNode)) && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: s(st.topChrome.leftGap),
                  flexShrink: 0,
                }}
              >
                {logoPosition === "top-right" && brandLogoNode}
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
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: s(st.bottomChrome.gap),
                flexShrink: 0,
              }}
            >
              {!isPortrait && footerTag && (
                <span style={{ whiteSpace: "nowrap", flexShrink: 0 }}>{footerTag}</span>
              )}
              {logoPosition === "bottom-right" && brandLogoNode}
            </div>
          </div>
        )}
      </div>

      {/* Floating bottom-right logo when footer is hidden or hard captions are enabled */}
      {logoPosition === "bottom-right" && !showBottomChrome && brandLogoNode && (
        <div
          style={{
            position: "absolute",
            right: padX,
            bottom: burnCaptions ? s(st.padding.bottomWithCaptions) + s(10) : s(16),
            zIndex: 5,
            pointerEvents: "none",
          }}
        >
          {brandLogoNode}
        </div>
      )}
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
