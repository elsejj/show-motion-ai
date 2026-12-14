import { Thumbnail } from "@remotion/player";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import React, { useMemo, useState } from "react";
import { AbsoluteFill } from "remotion";
import { useRemotionFonts } from "../../remotion/fonts";
import { SceneRenderer } from "../../remotion/DeckComposition";
import type { FinalScene, SceneType } from "../../shared/ir/types";
import { getThemeTokens, type ThemeTokens } from "../../shared/theme/tokens";
import { Button } from "../../components/ui/button";
import { useWorkbenchStore } from "../store/workbench-store";

type SceneThumbProps = {
  scene: FinalScene;
  theme: ThemeTokens;
  width: number;
  height: number;
  burnCaptions: boolean;
  sceneIndex?: number;
  totalScenes?: number;
  deckTitle?: string;
};

const SceneThumbnailComp: React.FC<SceneThumbProps> = ({
  scene,
  theme,
  width,
  height,
  burnCaptions,
  sceneIndex,
  totalScenes,
  deckTitle,
}) => {
  useRemotionFonts();
  return (
    <AbsoluteFill style={{ backgroundColor: theme.bgCanvas }}>
      <SceneRenderer
        scene={scene}
        theme={theme}
        width={width}
        height={height}
        burnCaptions={burnCaptions}
        sceneIndex={sceneIndex}
        totalScenes={totalScenes}
        deckTitle={deckTitle}
      />
    </AbsoluteFill>
  );
};

const SCENE_TYPE_LABELS: Record<SceneType, string> = {
  cover: "封面 cover",
  statement: "金句 statement",
  steps: "步骤 steps",
  compare: "对比 compare",
  code: "代码 code",
  metrics: "指标 metrics",
  media: "图文 media",
  chart: "图表 chart",
  table: "表格 table",
  cards: "卡片墙 cards",
  timeline: "时间轴 timeline",
};

