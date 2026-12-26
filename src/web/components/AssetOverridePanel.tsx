import {
  Crop,
  Film,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import React, { useId, useRef, useState } from "react";
import type {
  AssetAspectRatio,
  AssetFitMode,
  AssetKind,
  AssetRequest,
  CoverDraftScene,
  MediaDraftScene,
  RegionZoom,
  VideoPlaybackMode,
} from "../../shared/ir/types";
import { getThemeTokens } from "../../shared/theme/tokens";
import { MermaidDiagram } from "../../remotion/primitives/MermaidDiagram";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Textarea } from "../../components/ui/textarea";
import { api } from "../lib/api";
import { useWorkbenchStore } from "../store/workbench-store";

export interface AssetOverridePanelProps {
  scene: MediaDraftScene | CoverDraftScene;
  assetIdOverride?: string;
  panelTitle?: string;
}

interface UploadedPreviewState {
  uploadId: string;
  url: string;
  mediaType: "image" | "video";
  width: number | null;
  height: number | null;
  durationSec: number | null;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function normalizeDragBox(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): RegionZoom {
  const minX = Math.max(0, Math.min(startX, endX));
  const minY = Math.max(0, Math.min(startY, endY));
  const maxX = Math.min(1, Math.max(startX, endX));
  const maxY = Math.min(1, Math.max(startY, endY));

  let width = Math.max(0.1, maxX - minX);
  let height = Math.max(0.1, maxY - minY);
  let x = minX;
  let y = minY;

  if (x + width > 1) {
    x = Math.max(0, 1 - width);
  }
  if (y + height > 1) {
    y = Math.max(0, 1 - height);
  }

  x = round4(x);
  y = round4(y);
  width = round4(Math.min(1 - x, width));
  height = round4(Math.min(1 - y, height));

  return { x, y, width, height };
}

export const AssetOverridePanel: React.FC<AssetOverridePanelProps> = ({
  scene,
  assetIdOverride,
  panelTitle,
}) => {
  const {
    activeProject,
    draftIR,
    finalIR,
    updateScene,
    hydrateCurrentScene,
    hydratingSceneId,
    setStatusMessage,
    registerLocalAssetPreview,
  } = useWorkbenchStore();

  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [uploadedPreview, setUploadedPreview] =
    useState<UploadedPreviewState | null>(null);
  const scenePoints = scene.type === "media" && !assetIdOverride ? scene.content.points : [];
  const targetAssetId = assetIdOverride ?? scene.content.assetId ?? "cover_hero";
  const [selectedPointId, setSelectedPointId] = useState<string | null>(
    scenePoints[0]?.id ?? null,
  );
  const [selectingRegion, setSelectingRegion] = useState(false);
  const [dragBox, setDragBox] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [mermaidPreviewError, setMermaidPreviewError] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const fileInputId = useId();
  const playbackModeId = useId();
  const trimStartId = useId();
  const trimEndId = useId();
  const mutedId = useId();
  const imageStageRef = useRef<HTMLDivElement>(null);

  const asset: AssetRequest = scene.assets?.find(
    (a) => a.id === targetAssetId,
  ) ?? {
    id: targetAssetId,
    kind: "ai-image",
    prompt: "",
    aspectRatio: "16:9",
  };

  const finalScene = finalIR?.scenes.find((s) => s.id === scene.id);
  const resolved = finalScene?.resolvedAssets[asset.id];
  const themeTokens = getThemeTokens(draftIR?.meta.theme ?? "tech-dark");
  const mermaidSource = asset.kind === "mermaid" ? asset.prompt.trim() : "";
  const mermaidKey = `${themeTokens.id}\0${mermaidSource}`;
  const activeMermaidError =
    mermaidPreviewError?.key === mermaidKey ? mermaidPreviewError.message : null;

  const matchingUploadPreview =
    uploadedPreview && asset.uploadId === uploadedPreview.uploadId
      ? uploadedPreview
      : null;
  const previewUrl =
    resolved?.status === "ready" && resolved.url
      ? resolved.url
      : matchingUploadPreview?.url ?? null;
  const isVideo =
    resolved?.mediaType === "video" ||
    asset.mediaType === "video" ||
    matchingUploadPreview?.mediaType === "video";
  const durationSec =
    resolved?.durationSec ?? matchingUploadPreview?.durationSec ?? null;
  const dimsWidth = resolved?.width ?? matchingUploadPreview?.width ?? null;
  const dimsHeight = resolved?.height ?? matchingUploadPreview?.height ?? null;

  const activePoint =
    scenePoints.find((p) => p.id === selectedPointId) ??
    scenePoints[0] ??
    null;

  const patchAsset = (patch: Partial<AssetRequest>) => {
    updateScene(scene.id, (prev) => {
      if (prev.type !== "media" && prev.type !== "cover") return prev;
      const assetKey = assetIdOverride ?? prev.content.assetId ?? targetAssetId;
      const list = prev.assets ? [...prev.assets] : [];
      const idx = list.findIndex((a) => a.id === assetKey);
      const nextAsset = { ...asset, id: assetKey, ...patch };
      if (idx >= 0) {
        list[idx] = nextAsset;
      } else {
        list.push(nextAsset);
      }
      return { ...prev, assets: list };
    });
  };

  const setPointRegionZoom = (pointId: string, regionZoom: RegionZoom | undefined) => {
    updateScene(scene.id, (prev) => {
      if (prev.type !== "media") return prev;
      return {
        ...prev,
        content: {
          ...prev.content,
          points: prev.content.points.map((pt) =>
            pt.id === pointId ? { ...pt, regionZoom } : pt,
          ),
        },
      };
    });
  };

  const handleFileUpload = async (file: File) => {
    if (!activeProject) return;
    setUploading(true);
    try {
      const uploaded = await api.uploadAsset(activeProject.id, file);
      setUploadedPreview({
        uploadId: uploaded.uploadId,
        url: uploaded.url,
        mediaType: uploaded.mediaType,
        width: uploaded.width,
        height: uploaded.height,
        durationSec: uploaded.durationSec,
      });
      patchAsset({
        kind: "local-upload",
        uploadId: uploaded.uploadId,
        path: undefined,
        mediaType: uploaded.mediaType,
        playbackMode:
          uploaded.mediaType === "video"
            ? asset.playbackMode ?? "loop"
            : undefined,
        muted: uploaded.mediaType === "video" ? asset.muted ?? true : undefined,
        prompt: asset.prompt || file.name,
      });
      registerLocalAssetPreview(`upload:${uploaded.uploadId}`, {
        status: "ready",
        url: uploaded.url,
        mediaType: uploaded.mediaType,
        width: uploaded.width ?? undefined,
        height: uploaded.height ?? undefined,
        durationSec: uploaded.durationSec ?? undefined,
      });
      if (uploaded.mediaType === "video") {
        setSelectingRegion(false);
        const durLabel =
          uploaded.durationSec !== null ? ` · ${uploaded.durationSec.toFixed(1)}s` : "";
        setStatusMessage(
          `已上传视频 ${file.name} (${uploaded.width ?? "?"}×${uploaded.height ?? "?"}${durLabel})，已应用到预览`,
        );
      } else {
        setStatusMessage(
          `已上传图片 ${file.name} (${uploaded.width ?? "?"}×${uploaded.height ?? "?"})`,
        );
      }
    } catch (err) {
      setStatusMessage(
        `上传失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setUploading(false);
    }
  };

  const toNormalizedCoords = (clientX: number, clientY: number) => {
    const el = imageStageRef.current;
    if (!el) return { nx: 0, ny: 0 };
    const rect = el.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    return { nx, ny };
  };

  const livePreviewBox = dragBox
    ? normalizeDragBox(dragBox.startX, dragBox.startY, dragBox.curX, dragBox.curY)
    : null;

  const isActivePointCueBound = Boolean(
    activePoint &&
      (scene.narration.includes(`[show:${activePoint.id}]`) ||
        (activePoint.emphasis &&
          scene.narration.includes(`[mark:${activePoint.emphasis.id}]`))),
  );

  return (
    <div className="space-y-3 rounded-lg border border-border bg-background/60 p-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          {isVideo ? (
            <Film className="h-3.5 w-3.5 text-sky-400" />
          ) : (
            <ImageIcon className="h-3.5 w-3.5 text-sky-400" />
          )}
          <span>{panelTitle ? `${panelTitle} (${asset.id})` : `视觉资产管理 (${asset.id})`}</span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={hydratingSceneId !== null}
          onClick={() => void hydrateCurrentScene()}
          className="h-7 gap-1 px-2 text-xs"
        >
          {hydratingSceneId === scene.id ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <RefreshCw className="h-3 w-3" />
          )}
          重抽/水合本页资产
        </Button>
      </div>

      {asset.kind === "mermaid" ? (
        mermaidSource ? (
          <div
            className="overflow-hidden rounded-md border border-border p-2"
            style={{ backgroundColor: themeTokens.bgSurface }}
          >
            {activeMermaidError ? (
              <div className="rounded border border-dashed border-destructive/60 bg-destructive/10 p-2 font-mono text-[11px] text-destructive">
                Mermaid 语法错误: {activeMermaidError}
              </div>
            ) : (
              <div className="h-36 w-full">
                <MermaidDiagram
                  source={mermaidSource}
                  theme={themeTokens}
                  borderRadius={6}
                  debounceMs={250}
                  enableDelayRender={false}
                  onError={(message) =>
                    setMermaidPreviewError({ key: mermaidKey, message })
                  }
                />
              </div>
            )}
          </div>
        ) : null
      ) : previewUrl && isVideo ? (
        <div className="space-y-2 rounded-md border border-border bg-black/50 p-2">
          <video
            src={previewUrl}
            controls
            muted
            className="mx-auto max-h-40 w-full rounded object-contain"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-sky-300">
              VIDEO {dimsWidth && dimsHeight ? `${dimsWidth}×${dimsHeight}` : ""}
            </span>
            {durationSec !== null && (
              <span className="font-mono text-emerald-300">
                时长 {durationSec.toFixed(2)}s
              </span>
            )}
          </div>
        </div>
      ) : previewUrl ? (
        <div className="space-y-2 rounded-md border border-border bg-black/40 p-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted-foreground">
              {selectingRegion
                ? "在下方图片上拖拽框选需要推镜放大的区域"
                : "图片预览与局部放大 (regionZoom)"}
            </span>
            {scenePoints.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant={selectingRegion ? "default" : "outline"}
                aria-pressed={selectingRegion}
                onClick={() => setSelectingRegion((v) => !v)}
                className="h-6 gap-1 px-2 text-[11px]"
              >
                <Crop className="h-3 w-3" />
                <span>{selectingRegion ? "退出框选" : "框选放大区域"}</span>
              </Button>
            )}
          </div>

          <div className="flex justify-center">
            <div
              ref={imageStageRef}
              onPointerDown={(e) => {
                if (!selectingRegion || !activePoint) return;
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                const { nx, ny } = toNormalizedCoords(e.clientX, e.clientY);
                setDragBox({ startX: nx, startY: ny, curX: nx, curY: ny });
              }}
              onPointerMove={(e) => {
                if (!dragBox) return;
                const { nx, ny } = toNormalizedCoords(e.clientX, e.clientY);
                setDragBox((prev) => (prev ? { ...prev, curX: nx, curY: ny } : null));
              }}
              onPointerUp={(e) => {
                if (!dragBox || !activePoint) return;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
                const dx = Math.abs(dragBox.curX - dragBox.startX);
                const dy = Math.abs(dragBox.curY - dragBox.startY);
                if (dx >= 0.03 && dy >= 0.03) {
                  const box = normalizeDragBox(
                    dragBox.startX,
                    dragBox.startY,
                    dragBox.curX,
                    dragBox.curY,
                  );
                  setPointRegionZoom(activePoint.id, box);
                }
                setDragBox(null);
              }}
              style={selectingRegion ? { touchAction: "none" } : undefined}
              className={`relative inline-block overflow-hidden rounded select-none ${
                selectingRegion ? "cursor-crosshair ring-2 ring-sky-400" : ""
              }`}
            >
              <img
                src={previewUrl}
                alt={asset.id}
                draggable={false}
                className="block max-h-44 max-w-full object-contain"
              />

              {/* Existing regionZoom overlays */}
              {scenePoints.map((pt, idx) => {
                if (!pt.regionZoom) return null;
                const isActive = activePoint?.id === pt.id;
                const rz = pt.regionZoom;
                return (
                  <div
                    key={pt.id}
                    aria-hidden="true"
                    style={{
                      left: `${rz.x * 100}%`,
                      top: `${rz.y * 100}%`,
                      width: `${rz.width * 100}%`,
                      height: `${rz.height * 100}%`,
                    }}
                    className={`pointer-events-none absolute border-2 transition-opacity ${
                      isActive
                        ? "border-sky-400 bg-sky-400/20 shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
                        : "border-amber-400/60 bg-amber-400/10 opacity-60"
                    }`}
                  >
                    <span
                      className={`inline-block px-1 font-mono text-[10px] font-bold ${
                        isActive
                          ? "bg-sky-500 text-slate-950"
                          : "bg-amber-500/80 text-slate-950"
                      }`}
                    >
                      {pt.badge ?? String.fromCharCode(65 + idx)}
                    </span>
                  </div>
                );
              })}

              {/* Live drag preview */}
              {livePreviewBox && (
                <div
                  aria-hidden="true"
                  style={{
                    left: `${livePreviewBox.x * 100}%`,
                    top: `${livePreviewBox.y * 100}%`,
                    width: `${livePreviewBox.width * 100}%`,
                    height: `${livePreviewBox.height * 100}%`,
                  }}
                  className="pointer-events-none absolute border-2 border-dashed border-emerald-400 bg-emerald-400/20"
                />
              )}
            </div>
          </div>

          {scenePoints.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">
              {scene.type === "cover"
                ? "封面主视觉支持 AI 配图、本地上传与 Mermaid 图表"
                : "请先在上方添加至少 1 个解说要点后再绑定局部放大区域。"}
            </p>
          ) : (
            <div className="space-y-1.5 border-t border-border/60 pt-2">
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-muted-foreground">绑定要点:</span>
                {scenePoints.map((pt, idx) => {
                  const isActive = activePoint?.id === pt.id;
                  const label = pt.badge ?? String.fromCharCode(65 + idx);
                  return (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => setSelectedPointId(pt.id)}
                      className={`rounded px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                        isActive
                          ? "bg-sky-500 text-slate-950 font-semibold"
                          : "border border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {label}:{pt.id}
                      {pt.regionZoom ? " ●" : ""}
                    </button>
                  );
                })}
              </div>

