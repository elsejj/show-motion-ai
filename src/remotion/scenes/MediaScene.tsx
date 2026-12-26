import React, { useState } from "react";
import {
  Freeze,
  Img,
  Loop,
  OffthreadVideo,
  Video,
  getRemotionEnvironment,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { ChapterTrackState } from "../../shared/hydration/chapters";
import type {
  AssetRequest,
  BrandKitConfig,
  MediaContent,
  MediaPoint,
  RegionZoom,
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
  chapterTrack?: ChapterTrackState | null;
}

const POINT_BADGE_LETTERS = ["A", "B", "C", "D", "E", "F"];

export interface RegionZoomCameraState {
  scale: number;
  dx: number;
  dy: number;
}

export interface RegionZoomEvent {
  triggerFrame: number;
  durationFrames?: number;
  target: RegionZoomCameraState;
}

export function computeRegionZoomTarget(zoom: RegionZoom): RegionZoomCameraState {
  const w = Math.max(0.1, Math.min(1, zoom.width));
  const h = Math.max(0.1, Math.min(1, zoom.height));
  const x = Math.max(0, Math.min(1 - w, zoom.x));
  const y = Math.max(0, Math.min(1 - h, zoom.y));
  const scale = Math.min(3.2, Math.max(1, 0.92 / Math.max(w, h)));
  const maxOffset = Math.max(0, 0.5 - 0.5 / scale);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const dx = Math.max(-maxOffset, Math.min(maxOffset, 0.5 - cx));
  const dy = Math.max(-maxOffset, Math.min(maxOffset, 0.5 - cy));
  return { scale, dx, dy };
}

export function collectRegionZoomEvents(
  points: MediaPoint[],
  cues: VisualCue[],
): RegionZoomEvent[] {
  const events: RegionZoomEvent[] = [];
  for (const pt of points) {
    if (!pt.regionZoom) continue;
    const matchingFrames = cues
      .filter(
        (c) =>
          (c.action === "show" && c.targetId === pt.id) ||
          (pt.emphasis && c.action === "mark" && c.targetId === pt.emphasis.id),
      )
      .map((c) => c.frame);
    if (matchingFrames.length === 0) continue;
    events.push({
      triggerFrame: Math.min(...matchingFrames),
      durationFrames: pt.regionZoom.durationFrames,
      target: computeRegionZoomTarget(pt.regionZoom),
    });
  }
  events.sort((a, b) => a.triggerFrame - b.triggerFrame);
  return events;
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function computeRegionZoomCameraState(
  frame: number,
  fps: number,
  points: MediaPoint[],
  cues: VisualCue[],
): RegionZoomCameraState {
  const events = collectRegionZoomEvents(points, cues);
  let state: RegionZoomCameraState = { scale: 1, dx: 0, dy: 0 };

  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    if (frame < ev.triggerFrame) break;

    const enterProgress = spring({
      frame: frame - ev.triggerFrame,
      fps,
      config: { damping: 20, stiffness: 110, mass: 1 },
    });

    state = {
      scale: lerpNum(state.scale, ev.target.scale, enterProgress),
      dx: lerpNum(state.dx, ev.target.dx, enterProgress),
      dy: lerpNum(state.dy, ev.target.dy, enterProgress),
    };

    if (ev.durationFrames !== undefined) {
      const exitFrame = ev.triggerFrame + ev.durationFrames;
      if (frame >= exitFrame) {
        const exitProgress = spring({
          frame: frame - exitFrame,
          fps,
          config: { damping: 20, stiffness: 110, mass: 1 },
        });
        state = {
          scale: lerpNum(state.scale, 1, exitProgress),
          dx: lerpNum(state.dx, 0, exitProgress),
          dy: lerpNum(state.dy, 0, exitProgress),
        };
      }
    }
  }

  return state;
}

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

export const AssetVisualFrame: React.FC<{
  assetReq?: AssetRequest;
  resolved?: ResolvedAsset;
  points: MediaPoint[];
  cues: VisualCue[];
  caption?: string;
  captionTag?: string;
  theme: ThemeTokens;
  scale: number;
  isPortrait: boolean;
  isHero: boolean;
}> = ({
  assetReq,
  resolved,
  points,
  cues,
  caption,
  captionTag,
  theme,
  scale,
  isPortrait,
  isHero,
}) => {
    const frame = useCurrentFrame();
    const { fps } = useVideoConfig();
    const { isRendering } = getRemotionEnvironment();
    const vf = theme.sceneTheme.MediaScene.visualFrame;
    const s = (value: ResponsiveValue<number>) => scaleThemeValue(value, isPortrait, scale);
    const isVideo =
      resolved?.mediaType === "video" || assetReq?.mediaType === "video";
    const kindLabel =
      assetReq?.kind === "mermaid"
        ? "MERMAID DIAGRAM"
        : assetReq?.kind === "local-upload"
          ? isVideo
            ? "LOCAL VIDEO"
            : "LOCAL MEDIA"
          : "AI GENERATED VISUAL";

    const isMermaid = assetReq?.kind === "mermaid";
    const hasRegionZoom = !isMermaid && !isVideo && points.some((p) => Boolean(p.regionZoom));
    const camera = hasRegionZoom
      ? computeRegionZoomCameraState(frame, fps, points, cues)
      : { scale: 1, dx: 0, dy: 0 };
    const imgAspect =
      resolved?.width && resolved?.height && resolved.height > 0
        ? resolved.width / resolved.height
        : 16 / 9;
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

    const showCaptionBar = Boolean(caption || captionTag);
    const useFixedAspect = !isPortrait && !isHero;
    const objectPos = assetReq?.focalPoint
      ? `${Math.round(assetReq.focalPoint.x * 100)}% ${Math.round(assetReq.focalPoint.y * 100)}%`
      : "50% 50%";
    const applyThemeBlend =
      theme.isDark &&
      !isMermaid &&
      !isVideo &&
      (assetReq?.themeBlend ?? assetReq?.kind === "ai-image");
    const imgFilter = applyThemeBlend
      ? "brightness(0.93) contrast(1.04) saturate(0.95)"
      : undefined;

    return (
      <div
        style={{
          height: useFixedAspect ? "auto" : "100%",
          width: "100%",
          maxHeight: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: showCaptionBar ? Math.round(s(vf.floatingCaptionOffset) * 0.75) : 0,
          minHeight: 0,
        }}
      >
        <div
          style={{
            position: "relative",
            flex: useFixedAspect ? "0 1 auto" : 1,
            width: "100%",
            aspectRatio: useFixedAspect ? "16 / 10" : undefined,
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
            <MermaidDiagram
              source={mermaidSource}
              theme={theme}
              borderRadius={s(vf.mermaidRadius)}
              debounceMs={200}
              onError={(message) =>
                setMermaidError({ key: mermaidKey, message })
              }
            />
          ) : resolved?.status === "ready" && resolved.url ? (
            isVideo ? (
              (() => {
                const sourceDurationSec = Math.max(
                  1 / fps,
                  resolved.durationSec ?? 5,
                );
                const trimStartSec = Math.max(
                  0,
                  Math.min(sourceDurationSec - 1 / fps, assetReq?.trimStartSec ?? 0),
                );
                const rawTrimEndSec =
                  assetReq?.trimEndSec !== undefined
                    ? Math.min(sourceDurationSec, assetReq.trimEndSec)
                    : sourceDurationSec;
                const trimEndSec = Math.max(
                  trimStartSec + 1 / fps,
                  rawTrimEndSec,
                );
                const trimBeforeFrames = Math.round(trimStartSec * fps);
                const clipDurationFrames = Math.max(
                  1,
                  Math.floor((trimEndSec - trimStartSec) * fps),
                );
                const playbackMode = assetReq?.playbackMode ?? "loop";
                const isMuted = assetReq?.muted ?? true;
                const VideoTag = isRendering ? OffthreadVideo : Video;
                const videoEl = (
                  <VideoTag
                    src={resolved.url}
                    trimBefore={trimBeforeFrames > 0 ? trimBeforeFrames : undefined}
                    muted={isMuted}
                    volume={isMuted ? 0 : 1}
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "contain",
                      display: "block",
                    }}
                  />
                );

                return (
                  <div
                    style={{
                      width: "100%",
                      height: "100%",
                      backgroundColor: theme.bgCode,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      overflow: "hidden",
                    }}
                  >
                    {playbackMode === "loop" ? (
                      <Loop
                        durationInFrames={clipDurationFrames}
                        style={{ width: "100%", height: "100%" }}
                      >
                        {videoEl}
                      </Loop>
                    ) : (
                      <Freeze
                        frame={Math.max(0, clipDurationFrames - 1)}
                        active={(f) => f >= Math.max(0, clipDurationFrames - 1)}
                      >
                        {videoEl}
                      </Freeze>
                    )}
                  </div>
                );
              })()
            ) : (
              <>
                {hasRegionZoom ? (
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      containerType: "size",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      overflow: "hidden",
                      backgroundColor: theme.bgSurface,
                    }}
                  >
                    <div
                      style={{
                        width: `min(100cqw, calc(100cqh * ${imgAspect}))`,
                        height: `min(100cqh, calc(100cqw / ${imgAspect}))`,
                        transform: `scale(${camera.scale}) translate(${camera.dx * 100}%, ${camera.dy * 100}%)`,
                        transformOrigin: "center center",
                      }}
                    >
                      <Img
                        src={resolved.url}
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "fill",
                          display: "block",
                          filter: imgFilter,
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <Img
                    src={resolved.url}
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: isMermaid ? "contain" : (assetReq?.fit ?? "cover"),
                      objectPosition: isMermaid ? "center" : objectPos,
                      borderRadius: isMermaid ? s(vf.mermaidRadius) : 0,
                      filter: imgFilter,
                    }}
                  />
                )}
                {applyThemeBlend && (
                  <div
                    aria-hidden="true"
                    style={{
                      position: "absolute",
                      inset: 0,
                      background:
                        "radial-gradient(ellipse at center, transparent 58%, rgba(3, 20, 39, 0.45) 100%)",
                      pointerEvents: "none",
                    }}
                  />
                )}
              </>
            )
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
                {resolved?.errorMessage?.trim() ||
                  assetReq?.fallbackText?.trim() ||
                  (assetReq?.kind === "local-upload"
                    ? assetReq.path
                      ? `本地素材未挂载：${assetReq.path}`
                      : "本地素材待上传"
                    : "AI 视觉配图待生成（可设 fallbackText 自定义预览说明）")}
              </div>
            </div>
          )}
        </div>

        {/* Caption Bar Below Media Frame */}
        {showCaptionBar && (
          <div
            style={{
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: s(vf.floatingCaptionGap),
              padding: `${s(vf.floatingCaptionPaddingY)}px ${s(vf.floatingCaptionPaddingX)}px`,
              borderRadius: s(vf.floatingCaptionRadius),
              backgroundColor: vf.floatingCaptionBg,
              border: `1px solid ${theme.borderStrong}`,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: s(vf.floatingCaptionInnerGap),
                minWidth: 0,
                flex: 1,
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
  chapterTrack,
}) => {
  const { isPortrait, scale, s } = createSceneMetrics(width, height);
  const st = theme.sceneTheme.MediaScene;
  const ptTheme = st.points;
  const snTheme = st.splitNarrative;

  const assetReq = assets?.find((a) => a.id === content.assetId);
  const resolved = resolvedAssets[content.assetId];
  const isDualMedia = content.layout === "dual-media";
  const isHero = isPortrait || content.layout === "hero-media" || isDualMedia;
  const secondaryAssetReq =
    isDualMedia && content.secondaryAssetId
      ? assets?.find((a) => a.id === content.secondaryAssetId)
      : undefined;
  const secondaryResolved =
    isDualMedia && content.secondaryAssetId
      ? resolvedAssets[content.secondaryAssetId]
      : undefined;

  const visualNode = (
    <AssetVisualFrame
      assetReq={assetReq}
      resolved={resolved}
      points={content.points}
      cues={cues}
      caption={content.caption}
      captionTag={content.captionTag}
      theme={theme}
      scale={scale}
      isPortrait={isPortrait}
      isHero={isHero}
    />
  );

  const useHeroGrid =
    (isHero && !isPortrait && content.points.length >= 4) ||
    (isDualMedia && !isPortrait && content.points.length >= 2);
  const isDensePoints = content.points.length >= 5;
  const effectiveListGap = isDensePoints
    ? Math.round(s(ptTheme.listGap) * 0.6)
    : s(ptTheme.listGap);
  const badgeSize = s(isDensePoints ? ptTheme.denseBadgeSize : ptTheme.badgeSize);
  const rowPaddingY = isDensePoints
    ? Math.round(s(ptTheme.rowPaddingY) * 0.7)
    : s(ptTheme.rowPaddingY);

  const pointsNode = (
    <div
      style={{
        display: useHeroGrid ? "grid" : "flex",
        ...(useHeroGrid
          ? {
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: `${Math.round(s(ptTheme.listGap) * 0.7)}px ${s(24)}px`,
            }
          : {
              flexDirection: "column",
              justifyContent: "center",
              gap: effectiveListGap,
            }),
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
                padding: `${rowPaddingY}px ${s(ptTheme.rowPaddingX)}px`,
                borderRadius: s(ptTheme.rowRadius),
              }}
            >
              <div
                style={{
                  marginTop: s(ptTheme.badgeMarginTop),
                  width: badgeSize,
                  height: badgeSize,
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
                    baseFontSize={s(isDensePoints ? ptTheme.denseTitleFontSize : ptTheme.titleFontSize)}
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
                    pt.title
                      ? isDensePoints
                        ? ptTheme.denseTextFontSizeWithTitle
                        : ptTheme.textFontSizeWithTitle
                      : isDensePoints
                        ? ptTheme.denseTextFontSizeWithoutTitle
                        : ptTheme.textFontSizeWithoutTitle,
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
          style={{
            marginBottom: isDensePoints
              ? Math.round(s(snTheme.subtitleMarginBottom) * 0.7)
              : s(snTheme.subtitleMarginBottom),
          }}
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
      chapterTrack={chapterTrack}
    >
      {isDualMedia ? (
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
              display: "flex",
              flexDirection: "column",
              gap: s(content.points.length > 0 ? 16 : 0),
              minHeight: 0,
            }}
          >
            <div
              data-dual-media="true"
              style={{
                flex: 1,
                minHeight: 0,
                display: "grid",
                gridTemplateColumns: isPortrait
                  ? "minmax(0, 1fr)"
                  : "repeat(2, minmax(0, 1fr))",
                gridTemplateRows: isPortrait
                  ? "repeat(2, minmax(0, 1fr))"
                  : "minmax(0, 1fr)",
                gap: s(isPortrait ? 14 : 20),
              }}
            >
              {visualNode}
              <AssetVisualFrame
                assetReq={secondaryAssetReq}
                resolved={secondaryResolved}
                points={[]}
                cues={cues}
                caption={content.secondaryCaption}
                captionTag={content.secondaryCaptionTag}
                theme={theme}
                scale={scale}
                isPortrait={isPortrait}
                isHero={true}
              />
            </div>
            {content.points.length > 0 && (
              <div style={{ flexShrink: 0 }}>{pointsNode}</div>
            )}
          </div>
        </>
      ) : isHero ? (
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
