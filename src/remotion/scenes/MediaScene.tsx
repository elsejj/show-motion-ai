import React, { useState } from "react";
import { Img } from "remotion";
import type {
  AssetRequest,
  BrandKitConfig,
  MediaContent,
  ResolvedAsset,
  VisualCue,
} from "../../shared/ir/types";
import {
  createSceneMetrics,
  scaleThemeValue,
  type ResponsiveValue,
} from "../../shared/theme/scene-theme";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper } from "../primitives/EmphasisWrapper";
import { FitText } from "../primitives/FitText";
import { MermaidDiagram } from "../primitives/MermaidDiagram";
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
  brandKit?: BrandKitConfig;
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
    const vf = theme.sceneTheme.MediaScene.visualFrame;
    const s = (value: ResponsiveValue<number>) => scaleThemeValue(value, isPortrait, scale);
    const kindLabel =
      assetReq?.kind === "mermaid"
        ? "MERMAID DIAGRAM"
        : assetReq?.kind === "local-upload"
          ? "LOCAL MEDIA"
          : "AI GENERATED VISUAL";

    const isMermaid = assetReq?.kind === "mermaid";
    const mermaidSource = isMermaid ? (assetReq?.prompt ?? "").trim() : "";
    const mermaidKey = isMermaid ? `${theme.id}\0${mermaidSource}` : "";
    const [mermaidError, setMermaidError] = useState<{
      key: string;
      message: string;
    } | null>(null);
    const activeMermaidError =
      isMermaid && mermaidError?.key === mermaidKey ? mermaidError.message : null;
    const shouldRenderMermaid =
      isMermaid &&
      resolved?.status !== "degraded" &&
      mermaidSource.length > 0 &&
      activeMermaidError === null;
    const isDegraded =
      resolved?.status === "degraded" ||
      (isMermaid &&
        (activeMermaidError !== null ||
          (resolved?.status === "ready" &&
            mermaidSource.length === 0 &&
            !resolved.url)));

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
            borderRadius: s(vf.borderRadius),
            overflow: "hidden",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: resolved?.status === "ready" && !isMermaid ? 0 : s(vf.fallbackPadding),
            boxShadow: vf.shadow,
            minHeight: 0,
          }}
        >
          {shouldRenderMermaid ? (
            <>
              <MermaidDiagram
                source={mermaidSource}
                theme={theme}
                borderRadius={s(vf.mermaidRadius)}
                debounceMs={200}
                onError={(message) =>
                  setMermaidError({ key: mermaidKey, message })
                }
              />
              {showFloatingCaption && (
                <div
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    inset: 0,
                    background: vf.captionScrimGradient,
                    pointerEvents: "none",
                  }}
                />
              )}
            </>
          ) : resolved?.status === "ready" && resolved.url ? (
            <>
              <Img
                src={resolved.url}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: isMermaid ? "contain" : "cover",
                  borderRadius: isMermaid ? s(vf.mermaidRadius) : 0,
                }}
              />
              {showFloatingCaption && (
                <div
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    inset: 0,
                    background: vf.captionScrimGradient,
                    pointerEvents: "none",
                  }}
                />
              )}
            </>
          ) : isDegraded ? (
            <div
              style={{
                width: "100%",
                height: "100%",
                backgroundColor: theme.bgElevated,
                borderRadius: s(vf.degradedRadius),
                border: `1px dashed ${theme.accentNegative}`,
                padding: s(vf.degradedPadding),
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                alignItems: "center",
                textAlign: "center",
                gap: s(vf.degradedGap),
              }}
            >
              <span
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: s(vf.degradedLabelFontSize),
                  fontWeight: 700,
                  color: theme.accentNegative,
                  letterSpacing: vf.degradedLabelLetterSpacing,
                }}
              >
                ASSET FALLBACK
              </span>
              <FitText
                text={
                  assetReq?.fallbackText ??
                  resolved?.errorMessage ??
                  activeMermaidError ??
                  "视觉资产暂不可用，已启用降级展示"
                }
                baseFontSize={s(vf.degradedTextFontSize)}
                maxWeightedLength={vf.degradedTextMaxWeightedLength}
                maxLines={vf.degradedTextMaxLines}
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
                borderRadius: s(vf.mockRadius),
                border: `1px dashed ${theme.accentPrimary}`,
                padding: s(vf.mockPadding),
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: s(vf.mockGap),
              }}
            >
              <div
                style={{
                  display: "inline-flex",
                  alignSelf: "flex-start",
                  padding: `${s(vf.mockBadgePaddingY)}px ${s(vf.mockBadgePaddingX)}px`,
                  borderRadius: 999,
                  backgroundColor: theme.bgSurface,
                  border: `1px solid ${theme.borderStrong}`,
                  color: theme.accentPrimaryLight,
                  fontFamily: theme.fontMono,
                  fontSize: s(vf.mockBadgeFontSize),
                  fontWeight: 700,
                }}
              >
                {kindLabel} · MOCK PREVIEW
              </div>
              <div
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: s(vf.mockPromptFontSize),
                  lineHeight: vf.mockPromptLineHeight,
                  color: theme.textSecondary,
                  whiteSpace: "pre-wrap",
                  overflow: "hidden",
                  display: "-webkit-box",
                  WebkitLineClamp: vf.mockPromptMaxLines,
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
                bottom: s(vf.floatingCaptionOffset),
                left: s(vf.floatingCaptionOffset),
                right: s(vf.floatingCaptionOffset),
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: s(vf.floatingCaptionGap),
                padding: `${s(vf.floatingCaptionPaddingY)}px ${s(vf.floatingCaptionPaddingX)}px`,
                borderRadius: s(vf.floatingCaptionRadius),
                backgroundColor: vf.floatingCaptionBg,
                border: `1px solid ${theme.borderStrong}`,
                backdropFilter: "blur(8px)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: s(vf.floatingCaptionInnerGap),
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    width: s(vf.floatingCaptionDotSize),
                    height: s(vf.floatingCaptionDotSize),
                    borderRadius: "50%",
                    backgroundColor: theme.accentPositive,
                    flexShrink: 0,
                  }}
                />
                {caption && (
                  <FitText
                    text={caption}
                    baseFontSize={s(vf.floatingCaptionFontSize)}
                    maxWeightedLength={vf.floatingCaptionMaxWeightedLength}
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
                    fontSize: s(vf.floatingCaptionTagFontSize),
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
  brandKit,
}) => {
  const { isPortrait, scale, s } = createSceneMetrics(width, height);
  const st = theme.sceneTheme.MediaScene;
  const ptTheme = st.points;
  const snTheme = st.splitNarrative;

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
        gap: s(ptTheme.listGap),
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
                gap: s(ptTheme.rowGap),
                padding: `${s(ptTheme.rowPaddingY)}px ${s(ptTheme.rowPaddingX)}px`,
                borderRadius: s(ptTheme.rowRadius),
              }}
            >
              <div
                style={{
                  marginTop: s(ptTheme.badgeMarginTop),
                  width: s(ptTheme.badgeSize),
                  height: s(ptTheme.badgeSize),
                  borderRadius: s(ptTheme.badgeRadius),
                  backgroundColor: badgeAccent.bg,
                  border: `1px solid ${badgeAccent.border}`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontFamily: theme.fontMono,
                  fontSize: s(ptTheme.badgeFontSize),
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
                    baseFontSize={s(ptTheme.titleFontSize)}
                    maxWeightedLength={ptTheme.titleMaxWeightedLength}
                    maxLines={ptTheme.titleMaxLines}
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
                  baseFontSize={s(
                    pt.title ? ptTheme.textFontSizeWithTitle : ptTheme.textFontSizeWithoutTitle,
                  )}
                  maxWeightedLength={ptTheme.textMaxWeightedLength}
                  maxLines={ptTheme.textMaxLines}
                  lineHeight={ptTheme.textLineHeight}
                  fontWeight={pt.title ? 400 : 500}
                  color={pt.title ? theme.textSecondary : theme.textPrimary}
                  emphasis={pt.emphasis}
                  cues={cues}
                  theme={theme}
                  style={pt.title ? { marginTop: s(ptTheme.textMarginTopWithTitle) } : undefined}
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
      <div
        style={{
          marginBottom: s(
            content.subtitle
              ? snTheme.headerMarginBottomWithSubtitle
              : snTheme.headerMarginBottomWithoutSubtitle,
          ),
        }}
      >
        <FitText
          text={content.title}
          baseFontSize={s(snTheme.titleFontSize)}
          maxWeightedLength={snTheme.titleMaxWeightedLength}
          maxLines={snTheme.titleMaxLines}
          lineHeight={snTheme.titleLineHeight}
          fontWeight={snTheme.titleFontWeight}
          fontFamily={theme.fontDisplay}
          color={theme.textHeading}
        />
        {content.titleAccent && (
          <FitText
            text={content.titleAccent}
            baseFontSize={s(snTheme.titleAccentFontSize)}
            maxWeightedLength={snTheme.titleAccentMaxWeightedLength}
            maxLines={snTheme.titleAccentMaxLines}
            lineHeight={snTheme.titleAccentLineHeight}
            fontWeight={snTheme.titleFontWeight}
            fontFamily={theme.fontDisplay}
            color={theme.accentPrimaryLight}
          />
        )}
      </div>

      {content.subtitle && (
        <FitText
          text={content.subtitle}
          baseFontSize={s(snTheme.subtitleFontSize)}
          maxWeightedLength={snTheme.subtitleMaxWeightedLength}
          maxLines={snTheme.subtitleMaxLines}
          lineHeight={snTheme.subtitleLineHeight}
          color={theme.textSecondary}
          style={{ marginBottom: s(snTheme.subtitleMarginBottom) }}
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
      brandKit={brandKit}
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
              gridTemplateRows: st.layout.heroRows,
              gap: s(st.layout.heroGap),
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
                ? st.layout.splitLeftColumns
                : st.layout.splitRightColumns,
            gap: s(st.layout.splitGap),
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
