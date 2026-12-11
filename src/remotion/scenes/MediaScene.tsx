import React from "react";
import { Img } from "remotion";
import type {
  AssetRequest,
  MediaContent,
  ResolvedAsset,
  VisualCue,
} from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper } from "../primitives/EmphasisWrapper";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { SceneContainer, SceneHeader } from "./SceneContainer";

export interface MediaSceneProps {
  content: MediaContent;
  assets?: AssetRequest[];
  resolvedAssets: Record<string, ResolvedAsset>;
  cues: VisualCue[];
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
  sceneIndex?: number;
  totalScenes?: number;
  deckTitle?: string;
}

const POINT_BADGE_LETTERS = ["A", "B", "C", "D"];

function resolvePointAccent(idx: number, theme: ThemeTokens) {
  const colors = [
    { color: theme.accentPrimaryLight, bg: theme.highlightFill, border: theme.borderStrong },
    {
      color: theme.accentSecondaryLight,
      bg: theme.glowSecondary,
      border: theme.accentSecondary,
    },
    { color: theme.accentPositive, bg: theme.glowPositive, border: theme.accentPositive },
    { color: theme.accentPrimaryLight, bg: theme.highlightFill, border: theme.borderStrong },
  ];
  return colors[idx % colors.length]!;
}

