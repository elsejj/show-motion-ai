import React from "react";
import type { CoverContent, VisualCue } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { SceneContainer } from "./SceneContainer";

export interface CoverSceneProps {
  content: CoverContent;
  cues: VisualCue[];
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
  sceneIndex?: number;
  totalScenes?: number;
  deckTitle?: string;
}

export const CoverScene: React.FC<CoverSceneProps> = ({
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

  const ringSize = px(540);
  const metadataItems: Array<{ label: string; value: string; bold?: boolean }> = [];
  if (content.author) {
    metadataItems.push({ label: "Speaker", value: content.author, bold: true });
  }
  if (content.event) {
    metadataItems.push({ label: "Event", value: content.event });
  }
  if (content.date) {
    metadataItems.push({ label: "Date", value: content.date });
  }

  const topChromeLeft = (
    <div style={{ display: "flex", alignItems: "center", gap: px(12) }}>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: px(8),
          padding: `${px(6)}px ${px(14)}px`,
          borderRadius: 999,
          backgroundColor: theme.bgElevated,
          border: `1px solid ${theme.borderStrong}`,
          color: theme.accentPrimaryLight,
          fontFamily: theme.fontMono,
          fontSize: Math.round((isPortrait ? 22 : 18) * scale),
          fontWeight: 600,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
        }}
      >
        <span
          style={{
            width: px(7),
            height: px(7),
            borderRadius: "50%",
            backgroundColor: theme.accentPrimary,
          }}
        />
        {content.badge ?? "KEYNOTE"}
      </span>
      {!isPortrait && (
        <span
          style={{
            fontFamily: theme.fontMono,
            fontSize: Math.round(17 * scale),
            color: theme.textMuted,
            letterSpacing: "0.06em",
          }}
        >
          TEMPLATE // COVER
        </span>
      )}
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
      bgPattern="grid"
      glowVariant="cover"
      hideFooter
      topChromeLeft={topChromeLeft}
    >
      {/* Right Decorative Geometric Rings & Floating Telemetry Nodes (Landscape) */}
      {!isPortrait && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            right: -px(160),
            top: "50%",
            transform: "translateY(-50%)",
            width: ringSize,
            height: ringSize,
            pointerEvents: "none",
            opacity: 0.9,
            zIndex: 0,
          }}
        >
          <div
            style={{
              position: "absolute",
              inset: 0,
              borderRadius: "50%",
              border: `1px solid ${theme.borderSubtle}`,
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: px(40),
              borderRadius: "50%",
              border: `1px dashed ${theme.accentSecondary}`,
              opacity: 0.35,
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: px(96),
              borderRadius: "50%",
              border: `1px solid ${theme.borderStrong}`,
              backgroundColor: theme.isDark
                ? "rgba(11, 28, 48, 0.55)"
                : "rgba(255, 255, 255, 0.55)",
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: px(160),
              borderRadius: "50%",
              background: `linear-gradient(135deg, ${theme.glowPrimary}, ${theme.glowSecondary})`,
              border: `1px solid ${theme.borderStrong}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                width: px(16),
                height: px(16),
                borderRadius: "50%",
                backgroundColor: theme.accentPrimary,
                boxShadow: `0 0 ${px(24)}px ${theme.accentPrimary}`,
              }}
            />
          </div>

          {content.highlights?.[0] && (
            <div
              style={{
                position: "absolute",
                top: px(64),
                left: px(24),
                padding: `${px(9)}px ${px(14)}px`,
                borderRadius: px(10),
                backgroundColor: theme.bgSurface,
                border: `1px solid ${theme.borderStrong}`,
                boxShadow: "0 16px 36px rgba(0, 0, 0, 0.25)",
              }}
            >
              <div
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: px(10),
                  letterSpacing: "0.14em",
                  color: theme.accentPrimaryLight,
                  textTransform: "uppercase",
                }}
              >
                {content.highlights[0].label}
              </div>
              <div
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: px(16),
                  fontWeight: 700,
                  color: theme.accentPositive,
                  marginTop: px(2),
                }}
              >
                {content.highlights[0].value}
              </div>
            </div>
          )}

          {content.highlights?.[1] && (
            <div
              style={{
                position: "absolute",
                bottom: px(96),
                left: px(48),
                padding: `${px(9)}px ${px(14)}px`,
                borderRadius: px(10),
                backgroundColor: theme.bgSurface,
                border: `1px solid ${theme.borderSubtle}`,
                boxShadow: "0 16px 36px rgba(0, 0, 0, 0.25)",
              }}
            >
              <div
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: px(10),
                  letterSpacing: "0.14em",
                  color: theme.accentSecondaryLight,
                  textTransform: "uppercase",
                }}
              >
                {content.highlights[1].label}
              </div>
              <div
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: px(16),
                  fontWeight: 700,
                  color: theme.textHeading,
                  marginTop: px(2),
                }}
              >
                {content.highlights[1].value}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Center Hero Content */}
      <div
        style={{
          position: "relative",
          zIndex: 1,
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "flex-start",
          maxWidth: isPortrait ? "100%" : "68%",
          minHeight: 0,
        }}
      >
        {content.eyebrow && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: px(12),
              marginBottom: Math.round((isPortrait ? 24 : 28) * scale),
            }}
          >
            <div
              style={{
                height: px(2),
                width: px(40),
                background: `linear-gradient(90deg, ${theme.accentPrimary}, ${theme.accentSecondary})`,
                flexShrink: 0,
              }}
            />
            <span
              style={{
                fontFamily: theme.fontMono,
                fontSize: Math.round((isPortrait ? 26 : 21) * scale),
                letterSpacing: "0.16em",
                textTransform: "uppercase",
                fontWeight: 600,
                color: theme.accentPrimaryLight,
              }}
            >
              {content.eyebrow}
            </span>
          </div>
        )}

        <FitText
          text={content.title}
          baseFontSize={Math.round((isPortrait ? 78 : 88) * scale)}
          maxWeightedLength={20}
          maxLines={3}
          lineHeight={1.12}
          fontWeight={800}
          fontFamily={theme.fontDisplay}
          color={theme.textHeading}
          textAlign="left"
        />

        {content.titleAccent && (
          <FitText
            text={content.titleAccent}
            baseFontSize={Math.round((isPortrait ? 72 : 84) * scale)}
            maxWeightedLength={18}
            maxLines={2}
            lineHeight={1.14}
            fontWeight={800}
            fontFamily={theme.fontDisplay}
            textAlign="left"
            style={{
              marginTop: Math.round(4 * scale),
              backgroundImage: theme.titleGradient,
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              WebkitTextFillColor: "transparent",
              color: theme.accentPrimaryLight,
            }}
          />
        )}

        <RevealSlot
          id={content.badgeId}
          cues={cues}
          style={{
            marginTop: Math.round((isPortrait ? 28 : 30) * scale),
            maxWidth: isPortrait ? "100%" : "90%",
          }}
        >
          {content.subtitle && (
            <FitText
              text={content.subtitle}
              baseFontSize={Math.round((isPortrait ? 36 : 33) * scale)}
              maxWeightedLength={40}
              maxLines={3}
              lineHeight={1.48}
              fontWeight={400}
              fontFamily={theme.fontBody}
              color={theme.textSecondary}
              textAlign="left"
            />
          )}
        </RevealSlot>
      </div>

      {/* Bottom Metadata Bar */}
      {(metadataItems.length > 0 || !burnCaptions) && (
        <div
          style={{
            position: "relative",
            zIndex: 1,
            marginTop: Math.round(18 * scale),
            paddingTop: Math.round(22 * scale),
            borderTop: `1px solid ${theme.borderSubtle}`,
            display: "flex",
            flexWrap: isPortrait ? "wrap" : "nowrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: px(18),
            flexShrink: 0,
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: isPortrait ? "wrap" : "nowrap",
              alignItems: "center",
              gap: px(isPortrait ? 18 : 32),
              minWidth: 0,
            }}
          >
            {metadataItems.map((item, idx) => (
              <React.Fragment key={item.label}>
                {idx > 0 && !isPortrait && (
                  <div
                    style={{
                      width: 1,
                      height: px(28),
                      backgroundColor: theme.borderSubtle,
                      flexShrink: 0,
                    }}
                  />
                )}
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontFamily: theme.fontMono,
                      fontSize: Math.round((isPortrait ? 18 : 15) * scale),
                      textTransform: "uppercase",
                      letterSpacing: "0.12em",
                      color: theme.textMuted,
                      marginBottom: px(3),
                    }}
                  >
                    {item.label}
                  </div>
                  <div
                    style={{
                      fontFamily: item.label === "Date" ? theme.fontMono : theme.fontBody,
                      fontSize: Math.round((isPortrait ? 24 : 21) * scale),
                      fontWeight: item.bold ? 600 : 500,
                      color: item.bold ? theme.textHeading : theme.textPrimary,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {item.value}
                  </div>
                </div>
              </React.Fragment>
            ))}
          </div>

          {!isPortrait && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: px(10),
                fontFamily: theme.fontMono,
                fontSize: Math.round(17 * scale),
                color: theme.textMuted,
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  padding: `${px(4)}px ${px(10)}px`,
                  borderRadius: px(6),
                  backgroundColor: theme.bgSurface,
                  border: `1px solid ${theme.borderSubtle}`,
                  color: theme.accentPrimaryLight,
                }}
              >
                {width > height ? "16:9" : "9:16"}
              </span>
              <span>CHAPTER / COVER</span>
            </div>
          )}
        </div>
      )}
    </SceneContainer>
  );
};
