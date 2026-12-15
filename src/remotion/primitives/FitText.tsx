import React from "react";
import type { EmphasisMark, VisualCue } from "../../shared/ir/types";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { weightedLength } from "../../shared/validator/rules";
import { InlineEmphasisText } from "./EmphasisWrapper";

export interface FitTextProps {
  text: string;
  baseFontSize: number;
  maxWeightedLength: number;
  maxLines?: number;
  lineHeight?: number;
  fontWeight?: number | string;
  fontFamily?: string;
  color?: string;
  textAlign?: React.CSSProperties["textAlign"];
  emphasis?: EmphasisMark;
  cues?: VisualCue[];
  theme?: ThemeTokens;
  style?: React.CSSProperties;
}

export function computeFitFontSize(
  text: string,
  baseFontSize: number,
  maxWeightedLength: number,
): number {
  const len = weightedLength(text);
  const ratio = len / Math.max(1, maxWeightedLength);
  let scale = 1.0;
  if (ratio > 1.5) {
    scale = 0.72;
  } else if (ratio > 1.25) {
    scale = 0.78;
  } else if (ratio > 1.0) {
    scale = 0.85;
  } else if (ratio > 0.85) {
    scale = 0.93;
  }
  return Math.round(baseFontSize * scale);
}

export const FitText: React.FC<FitTextProps> = ({
  text,
  baseFontSize,
  maxWeightedLength,
  maxLines,
  lineHeight = 1.35,
  fontWeight,
  fontFamily,
  color,
  textAlign,
  emphasis,
  cues,
  theme,
  style,
}) => {
  const fontSize = computeFitFontSize(text, baseFontSize, maxWeightedLength);

  const clampStyles: React.CSSProperties = maxLines
    ? {
        display: "-webkit-box",
        WebkitLineClamp: maxLines,
        WebkitBoxOrient: "vertical",
        overflow: "hidden",
        ...(lineHeight < 1.32
          ? {
              paddingBottom: "0.14em",
              marginBottom: "-0.14em",
            }
          : {}),
      }
    : {};

  return (
    <div
      data-fit-text="true"
      data-max-lines={maxLines ?? undefined}
      style={{
        fontSize,
        lineHeight,
        fontWeight,
        fontFamily,
        color,
        textAlign,
        overflowWrap: "anywhere",
        wordBreak: "break-word",
        ...clampStyles,
        ...style,
      }}
    >
      {emphasis && cues && theme && emphasis.targetText ? (
        <InlineEmphasisText
          text={text}
          emphasis={emphasis}
          cues={cues}
          theme={theme}
        />
      ) : (
        text
      )}
    </div>
  );
};
