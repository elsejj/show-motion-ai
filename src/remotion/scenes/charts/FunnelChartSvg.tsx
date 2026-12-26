import React from "react";
import type { ChartContent } from "../../../shared/ir/types";
import type { ThemeTokens } from "../../../shared/theme/tokens";
import {
  formatValueWithUnit,
  getSlicePalette,
  type ItemAnimState,
} from "./shared";

export const FunnelChartSvg: React.FC<{
  content: ChartContent;
  theme: ThemeTokens;
  isPortrait: boolean;
  hasInsights: boolean;
  items: ItemAnimState[];
}> = ({ content, theme, isPortrait, hasInsights, items }) => {
  const vw = isPortrait ? 680 : hasInsights ? 760 : 980;
  const vh = isPortrait ? (hasInsights ? 680 : 780) : 470;
  const palette = getSlicePalette(theme);

  const n = items.length;
  const padT = 24;
  const padB = 24;
  const rowGap = isPortrait ? 14 : 10;
  const availH = vh - padT - padB - rowGap * Math.max(0, n - 1);
  const rowH = Math.max(
    46,
    Math.min(isPortrait ? 108 : 82, availH / Math.max(1, n)),
  );
  const totalBlockH = rowH * n + rowGap * Math.max(0, n - 1);
  const startY = (vh - totalBlockH) / 2;

  const leftColW = isPortrait ? 145 : 195;
  const rightColW = isPortrait ? 155 : 210;
  const maxFunnelW = Math.max(180, vw - leftColW - rightColW - 36);
  const cx = leftColW + 18 + maxFunnelW / 2;

  const values = items.map((it) => Math.max(0, it.item.values[0] ?? 0));
  const topVal = Math.max(1e-6, values[0] ?? 1);
  const maxVal = Math.max(1e-6, ...values);

  const widthForVal = (val: number) => {
    const ratio = Math.max(0, Math.min(1, val / maxVal));
    return maxFunnelW * (0.28 + 0.72 * ratio);
  };

  return (
    <svg
      viewBox={`0 0 ${vw} ${vh}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      style={{ display: "block" }}
    >
      {items.map(({ item, index, showProgress, markProgress, isEmphasized }) => {
        const val = values[index] ?? 0;
        const prevVal = index > 0 ? (values[index - 1] ?? 0) : val;
        const nextVal = index < n - 1 ? (values[index + 1] ?? val) : val * 0.82;

        const wTop = widthForVal(val) * Math.max(0.05, showProgress);
        const wBot =
          (index < n - 1
            ? (widthForVal(val) + widthForVal(nextVal)) / 2
            : widthForVal(val) * 0.86) * Math.max(0.05, showProgress);

        const y = startY + index * (rowH + rowGap);
        const color = palette[index % palette.length]!;
        const stepConv =
          index === 0
            ? "100%"
            : prevVal > 0
              ? `${((val / prevVal) * 100).toFixed(1)}% 转化`
              : "—";
        const overallConv =
          index === 0 ? "基准" : `总留存 ${((val / topVal) * 100).toFixed(1)}%`;

        const pts = [
          `${(cx - wTop / 2).toFixed(2)},${y.toFixed(2)}`,
          `${(cx + wTop / 2).toFixed(2)},${y.toFixed(2)}`,
          `${(cx + wBot / 2).toFixed(2)},${(y + rowH).toFixed(2)}`,
          `${(cx - wBot / 2).toFixed(2)},${(y + rowH).toFixed(2)}`,
        ].join(" ");

        return (
          <g key={item.id} opacity={showProgress}>
            <text
              x={leftColW}
              y={y + rowH / 2 + 5}
              textAnchor="end"
              fill={isEmphasized ? theme.textHeading : theme.textPrimary}
              fontFamily={theme.fontBody}
              fontSize={isPortrait ? 15 : 16}
              fontWeight={isEmphasized ? 700 : 600}
            >
              {item.label}
            </text>

            <polygon
              points={pts}
              fill={color}
              fillOpacity={isEmphasized ? 0.96 : 0.82}
              stroke={markProgress > 0.1 ? theme.textHeading : theme.bgSurface}
              strokeWidth={markProgress > 0.1 ? 3 : 1.5}
            />

            <text
              x={cx}
              y={y + rowH / 2 + 6}
              textAnchor="middle"
              fill={theme.isDark ? "#031427" : "#FFFFFF"}
              fontFamily={theme.fontDisplay}
              fontSize={isPortrait ? 18 : 20}
              fontWeight={800}
            >
              {formatValueWithUnit(val, content)}
            </text>

            <text
              x={cx + maxFunnelW / 2 + 20}
              y={y + rowH / 2 - (item.annotation || index > 0 ? 3 : -5)}
              textAnchor="start"
              fill={isEmphasized ? theme.accentPrimaryLight : theme.textHeading}
              fontFamily={theme.fontMono}
              fontSize={14}
              fontWeight={700}
            >
              {stepConv}
            </text>
            {(index > 0 || item.annotation) && (
              <text
                x={cx + maxFunnelW / 2 + 20}
                y={y + rowH / 2 + 16}
                textAnchor="start"
                fill={theme.textMuted}
                fontFamily={theme.fontMono}
                fontSize={12.5}
              >
                {item.annotation ? item.annotation : overallConv}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
};
