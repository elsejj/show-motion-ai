import React from "react";
import { AbsoluteFill, Img } from "remotion";
import type { ThumbnailConfig } from "../shared/ir/publish";
import type { BrandKitConfig } from "../shared/ir/types";
import { createSceneMetrics } from "../shared/theme/scene-theme";
import { getThemeTokens } from "../shared/theme/tokens";
import { weightedLength } from "../shared/validator/rules";
import { useRemotionFonts } from "./fonts";

export type ThumbnailCompositionProps = {
  [key: string]: unknown;
  config: ThumbnailConfig;
  width: number;
  height: number;
  brandKit?: BrandKitConfig;
  backgroundImageUrl?: string | null;
};

function computeThumbnailTitleSize(
  title: string,
  baseSize: number,
  isPortrait: boolean,
): number {
  const len = weightedLength(title);
  if (len <= 10) return Math.round(baseSize * (isPortrait ? 1.04 : 1.1));
  if (len <= 15) return baseSize;
  if (len <= 22) return Math.round(baseSize * 0.88);
  if (len <= 30) return Math.round(baseSize * 0.78);
  return Math.round(baseSize * 0.7);
}

export const ThumbnailComposition: React.FC<ThumbnailCompositionProps> = ({
  config,
  width,
  height,
  brandKit,
  backgroundImageUrl,
}) => {
  useRemotionFonts();

  const mergedBrandKit: BrandKitConfig | undefined =
    brandKit || config.accentColor
      ? {
          ...brandKit,
          ...(config.accentColor ? { primaryColor: config.accentColor } : {}),
        }
      : undefined;

  const theme = getThemeTokens(config.theme, mergedBrandKit);
  const { isPortrait, s } = createSceneMetrics(width, height);
  const isCompactRatio = !isPortrait && width / Math.max(1, height) < 1.5; // 4:3

  const padX = s(isPortrait ? 72 : isCompactRatio ? 80 : 96);
  const padTop = s(isPortrait ? 80 : 68);
  // Reserve extra bottom space & right corner clearance so Bilibili/YouTube duration badges never collide
  const padBottom = s(isPortrait ? 120 : 88);
  const rightBadgeClearance = s(isPortrait ? 200 : 240);

  const hasBgImage = Boolean(backgroundImageUrl);
  const hasMetric = Boolean(config.metricValue);
  const isEditorialPunch = config.style === "editorial-punch";
  const isSplitCard = config.style === "split-card" || (hasMetric && !isPortrait);

  const baseTitlePx = s(isPortrait ? 98 : isCompactRatio ? 104 : 114);
  const titleFontSize = computeThumbnailTitleSize(
    config.title,
    baseTitlePx,
    isPortrait,
  );
  const highlightFontSize = Math.round(titleFontSize * 0.78);
  const subtitleFontSize = s(isPortrait ? 38 : 36);

  const badgeTextColor = theme.isDark ? "#06111F" : "#FFFFFF";
  const titleShadow = theme.isDark
    ? "0 8px 32px rgba(0, 0, 0, 0.55)"
    : "0 4px 16px rgba(15, 23, 42, 0.08)";

  return (
    <AbsoluteFill
      style={{
        backgroundColor: theme.bgCanvas,
        color: theme.textPrimary,
        fontFamily: theme.fontBody,
        overflow: "hidden",
      }}
    >
      {/* Background image + high-contrast directional scrim */}
      {hasBgImage && backgroundImageUrl && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
          }}
        >
          <Img
            src={backgroundImageUrl}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: theme.isDark
                ? "linear-gradient(110deg, rgba(4, 14, 28, 0.94) 0%, rgba(4, 14, 28, 0.84) 55%, rgba(4, 14, 28, 0.58) 100%)"
                : "linear-gradient(110deg, rgba(248, 250, 252, 0.95) 0%, rgba(248, 250, 252, 0.86) 55%, rgba(248, 250, 252, 0.58) 100%)",
            }}
          />
        </div>
      )}

      {/* Subtle texture + high-impact radial spotlights */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          backgroundImage: `radial-gradient(${theme.dotColor} 1.5px, transparent 1.5px)`,
          backgroundSize: `${s(32)}px ${s(32)}px`,
          opacity: hasBgImage ? 0.35 : 0.9,
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          top: -s(180),
          right: -s(140),
          width: s(860),
          height: s(860),
          borderRadius: "50%",
          background: `radial-gradient(circle, ${theme.glowPrimary} 0%, transparent 68%)`,
          pointerEvents: "none",
        }}
      />
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          bottom: -s(220),
          left: -s(120),
          width: s(740),
          height: s(740),
          borderRadius: "50%",
          background: `radial-gradient(circle, ${theme.glowSecondary} 0%, transparent 70%)`,
          pointerEvents: "none",
        }}
      />

      {/* Accent edge stripe */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          bottom: 0,
          width: s(14),
          background: theme.titleGradient,
        }}
      />

      {/* Main safe-area stage */}
      <div
        style={{
          position: "relative",
          zIndex: 1,
          width: "100%",
          height: "100%",
          paddingLeft: padX,
          paddingRight: padX,
          paddingTop: padTop,
          paddingBottom: padBottom,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          boxSizing: "border-box",
        }}
      >
        {/* Top bar: high-contrast pill badge + optional brand logo */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: s(24),
            minHeight: s(56),
          }}
        >
          <div>
            {config.badge && (
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: s(10),
                  padding: `${s(12)}px ${s(26)}px`,
                  borderRadius: s(12),
                  backgroundColor: theme.accentPrimary,
                  color: badgeTextColor,
                  fontFamily: theme.fontMono,
                  fontSize: s(isPortrait ? 30 : 26),
                  fontWeight: 800,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  boxShadow: `0 8px 28px ${theme.glowPrimary}`,
                }}
              >
                {config.badge}
              </span>
            )}
          </div>

          {brandKit?.logoUrl && (
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                opacity: Math.max(0.35, Math.min(1, brandKit.logoOpacity ?? 0.9)),
              }}
            >
              <Img
                src={brandKit.logoUrl}
                alt={brandKit.name ?? "Brand Logo"}
                style={{
                  maxHeight: s(52),
                  maxWidth: s(180),
                  width: "auto",
                  height: "auto",
                  objectFit: "contain",
                }}
              />
            </div>
          )}
        </div>

        {/* Center headline + optional metric card */}
        <div
          style={{
            flex: 1,
            display: isSplitCard && hasMetric ? "grid" : "flex",
            ...(isSplitCard && hasMetric
              ? {
                  gridTemplateColumns: "1.35fr 0.65fr",
                  gap: s(48),
                  alignItems: "center",
                }
              : {
                  flexDirection: "column",
                  justifyContent: "center",
                  alignItems: "flex-start",
                  gap: s(28),
                }),
            paddingTop: s(20),
            paddingBottom: s(20),
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-start",
              gap: s(22),
              minWidth: 0,
              maxWidth: isSplitCard && hasMetric ? "100%" : isPortrait ? "100%" : "88%",
            }}
          >
            <div
              style={{
                fontFamily: theme.fontDisplay,
                fontSize: titleFontSize,
                fontWeight: 900,
                lineHeight: 1.12,
                letterSpacing: "-0.02em",
                color: theme.textHeading,
                textShadow: titleShadow,
                wordBreak: "break-word",
                overflowWrap: "anywhere",
              }}
            >
              {config.title}
            </div>

            {config.highlightText && (
              <div
                style={{
                  fontFamily: theme.fontDisplay,
                  fontSize: highlightFontSize,
                  fontWeight: 900,
                  lineHeight: 1.18,
                  letterSpacing: "-0.015em",
                  ...(isEditorialPunch
                    ? {
                        display: "inline-block",
                        padding: `${s(12)}px ${s(24)}px`,
                        borderRadius: s(14),
                        backgroundColor: theme.accentPrimary,
                        color: badgeTextColor,
                        boxShadow: `0 12px 32px ${theme.glowPrimary}`,
                      }
                    : {
                        background: theme.titleGradient,
                        WebkitBackgroundClip: "text",
                        WebkitTextFillColor: "transparent",
                        color: theme.accentPrimaryLight,
                      }),
                  wordBreak: "break-word",
                }}
              >
                {config.highlightText}
              </div>
            )}

            {config.subtitle && (
              <div
                style={{
                  fontFamily: theme.fontBody,
                  fontSize: subtitleFontSize,
                  fontWeight: 500,
                  lineHeight: 1.38,
                  color: theme.textSecondary,
                  maxWidth: "92%",
                  paddingRight: !hasMetric && !isPortrait ? rightBadgeClearance : 0,
                }}
              >
                {config.subtitle}
              </div>
            )}
          </div>

          {/* Metric / KPI punch card (centered right in landscape, or safe bottom-left in portrait) */}
          {hasMetric && config.metricValue && (
            <div
              style={{
                alignSelf: isPortrait ? "flex-start" : "center",
                width: isPortrait ? `calc(100% - ${rightBadgeClearance}px)` : "100%",
                padding: `${s(isPortrait ? 34 : 42)}px ${s(36)}px`,
                borderRadius: s(24),
                backgroundColor: theme.bgSurface,
                border: `2px solid ${theme.accentPrimary}`,
                boxShadow: `0 20px 56px ${theme.glowPrimary}`,
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: s(12),
                boxSizing: "border-box",
              }}
            >
              {config.metricLabel && (
                <div
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: s(22),
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    textTransform: "uppercase",
                    color: theme.accentPrimaryLight,
                  }}
                >
                  {config.metricLabel}
                </div>
              )}
              <div
                style={{
                  fontFamily: theme.fontDisplay,
                  fontSize: s(isPortrait ? 84 : 92),
                  fontWeight: 900,
                  lineHeight: 1.04,
                  color: theme.accentPositive,
                  letterSpacing: "-0.02em",
                  wordBreak: "break-word",
                }}
              >
                {config.metricValue}
              </div>
            </div>
          )}
        </div>

        {/* Bottom safe strip (left-aligned only so bottom-right stays empty for platform duration overlay) */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-start",
            paddingRight: rightBadgeClearance,
            minHeight: s(32),
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: s(12),
              fontFamily: theme.fontMono,
              fontSize: s(20),
              letterSpacing: "0.08em",
              color: theme.textMuted,
              textTransform: "uppercase",
            }}
          >
            <span
              style={{
                width: s(10),
                height: s(10),
                borderRadius: "50%",
                backgroundColor: theme.accentPositive,
              }}
            />
            <span>SHOW MOTION AI</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