export const StoryboardWall: React.FC = () => {
  const {
    draftIR,
    finalIR,
    validationIssues,
    validationWarnings,
    deckEstimate,
    selectedSceneId,
    thumbnailFrameMode,
    setThumbnailFrameMode,
    selectScene,
    addScene,
    removeScene,
    reorderScenes,
  } = useWorkbenchStore();

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [newSceneType, setNewSceneType] = useState<SceneType>("statement");

  const finalMap = useMemo(() => {
    const map = new Map<string, FinalScene>();
    for (const s of finalIR?.scenes ?? []) {
      map.set(s.id, s);
    }
    return map;
  }, [finalIR]);

  if (!draftIR) {
    return (
      <aside className="flex h-full flex-col border-r border-border bg-card/40 p-4 text-xs text-muted-foreground">
        暂无分镜数据
      </aside>
    );
  }

  const theme = getThemeTokens(draftIR.meta.theme);
  const isPortrait = draftIR.meta.height > draftIR.meta.width;

  return (
    <aside className="flex h-full min-h-0 flex-col border-r border-border bg-card/40">
      <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
        <div className="text-xs font-semibold tracking-wide text-foreground">
          分镜墙 ({draftIR.scenes.length})
        </div>
        <div className="flex items-center gap-1 rounded-md border border-border bg-background p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setThumbnailFrameMode("start")}
            className={`rounded px-1.5 py-0.5 ${
              thumbnailFrameMode === "start"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            首帧
          </button>
          <button
            type="button"
            onClick={() => setThumbnailFrameMode("end")}
            className={`rounded px-1.5 py-0.5 ${
              thumbnailFrameMode === "end"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            终态
          </button>
        </div>
      </div>

      {/* Insert scene bar */}
      <div className="flex items-center gap-1.5 border-b border-border px-3 py-2">
        <select
          aria-label="选择要插入的场景模板"
          value={newSceneType}
          onChange={(e) => setNewSceneType(e.target.value as SceneType)}
          className="h-7 flex-1 rounded border border-input bg-background px-1.5 text-xs"
        >
          {(Object.keys(SCENE_TYPE_LABELS) as SceneType[]).map((t) => (
            <option key={t} value={t}>
              {SCENE_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => {
            const curIdx = draftIR.scenes.findIndex(
              (s) => s.id === selectedSceneId,
            );
            addScene(newSceneType, curIdx >= 0 ? curIdx : undefined);
          }}
          className="h-7 gap-1 px-2 text-xs"
        >
          <Plus className="h-3.5 w-3.5" />
          插入
        </Button>
      </div>

      {/* Scene cards */}
      <div className="workbench-scroll flex-1 space-y-2.5 overflow-y-auto p-3">
        {draftIR.scenes.map((scene, index) => {
          const finalScene = finalMap.get(scene.id);
          const isSelected = scene.id === selectedSceneId;
          const sceneIssues = validationIssues.filter(
            (iss) => iss.sceneId === scene.id || iss.sceneIndex === index,
          );
          const sceneWarnings = validationWarnings.filter(
            (w) => w.sceneId === scene.id || w.sceneIndex === index,
          );
          const sceneEst = deckEstimate?.scenes[index];
          const durSec =
            sceneEst?.durationSec ??
            (finalScene
              ? Math.round(
                  (finalScene.durationInFrames / Math.max(1, draftIR.meta.fps)) * 10,
                ) / 10
              : 0);
          const maxDurAcrossDeck = Math.max(
            1,
            ...(deckEstimate?.scenes.map((s) => s.durationSec) ?? [1]),
          );
          const durBarPct = Math.min(100, Math.max(8, (durSec / maxDurAcrossDeck) * 100));
          const hasErrors = sceneIssues.length > 0;
          const isReal = finalScene?.hydrationState === "real";

          const frameToDisplay =
            thumbnailFrameMode === "start" || !finalScene
              ? 0
              : Math.max(
                  0,
                  finalScene.durationInFrames -
                    finalScene.audio.tailPaddingFrames -
                    1,
                );

          return (
            <div
              key={scene.id}
              draggable
              onDragStart={() => setDragIndex(index)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragIndex !== null && dragIndex !== index) {
                  reorderScenes(dragIndex, index);
                }
                setDragIndex(null);
              }}
              onClick={() => selectScene(scene.id)}
              className={`group cursor-pointer rounded-lg border p-2 transition-colors ${
                isSelected
                  ? "border-sky-400 bg-sky-500/10"
                  : "border-border bg-card/70 hover:border-slate-500"
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between gap-1 text-[11px]">
                <span className="font-mono font-semibold text-foreground">
                  #{index + 1} · {scene.type}
                </span>
                <div className="flex items-center gap-1">
                  <span
                    title={
                      sceneWarnings.length > 0
                        ? sceneWarnings.map((w) => w.message).join("\n")
                        : `预估/实际时长 ${durSec}s`
                    }
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                      sceneEst?.budgetStatus === "over-max" ||
                      sceneEst?.budgetStatus === "over-target" ||
                      sceneWarnings.length > 0
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {durSec.toFixed(1)}s{sceneWarnings.length > 0 ? " !" : ""}
                  </span>
                  {hasErrors ? (
                    <span
                      title={`${sceneIssues.length} 项校验异常`}
                      className="rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-medium text-rose-300"
                    >
                      🔴 {sceneIssues.length} 错
                    </span>
                  ) : isReal ? (
                    <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                      🟢 已水合
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                      🟡 Mock
                    </span>
                  )}
                </div>
              </div>

              {finalScene && (
                <div
                  className="relative mx-auto overflow-hidden rounded border border-border/70 bg-black"
                  style={{
                    width: isPortrait ? 112 : "100%",
                    aspectRatio: isPortrait ? "9 / 16" : "16 / 9",
                  }}
                >
                  <Thumbnail
                    component={SceneThumbnailComp}
                    inputProps={{
                      scene: finalScene,
                      theme,
                      width: draftIR.meta.width,
                      height: draftIR.meta.height,
                      burnCaptions: draftIR.meta.burnCaptions,
                      sceneIndex: index,
                      totalScenes: draftIR.scenes.length,
                      deckTitle: draftIR.meta.title,
                    }}
                    durationInFrames={Math.max(1, finalScene.durationInFrames)}
                    compositionWidth={draftIR.meta.width}
                    compositionHeight={draftIR.meta.height}
                    fps={draftIR.meta.fps}
                    frameToDisplay={frameToDisplay}
                    style={{ width: "100%", height: "100%" }}
                  />
                </div>
              )}

              <div className="mt-1.5 flex items-center justify-between gap-1">
                <span className="truncate text-[11px] text-muted-foreground">
                  {scene.type === "statement"
                    ? scene.content.statement.text
                    : scene.content.title}
                </span>
                <div
                  className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => reorderScenes(index, index - 1)}
                    aria-label="上移场景"
                    className="rounded p-0.5 hover:bg-muted disabled:opacity-30"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={index === draftIR.scenes.length - 1}
                    onClick={() => reorderScenes(index, index + 1)}
                    aria-label="下移场景"
                    className="rounded p-0.5 hover:bg-muted disabled:opacity-30"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={draftIR.scenes.length <= 1}
                    onClick={() => removeScene(scene.id)}
                    aria-label="删除场景"
                    className="rounded p-0.5 text-rose-400 hover:bg-rose-500/20 disabled:opacity-30"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {/* Proportional duration bar */}
              <div
                className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-muted/60"
                title={`相对节奏时长 ${durSec.toFixed(1)}s`}
              >
                <div
                  className={`h-full rounded-full ${
                    sceneEst?.budgetStatus === "over-max"
                      ? "bg-rose-400"
                      : sceneEst?.budgetStatus === "over-target" ||
                          sceneWarnings.length > 0
                        ? "bg-amber-400"
                        : isReal
                          ? "bg-emerald-400/75"
                          : "bg-sky-400/70"
                  }`}
                  style={{ width: `${durBarPct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
