import type {
  DraftIR,
  DraftScene,
  FinalIR,
  FinalScene,
  SceneType,
  VisualCue,
} from "../ir/types";
import {
  parseNarration,
  type NarrationCueAnchor,
} from "../narration/parser";

export type PptxStepMode = "final" | "progressive";

export interface SceneBeat {
  beatIndex: number;
  label: string;
  revealIds: string[];
  markIds: string[];
  cumulativeShowIds: string[];
  cumulativeMarkIds: string[];
  notesExcerpt: string;
  anchorOffsetStart: number;
  anchorOffsetEnd: number;
  snapshotFrame?: number;
}

export interface SceneBeatPlan {
  sceneId: string;
  sceneIndex: number;
  sceneType: SceneType;
  stepMode: PptxStepMode;
  beats: SceneBeat[];
}

export interface PlanSceneBeatsOptions {
  sceneIndex?: number;
  stepMode?: PptxStepMode;
  cues?: VisualCue[];
  fps?: number;
  durationInFrames?: number;
}

interface RawBeatGroup {
  label: string;
  revealIds: string[];
  markIds: string[];
}

function dedupe(ids: Array<string | undefined | null>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function collectAllSceneShowAndMarkIds(scene: DraftScene): {
  showIds: string[];
  markIds: string[];
} {
  const showIds: Array<string | undefined> = [];
  const markIds: Array<string | undefined> = [];

  switch (scene.type) {
    case "cover":
      showIds.push(scene.content.badgeId);
      break;
    case "statement":
      showIds.push(scene.content.statement.id);
      markIds.push(scene.content.statement.emphasis?.id);
      break;
    case "steps":
      for (const s of scene.content.steps) {
        showIds.push(s.id);
        markIds.push(s.emphasis?.id);
      }
      break;
    case "compare":
      showIds.push(scene.content.slots.left.id);
      for (const item of scene.content.slots.left.items) {
        showIds.push(item.id);
        markIds.push(item.emphasis?.id);
      }
      showIds.push(scene.content.slots.right.id);
      for (const item of scene.content.slots.right.items) {
        showIds.push(item.id);
        markIds.push(item.emphasis?.id);
      }
      break;
    case "code":
      for (const hl of scene.content.highlights) {
        showIds.push(hl.id);
        markIds.push(hl.id);
        markIds.push(hl.emphasis?.id);
      }
      for (const pt of scene.content.points ?? []) {
        showIds.push(pt.id);
        markIds.push(pt.emphasis?.id);
      }
      break;
    case "metrics":
      for (const card of scene.content.cards) {
        showIds.push(card.id);
        markIds.push(card.emphasis?.id);
      }
      break;
    case "media":
      for (const pt of scene.content.points) {
        showIds.push(pt.id);
        markIds.push(pt.emphasis?.id);
      }
      break;
    case "chart":
      for (const s of scene.content.series) {
        showIds.push(s.id);
      }
      for (const d of scene.content.data) {
        showIds.push(d.id);
        markIds.push(d.emphasis?.id);
      }
      for (const ev of scene.content.events ?? []) {
        markIds.push(ev.id);
      }
      for (const ins of scene.content.insights ?? []) {
        showIds.push(ins.id);
        markIds.push(ins.emphasis?.id);
      }
      break;
    case "table":
      for (const col of scene.content.columns) {
        showIds.push(col.id);
      }
      for (const row of scene.content.rows) {
        showIds.push(row.id);
      }
      for (const hl of scene.content.highlights) {
        markIds.push(hl.id);
      }
      break;
    case "cards":
      for (const card of scene.content.cards) {
        showIds.push(card.id);
        markIds.push(card.emphasis?.id);
      }
      break;
    case "timeline":
      for (const ms of scene.content.milestones) {
        showIds.push(ms.id);
        markIds.push(ms.emphasis?.id);
      }
      break;
  }

  return { showIds: dedupe(showIds), markIds: dedupe(markIds) };
}

function buildProgressiveGroups(
  scene: DraftScene,
  anchorByTarget: Map<string, number>,
): RawBeatGroup[] {
  const orderByAnchor = <T extends { id: string }>(items: T[]): T[] => {
    return items
      .map((item, idx) => ({
        item,
        idx,
        offset: anchorByTarget.get(item.id) ?? Number.MAX_SAFE_INTEGER,
      }))
      .sort((a, b) => a.offset - b.offset || a.idx - b.idx)
      .map((entry) => entry.item);
  };

  switch (scene.type) {
    case "cover":
    case "statement": {
      const all = collectAllSceneShowAndMarkIds(scene);
      return [
        {
          label: "完整视图",
          revealIds: all.showIds,
          markIds: all.markIds,
        },
      ];
    }

    case "chart": {
      const baseShow = dedupe([
        ...scene.content.series.map((s) => s.id),
        ...scene.content.data.map((d) => d.id),
      ]);
      const baseMarks = dedupe(scene.content.data.map((d) => d.emphasis?.id));
      const events = scene.content.events ?? [];
      const insights = scene.content.insights ?? [];
      if (events.length === 0 && insights.length === 0) {
        return [
          {
            label: "完整图表",
            revealIds: baseShow,
            markIds: baseMarks,
          },
        ];
      }
      return [
        {
          label: "图表全貌",
          revealIds: baseShow,
          markIds: baseMarks,
        },
        {
          label:
            events.length > 0 && insights.length > 0
              ? "事件标注与结论"
              : events.length > 0
                ? "关键事件标注"
                : "核心结论洞察",
          revealIds: dedupe(insights.map((ins) => ins.id)),
          markIds: dedupe([
            ...events.map((ev) => ev.id),
            ...insights.map((ins) => ins.emphasis?.id),
          ]),
        },
      ];
    }

    case "table": {
      const baseShow = dedupe([
        ...scene.content.columns.map((c) => c.id),
        ...scene.content.rows.map((r) => r.id),
      ]);
      const highlights = orderByAnchor(scene.content.highlights);
      const groups: RawBeatGroup[] = [
        {
          label: "完整表格",
          revealIds: baseShow,
          markIds: [],
        },
      ];
      if (highlights.length === 0) return groups;
      if (highlights.length <= 2) {
        for (const hl of highlights) {
          groups.push({
            label: hl.label || hl.tag || "聚光重点",
            revealIds: [],
            markIds: [hl.id],
          });
        }
      } else {
        const first = highlights[0]!;
        const rest = highlights.slice(1);
        groups.push({
          label: first.label || first.tag || "聚光重点",
          revealIds: [],
          markIds: [first.id],
        });
        groups.push({
          label: rest.length === 1 ? rest[0]!.label || "聚光重点" : "其余重点高亮",
          revealIds: [],
          markIds: dedupe(rest.map((hl) => hl.id)),
        });
      }
      return groups;
    }

    case "compare": {
      const left = scene.content.slots.left;
      const right = scene.content.slots.right;
      return [
        {
          label: left.title || "对比左栏",
          revealIds: dedupe([left.id, ...left.items.map((it) => it.id)]),
          markIds: dedupe(left.items.map((it) => it.emphasis?.id)),
        },
        {
          label: right.title || "对比右栏",
          revealIds: dedupe([right.id, ...right.items.map((it) => it.id)]),
          markIds: dedupe(right.items.map((it) => it.emphasis?.id)),
        },
      ];
    }

    case "code": {
      const highlights = orderByAnchor(scene.content.highlights);
      const points = scene.content.points ?? [];
      const groups: RawBeatGroup[] = [
        {
          label: "完整代码",
          revealIds: [],
          markIds: [],
        },
      ];

      if (highlights.length === 0) {
        if (points.length > 0) {
          groups.push({
            label: "代码要点",
            revealIds: dedupe(points.map((p) => p.id)),
            markIds: dedupe(points.map((p) => p.emphasis?.id)),
          });
        }
        return groups;
      }

      if (highlights.length <= 3) {
        highlights.forEach((hl, i) => {
          groups.push({
            label:
              hl.label ||
              hl.tag ||
              `代码聚焦 L${hl.lines[0]}-${hl.lines[1]}`,
            revealIds: dedupe([
              hl.id,
              ...(i === highlights.length - 1 ? points.map((p) => p.id) : []),
            ]),
            markIds: dedupe([
              hl.id,
              hl.emphasis?.id,
              ...(i === highlights.length - 1
                ? points.map((p) => p.emphasis?.id)
                : []),
            ]),
          });
        });
      } else {
        const firstTwo = highlights.slice(0, 2);
        const rest = highlights.slice(2);
        for (const hl of firstTwo) {
          groups.push({
            label:
              hl.label ||
              hl.tag ||
              `代码聚焦 L${hl.lines[0]}-${hl.lines[1]}`,
            revealIds: [hl.id],
            markIds: dedupe([hl.id, hl.emphasis?.id]),
          });
        }
        groups.push({
          label: "其余代码聚焦与要点",
          revealIds: dedupe([
            ...rest.map((hl) => hl.id),
            ...points.map((p) => p.id),
          ]),
          markIds: dedupe([
            ...rest.map((hl) => hl.id),
            ...rest.map((hl) => hl.emphasis?.id),
            ...points.map((p) => p.emphasis?.id),
          ]),
        });
      }

      return groups;
    }

    case "media": {
      const points = orderByAnchor(scene.content.points);
      const groups: RawBeatGroup[] = [
        {
          label: "主视觉",
          revealIds: [],
          markIds: [],
        },
      ];
      if (points.length === 0) return groups;

      const zoomPoints = points.filter((p) => Boolean(p.regionZoom));
      if (zoomPoints.length > 0) {
        const nonZoomPoints = points.filter((p) => !p.regionZoom);
        if (zoomPoints.length <= 3) {
          zoomPoints.forEach((pt, idx) => {
            const extra =
              idx === zoomPoints.length - 1 ? nonZoomPoints : [];
            groups.push({
              label: pt.title || `特写 ${idx + 1}`,
              revealIds: dedupe([pt.id, ...extra.map((e) => e.id)]),
              markIds: dedupe([
                pt.emphasis?.id,
                ...extra.map((e) => e.emphasis?.id),
              ]),
            });
          });
        } else {
          const firstTwo = zoomPoints.slice(0, 2);
          const rest = [...zoomPoints.slice(2), ...nonZoomPoints];
          firstTwo.forEach((pt, idx) => {
            groups.push({
              label: pt.title || `特写 ${idx + 1}`,
              revealIds: [pt.id],
              markIds: dedupe([pt.emphasis?.id]),
            });
          });
          groups.push({
            label: "其余要点",
            revealIds: dedupe(rest.map((p) => p.id)),
            markIds: dedupe(rest.map((p) => p.emphasis?.id)),
          });
        }
        return groups;
      }

      if (points.length <= 3) {
        for (const pt of points) {
          groups.push({
            label: pt.title || pt.badge || "图文要点",
            revealIds: [pt.id],
            markIds: dedupe([pt.emphasis?.id]),
          });
        }
      } else {
        const mid = Math.ceil(points.length / 2);
        const firstHalf = points.slice(0, mid);
        const secondHalf = points.slice(mid);
        groups.push({
          label: `要点 1-${firstHalf.length}`,
          revealIds: dedupe(firstHalf.map((p) => p.id)),
          markIds: dedupe(firstHalf.map((p) => p.emphasis?.id)),
        });
        groups.push({
          label: `要点 ${firstHalf.length + 1}-${points.length}`,
          revealIds: dedupe(secondHalf.map((p) => p.id)),
          markIds: dedupe(secondHalf.map((p) => p.emphasis?.id)),
        });
      }
      return groups;
    }

    case "steps":
    case "cards":
    case "metrics":
    case "timeline": {
      const items: Array<{ id: string; label: string; emphasisId?: string }> =
        scene.type === "steps"
          ? scene.content.steps.map((it) => ({
              id: it.id,
              label: it.title || it.label || "步骤",
              emphasisId: it.emphasis?.id,
            }))
          : scene.type === "cards"
            ? scene.content.cards.map((it) => ({
                id: it.id,
                label: it.title || it.tag || "卡片",
                emphasisId: it.emphasis?.id,
              }))
            : scene.type === "metrics"
              ? scene.content.cards.map((it) => ({
                  id: it.id,
                  label: it.label || it.value || "指标",
                  emphasisId: it.emphasis?.id,
                }))
              : scene.content.milestones.map((it) => ({
                  id: it.id,
                  label: it.timeLabel ? `${it.timeLabel} ${it.title}` : it.title,
                  emphasisId: it.emphasis?.id,
                }));

      const ordered = orderByAnchor(items);
      if (ordered.length <= 1) {
        return [
          {
            label: ordered[0]?.label || "完整视图",
            revealIds: ordered.map((i) => i.id),
            markIds: dedupe(ordered.map((i) => i.emphasisId)),
          },
        ];
      }

      if (ordered.length <= 3) {
        // Keep beat 0 non-empty for natural meeting navigation
        return ordered.map((item) => ({
          label: item.label,
          revealIds: [item.id],
          markIds: dedupe([item.emphasisId]),
        }));
      }

      const mid = Math.ceil(ordered.length / 2);
      const firstHalf = ordered.slice(0, mid);
      const secondHalf = ordered.slice(mid);
      const noun =
        scene.type === "steps"
          ? "步骤"
          : scene.type === "cards"
            ? "要点"
            : scene.type === "metrics"
              ? "指标"
              : "阶段";

      return [
        {
          label: `${noun} 1-${firstHalf.length}`,
          revealIds: firstHalf.map((i) => i.id),
          markIds: dedupe(firstHalf.map((i) => i.emphasisId)),
        },
        {
          label: `${noun} ${firstHalf.length + 1}-${ordered.length}`,
          revealIds: secondHalf.map((i) => i.id),
          markIds: dedupe(secondHalf.map((i) => i.emphasisId)),
        },
      ];
    }
  }
}

function buildAnchorOffsetMap(anchors: NarrationCueAnchor[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const anchor of anchors) {
    const existing = map.get(anchor.targetId);
    if (existing === undefined || anchor.charOffset < existing) {
      map.set(anchor.targetId, anchor.charOffset);
    }
  }
  return map;
}

function snapOffsetToBoundary(text: string, offset: number): number {
  const clamped = Math.max(0, Math.min(text.length, offset));
  if (clamped === 0 || clamped === text.length) return clamped;
  const punct = /[。！？；.!?;，,]/;
  for (let d = 0; d <= 12; d++) {
    const right = clamped + d;
    if (right < text.length && punct.test(text[right]!)) return right + 1;
    const left = clamped - d;
    if (left > 0 && punct.test(text[left]!)) return left + 1;
  }
  return clamped;
}

function assignNotesExcerpts(
  cleanText: string,
  groups: RawBeatGroup[],
  anchorByTarget: Map<string, number>,
): Array<{ excerpt: string; start: number; end: number }> {
  const trimmedLen = cleanText.length;
  if (groups.length === 0) return [];
  if (groups.length === 1 || trimmedLen === 0) {
    return groups.map((_, i) => ({
      excerpt: i === 0 ? cleanText.trim() : "",
      start: 0,
      end: i === 0 ? trimmedLen : 0,
    }));
  }

  // Locate earliest narration anchor for each beat group
  const starts: Array<number | null> = groups.map((group, idx) => {
    if (idx === 0) return 0;
    const candidates = [...group.revealIds, ...group.markIds]
      .map((id) => anchorByTarget.get(id))
      .filter((v): v is number => v !== undefined);
    if (candidates.length === 0) return null;
    return Math.min(...candidates);
  });

  // Fill missing start offsets linearly between known bounds while keeping monotonicity
  const resolvedStarts: number[] = [0];
  let prev = 0;
  for (let i = 1; i < groups.length; i++) {
    const candidate = starts[i];
    if (candidate !== null && candidate !== undefined && candidate > prev && candidate < trimmedLen) {
      resolvedStarts.push(candidate);
      prev = candidate;
    } else {
      // Find next known start after i
      let nextKnownIdx = groups.length;
      let nextKnownPos = trimmedLen;
      for (let j = i + 1; j < groups.length; j++) {
        const s = starts[j];
        if (s !== null && s !== undefined && s > prev && s < trimmedLen) {
          nextKnownIdx = j;
          nextKnownPos = s;
          break;
        }
      }
      const remainingSteps = nextKnownIdx - i + 1;
      const estimated = Math.round(prev + (nextKnownPos - prev) / remainingSteps);
      const snapped = snapOffsetToBoundary(cleanText, estimated);
      const safe =
        snapped > prev && snapped < nextKnownPos
          ? snapped
          : Math.min(trimmedLen, Math.max(prev, estimated));
      resolvedStarts.push(safe);
      prev = safe;
    }
  }

  const out: Array<{ excerpt: string; start: number; end: number }> = [];
  for (let i = 0; i < groups.length; i++) {
    const start = resolvedStarts[i]!;
    const end = i < groups.length - 1 ? resolvedStarts[i + 1]! : trimmedLen;
    const slice = cleanText.slice(start, Math.max(start, end)).trim();
    out.push({ excerpt: slice, start, end: Math.max(start, end) });
  }
  return out;
}

function computeSnapshotFrameForBeat(input: {
  isLastBeat: boolean;
  cumulativeIds: string[];
  cues?: VisualCue[];
  fps?: number;
  durationInFrames?: number;
}): number | undefined {
  const { isLastBeat, cumulativeIds, cues, fps, durationInFrames } = input;
  if (!cues || durationInFrames === undefined || durationInFrames <= 0) {
    return undefined;
  }
  const safeFps = fps && Number.isFinite(fps) && fps > 0 ? fps : 30;
  const maxFrame = Math.max(0, durationInFrames - 2);
  if (isLastBeat) {
    return Math.min(maxFrame, Math.max(0, durationInFrames - Math.round(safeFps * 0.25)));
  }

  const idSet = new Set(cumulativeIds);
  const matchingFrames = cues
    .filter((c) => idSet.has(c.targetId))
    .map((c) => c.frame);

  if (matchingFrames.length === 0) {
    return Math.min(maxFrame, Math.round(safeFps * 0.5));
  }

  const latestTrigger = Math.max(...matchingFrames);
  const settleFrames = Math.round(safeFps * 0.45);
  return Math.max(0, Math.min(maxFrame, latestTrigger + settleFrames));
}

export function planSceneBeats(
  scene: DraftScene,
  options: PlanSceneBeatsOptions = {},
): SceneBeatPlan {
  const stepMode = options.stepMode ?? "progressive";
  const sceneIndex = options.sceneIndex ?? 0;
  const parsed = parseNarration(scene.narration ?? "");
  const anchorByTarget = buildAnchorOffsetMap(parsed.anchors);

  const rawGroups: RawBeatGroup[] =
    stepMode === "final"
      ? (() => {
          const all = collectAllSceneShowAndMarkIds(scene);
          return [
            {
              label: "完整视图",
              revealIds: all.showIds,
              markIds: all.markIds,
            },
          ];
        })()
      : buildProgressiveGroups(scene, anchorByTarget);

  const excerpts = assignNotesExcerpts(
    parsed.cleanText,
    rawGroups,
    anchorByTarget,
  );

  const cumulativeShow: string[] = [];
  const cumulativeMark: string[] = [];
  const seenShow = new Set<string>();
  const seenMark = new Set<string>();

  const beats: SceneBeat[] = rawGroups.map((group, idx) => {
    for (const id of group.revealIds) {
      if (!seenShow.has(id)) {
        seenShow.add(id);
        cumulativeShow.push(id);
      }
    }
    for (const id of group.markIds) {
      if (!seenMark.has(id)) {
        seenMark.add(id);
        cumulativeMark.push(id);
      }
    }

    const excerptInfo = excerpts[idx] ?? { excerpt: "", start: 0, end: 0 };
    const snapshotFrame = computeSnapshotFrameForBeat({
      isLastBeat: idx === rawGroups.length - 1,
      cumulativeIds: [...cumulativeShow, ...cumulativeMark],
      cues: options.cues,
      fps: options.fps,
      durationInFrames: options.durationInFrames,
    });

    return {
      beatIndex: idx,
      label: group.label,
      revealIds: group.revealIds,
      markIds: group.markIds,
      cumulativeShowIds: [...cumulativeShow],
      cumulativeMarkIds: [...cumulativeMark],
      notesExcerpt: excerptInfo.excerpt,
      anchorOffsetStart: excerptInfo.start,
      anchorOffsetEnd: excerptInfo.end,
      ...(snapshotFrame !== undefined ? { snapshotFrame } : {}),
    };
  });

  return {
    sceneId: scene.id,
    sceneIndex,
    sceneType: scene.type,
    stepMode,
    beats,
  };
}

function isFinalScene(scene: DraftScene | FinalScene): scene is FinalScene {
  return "durationInFrames" in scene && "cues" in scene;
}

export function planDeckBeats(
  ir: DraftIR | FinalIR,
  stepMode: PptxStepMode = "progressive",
): SceneBeatPlan[] {
  const fps = ir.meta.fps;
  return ir.scenes.map((scene, sceneIndex) => {
    if (isFinalScene(scene)) {
      return planSceneBeats(scene, {
        sceneIndex,
        stepMode,
        cues: scene.cues,
        fps,
        durationInFrames: scene.durationInFrames,
      });
    }
    return planSceneBeats(scene, {
      sceneIndex,
      stepMode,
      fps,
    });
  });
}