              {activePoint && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  {activePoint.regionZoom ? (
                    <>
                      <span className="font-mono text-sky-300">
                        x={activePoint.regionZoom.x.toFixed(2)}, y=
                        {activePoint.regionZoom.y.toFixed(2)}, w=
                        {activePoint.regionZoom.width.toFixed(2)}, h=
                        {activePoint.regionZoom.height.toFixed(2)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPointRegionZoom(activePoint.id, undefined)}
                        className="inline-flex items-center gap-1 text-rose-400 hover:underline"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>清除缩放框</span>
                      </button>
                    </>
                  ) : (
                    <span className="text-muted-foreground">
                      未设置放大区域；开启「框选放大区域」后在图片上拖拽框选
                    </span>
                  )}
                </div>
              )}

              {activePoint?.regionZoom && (
                <div className="text-[11px]">
                  {isActivePointCueBound ? (
                    <span className="text-emerald-400">
                      已绑定旁白锚点（播放至该要点 cue 时自动推镜放大）
                    </span>
                  ) : (
                    <span className="text-amber-400">
                      提示：请在旁白中添加{" "}
                      <code className="rounded bg-muted px-1">
                        [show:{activePoint.id}]
                      </code>{" "}
                      以在对应台词时刻触发推镜
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ) : null}

      {isVideo && (
        <div className="space-y-2 rounded-md border border-border bg-card/50 p-2.5">
          <div className="text-[11px] font-semibold text-foreground">
            视频播放与时长对齐策略
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-1 space-y-1">
              <Label htmlFor={playbackModeId} className="text-[11px]">
                播放模式
              </Label>
              <select
                id={playbackModeId}
                value={asset.playbackMode ?? "loop"}
                onChange={(e) =>
                  patchAsset({
                    mediaType: "video",
                    playbackMode: e.target.value as VideoPlaybackMode,
                  })
                }
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="loop">循环播放 (loop)</option>
                <option value="freeze-end">播完定格 (freeze-end)</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor={trimStartId} className="text-[11px]">
                起始裁剪 (s)
              </Label>
              <Input
                id={trimStartId}
                type="number"
                min={0}
                step={0.1}
                value={asset.trimStartSec ?? ""}
                placeholder="0"
                onChange={(e) => {
                  const val = e.target.value.trim();
                  patchAsset({
                    mediaType: "video",
                    trimStartSec: val === "" ? undefined : Math.max(0, Number(val)),
                  });
                }}
                className="h-8 font-mono text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={trimEndId} className="text-[11px]">
                结束裁剪 (s)
              </Label>
              <Input
                id={trimEndId}
                type="number"
                min={0.1}
                step={0.1}
                value={asset.trimEndSec ?? ""}
                placeholder={durationSec ? durationSec.toFixed(1) : "结尾"}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  patchAsset({
                    mediaType: "video",
                    trimEndSec: val === "" ? undefined : Math.max(0.1, Number(val)),
                  });
                }}
                className="h-8 font-mono text-xs"
              />
            </div>
          </div>

          <label
            htmlFor={mutedId}
            className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground"
          >
            <input
              id={mutedId}
              type="checkbox"
              checked={asset.muted ?? true}
              onChange={(e) =>
                patchAsset({ mediaType: "video", muted: e.target.checked })
              }
              style={{ accentColor: "#38BDF8" }}
            />
            <span>静音视频原声（推荐开启，避免与配音/BGM 串音）</span>
          </label>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        <div className="space-y-1">
          <Label htmlFor={`asset-kind-${scene.id}`} className="text-xs">
            资产类型
          </Label>
          <select
            id={`asset-kind-${scene.id}`}
            value={asset.kind}
            onChange={(e) => patchAsset({ kind: e.target.value as AssetKind })}
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="ai-image">AI 生图 (ai-image)</option>
            <option value="mermaid">Mermaid 图表 (mermaid)</option>
            <option value="local-upload">本地图片/视频 (local-upload)</option>
          </select>
        </div>

        <div className="space-y-1">
          <Label htmlFor={`asset-ratio-${scene.id}`} className="text-xs">
            资产画幅
          </Label>
          <select
            id={`asset-ratio-${scene.id}`}
            value={asset.aspectRatio ?? "16:9"}
            onChange={(e) =>
              patchAsset({ aspectRatio: e.target.value as AssetAspectRatio })
            }
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="16:9">16:9</option>
            <option value="4:3">4:3</option>
            <option value="1:1">1:1</option>
            <option value="9:16">9:16</option>
          </select>
        </div>

        <div className="space-y-1">
          <Label htmlFor={`asset-fit-${scene.id}`} className="text-xs">
            缩放裁切 (fit)
          </Label>
          <select
            id={`asset-fit-${scene.id}`}
            value={asset.fit ?? "cover"}
            onChange={(e) =>
              patchAsset({ fit: e.target.value as AssetFitMode })
            }
            className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="cover">cover 铺满</option>
            <option value="contain">contain 完整</option>
          </select>
        </div>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`asset-prompt-${scene.id}`} className="text-xs">
          {asset.kind === "mermaid"
            ? "Mermaid 源码"
            : isVideo
              ? "视频说明 (prompt)"
              : "生图 Prompt / 图片描述"}
        </Label>
        <Textarea
          id={`asset-prompt-${scene.id}`}
          rows={asset.kind === "mermaid" ? 4 : 2}
          value={asset.prompt}
          onChange={(e) => patchAsset({ prompt: e.target.value })}
          className="font-mono text-xs"
        />
      </div>

      <div className="space-y-1">
        <Label htmlFor={`asset-fallback-${scene.id}`} className="text-xs">
          降级占位文案 (fallbackText)
        </Label>
        <Input
          id={`asset-fallback-${scene.id}`}
          value={asset.fallbackText ?? ""}
          onChange={(e) =>
            patchAsset({ fallbackText: e.target.value || undefined })
          }
          placeholder="资产生成或加载失败时显示的备用文本"
          className="h-8 text-xs"
        />
      </div>

      {/* Drag & drop or file input upload */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files[0];
          if (f) void handleFileUpload(f);
        }}
        className={`rounded-md border border-dashed p-3 text-center text-xs transition-colors ${
          dragOver
            ? "border-sky-400 bg-sky-500/10"
            : "border-border bg-muted/30"
        }`}
      >
        <input
          id={fileInputId}
          type="file"
          accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFileUpload(f);
            e.currentTarget.value = "";
          }}
        />
        <label
          htmlFor={fileInputId}
          className="flex cursor-pointer flex-col items-center gap-1 text-muted-foreground hover:text-foreground"
        >
          {uploading ? (
            <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
          ) : (
            <Upload className="h-4 w-4 text-sky-400" />
          )}
          <span>
            拖拽或点击上传图片（PNG/JPEG/WebP ≤10MB）或录屏视频（MP4/WebM ≤100MB）
          </span>
          {asset.kind === "local-upload" && asset.uploadId && (
            <span className="font-mono text-[11px] text-emerald-400">
              当前绑定 uploadId: {asset.uploadId}
              {isVideo ? " (video)" : ""}
            </span>
          )}
          {asset.kind === "local-upload" && !asset.uploadId && asset.path && (
            <span className="font-mono text-[11px] text-emerald-400">
              当前绑定相对路径: {asset.path}
              {isVideo ? " (video)" : ""}
            </span>
          )}
        </label>
      </div>
    </div>
  );
};
