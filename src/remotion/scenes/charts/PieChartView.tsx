import React from "react";
import type { ChartContent } from "../../../shared/ir/types";
import type { ThemeTokens } from "../../../shared/theme/tokens";
import {
  describeDonutSlice,
  formatValueWithUnit,
  getSlicePalette,
  type ItemAnimState,
} from "./shared";

export const PieChartView: React.FC<{
  content: ChartContent;
  theme: ThemeTokens;
  isPortrait: boolean;
  scale: number;
  seriesProgress: number[];
  items: ItemAnimState[];
}> = ({ content, theme, isPortrait, scale, seriesProgress, items }) => {
  const s = (v: number) => Math.round(v * scale);
  const palette = getSlicePalette(theme);
  const sweepProg = seriesProgress[0] ?? 1;

  const rawValues = items.map((st) => Math.max(0, st.item.values[0] ?? 0));
  const total = rawValues.reduce((acc, v) => acc + v, 0);
  const safeTotal = total > 0 ? total : 1;

  let cursorAngle = -Math.PI / 2;
  const slices = items.map((st, idx) => {
    const val = rawValues[idx] ?? 0;
    const share = val / safeTotal;
    const angleSpan = share * Math.PI * 2;
    const startAngle = cursorAngle;
    const endAngle = cursorAngle + angleSpan;
    cursorAngle = endAngle;
    return {
      ...st,
      val,
      share,
      startAngle,
      endAngle,
      color: palette[idx % palette.length]!,
    };
  });

  const activeMarked =
    slices.find((sl) => sl.markProgress > 0.15) ??
    slices.find((sl) => sl.item.highlighted);

  const svgSize = 400;
  const cx = svgSize / 2;
  const cy = svgSize / 2;
  const outerR = 160;
  const innerR = 88;

  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        display: "grid",
        gridTemplateColumns: isPortrait
          ? "minmax(0, 1fr)"
          : "minmax(0, 1fr) minmax(0, 1.05fr)",
        gridTemplateRows: isPortrait ? "minmax(0, 1fr) auto" : "minmax(0, 1fr)",
        alignItems: "center",
        gap: s(isPortrait ? 16 : 28),
      }}
    >
      {/* Donut SVG */}
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: 0,
        }}
      >
        <svg
          viewBox={`0 0 ${svgSize} ${svgSize}`}
          style={{
            width: "100%",
            height: "100%",
            maxHeight: isPortrait ? s(620) : s(440),
            maxWidth: isPortrait ? s(620) : s(440),
            overflow: "visible",
          }}
        >
          <circle
            cx={cx}
            cy={cy}
            r={(outerR + innerR) / 2}
            fill="none"
            stroke={theme.bgElevated}
            strokeWidth={outerR - innerR}
          />

          {slices.map((sl) => {
            const maxVisibleAngle = -Math.PI / 2 + Math.PI * 2 * sweepProg;
            const visibleStart = sl.startAngle;
            const visibleEnd = Math.min(sl.endAngle, maxVisibleAngle);
            if (visibleEnd <= visibleStart + 0.002) return null;

            const midAngle = (sl.startAngle + sl.endAngle) / 2;
            const explode =
              (sl.item.highlighted ? 6 : 0) + 12 * sl.markProgress;
            const dx = Math.cos(midAngle) * explode;
            const dy = Math.sin(midAngle) * explode;
            const d = describeDonutSlice(
              cx,
              cy,
              innerR,
              outerR,
              visibleStart,
              visibleEnd,
            );

            return (
              <path
                key={sl.item.id}
                d={d}
                transform={`translate(${dx.toFixed(2)}, ${dy.toFixed(2)})`}
                fill={sl.color}
                fillOpacity={0.65 + 0.35 * sl.showProgress}
                stroke={
                  sl.markProgress > 0.1 ? theme.textHeading : theme.bgSurface
                }
                strokeWidth={sl.markProgress > 0.1 ? 3 : 2}
              />
            );
          })}

          <text
            x={cx}
            y={cy - 14}
            textAnchor="middle"
            fill={theme.textMuted}
            fontFamily={theme.fontMono}
            fontSize={14}
            letterSpacing="0.08em"
          >
            {activeMarked ? activeMarked.item.label : "TOTAL"}
          </text>
          <text
            x={cx}
            y={cy + 20}
            textAnchor="middle"
            fill={theme.textHeading}
            fontFamily={theme.fontDisplay}
            fontSize={34}
            fontWeight={800}
          >
            {activeMarked
              ? `${(activeMarked.share * 100).toFixed(1)}%`
              : formatValueWithUnit(total, content)}
          </text>
          {activeMarked && (
            <text
              x={cx}
              y={cy + 44}
              textAnchor="middle"
              fill={theme.textSecondary}
              fontFamily={theme.fontMono}
              fontSize={14}
            >
              {formatValueWithUnit(activeMarked.val, content)}
            </text>
          )}
        </svg>
      </div>

      {/* Structured Legend Rows */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            isPortrait && slices.length >= 4 ? "1fr 1fr" : "1fr",
          gap: s(10),
          minWidth: 0,
        }}
      >
        {slices.map((sl) => {
          const highlighted = sl.isEmphasized;
          return (
            <div
              key={`legend-${sl.item.id}`}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: s(12),
                padding: `${s(10)}px ${s(14)}px`,
                borderRadius: s(10),
                backgroundColor: highlighted ? theme.bgElevated : "transparent",
                border: `1px solid ${highlighted ? sl.color : theme.borderSubtle}`,
                opacity: 0.3 + 0.7 * sl.showProgress,
                transform:
                  sl.markProgress > 0
                    ? `scale(${1 + 0.025 * sl.markProgress})`
                    : undefined,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: s(10),
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    width: s(12),
                    height: s(12),
                    borderRadius: 4,
                    backgroundColor: sl.color,
                    flexShrink: 0,
                  }}
                />
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: s(isPortrait ? 20 : 18),
                      fontWeight: highlighted ? 700 : 600,
                      color: theme.textPrimary,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {sl.item.label}
                  </div>
                  {sl.item.annotation && (
                    <div
                      style={{
                        fontSize: s(13),
                        color: theme.textMuted,
                        fontFamily: theme.fontMono,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {sl.item.annotation}
                    </div>
                  )}
                </div>
              </div>
              <div
                style={{
                  textAlign: "right",
                  fontFamily: theme.fontMono,
                  flexShrink: 0,
                }}
              >
                <div
                  style={{
                    fontSize: s(isPortrait ? 20 : 18),
                    fontWeight: 700,
                    color: theme.textHeading,
                  }}
                >
                  {(sl.share * 100).toFixed(1)}%
                </div>
                <div style={{ fontSize: s(13), color: theme.textMuted }}>
                  {formatValueWithUnit(sl.val, content)}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
