import { Player, type PlayerRef } from "@remotion/player";
import { Headphones, Loader2, Maximize2, Minimize2, PlaySquare, Radio, RotateCcw } from "lucide-react";
import React, { useEffect, useMemo, useRef } from "react";
import { DeckComposition } from "../../remotion/DeckComposition";
import type { FinalIR } from "../../shared/ir/types";
import { Button } from "../../components/ui/button";
import { useWorkbenchStore } from "../store/workbench-store";

export const LivePlayerPane: React.FC = () => {
  const {
    activeProject,
    finalIR,
    deckEstimate,
    selectedSceneId,
    previewMode,
    previewShowCaptions,
    barePlayerMode,
    initialPlayerFrame,
    playerAutoplay,
    hydratingSceneId,
    activeJobsByProject,
    statusMessage,
    setPreviewMode,
    setPreviewShowCaptions,
    setBarePlayerMode,
    clearInitialPlayerFrame,
    hydrateCurrentScene,
    retryProject,
  } = useWorkbenchStore();

  const playerRef = useRef<PlayerRef>(null);

  const selectedFinalScene = useMemo(() => {
    if (!finalIR) return null;
    return (
      finalIR.scenes.find((s) => s.id === selectedSceneId) ??
      finalIR.scenes[0] ??
      null
    );
  }, [finalIR, selectedSceneId]);

  const selectedSceneEstimate = useMemo(() => {
    if (!deckEstimate || !selectedFinalScene) return null;
    return (
      deckEstimate.scenes.find((s) => s.sceneId === selectedFinalScene.id) ??
      null
    );
  }, [deckEstimate, selectedFinalScene]);

  const playerIR: FinalIR | null = useMemo(() => {
    if (!finalIR) return null;
    if (previewMode === "deck" || !selectedFinalScene) {
      return finalIR;
    }
    return {
      ...finalIR,
      meta: {
        ...finalIR.meta,
        totalDurationInFrames: Math.max(1, selectedFinalScene.durationInFrames),
        isMock: selectedFinalScene.hydrationState === "mock",
      },
      scenes: [
        {
          ...selectedFinalScene,
          startFrame: 0,
          transitionDurationFrames: 0,
        },
      ],
    };
  }, [finalIR, previewMode, selectedFinalScene]);

  const activeJob = activeProject ? activeJobsByProject[activeProject.id] : undefined;
  const isJobRunning =
    activeJob?.status === "queued" || activeJob?.status === "running";
  const failureMessage =
    activeProject && !isJobRunning
      ? (activeJob?.status === "failed" ? activeJob.errorMessage : null) ??
        (activeProject.status === "failed" ? activeProject.error_message : null)
      : null;

  if (!activeProject) {
    return (
      <section className="flex h-full flex-col items-center justify-center bg-background p-6 text-sm text-muted-foreground">
        请选择或生成项目以预览画面
      </section>
    );
  }

  if (!playerIR || !selectedFinalScene) {
    return (
      <section className="flex h-full flex-col items-center justify-center bg-background p-6">
        <div className="w-full max-w-xl space-y-4 rounded-xl border border-border bg-card p-6 text-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold">{activeProject.title}</div>
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px]">
              {isJobRunning ? activeJob?.jobType : activeProject.status}
            </span>
          </div>

          {isJobRunning && activeJob ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs">
                <Radio className="h-3.5 w-3.5 animate-pulse text-sky-400" />
                <span className="font-mono text-sky-300">
                  [{activeJob.pool}] {activeJob.jobType}
                </span>
                <span className="ml-auto font-mono text-muted-foreground">
                  {activeJob.progress}% · {activeJob.stageMessage}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-sky-400 transition-all"
                  style={{ width: `${activeJob.progress}%` }}
                />
              </div>
            </div>
          ) : failureMessage ? (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300 break-words">
              任务失败：{failureMessage}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {statusMessage ?? "当前项目尚未生成剧本 IR，可点击下方按钮运行或重试。"}
            </p>
          )}

          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              disabled={isJobRunning}
              onClick={() => void retryProject(activeProject.id)}
              className="gap-1.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{isJobRunning ? "任务执行中..." : "重新运行"}</span>
            </Button>
          </div>
        </div>
      </section>
    );
  }

  const isPortrait = playerIR.meta.height > playerIR.meta.width;
  const totalFrames = Math.max(1, playerIR.meta.totalDurationInFrames);
  const fps = playerIR.meta.fps;
  const isSelectedReal = selectedFinalScene.hydrationState === "real";
  const clampedInitialFrame =
    initialPlayerFrame !== null
      ? Math.max(0, Math.min(totalFrames - 1, Math.floor(initialPlayerFrame)))
      : undefined;

  useEffect(() => {
    if (clampedInitialFrame === undefined) return;
    playerRef.current?.seekTo(clampedInitialFrame);
  }, [clampedInitialFrame, previewMode, selectedFinalScene.id]);

  const seekToFrame = (frame: number) => {
    clearInitialPlayerFrame();
    playerRef.current?.seekTo(Math.max(0, Math.min(totalFrames - 1, frame)));
  };

  return (
    <section className="flex h-full min-h-0 flex-col bg-slate-950/60">
      {/* Player control header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/50 px-4 py-2">
        <div className="flex items-center gap-2">
          <div className="flex rounded-md border border-border bg-background p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setPreviewMode("scene")}
              className={`rounded px-2.5 py-1 font-medium ${
                previewMode === "scene"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              单页预览
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode("deck")}
              className={`rounded px-2.5 py-1 font-medium ${
                previewMode === "deck"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              全片连播
            </button>
          </div>

          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={previewShowCaptions}
              onChange={(e) => setPreviewShowCaptions(e.target.checked)}
              className="accent-sky-400"
            />
            <span>预览字幕</span>
          </label>

          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
              isSelectedReal
                ? "bg-emerald-500/15 text-emerald-300"
                : "bg-amber-500/15 text-amber-300"
            }`}
          >
            {isSelectedReal ? "当前页：真实音画" : "当前页：Mock 估算"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setBarePlayerMode(!barePlayerMode)}
            title={barePlayerMode ? "返回完整三栏工作台" : "纯净播放舞台"}
            className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            {barePlayerMode ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                <span>返回工作台</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                <span>纯净播放</span>
              </>
            )}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={hydratingSceneId !== null}
            onClick={() => void hydrateCurrentScene()}
            className="h-8 gap-1.5 text-xs"
          >
            {hydratingSceneId === selectedFinalScene.id ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Headphones className="h-3.5 w-3.5 text-sky-400" />
            )}
            <span>试听当前页真实音画</span>
          </Button>
        </div>
      </div>

      {/* Job progress or status banner */}
      {(isJobRunning || failureMessage || statusMessage) && (
        <div
          role="status"
          className={`border-b px-4 py-1.5 text-xs ${
            failureMessage
              ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
              : "border-border bg-card/40"
          }`}
        >
          {isJobRunning && activeJob ? (
            <div className="space-y-1">
              <div className="flex items-center gap-3">
                <Radio className="h-3.5 w-3.5 animate-pulse text-sky-400" />
                <span className="font-mono text-sky-300">
                  [{activeJob.pool}] {activeJob.jobType}
                </span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-sky-400 transition-all"
                    style={{ width: `${activeJob.progress}%` }}
                  />
                </div>
                <span className="font-mono text-muted-foreground">
                  {activeJob.progress}% · {activeJob.stageMessage}
                </span>
              </div>
              {activeJob.stageMessage === "retrying" && activeJob.errorMessage && (
                <div className="truncate font-mono text-[11px] text-amber-300">
                  重试原因：{activeJob.errorMessage}
                </div>
              )}
              {activeJob.details?.sceneStates && activeJob.details.sceneStates.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  {activeJob.details.sceneStates.map((st) => (
                    <span
                      key={st.sceneId}
                      title={
                        st.errorMessage
                          ? `${st.sceneId}: ${st.errorMessage}`
                          : `${st.sceneId} (${st.status})`
                      }
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                        st.status === "failed" || st.status === "degraded"
                          ? "bg-rose-500/20 text-rose-300"
                          : st.status === "hydrated" || st.status === "cached"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : st.status === "running"
                              ? "bg-sky-500/25 text-sky-300"
                              : "bg-muted text-muted-foreground"
                      }`}
                    >
                      #{st.sceneIndex + 1} {st.status === "cached" ? "hit" : st.status}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : failureMessage ? (
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1 break-words text-rose-300">
                任务失败：{failureMessage}
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isJobRunning}
                onClick={() => void retryProject(activeProject.id)}
                className="h-7 shrink-0 gap-1 border-rose-500/40 px-2 text-[11px] text-rose-200 hover:bg-rose-500/20"
              >
                <RotateCcw className="h-3 w-3" />
                重新运行
              </Button>
            </div>
          ) : (
            <span className="text-muted-foreground">{statusMessage}</span>
          )}
        </div>
      )}

      {/* Remotion Player stage */}
      <div className="flex min-h-0 flex-1 items-center justify-center p-4">
        <div
          className="relative flex items-center justify-center overflow-hidden rounded-xl border border-border bg-black shadow-2xl"
          style={{
            width: isPortrait ? "auto" : "100%",
            height: isPortrait ? "100%" : "auto",
            maxWidth: isPortrait ? "380px" : "920px",
            maxHeight: "100%",
            aspectRatio: isPortrait ? "9 / 16" : "16 / 9",
          }}
        >
          <Player
            ref={playerRef}
            component={DeckComposition}
            inputProps={{
              ir: playerIR,
              previewShowCaptions,
            }}
            durationInFrames={totalFrames}
            compositionWidth={playerIR.meta.width}
            compositionHeight={playerIR.meta.height}
            fps={fps}
            initialFrame={clampedInitialFrame}
            autoPlay={playerAutoplay}
            initiallyMuted={playerAutoplay}
            controls
            numberOfSharedAudioTags={10}
            style={{
              width: "100%",
              height: "100%",
            }}
          />
        </div>
      </div>

      {/* Visual Rhythm & Cue timeline markers */}
      {!barePlayerMode && (
      <div className="space-y-1.5 border-t border-border bg-card/60 px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5 font-medium text-foreground">
            <PlaySquare className="h-3.5 w-3.5 text-sky-400" />
            节奏时间轴 &amp; Cue 触发点 ({selectedFinalScene.cues.length})
          </span>
          <div className="flex items-center gap-3 font-mono">
            {selectedSceneEstimate && (
              <span className="text-[10px] text-muted-foreground">
                语 {(selectedSceneEstimate.speechMs / 1000).toFixed(1)}s · 停{" "}
                {(selectedSceneEstimate.pauseMs / 1000).toFixed(1)}s · 留{" "}
                {(selectedSceneEstimate.holdAfterMs / 1000).toFixed(1)}s
                {selectedSceneEstimate.targetDurationMs
                  ? ` / 目标 ${(selectedSceneEstimate.targetDurationMs / 1000).toFixed(1)}s`
                  : ""}
              </span>
            )}
            <span>
              {(selectedFinalScene.durationInFrames / fps).toFixed(2)}s ·{" "}
              {selectedFinalScene.durationInFrames} 帧 ({fps}fps)
            </span>
          </div>
        </div>

        {/* Rhythm proportional blocks bar */}
        {selectedSceneEstimate && selectedSceneEstimate.rhythmBlocks.length > 0 && (
          <div className="flex h-2.5 w-full overflow-hidden rounded-sm border border-border/70 bg-background">
            {selectedSceneEstimate.rhythmBlocks.map((blk, i) => {
              const totalMs = Math.max(1, selectedSceneEstimate.durationMs);
              const pct = Math.max(1, (blk.durationMs / totalMs) * 100);
              const colorCls =
                blk.kind === "speech"
                  ? "bg-sky-500/80"
                  : blk.kind === "pause"
                    ? "bg-amber-400/80"
                    : blk.kind === "hold"
                      ? "bg-emerald-400/80"
                      : "bg-slate-600/70";
              return (
                <div
                  key={`${blk.kind}-${i}`}
                  title={blk.label}
                  style={{ width: `${pct}%` }}
                  className={`${colorCls} border-r border-background/60 last:border-r-0`}
                />
              );
            })}
          </div>
        )}

        <div className="relative h-7 rounded-md border border-border bg-background/80 px-2">
          {selectedFinalScene.cues.length === 0 ? (
            <div className="flex h-full items-center text-[11px] text-muted-foreground">
              当前场景无 [show] / [mark] 锚点，所有元素于第 0 帧即显
            </div>
          ) : (
            selectedFinalScene.cues.map((cue, idx) => {
              const localDur = Math.max(1, selectedFinalScene.durationInFrames);
              const leftPct = Math.min(96, Math.max(2, (cue.frame / localDur) * 100));
              const targetFrame =
                previewMode === "deck"
                  ? selectedFinalScene.startFrame + cue.frame
                  : cue.frame;
              return (
                <button
                  key={`${cue.action}-${cue.targetId}-${idx}`}
                  type="button"
                  onClick={() => seekToFrame(targetFrame)}
                  title={`[${cue.action}:${cue.targetId}] @ ${cue.frame}f (${(cue.frame / fps).toFixed(2)}s)`}
                  style={{ left: `${leftPct}%` }}
                  className={`absolute top-1 -translate-x-1/2 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold shadow ${
                    cue.action === "show"
                      ? "bg-sky-500/25 text-sky-300 hover:bg-sky-500/40"
                      : "bg-amber-500/25 text-amber-300 hover:bg-amber-500/40"
                  }`}
                >
                  {cue.action === "show" ? "S" : "M"}:{cue.targetId}
                </button>
              );
            })
          )}
        </div>
      </div>
      )}
    </section>
  );
};
