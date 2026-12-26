import React from "react";
import { evolvePath } from "@remotion/paths";
import { interpolate } from "remotion";
import {
  EventLinesOverlay,
  computeChartScale,
  computeVisibleXTickIndices,
  formatNumber,
  formatValueWithUnit,
  resolveComboSeriesRole,
  resolveReferenceLineColor,
  resolveSeriesColor,
  type CartesianRendererProps,
} from "./shared";

export const ComboChartSvg: React.FC<CartesianRendererProps> = ({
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
  const nData = content.data.length;
  const rotateLabels = isPortrait || nData > 6;
  const hasEvents = Boolean(content.events && content.events.length > 0);

  const padL = 82;
  const padR = 82;
  const padT = hasEvents ? 64 : 46;
  const padB = rotateLabels ? 104 : 62;
  const plotW = vw - padL - padR;
  const plotH = vh - padT - padB;

  const roles = content.series.map((s, idx) => ({
    series: s,
    sIdx: idx,
    ...resolveComboSeriesRole(s, idx),
    color: resolveSeriesColor(s, idx, theme),
  }));

  const barSeries = roles.filter((r) => r.renderAs === "bar");
  const lineSeries = roles.filter((r) => r.renderAs === "line");
  const leftSeries = roles.filter((r) => r.yAxis === "left");
  const rightSeries = roles.filter((r) => r.yAxis === "right");

  const refOnRight = content.referenceLine?.yAxis === "right";
  const leftValues = [
    ...content.data.flatMap((d) => leftSeries.map((r) => d.values[r.sIdx] ?? 0)),
    ...(content.referenceLine && !refOnRight
      ? [content.referenceLine.value]
      : []),
  ];
  const rightValues = [
    ...content.data.flatMap((d) =>
      rightSeries.map((r) => d.values[r.sIdx] ?? 0),
    ),
    ...(content.referenceLine && refOnRight
      ? [content.referenceLine.value]
      : []),
  ];

  const hasBarOnLeft = leftSeries.some((r) => r.renderAs === "bar");
  const hasBarOnRight = rightSeries.some((r) => r.renderAs === "bar");

  const leftScale = computeChartScale(
    leftValues.length > 0 ? leftValues : [0, 10],
    content.scaleType ?? "linear",
    5,
    hasBarOnLeft,
  );
  const rightScale = computeChartScale(
    rightValues.length > 0 ? rightValues : [0, 10],
    content.secondaryScaleType ?? "linear",
    5,
    hasBarOnRight,
  );

  const leftValToY = (v: number) => padT + (1 - leftScale.valToRatio(v)) * plotH;
  const rightValToY = (v: number) =>
    padT + (1 - rightScale.valToRatio(v)) * plotH;
  const valToYForAxis = (axis: "left" | "right", v: number) =>
    axis === "right" ? rightValToY(v) : leftValToY(v);

  const leftFmt = content.valueFormat ?? "auto";
  const rightFmt = content.secondaryValueFormat ?? content.valueFormat ?? "auto";

  const catW = plotW / Math.max(1, nData);
  const cxForIndex = (idx: number) => padL + catW * (idx + 0.5);

  const nBars = Math.max(1, barSeries.length);
  const barGap = barSeries.length > 1 ? 4 : 0;
  const maxGroupW = Math.min(catW * 0.68, nBars * 56 + (nBars - 1) * barGap);
  const barW = Math.max(5, (maxGroupW - (nBars - 1) * barGap) / nBars);
  const actualGroupW = barW * barSeries.length + Math.max(0, barSeries.length - 1) * barGap;

  const eventIndices = new Set<number>();
  content.events?.forEach((ev) => eventIndices.add(ev.index));
  const priorityIndices = new Set<number>(eventIndices);
  items.forEach(({ item, index, isEmphasized }) => {
    if (isEmphasized || item.highlighted) priorityIndices.add(index);
  });
  const visibleTicks = computeVisibleXTickIndices(
    nData,
    isPortrait ? 6 : 12,
    priorityIndices,
  );

  const rightAxisColor = rightSeries[0]?.color ?? theme.accentSecondary;

  return (
    <svg
      viewBox={`0 0 ${vw} ${vh}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      style={{ display: "block" }}
    >
      {/* Left Y-Axis Gridlines & Labels */}
      {leftScale.ticks.map((tick) => {
        const y = leftValToY(tick);
        const isZero = Math.abs(tick) < 1e-6;
        return (
          <g key={`yl-${tick}`}>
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
              fontSize={13}
            >
              {formatNumber(tick, leftFmt === "auto", leftFmt)}
            </text>
          </g>
        );
      })}

      {/* Right Y-Axis Labels (colored subtly with primary right-axis series) */}
      {rightSeries.length > 0 &&
        rightScale.ticks.map((tick) => {
          const y = rightValToY(tick);
          return (
            <text
              key={`yr-${tick}`}
              x={vw - padR + 12}
              y={y + 5}
              textAnchor="start"
              fill={rightAxisColor}
              fontFamily={theme.fontMono}
              fontSize={13}
              opacity={0.9}
            >
              {formatNumber(tick, rightFmt === "auto", rightFmt)}
            </text>
          );
        })}

      {/* Bar Series Layer (drawn underneath line series) */}
      {items.map(({ item, index, showProgress, markProgress, isEmphasized }) => {
        const cx = cxForIndex(index);
        const groupStart = cx - actualGroupW / 2;
        const labelY = padT + plotH + (rotateLabels ? 20 : 28);
        const showLabel = visibleTicks.has(index);

        return (
          <g key={`bar-cat-${item.id}`}>
            {(item.highlighted || markProgress > 0) && (
              <rect
                x={cx - Math.max(actualGroupW, 18) / 2 - 6}
                y={padT - 6}
                width={Math.max(actualGroupW, 18) + 12}
                height={plotH + 12}
                rx={8}
                fill={theme.highlightFill}
                opacity={
                  item.highlighted
                    ? 0.3 + 0.4 * markProgress
                    : 0.7 * markProgress
                }
              />
            )}

            {barSeries.map((r, bIdx) => {
              const rawVal = item.values[r.sIdx] ?? 0;
              const prog = Math.min(seriesProgress[r.sIdx] ?? 1, showProgress);
              const axisScale = r.yAxis === "right" ? rightScale : leftScale;
              const zeroY = axisScale.isLog
                ? padT + plotH
                : valToYForAxis(r.yAxis, 0);
              const targetY = valToYForAxis(r.yAxis, rawVal);
              const fullH = Math.abs(targetY - zeroY);
              const curH = fullH * prog;
              const barY = rawVal >= 0 ? zeroY - curH : zeroY;
              const bx = groupStart + bIdx * (barW + barGap);

              return (
                <rect
                  key={`${item.id}-${r.series.id}`}
                  x={bx}
                  y={barY}
                  width={barW}
                  height={Math.max(0, curH)}
                  rx={Math.min(5, barW / 4)}
                  fill={r.color}
                  fillOpacity={
                    lineSeries.length > 0
                      ? isEmphasized
                        ? 0.92
                        : 0.72
                      : isEmphasized
                        ? 1
                        : 0.88
                  }
                />
              );
            })}

            {showLabel && (
              <text
                x={cx}
                y={labelY}
                textAnchor={rotateLabels ? "end" : "middle"}
                transform={
                  rotateLabels ? `rotate(-26 ${cx} ${labelY})` : undefined
                }
                fill={isEmphasized ? theme.textHeading : theme.textSecondary}
                fontFamily={theme.fontBody}
                fontSize={rotateLabels ? 12.5 : 14.5}
                fontWeight={isEmphasized ? 700 : 500}
              >
                {item.label}
              </text>
            )}
          </g>
        );
      })}

      {/* Line Series Layer (drawn sharply on top of bars) */}
      {lineSeries.map((r) => {
        const prog = seriesProgress[r.sIdx] ?? 1;
        const pts = items.map(({ item, index, showProgress, markProgress, isEmphasized }) => ({
          x: cxForIndex(index),
          y: valToYForAxis(r.yAxis, item.values[r.sIdx] ?? 0),
          val: item.values[r.sIdx] ?? 0,
          item,
          index,
          showProgress,
          markProgress,
          isEmphasized,
        }));
        const pathD = pts
          .map(
            (p, idx) =>
              `${idx === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`,
          )
          .join(" ");
        const evolved = evolvePath(Math.max(0.0001, Math.min(1, prog)), pathD);

        return (
          <g key={`line-${r.series.id}`}>
            {prog > 0.01 && (
              <path
                d={pathD}
                fill="none"
                stroke={r.color}
                strokeWidth={3.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={evolved.strokeDasharray}
                strokeDashoffset={evolved.strokeDashoffset}
              />
            )}
            {pts.map((p) => {
              const isEventPt = eventIndices.has(p.index);
              if (nData > 14 && !p.isEmphasized && !isEventPt) return null;
              const t = nData > 1 ? p.index / (nData - 1) : 1;
              const reached = interpolate(
                prog,
                [Math.max(0, t - 0.06), Math.min(1, t + 0.04)],
                [0, 1],
                { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
              );
              const dotProg = Math.min(p.showProgress, reached);
              if (dotProg <= 0.02) return null;

              return (
                <g key={`cpt-${r.series.id}-${p.item.id}`}>
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={(p.isEmphasized ? 6.5 : 4.5) * dotProg}
                    fill={theme.bgSurface}
                    stroke={r.color}
                    strokeWidth={2.6}
                  />
                  {p.isEmphasized && (
                    <text
                      x={p.x}
                      y={p.y - 12}
                      textAnchor="middle"
                      fill={theme.textHeading}
                      fontFamily={theme.fontMono}
                      fontSize={12}
                      fontWeight={700}
                      opacity={dotProg}
                    >
                      {formatNumber(
                        p.val,
                        true,
                        r.yAxis === "right" ? rightFmt : leftFmt,
                      )}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}

      {/* Reference Line */}
      {content.referenceLine &&
        (() => {
          const ref = content.referenceLine;
          const refY = valToYForAxis(ref.yAxis ?? "left", ref.value);
          const refColor = resolveReferenceLineColor(ref.tone, theme);
          const fmt = ref.yAxis === "right" ? rightFmt : leftFmt;
          const unit =
            ref.yAxis === "right" ? content.secondaryUnit : content.unit;
          const labelText = ref.label
            ? `${ref.label} (${formatValueWithUnit(ref.value, { unit, valueFormat: fmt }, false)})`
            : formatValueWithUnit(ref.value, { unit, valueFormat: fmt }, false);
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
    </svg>
  );
};
