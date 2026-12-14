import React from "react";
import type {
  AssetRequest,
  BrandKitConfig,
  CoverContent,
  ResolvedAsset,
  VisualCue,
} from "../../shared/ir/types";
import { createSceneMetrics, resolveResponsive } from "../../shared/theme/scene-theme";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { AssetVisualFrame } from "./MediaScene";
import { SceneContainer } from "./SceneContainer";

export interface CoverSceneProps {
  content: CoverContent;
  assets?: AssetRequest[];
  resolvedAssets?: Record<string, ResolvedAsset>;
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

export const CoverScene: React.FC<CoverSceneProps> = ({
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
  const st = theme.sceneTheme.CoverScene;
  const coverAssetReq = content.assetId
    ? assets?.find((a) => a.id === content.assetId)
    : undefined;
  const coverResolvedAsset = content.assetId
    ? resolvedAssets?.[content.assetId]
    : undefined;
  const hasCoverAsset = Boolean(content.assetId && (coverAssetReq || coverResolvedAsset));
  const heroLayout =
    content.heroLayout ?? (hasCoverAsset ? "split-media" : "rings");
  const useBgScrim = hasCoverAsset && heroLayout === "bg-scrim";
  const useSplitMedia = hasCoverAsset && heroLayout === "split-media";

  const ringSize = s(st.rings.size);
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
    <div style={{ display: "flex", alignItems: "center", gap: s(st.topChrome.gap) }}>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: s(st.topChrome.badgeGap),
          padding: `${s(st.topChrome.badgePaddingY)}px ${s(st.topChrome.badgePaddingX)}px`,
          borderRadius: 999,
          backgroundColor: theme.bgElevated,
          border: `1px solid ${theme.borderStrong}`,
          color: theme.accentPrimaryLight,
          fontFamily: theme.fontMono,
          fontSize: s(st.topChrome.badgeFontSize),
          fontWeight: st.topChrome.badgeFontWeight,
          letterSpacing: st.topChrome.badgeLetterSpacing,
          textTransform: "uppercase",
        }}
      >
        <span
          style={{
            width: s(st.topChrome.badgeDotSize),
            height: s(st.topChrome.badgeDotSize),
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
            fontSize: s(st.topChrome.templateTagFontSize),
            color: theme.textMuted,
            letterSpacing: st.topChrome.templateTagLetterSpacing,
          }}
        >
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
      brandKit={brandKit}
    >
      {/* Full-bleed background visual with contrast scrim when heroLayout === "bg-scrim" */}
      {useBgScrim && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 0,
            pointerEvents: "none",
          }}
        >
          <AssetVisualFrame
            assetReq={coverAssetReq}
            resolved={coverResolvedAsset}
            points={[]}
            cues={cues}
            theme={theme}
            scale={scale}
            isPortrait={isPortrait}
            isHero
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: theme.isDark
                ? "linear-gradient(95deg, rgba(3, 20, 39, 0.92) 0%, rgba(3, 20, 39, 0.78) 52%, rgba(3, 20, 39, 0.45) 100%)"
                : "linear-gradient(95deg, rgba(248, 250, 252, 0.94) 0%, rgba(248, 250, 252, 0.80) 52%, rgba(248, 250, 252, 0.42) 100%)",
            }}
          />
        </div>
      )}

      {/* Right Decorative Geometric Rings & Floating Telemetry Nodes (Landscape) */}
      {!isPortrait && !hasCoverAsset && heroLayout === "rings" && (
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            right: s(st.rings.rightOffset),
            top: "50%",
            transform: "translateY(-50%)",
            width: ringSize,
            height: ringSize,
            pointerEvents: "none",
            opacity: st.rings.opacity,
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
              inset: s(st.rings.innerDashedInset),
              borderRadius: "50%",
              border: `1px dashed ${theme.accentSecondary}`,
              opacity: st.rings.innerDashedOpacity,
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: s(st.rings.middleInset),
              borderRadius: "50%",
              border: `1px solid ${theme.borderStrong}`,
              backgroundColor: st.rings.middleBackground,
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: s(st.rings.coreInset),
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
                width: s(st.rings.coreDotSize),
                height: s(st.rings.coreDotSize),
                borderRadius: "50%",
                backgroundColor: theme.accentPrimary,
                boxShadow: `0 0 ${s(st.rings.coreDotGlowBlur)}px ${theme.accentPrimary}`,
              }}
            />
          </div>

          {content.highlights?.[0] && (
            <div
              style={{
                position: "absolute",
                top: s(st.rings.highlightCard.firstTop),
                left: s(st.rings.highlightCard.firstLeft),
                padding: `${s(st.rings.highlightCard.paddingY)}px ${s(st.rings.highlightCard.paddingX)}px`,
                borderRadius: s(st.rings.highlightCard.borderRadius),
                backgroundColor: theme.bgSurface,
                border: `1px solid ${theme.borderStrong}`,
                boxShadow: st.rings.highlightCard.shadow,
              }}
            >
              <div
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: s(st.rings.highlightCard.labelFontSize),
                  letterSpacing: st.rings.highlightCard.labelLetterSpacing,
                  color: theme.accentPrimaryLight,
                  textTransform: "uppercase",
                }}
              >
                {content.highlights[0].label}
              </div>
              <div
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: s(st.rings.highlightCard.valueFontSize),
                  fontWeight: 700,
                  color: theme.accentPositive,
                  marginTop: s(st.rings.highlightCard.valueMarginTop),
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
                bottom: s(st.rings.highlightCard.secondBottom),
                left: s(st.rings.highlightCard.secondLeft),
                padding: `${s(st.rings.highlightCard.paddingY)}px ${s(st.rings.highlightCard.paddingX)}px`,
                borderRadius: s(st.rings.highlightCard.borderRadius),
                backgroundColor: theme.bgSurface,
                border: `1px solid ${theme.borderSubtle}`,
                boxShadow: st.rings.highlightCard.shadow,
              }}
            >
              <div
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: s(st.rings.highlightCard.labelFontSize),
                  letterSpacing: st.rings.highlightCard.labelLetterSpacing,
                  color: theme.accentSecondaryLight,
                  textTransform: "uppercase",
                }}
              >
                {content.highlights[1].label}
              </div>
              <div
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: s(st.rings.highlightCard.valueFontSize),
                  fontWeight: 700,
                  color: theme.textHeading,
                  marginTop: s(st.rings.highlightCard.valueMarginTop),
                }}
              >
                {content.highlights[1].value}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Center Hero Content (with optional split-media visual slot) */}
      <div
        style={{
          position: "relative",
          zIndex: 1,
          flex: 1,
          display: useSplitMedia ? "grid" : "flex",
          ...(useSplitMedia
            ? {
                gridTemplateColumns: isPortrait ? "1fr" : "1.15fr 0.85fr",
                gridTemplateRows: isPortrait ? "auto minmax(0, 1fr)" : "1fr",
                gap: s(isPortrait ? 24 : 40),
                alignItems: "center",
              }
            : {
                flexDirection: "column",
                justifyContent: "center",
                alignItems: "flex-start",
                maxWidth: resolveResponsive(st.hero.maxWidth, isPortrait),
              }),
          minHeight: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "flex-start",
            minWidth: 0,
            minHeight: 0,
          }}
        >
        {content.eyebrow && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: s(st.hero.eyebrowGap),
              marginBottom: s(st.hero.eyebrowMarginBottom),
            }}
          >
            <div
              style={{
                height: s(st.hero.eyebrowBarHeight),
                width: s(st.hero.eyebrowBarWidth),
                background: `linear-gradient(90deg, ${theme.accentPrimary}, ${theme.accentSecondary})`,
                flexShrink: 0,
              }}
            />
            <span
              style={{
                fontFamily: theme.fontMono,
                fontSize: s(st.hero.eyebrowFontSize),
                letterSpacing: st.hero.eyebrowLetterSpacing,
                textTransform: "uppercase",
                fontWeight: st.hero.eyebrowFontWeight,
                color: theme.accentPrimaryLight,
              }}
            >
              {content.eyebrow}
            </span>
          </div>
        )}

        <FitText
          text={content.title}
          baseFontSize={s(st.hero.titleFontSize)}
          maxWeightedLength={st.hero.titleMaxWeightedLength}
          maxLines={st.hero.titleMaxLines}
          lineHeight={st.hero.titleLineHeight}
          fontWeight={st.hero.titleFontWeight}
          fontFamily={theme.fontDisplay}
          color={theme.textHeading}
          textAlign="left"
        />

        {content.titleAccent && (
          <FitText
            text={content.titleAccent}
            baseFontSize={s(st.hero.titleAccentFontSize)}
            maxWeightedLength={st.hero.titleAccentMaxWeightedLength}
            maxLines={st.hero.titleAccentMaxLines}
            lineHeight={st.hero.titleAccentLineHeight}
            fontWeight={st.hero.titleAccentFontWeight}
            fontFamily={theme.fontDisplay}
            textAlign="left"
            style={{
              marginTop: s(st.hero.titleAccentMarginTop),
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
            marginTop: s(st.hero.subtitleMarginTop),
            maxWidth: resolveResponsive(st.hero.subtitleMaxWidth, isPortrait),
          }}
        >
          {content.subtitle && (
            <FitText
              text={content.subtitle}
              baseFontSize={s(st.hero.subtitleFontSize)}
              maxWeightedLength={st.hero.subtitleMaxWeightedLength}
              maxLines={st.hero.subtitleMaxLines}
              lineHeight={st.hero.subtitleLineHeight}
              fontWeight={st.hero.subtitleFontWeight}
              fontFamily={theme.fontBody}
              color={theme.textSecondary}
              textAlign="left"
            />
          )}
        </RevealSlot>
        </div>

        {useSplitMedia && (
          <div
            style={{
              width: "100%",
              height: isPortrait ? "100%" : "82%",
              maxHeight: isPortrait ? s(560) : "100%",
              minHeight: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <AssetVisualFrame
              assetReq={coverAssetReq}
              resolved={coverResolvedAsset}
              points={[]}
              cues={cues}
              theme={theme}
              scale={scale}
              isPortrait={isPortrait}
              isHero={isPortrait}
            />
          </div>
        )}
      </div>

      {/* Bottom Metadata Bar */}
      {(metadataItems.length > 0 || !burnCaptions) && (
        <div
          style={{
            position: "relative",
            zIndex: 1,
            marginTop: s(st.metadataBar.marginTop),
            paddingTop: s(st.metadataBar.paddingTop),
            borderTop: `1px solid ${theme.borderSubtle}`,
            display: "flex",
            flexWrap: isPortrait ? "wrap" : "nowrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: s(st.metadataBar.gap),
            flexShrink: 0,
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: isPortrait ? "wrap" : "nowrap",
              alignItems: "center",
              gap: s(st.metadataBar.itemsGap),
              minWidth: 0,
            }}
          >
            {metadataItems.map((item, idx) => (
              <React.Fragment key={item.label}>
                {idx > 0 && !isPortrait && (
                  <div
                    style={{
                      width: 1,
                      height: s(st.metadataBar.dividerHeight),
                      backgroundColor: theme.borderSubtle,
                      flexShrink: 0,
                    }}
                  />
                )}
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontFamily: theme.fontMono,
                      fontSize: s(st.metadataBar.labelFontSize),
                      textTransform: "uppercase",
                      letterSpacing: st.metadataBar.labelLetterSpacing,
                      color: theme.textMuted,
                      marginBottom: s(st.metadataBar.labelMarginBottom),
                    }}
                  >
                    {item.label}
                  </div>
                  <div
                    style={{
                      fontFamily: item.label === "Date" ? theme.fontMono : theme.fontBody,
                      fontSize: s(st.metadataBar.valueFontSize),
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
                gap: s(st.metadataBar.rightTagGap),
                fontFamily: theme.fontMono,
                fontSize: s(st.metadataBar.rightTagFontSize),
                color: theme.textMuted,
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  padding: `${s(st.metadataBar.ratioPillPaddingY)}px ${s(st.metadataBar.ratioPillPaddingX)}px`,
                  borderRadius: s(st.metadataBar.ratioPillRadius),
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
