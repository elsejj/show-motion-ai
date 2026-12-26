import React from "react";
import { interpolate } from "remotion";
import {
  EventLinesOverlay,
  computeChartScale,
  computeVisibleXTickIndices,
  formatNumber,
  formatValueWithUnit,
  resolveReferenceLineColor,
  resolveSeriesColor,
  type CartesianRendererProps,
} from "./shared";

export const BarChartSvg: React.FC<CartesianRendererProps> = ({
  content,
  cues,
  theme,
  isPortrait,
  hasInsights,
  seriesProgress,
  items,
}) => {
  const vw = isPortrait ? 680 : hasInsights ? 760 : 1020;
  const vh = isPortrait ? (hasInsights ? 680 : 780) : 470;
  const rotateLabels = isPortrait || content.data.length > 5;
  const hasEvents = Boolean(content.events && content.events.length > 0);

  const padL = 82;
  const padR = 28;
  const padT = hasEvents ? 62 : 44;
  const padB = rotateLabels ? 104 : 62;
  const plotW = vw - padL - padR;
  const plotH = vh - padT - padB;

  const allValues = [
    ...content.data.flatMap((d) => d.values),
    ...(content.referenceLine ? [content.referenceLine.value] : []),
  ];
  const scale = computeChartScale(allValues, content.scaleType ?? "linear", 5);
  const valToY = (v: number) => padT + (1 - scale.valToRatio(v)) * plotH;
  const zeroY = scale.isLog ? padT + plotH : valToY(0);
  const valueFmt = content.valueFormat ?? "auto";

  const nData = content.data.length;
  const nSeries = content.series.length;
  const catW = plotW / Math.max(1, nData);
  const barGap = nSeries > 1 ? (nData > 10 ? 3 : 6) : 0;
  const maxGroupW = Math.min(catW * 0.78, nSeries * 72 + (nSeries - 1) * barGap);
  const barW = Math.max(6, (maxGroupW - (nSeries - 1) * barGap) / nSeries);
  const actualGroupW = barW * nSeries + (nSeries - 1) * barGap;
  const showAllBarValues =
    (barW >= 24 && nData <= 10) || (nData <= 5 && nSeries <= 2);

  const priorityIndices = new Set<number>();
  items.forEach(({ item, index, isEmphasized }) => {
    if (isEmphasized || item.highlighted) priorityIndices.add(index);
  });
  content.events?.forEach((ev) => priorityIndices.add(ev.index));
  const visibleTicks = computeVisibleXTickIndices(
    nData,
    isPortrait ? 6 : 12,
    priorityIndices,
  );
  const cxForIndex = (idx: number) => padL + catW * (idx + 0.5);

  return (
    <svg
      viewBox={`0 0 ${vw} ${vh}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      style={{ display: "block" }}
    >
      {/* Horizontal Grid Lines & Y-Axis Labels */}
      {scale.ticks.map((tick) => {
        const y = valToY(tick);
        const isZero = Math.abs(tick) < 1e-6;
        return (
          <g key={`y-${tick}`}>
            <line
              x1={padL}
              y1={y}
              x2={vw - padR}
              y2={y}
              stroke={isZero ? theme.borderStrong : theme.borderSubtle}
              strokeWidth={isZero ? 1.5 : 1}
              strokeDasharray={isZero ? undefined : "4 5"}
            />
            <text
              x={padL - 12}
              y={y + 5}
              textAnchor="end"
              fill={theme.textMuted}
              fontFamily={theme.fontMono}
              fontSize={14}
            >
              {formatNumber(tick, valueFmt === "auto", valueFmt)}
            </text>
          </g>
        );
      })}

      {/* Bars per Category */}
      {items.map(({ item, index, showProgress, markProgress, isEmphasized }) => {
        const cx = cxForIndex(index);
        const groupStart = cx - actualGroupW / 2;
        const labelY = padT + plotH + (rotateLabels ? 20 : 28);
        const showLabel = visibleTicks.has(index);

        return (
          <g key={item.id}>
            {(item.highlighted || markProgress > 0) && (
              <rect
                x={cx - actualGroupW / 2 - 8}
                y={padT - 6}
                width={actualGroupW + 16}
                height={plotH + 12}
                rx={8}
                fill={theme.highlightFill}
                opacity={
                  item.highlighted
                    ? 0.35 + 0.45 * markProgress
                    : 0.75 * markProgress
                }
              />
            )}

            {content.series.map((s, sIdx) => {
              const rawVal = item.values[sIdx] ?? 0;
              const prog = Math.min(seriesProgress[sIdx] ?? 1, showProgress);
              const targetY = valToY(rawVal);
              const fullH = Math.abs(targetY - zeroY);
              const curH = fullH * prog;
              const barY = rawVal >= 0 ? zeroY - curH : zeroY;
              const bx = groupStart + sIdx * (barW + barGap);
              const color =
                content.colorBySign && content.series.length === 1
                  ? rawVal >= 0
                    ? theme.accentPositive
                    : theme.accentNegative
                  : resolveSeriesColor(s, sIdx, theme);
              const scalePop = markProgress > 0 ? 1 + 0.04 * markProgress : 1;
              const showValueLabel =
                prog > 0.25 && (showAllBarValues || isEmphasized);

              return (
                <g
                  key={`${item.id}-${s.id}`}
                  transform={
                    scalePop !== 1
                      ? `translate(${bx + barW / 2}, ${zeroY}) scale(${scalePop}) translate(${-(bx + barW / 2)}, ${-zeroY})`
                      : undefined
                  }
                >
                  <rect
                    x={bx}
                    y={barY}
                    width={barW}
                    height={Math.max(0, curH)}
                    rx={Math.min(6, barW / 4)}
                    fill={color}
                    fillOpacity={isEmphasized ? 1 : 0.88}
                    stroke={markProgress > 0.1 ? theme.textHeading : "none"}
                    strokeWidth={markProgress > 0.1 ? 2 * markProgress : 0}
                  />
                  {showValueLabel && (
                    <text
                      x={bx + barW / 2}
                      y={rawVal >= 0 ? barY - 8 : barY + curH + 18}
                      textAnchor="middle"
                      fill={isEmphasized ? theme.textHeading : theme.textPrimary}
                      fontFamily={theme.fontMono}
                      fontSize={nSeries > 1 || nData > 8 ? 11.5 : 13.5}
                      fontWeight={isEmphasized ? 700 : 600}
                      opacity={interpolate(prog, [0.25, 0.85], [0, 1], {
                        extrapolateLeft: "clamp",
                        extrapolateRight: "clamp",
                      })}
                    >
                      {nSeries === 1
                        ? formatValueWithUnit(rawVal, content, nData > 8)
                        : formatNumber(rawVal, true, valueFmt)}
                    </text>
                  )}
                </g>
              );
            })}

            {item.annotation && (item.highlighted || markProgress > 0.2) && (
              <g
                opacity={item.highlighted ? 1 : markProgress}
                transform={`translate(${Math.max(padL + 60, Math.min(vw - padR - 60, cx))}, ${padT - 12})`}
              >
                <rect
                  x={-Math.min(90, item.annotation.length * 7 + 16)}
                  y={-18}
                  width={Math.min(180, item.annotation.length * 14 + 32)}
                  height={24}
                  rx={12}
                  fill={theme.bgElevated}
                  stroke={theme.accentPrimary}
                  strokeWidth={1.2}
                />
                <text
                  x={0}
                  y={-2}
                  textAnchor="middle"
                  fill={theme.accentPrimaryLight}
                  fontFamily={theme.fontMono}
                  fontSize={12}
                  fontWeight={600}
                >
                  {item.annotation}
                </text>
              </g>
            )}

            {showLabel && (
              <text
                x={cx}
                y={labelY}
                textAnchor={rotateLabels ? "end" : "middle"}
                transform={
                  rotateLabels ? `rotate(-28 ${cx} ${labelY})` : undefined
                }
                fill={isEmphasized ? theme.textHeading : theme.textSecondary}
                fontFamily={theme.fontBody}
                fontSize={rotateLabels ? 12.5 : 15}
                fontWeight={isEmphasized ? 700 : 500}
              >
                {item.label}
              </text>
            )}
          </g>
        );
      })}

      {/* Event vertical lines */}
      <EventLinesOverlay
        events={content.events}
        cues={cues}
        nData={nData}
        xForIndex={cxForIndex}
        padL={padL}
        padR={padR}
        vw={vw}
        padT={padT}
        plotH={plotH}
        lineProgress={Math.max(...seriesProgress, 0)}
        theme={theme}
      />

      {/* Reference / Baseline Line */}
      {content.referenceLine &&
        (() => {
          const ref = content.referenceLine;
          const refY = valToY(ref.value);
          const refColor = resolveReferenceLineColor(ref.tone, theme);
          const labelText = ref.label
            ? `${ref.label} (${formatValueWithUnit(ref.value, content, false)})`
            : formatValueWithUnit(ref.value, content, false);
          const pillW = Math.min(240, labelText.length * 10 + 20);
          return (
            <g>
              <line
                x1={padL}
                y1={refY}
                x2={vw - padR}
                y2={refY}
                stroke={refColor}
                strokeWidth={2}
                strokeDasharray="7 5"
              />
              <rect
                x={vw - padR - pillW - 6}
                y={Math.max(padT + 2, refY - 24)}
                width={pillW}
                height={20}
                rx={10}
                fill={theme.bgElevated}
                stroke={refColor}
                strokeWidth={1.2}
              />
              <text
                x={vw - padR - pillW / 2 - 6}
                y={Math.max(padT + 16, refY - 10)}
                textAnchor="middle"
                fill={refColor}
                fontFamily={theme.fontMono}
                fontSize={11.5}
                fontWeight={700}
              >
                {labelText}
              </text>
            </g>
          );
        })()}
    </svg>
  );
};
