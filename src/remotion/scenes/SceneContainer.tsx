import React from "react";
import { AbsoluteFill } from "remotion";
import type { SceneType } from "../../shared/ir/types";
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
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;
  const px = (htmlPx: number) => Math.round(htmlPx * 1.5 * scale);

  const padX = Math.round((isPortrait ? 52 : 96) * scale);
  const padTop = Math.round((isPortrait ? 56 : 56) * scale);
  const padBottom = Math.round(
    (burnCaptions ? (isPortrait ? 200 : 150) : isPortrait ? 64 : 56) * scale,
  );

  const slideCounter = formatSlideIndex(sceneIndex, totalScenes);
  const showTopChrome = Boolean(topChromeLeft || badgeLabel || templateTag || slideCounter);
  const showBottomChrome = !hideFooter && !burnCaptions && Boolean(deckTitle || footerTag);

  const patternStyle: React.CSSProperties | null =
    bgPattern === "grid"
      ? {
          backgroundImage: `linear-gradient(to right, ${theme.gridColor} 1px, transparent 1px), linear-gradient(to bottom, ${theme.gridColor} 1px, transparent 1px)`,
          backgroundSize: `${px(48)}px ${px(48)}px`,
        }
      : bgPattern === "dots"
        ? {
            backgroundImage: `radial-gradient(${theme.dotColor} 1px, transparent 1px)`,
            backgroundSize: `${px(28)}px ${px(28)}px`,
          }
        : null;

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
      {glowVariant === "cover" && (
        <>
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              top: -px(160),
              right: -px(120),
              width: px(680),
              height: px(680),
              borderRadius: "50%",
              background: `radial-gradient(circle, ${theme.glowPrimary} 0%, transparent 68%)`,
              pointerEvents: "none",
            }}
          />
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              bottom: -px(190),
              left: px(64),
              width: px(520),
              height: px(520),
              borderRadius: "50%",
              background: `radial-gradient(circle, ${theme.glowSecondary} 0%, transparent 68%)`,
              pointerEvents: "none",
            }}
          />
        </>
      )}

      {glowVariant === "statement" && (
        <>
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              width: px(780),
              height: px(460),
              borderRadius: "50%",
              background: `radial-gradient(circle, ${theme.glowPrimary} 0%, transparent 70%)`,
              pointerEvents: "none",
            }}
          />
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              width: px(480),
              height: px(280),
              borderRadius: "50%",
              background: `radial-gradient(circle, ${theme.glowSecondary} 0%, transparent 70%)`,
              pointerEvents: "none",
            }}
          />
        </>
      )}

      {glowVariant === "steps" && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: -px(60),
            right: "20%",
            width: px(540),
            height: px(380),
            borderRadius: "50%",
            background: `radial-gradient(circle, ${theme.glowPrimary} 0%, transparent 70%)`,
            pointerEvents: "none",
          }}
        />
      )}

      {glowVariant === "compare" && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            bottom: -px(130),
            right: px(96),
            width: px(520),
            height: px(520),
            borderRadius: "50%",
            background: `radial-gradient(circle, ${theme.glowPrimary} 0%, transparent 70%)`,
            pointerEvents: "none",
          }}
        />
      )}

      {glowVariant === "code" && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: "25%",
            left: "20%",
            width: px(540),
            height: px(380),
            borderRadius: "50%",
            background: `radial-gradient(circle, ${theme.glowPrimary} 0%, transparent 70%)`,
            pointerEvents: "none",
          }}
        />
      )}

      {glowVariant === "metrics" && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: -px(100),
            left: "30%",
            width: px(560),
            height: px(380),
            borderRadius: "50%",
            background: `radial-gradient(circle, ${theme.glowPositive} 0%, transparent 70%)`,
            pointerEvents: "none",
          }}
        />
      )}

      {glowVariant === "media" && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: "50%",
            right: px(64),
            transform: "translateY(-50%)",
            width: px(560),
            height: px(460),
            borderRadius: "50%",
            background: `radial-gradient(circle, ${theme.glowPrimary} 0%, transparent 70%)`,
            pointerEvents: "none",
          }}
        />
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
        {/* Top Chrome Bar */}
        {showTopChrome && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: px(16),
              marginBottom: Math.round((isPortrait ? 20 : 18) * scale),
              flexShrink: 0,
            }}
          >
            {topChromeLeft ? (
              topChromeLeft
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: px(12), minWidth: 0 }}>
                {badgeLabel && (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      padding: `${px(4)}px ${px(10)}px`,
                      borderRadius: px(6),
                      backgroundColor: theme.bgElevated,
                      border: `1px solid ${theme.borderStrong}`,
                      fontFamily: theme.fontMono,
                      fontSize: Math.round((isPortrait ? 22 : 17) * scale),
                      fontWeight: 600,
                      color: theme.accentPrimaryLight,
                      letterSpacing: "0.08em",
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
                      fontSize: Math.round(17 * scale),
                      color: theme.textMuted,
                      letterSpacing: "0.06em",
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
                  fontSize: Math.round((isPortrait ? 22 : 18) * scale),
                  color: theme.textSecondary,
                  letterSpacing: "0.1em",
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
              marginTop: Math.round(18 * scale),
              paddingTop: Math.round(16 * scale),
              borderTop: `1px solid ${theme.borderSubtle}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: px(16),
              fontFamily: theme.fontMono,
              fontSize: Math.round((isPortrait ? 20 : 17) * scale),
              color: theme.textMuted,
              letterSpacing: "0.06em",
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
  return (
    <div
      style={{
        marginBottom: Math.round((isPortrait ? 24 : 26) * scale),
        flexShrink: 0,
      }}
    >
      {eyebrow && (
        <div
          style={{
            fontFamily: theme.fontMono,
            fontSize: Math.round((isPortrait ? 24 : 20) * scale),
            fontWeight: 700,
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            color: theme.accentPrimary,
            marginBottom: Math.round(8 * scale),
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
          gap: Math.round((isPortrait ? 12 : 24) * scale),
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <FitText
            text={title}
            baseFontSize={Math.round((isPortrait ? 52 : 56) * scale)}
            maxWeightedLength={20}
            maxLines={2}
            lineHeight={1.15}
            fontWeight={800}
            fontFamily={theme.fontDisplay}
            color={theme.textHeading}
          />
          {subtitle && (
            <FitText
              text={subtitle}
              baseFontSize={Math.round((isPortrait ? 28 : 25) * scale)}
              maxWeightedLength={42}
              maxLines={2}
              lineHeight={1.4}
              fontWeight={400}
              fontFamily={theme.fontBody}
              color={theme.textSecondary}
              style={{ marginTop: Math.round(8 * scale) }}
            />
          )}
        </div>
        {rightSlot && <div style={{ flexShrink: 0 }}>{rightSlot}</div>}
      </div>
    </div>
  );
};
