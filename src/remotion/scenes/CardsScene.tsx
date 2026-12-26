import React from "react";
import type { ChapterTrackState } from "../../shared/hydration/chapters";
import type {
  BrandKitConfig,
  CardsContent,
  CardWallTone,
  VisualCue,
} from "../../shared/ir/types";
import { createSceneMetrics, scaleThemeValue, type ResponsiveValue } from "../../shared/theme/scene-theme";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { EmphasisWrapper, useMarkProgress } from "../primitives/EmphasisWrapper";
import { FitText } from "../primitives/FitText";
import { RevealSlot } from "../primitives/RevealSlot";
import { SceneContainer, SceneHeader } from "./SceneContainer";

export interface CardsSceneProps {
  content: CardsContent;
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

function resolveToneColors(tone: CardWallTone | undefined, theme: ThemeTokens) {
  if (tone === "positive") {
    return {
      accent: theme.accentPositive,
      bg: theme.glowPositive,
      border: theme.accentPositive,
    };
  }
  if (tone === "negative") {
    return {
      accent: theme.accentNegative,
      bg: theme.glowNegative,
      border: theme.accentNegative,
    };
  }
  if (tone === "secondary") {
    return {
      accent: theme.accentSecondaryLight,
      bg: theme.glowSecondary,
      border: theme.accentSecondary,
    };
  }
  return {
    accent: theme.accentPrimaryLight,
    bg: theme.highlightFill,
    border: theme.borderStrong,
  };
}

export const CardsScene: React.FC<CardsSceneProps> = ({
  content,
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
  const st = theme.sceneTheme.CardsScene;
  const sc = (val: ResponsiveValue<number>) => scaleThemeValue(val, isPortrait, scale);

  const count = content.cards.length;
  const cols = isPortrait
    ? count <= 2
      ? 1
      : 2
    : content.columns ?? (count === 3 || count >= 5 ? 3 : 2);
  const rows = Math.max(1, Math.ceil(count / cols));
  const isDense = !isPortrait && cols >= 3 && rows >= 2;

  return (
    <SceneContainer
      theme={theme}
      width={width}
      height={height}
      burnCaptions={burnCaptions}
      sceneIndex={sceneIndex}
      totalScenes={totalScenes}
      deckTitle={deckTitle}
      badgeLabel={content.badge}
      templateTag=""
      bgPattern="dots"
      glowVariant="cards"
      brandKit={brandKit}
      chapterTrack={chapterTrack}
    >
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          minHeight: 0,
        }}
      >
        <SceneHeader
          title={content.title}
          subtitle={content.subtitle}
          theme={theme}
          scale={scale}
          isPortrait={isPortrait}
          rightSlot={
            content.footerNote ? (
              <div
                style={{
                  padding: `${s(8)}px ${s(14)}px`,
                  borderRadius: s(10),
                  backgroundColor: theme.bgSurface,
                  border: `1px solid ${theme.borderSubtle}`,
                  fontFamily: theme.fontMono,
                  fontSize: s(19),
                  color: theme.textSecondary,
                  display: "flex",
                  alignItems: "center",
                  gap: s(8),
                }}
              >
                <span style={{ color: theme.textMuted }}>{content.footerNote.label}</span>
                <span style={{ color: theme.accentPrimaryLight, fontWeight: 700 }}>
                  {content.footerNote.value}
                </span>
              </div>
            ) : undefined
          }
        />

        <div
          style={{
            flex: 1,
            display: "grid",
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
            gap: sc(st.gridGap),
            minHeight: 0,
          }}
        >
          {content.cards.map((card, idx) => (
            <CardWallTile
              key={card.id}
              card={card}
              index={idx}
              cues={cues}
              theme={theme}
              scale={scale}
              isPortrait={isPortrait}
              isDense={isDense}
            />
          ))}
        </div>
      </div>
    </SceneContainer>
  );
};

const CardWallTile: React.FC<{
  card: CardsContent["cards"][number];
  index: number;
  cues: VisualCue[];
  theme: ThemeTokens;
  scale: number;
  isPortrait: boolean;
  isDense: boolean;
}> = ({ card, index, cues, theme, scale, isPortrait, isDense }) => {
  const st = theme.sceneTheme.CardsScene.card;
  const s = (val: ResponsiveValue<number>) => scaleThemeValue(val, isPortrait, scale);
  const markProgress = useMarkProgress(card.emphasis, cues);
  const isActive = Boolean(card.highlighted || markProgress > 0.2);
  const tone = resolveToneColors(card.tone, theme);
  const badgeText = card.badge ?? String(index + 1).padStart(2, "0");
  const cardPadding = isDense ? st.densePadding : st.padding;
  const cardGap = isDense ? st.denseGap : st.gap;

  return (
    <RevealSlot id={card.id} cues={cues} style={{ height: "100%", minHeight: 0 }}>
      <EmphasisWrapper
        emphasis={card.emphasis}
        cues={cues}
        theme={theme}
        style={{
          height: "100%",
          backgroundColor: isActive ? theme.bgElevated : theme.bgSurface,
          border: `1px solid ${isActive ? tone.border : theme.borderSubtle}`,
          borderRadius: s(st.borderRadius),
          padding: s(cardPadding),
          boxShadow: isActive
            ? `0 0 ${s(st.highlightGlowBlur)}px ${tone.bg}`
            : st.shadow,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: s(cardGap),
          minHeight: 0,
        }}
      >
        <div style={{ minHeight: 0, display: "flex", flexDirection: "column", gap: s(cardGap) }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: s(8),
            }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                padding: `${s(5)}px ${s(12)}px`,
                borderRadius: s(8),
                backgroundColor: tone.bg,
                border: `1px solid ${tone.border}`,
                fontFamily: theme.fontMono,
                fontSize: s(st.badgeFontSize),
                fontWeight: 700,
                color: tone.accent,
              }}
            >
              {badgeText}
            </span>
            {card.tag && (
              <span
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: s(st.tagFontSize),
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  color: theme.textMuted,
                }}
              >
                {card.tag}
              </span>
            )}
          </div>

          <FitText
            text={card.title}
            baseFontSize={s(isDense ? st.denseTitleFontSize : st.titleFontSize)}
            maxWeightedLength={st.titleMaxWeightedLength}
            maxLines={st.titleMaxLines}
            lineHeight={1.25}
            fontWeight={700}
            fontFamily={theme.fontDisplay}
            color={theme.textHeading}
            emphasis={card.emphasis}
            cues={cues}
            theme={theme}
          />

          <FitText
            text={card.description}
            baseFontSize={s(isDense ? st.denseDescFontSize : st.descFontSize)}
            maxWeightedLength={st.descMaxWeightedLength}
            maxLines={st.descMaxLines}
            lineHeight={1.45}
            color={theme.textSecondary}
            emphasis={card.emphasis}
            cues={cues}
            theme={theme}
          />
        </div>

        {card.metric && (
          <div
            style={{
              paddingTop: s(12),
              borderTop: `1px solid ${theme.borderSubtle}`,
              fontFamily: theme.fontMono,
              fontSize: s(isDense ? st.denseMetricFontSize : st.metricFontSize),
              fontWeight: 700,
              color: tone.accent,
            }}
          >
            {card.metric}
          </div>
        )}
      </EmphasisWrapper>
    </RevealSlot>
  );
};