const AssetVisualFrame: React.FC<{
  assetReq?: AssetRequest;
  resolved?: ResolvedAsset;
  caption?: string;
  captionTag?: string;
  theme: ThemeTokens;
  scale: number;
  isPortrait: boolean;
  isHero: boolean;
}> = ({
  assetReq,
  resolved,
  caption,
  captionTag,
  theme,
  scale,
  isPortrait,
  isHero,
}) => {
    const px = (htmlPx: number) => Math.round(htmlPx * 1.5 * scale);
    const kindLabel =
      assetReq?.kind === "mermaid"
        ? "MERMAID DIAGRAM"
        : assetReq?.kind === "local-upload"
          ? "LOCAL MEDIA"
          : "AI GENERATED VISUAL";

    const isMermaid = assetReq?.kind === "mermaid";
    const showFloatingCaption = Boolean(caption || captionTag);
    const useFixedAspect = !isPortrait && !isHero;

    return (
      <div
        style={{
          height: useFixedAspect ? "auto" : "100%",
          width: "100%",
          maxHeight: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          minHeight: 0,
        }}
      >
        <div
          style={{
            position: "relative",
            flex: useFixedAspect ? undefined : 1,
            width: "100%",
            aspectRatio: useFixedAspect ? "16 / 10" : undefined,
            maxHeight: "100%",
            backgroundColor: theme.bgSurface,
            border: `1px solid ${theme.borderStrong}`,
            borderRadius: px(16),
            overflow: "hidden",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: resolved?.status === "ready" && !isMermaid ? 0 : px(18),
            boxShadow: "0 24px 60px rgba(0, 0, 0, 0.45)",
            minHeight: 0,
          }}
        >
          {resolved?.status === "ready" && resolved.url ? (
            <>
              <Img
                src={resolved.url}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: isMermaid ? "contain" : "cover",
                  borderRadius: isMermaid ? px(10) : 0,
                }}
              />
              {showFloatingCaption && (
                <div
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    inset: 0,
                    background: theme.isDark
                      ? "linear-gradient(to top, rgba(3, 20, 39, 0.85) 0%, transparent 45%)"
                      : "linear-gradient(to top, rgba(15, 23, 42, 0.55) 0%, transparent 45%)",
                    pointerEvents: "none",
                  }}
                />
              )}
            </>
          ) : resolved?.status === "degraded" ? (
            <div
              style={{
                width: "100%",
                height: "100%",
                backgroundColor: theme.bgElevated,
                borderRadius: px(12),
                border: `1px dashed ${theme.accentNegative}`,
                padding: px(28),
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                alignItems: "center",
                textAlign: "center",
                gap: px(14),
              }}
            >
              <span
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: Math.round((isPortrait ? 22 : 18) * scale),
                  fontWeight: 700,
                  color: theme.accentNegative,
                  letterSpacing: "0.08em",
                }}
              >
                ASSET FALLBACK
              </span>
              <FitText
                text={
                  assetReq?.fallbackText ??
                  resolved.errorMessage ??
                  "视觉资产暂不可用，已启用降级展示"
                }
                baseFontSize={Math.round((isPortrait ? 30 : 26) * scale)}
                maxWeightedLength={36}
                maxLines={4}
                color={theme.textHeading}
                textAlign="center"
              />
            </div>
          ) : (
            <div
              style={{
                width: "100%",
                height: "100%",
                backgroundColor: theme.bgElevated,
                borderRadius: px(12),
                border: `1px dashed ${theme.accentPrimary}`,
                padding: px(24),
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: px(14),
              }}
            >
              <div
                style={{
                  display: "inline-flex",
                  alignSelf: "flex-start",
                  padding: `${px(5)}px ${px(12)}px`,
                  borderRadius: 999,
                  backgroundColor: theme.bgSurface,
                  border: `1px solid ${theme.borderStrong}`,
                  color: theme.accentPrimaryLight,
                  fontFamily: theme.fontMono,
                  fontSize: Math.round((isPortrait ? 22 : 18) * scale),
                  fontWeight: 700,
                }}
              >
                {kindLabel} · MOCK PREVIEW
              </div>
              <div
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: Math.round((isPortrait ? 24 : 20) * scale),
                  lineHeight: 1.5,
                  color: theme.textSecondary,
                  whiteSpace: "pre-wrap",
                  overflow: "hidden",
                  display: "-webkit-box",
                  WebkitLineClamp: 6,
                  WebkitBoxOrient: "vertical",
                }}
              >
                {assetReq?.prompt ?? "Pending visual asset"}
              </div>
            </div>
          )}

          {/* Frosted Floating Caption Pill */}
          {showFloatingCaption && (
            <div
              style={{
                position: "absolute",
                bottom: px(14),
                left: px(14),
                right: px(14),
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: px(12),
                padding: `${px(9)}px ${px(14)}px`,
                borderRadius: px(10),
                backgroundColor: theme.isDark
                  ? "rgba(3, 20, 39, 0.88)"
                  : "rgba(255, 255, 255, 0.92)",
                border: `1px solid ${theme.borderStrong}`,
                backdropFilter: "blur(8px)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: px(10),
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    width: px(7),
                    height: px(7),
                    borderRadius: "50%",
                    backgroundColor: theme.accentPositive,
                    flexShrink: 0,
                  }}
                />
                {caption && (
                  <FitText
                    text={caption}
                    baseFontSize={Math.round((isPortrait ? 22 : 18) * scale)}
                    maxWeightedLength={28}
                    maxLines={1}
                    fontFamily={theme.fontMono}
                    color={theme.textHeading}
                  />
                )}
              </div>
              {captionTag && !isPortrait && (
                <span
                  style={{
                    fontFamily: theme.fontMono,
                    fontSize: Math.round(16 * scale),
                    color: theme.accentPrimaryLight,
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                  }}
                >
                  {captionTag}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

export const MediaScene: React.FC<MediaSceneProps> = ({
  content,
  assets,
  resolvedAssets,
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

  const assetReq = assets?.find((a) => a.id === content.assetId);
  const resolved = resolvedAssets[content.assetId];
  const isHero = isPortrait || content.layout === "hero-media";

  const visualNode = (
    <AssetVisualFrame
      assetReq={assetReq}
      resolved={resolved}
      caption={content.caption}
      captionTag={content.captionTag}
      theme={theme}
      scale={scale}
      isPortrait={isPortrait}
      isHero={isHero}
    />
  );

  const pointsNode = (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: Math.round((isPortrait ? 18 : 20) * scale),
      }}
    >
      {content.points.map((pt, idx) => {
        const badgeAccent = resolvePointAccent(idx, theme);
        const badgeChar = pt.badge ?? POINT_BADGE_LETTERS[idx % POINT_BADGE_LETTERS.length]!;

        return (
          <RevealSlot key={pt.id} id={pt.id} cues={cues}>
            <EmphasisWrapper
              emphasis={pt.emphasis}
              cues={cues}
              theme={theme}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: px(16),
                padding: `${px(6)}px ${px(8)}px`,
                borderRadius: px(12),
              }}
            >
              <div
                style={{
                  marginTop: px(3),
                  width: px(28),
                  height: px(28),
                  borderRadius: px(8),
                  backgroundColor: badgeAccent.bg,
                  border: `1px solid ${badgeAccent.border}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontFamily: theme.fontMono,
                  fontSize: Math.round((isPortrait ? 20 : 18) * scale),
                  fontWeight: 700,
                  color: badgeAccent.color,
                  flexShrink: 0,
                }}
              >
                {badgeChar}
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                {pt.title && (
                  <FitText
                    text={pt.title}
                    baseFontSize={Math.round((isPortrait ? 30 : 25) * scale)}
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
                  baseFontSize={Math.round(
                    (pt.title ? (isPortrait ? 25 : 21) : isPortrait ? 30 : 26) * scale,
                  )}
                  maxWeightedLength={26}
                  maxLines={3}
                  lineHeight={1.55}
                  fontWeight={pt.title ? 400 : 500}
                  color={pt.title ? theme.textSecondary : theme.textPrimary}
                  emphasis={pt.emphasis}
                  cues={cues}
                  theme={theme}
                  style={pt.title ? { marginTop: px(4) } : undefined}
                />
              </div>
            </EmphasisWrapper>
          </RevealSlot>
        );
      })}
    </div>
  );

  const splitNarrativeNode = (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        minHeight: 0,
      }}
    >
      <div style={{ marginBottom: px(content.subtitle ? 14 : 26) }}>
        <FitText
          text={content.title}
          baseFontSize={Math.round(52 * scale)}
          maxWeightedLength={20}
          maxLines={2}
          lineHeight={1.18}
          fontWeight={800}
          fontFamily={theme.fontDisplay}
          color={theme.textHeading}
        />
        {content.titleAccent && (
          <FitText
            text={content.titleAccent}
            baseFontSize={Math.round(52 * scale)}
            maxWeightedLength={16}
            maxLines={1}
            lineHeight={1.18}
            fontWeight={800}
            fontFamily={theme.fontDisplay}
            color={theme.accentPrimaryLight}
          />
        )}
      </div>

      {content.subtitle && (
        <FitText
          text={content.subtitle}
          baseFontSize={Math.round(24 * scale)}
          maxWeightedLength={48}
          maxLines={3}
          lineHeight={1.55}
          color={theme.textSecondary}
          style={{ marginBottom: px(28) }}
        />
      )}

      {pointsNode}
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
      badgeLabel={content.badge ?? "Topology"}
      templateTag=""
      footerTag=""
      glowVariant="media"
    >
      {isHero ? (
        <>
          <SceneHeader
            title={
              content.titleAccent
                ? `${content.title}${content.titleAccent}`
                : content.title
            }
            subtitle={content.subtitle}
            theme={theme}
            scale={scale}
            isPortrait={isPortrait}
          />
          <div
            style={{
              flex: 1,
              display: "grid",
              gridTemplateRows: "minmax(0, 1.15fr) auto",
              gap: Math.round(22 * scale),
              minHeight: 0,
            }}
          >
            {visualNode}
            {pointsNode}
          </div>
        </>
      ) : (
        <div
          style={{
            flex: 1,
            display: "grid",
            gridTemplateColumns:
              content.layout === "split-left-text"
                ? "5fr 7fr"
                : "7fr 5fr",
            gap: px(38),
            alignItems: "center",
            minHeight: 0,
          }}
        >
          {content.layout === "split-left-text" ? (
            <>
              {splitNarrativeNode}
              {visualNode}
            </>
          ) : (
            <>
              {visualNode}
              {splitNarrativeNode}
            </>
          )}
        </div>
      )}
    </SceneContainer>
  );
};
