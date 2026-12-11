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
}

const AssetVisualFrame: React.FC<{
  assetReq?: AssetRequest;
  resolved?: ResolvedAsset;
  caption?: string;
  theme: ThemeTokens;
  scale: number;
}> = ({ assetReq, resolved, caption, theme, scale }) => {
  const kindLabel =
    assetReq?.kind === "mermaid"
      ? "MERMAID DIAGRAM"
      : assetReq?.kind === "local-upload"
        ? "LOCAL MEDIA"
        : "AI GENERATED VISUAL";

  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        gap: Math.round(14 * scale),
        minHeight: 0,
      }}
    >
      <div
        style={{
          flex: 1,
          backgroundColor: theme.bgSurface,
          border: `1px solid ${theme.borderSubtle}`,
          borderRadius: Math.round(22 * scale),
          overflow: "hidden",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: Math.round(20 * scale),
          minHeight: 0,
        }}
      >
        {resolved?.status === "ready" && resolved.url ? (
          <Img
            src={resolved.url}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "contain",
              borderRadius: Math.round(14 * scale),
            }}
          />
        ) : resolved?.status === "degraded" ? (
          <div
            style={{
              width: "100%",
              height: "100%",
              backgroundColor: theme.bgElevated,
              borderRadius: Math.round(16 * scale),
              border: `1px dashed ${theme.accentNegative}`,
              padding: Math.round(32 * scale),
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              alignItems: "center",
              textAlign: "center",
              gap: Math.round(16 * scale),
            }}
          >
            <span
              style={{
                fontSize: Math.round(18 * scale),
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
              baseFontSize={Math.round(26 * scale)}
              maxWeightedLength={36}
              maxLines={4}
              color={theme.textPrimary}
              textAlign="center"
            />
          </div>
        ) : (
          <div
            style={{
              width: "100%",
              height: "100%",
              backgroundColor: theme.bgElevated,
              borderRadius: Math.round(16 * scale),
              border: `1px dashed ${theme.accentPrimary}`,
              padding: Math.round(28 * scale),
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              gap: Math.round(16 * scale),
            }}
          >
            <div
              style={{
                display: "inline-flex",
                alignSelf: "flex-start",
                padding: `${Math.round(6 * scale)}px ${Math.round(14 * scale)}px`,
                borderRadius: 999,
                backgroundColor: theme.bgSurface,
                color: theme.accentPrimary,
                fontFamily: theme.fontMono,
                fontSize: Math.round(18 * scale),
                fontWeight: 700,
              }}
            >
              {kindLabel} · MOCK PREVIEW
            </div>
            <div
              style={{
                fontFamily: theme.fontMono,
                fontSize: Math.round(20 * scale),
                lineHeight: 1.5,
                color: theme.textSecondary,
                whiteSpace: "pre-wrap",
                overflow: "hidden",
                display: "-webkit-box",
                WebkitLineClamp: 7,
                WebkitBoxOrient: "vertical",
              }}
            >
              {assetReq?.prompt ?? "Pending visual asset"}
            </div>
          </div>
        )}
      </div>

      {caption && (
        <FitText
          text={caption}
          baseFontSize={Math.round(22 * scale)}
          maxWeightedLength={28}
          maxLines={2}
          color={theme.textSecondary}
          textAlign="center"
        />
      )}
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
}) => {
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 1080;

  const assetReq = assets?.find((a) => a.id === content.assetId);
  const resolved = resolvedAssets[content.assetId];
  const isHero = isPortrait || content.layout === "hero-media";

  const visualNode = (
    <AssetVisualFrame
      assetReq={assetReq}
      resolved={resolved}
      caption={content.caption}
      theme={theme}
      scale={scale}
    />
  );

  const pointsNode = (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: Math.round(18 * scale),
      }}
    >
      {content.points.map((pt, idx) => (
        <RevealSlot key={pt.id} id={pt.id} cues={cues}>
          <EmphasisWrapper
            emphasis={pt.emphasis}
            cues={cues}
            theme={theme}
            style={{
              backgroundColor: theme.bgSurface,
              border: `1px solid ${theme.borderSubtle}`,
              borderRadius: Math.round(16 * scale),
              padding: `${Math.round(18 * scale)}px ${Math.round(22 * scale)}px`,
              display: "flex",
              alignItems: "flex-start",
              gap: Math.round(14 * scale),
            }}
          >
            <span
              style={{
                width: Math.round(30 * scale),
                height: Math.round(30 * scale),
                borderRadius: "50%",
                backgroundColor: theme.bgElevated,
                color: theme.accentPrimary,
                fontFamily: theme.fontMono,
                fontSize: Math.round(18 * scale),
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                marginTop: Math.round(4 * scale),
              }}
            >
              {idx + 1}
            </span>
            <FitText
              text={pt.text}
              baseFontSize={Math.round((isPortrait ? 26 : 28) * scale)}
              maxWeightedLength={26}
              maxLines={3}
              fontWeight={500}
              color={theme.textPrimary}
              emphasis={pt.emphasis}
              cues={cues}
              theme={theme}
            />
          </EmphasisWrapper>
        </RevealSlot>
      ))}
    </div>
  );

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

      {isHero ? (
        <div
          style={{
            flex: 1,
            display: "grid",
            gridTemplateRows: "minmax(0, 1.35fr) auto",
            gap: Math.round(24 * scale),
            minHeight: 0,
          }}
        >
          {visualNode}
          {pointsNode}
        </div>
      ) : (
        <div
          style={{
            flex: 1,
            display: "grid",
            gridTemplateColumns:
              content.layout === "split-left-text"
                ? "0.45fr 0.55fr"
                : "0.55fr 0.45fr",
            gap: Math.round(32 * scale),
            minHeight: 0,
          }}
        >
          {content.layout === "split-left-text" ? (
            <>
              {pointsNode}
              {visualNode}
            </>
          ) : (
            <>
              {visualNode}
              {pointsNode}
            </>
          )}
        </div>
      )}
    </SceneContainer>
  );
};
