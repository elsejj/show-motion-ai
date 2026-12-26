import React from "react";
import { evolvePath } from "@remotion/paths";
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

export const LineChartSvg: React.FC<CartesianRendererProps> = ({
  content,
  cues,
  theme,
  isPortrait,
  hasInsights,
  seriesProgress,
  items,
  uid,
}) => {
  const vw = isPortrait ? 680 : hasInsights ? 760 : 1020;
  const vh = isPortrait ? (hasInsights ? 680 : 780) : 470;
  const nData = content.data.length;
  const isDense = nData > 15;
  const rotateLabels = isPortrait || nData > 5;
  const hasEvents = Boolean(content.events && content.events.length > 0);

  const padL = 82;
  const padR = 38;
  const padT = hasEvents ? 64 : 48;
  const padB = rotateLabels ? 104 : 62;
  const plotW = vw - padL - padR;
  const plotH = vh - padT - padB;

  const allValues = [
    ...content.data.flatMap((d) => d.values),
    ...(content.referenceLine ? [content.referenceLine.value] : []),
  ];
  const scale = computeChartScale(allValues, content.scaleType ?? "linear", 5);
  const valToY = (v: number) => padT + (1 - scale.valToRatio(v)) * plotH;
  const baselineY = scale.isLog
    ? padT + plotH
    : valToY(Math.max(scale.min, Math.min(scale.max, 0)));
  const valueFmt = content.valueFormat ?? "auto";

  const xForIndex = (idx: number) =>
    nData <= 1 ? padL + plotW / 2 : padL + (idx / (nData - 1)) * plotW;

  const eventIndices = new Set<number>();
  content.events?.forEach((ev) => eventIndices.add(ev.index));

  const priorityIndices = new Set<number>(eventIndices);
  items.forEach(({ item, index, isEmphasized }) => {
    if (isEmphasized || item.highlighted) priorityIndices.add(index);
  });
  const visibleTicks = computeVisibleXTickIndices(
    nData,
    isPortrait ? 6 : 10,
    priorityIndices,
  );

  return (
    <svg
      viewBox={`0 0 ${vw} ${vh}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      style={{ display: "block" }}
    >
      <defs>
        {content.series.map((s, sIdx) => {
          const color = resolveSeriesColor(s, sIdx, theme);
          const prog = seriesProgress[sIdx] ?? 1;
          return (
            <React.Fragment key={`defs-${s.id}`}>
              <linearGradient
                id={`${uid}-area-${sIdx}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={color} stopOpacity={0.28} />
                <stop offset="100%" stopColor={color} stopOpacity={0.01} />
              </linearGradient>
              <clipPath id={`${uid}-clip-${sIdx}`}>
                <rect
                  x={padL - 8}
                  y={0}
                  width={(plotW + 16) * prog}
                  height={vh}
                />
              </clipPath>
            </React.Fragment>
          );
        })}
      </defs>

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

      {/* Vertical highlight guides & thinned X-axis labels */}
      {items.map(({ item, index, markProgress, isEmphasized }) => {
        const x = xForIndex(index);
        const labelY = padT + plotH + (rotateLabels ? 20 : 28);
        const showTick = visibleTicks.has(index);
        const showGuide = item.highlighted || markProgress > 0;
        if (!showTick && !showGuide) return null;

        return (
          <g key={`x-${item.id}`}>
            {showGuide && (
              <line
                x1={x}
                y1={padT}
                x2={x}
                y2={padT + plotH}
                stroke={theme.accentPrimary}
                strokeWidth={1.5}
                strokeDasharray="4 4"
                opacity={
                  item.highlighted
                    ? 0.45 + 0.4 * markProgress
                    : 0.8 * markProgress
                }
              />
            )}
            {showTick && (
              <text
                x={x}
                y={labelY}
                textAnchor={rotateLabels ? "end" : "middle"}
                transform={
                  rotateLabels ? `rotate(-26 ${x} ${labelY})` : undefined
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

      {/* Series Paths & Points */}
      {content.series.map((s, sIdx) => {
        const color = resolveSeriesColor(s, sIdx, theme);
        const prog = seriesProgress[sIdx] ?? 1;
        const pts = items.map(
          ({ item, index, showProgress, markProgress, isEmphasized }) => ({
            x: xForIndex(index),
            y: valToY(item.values[sIdx] ?? 0),
            val: item.values[sIdx] ?? 0,
            item,
            index,
            showProgress,
            markProgress,
            isEmphasized,
          }),
        );

        const pathD = pts
          .map(
            (p, idx) =>
              `${idx === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`,
          )
          .join(" ");
        const evolved = evolvePath(Math.max(0.0001, Math.min(1, prog)), pathD);
        const areaD =
          pts.length >= 2
            ? `${pathD} L ${pts[pts.length - 1]!.x.toFixed(2)} ${baselineY.toFixed(2)} L ${pts[0]!.x.toFixed(2)} ${baselineY.toFixed(2)} Z`
            : "";

        return (
          <g key={`series-${s.id}`}>
            {areaD && content.series.length <= 2 && (
              <path
                d={areaD}
                fill={`url(#${uid}-area-${sIdx})`}
                clipPath={`url(#${uid}-clip-${sIdx})`}
                opacity={prog}
              />
            )}
            {prog > 0.01 && (
              <path
                d={pathD}
                fill="none"
                stroke={color}
                strokeWidth={isDense ? 2.8 : 3.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={evolved.strokeDasharray}
                strokeDashoffset={evolved.strokeDashoffset}
              />
            )}

            {/* Data Points (collapsed in dense mode to emphasized, event, and final points) */}
            {pts.map((p) => {
              const isEndpoint = p.index === nData - 1 && prog > 0.96;
              const isEventPt = eventIndices.has(p.index);
              if (isDense && !p.isEmphasized && !isEventPt && !isEndpoint) {
                return null;
              }

              const t = nData > 1 ? p.index / (nData - 1) : 1;
              const lineReached = interpolate(
                prog,
                [Math.max(0, t - 0.06), Math.min(1, t + 0.04)],
                [0, 1],
                { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
              );
              const dotProg = Math.min(p.showProgress, lineReached);
              if (dotProg <= 0.02) return null;

              const baseR = p.isEmphasized ? 7 : isEventPt ? 6 : 5.5;
              const pulseR = baseR + 10 * p.markProgress;
              const showValueText =
                !isDense
                  ? content.series.length === 1 || p.isEmphasized
                  : p.isEmphasized || isEndpoint;

              return (
                <g key={`pt-${s.id}-${p.item.id}`}>
                  {p.markProgress > 0 && (
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={pulseR}
                      fill={color}
                      opacity={0.28 * p.markProgress}
                    />
                  )}
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={baseR * dotProg}
                    fill={theme.bgSurface}
                    stroke={color}
                    strokeWidth={3}
                  />
                  {showValueText && (
                    <text
                      x={
                        isEndpoint && isDense
                          ? Math.min(vw - padR - 4, p.x)
                          : p.x
                      }
                      y={p.y - 14}
                      textAnchor={isEndpoint && isDense ? "end" : "middle"}
                      fill={p.isEmphasized ? theme.textHeading : theme.textPrimary}
                      fontFamily={theme.fontMono}
                      fontSize={12.5}
                      fontWeight={p.isEmphasized ? 700 : 600}
                      opacity={dotProg}
                    >
                      {content.series.length === 1
                        ? formatValueWithUnit(p.val, content, isDense)
                        : formatNumber(p.val, true, valueFmt)}
                    </text>
                  )}
                  {sIdx === 0 &&
                    p.item.annotation &&
                    (p.item.highlighted || p.markProgress > 0.2) && (
                      <g
                        opacity={p.item.highlighted ? 1 : p.markProgress}
                        transform={`translate(${Math.max(padL + 60, Math.min(vw - padR - 60, p.x))}, ${Math.max(padT + 12, p.y - 38)})`}
                      >
                        <rect
                          x={-Math.min(86, p.item.annotation.length * 7 + 14)}
                          y={-18}
                          width={Math.min(
                            172,
                            p.item.annotation.length * 14 + 28,
                          )}
                          height={22}
                          rx={11}
                          fill={theme.bgElevated}
                          stroke={color}
                          strokeWidth={1.2}
                        />
                        <text
                          x={0}
                          y={-3}
                          textAnchor="middle"
                          fill={theme.textHeading}
                          fontFamily={theme.fontMono}
                          fontSize={11.5}
                          fontWeight={600}
                        >
                          {p.item.annotation}
                        </text>
                      </g>
                    )}
                </g>
              );
            })}
          </g>
        );
      })}

      {/* Event vertical markers */}
      <EventLinesOverlay
        events={content.events}
        cues={cues}
        nData={nData}
        xForIndex={xForIndex}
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
