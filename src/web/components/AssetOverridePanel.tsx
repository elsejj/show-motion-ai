import { Image as ImageIcon, Loader2, RefreshCw, Upload } from "lucide-react";
import React, { useId, useState } from "react";
import type {
  AssetAspectRatio,
  AssetKind,
  AssetRequest,
  MediaDraftScene,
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
  scene: MediaDraftScene;
}

export const AssetOverridePanel: React.FC<AssetOverridePanelProps> = ({
  scene,
}) => {
  const {
    activeProject,
    draftIR,
    finalIR,
    updateScene,
    hydrateCurrentScene,
    hydratingSceneId,
    setStatusMessage,
  } = useWorkbenchStore();

  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [mermaidPreviewError, setMermaidPreviewError] = useState<{
    key: string;
    message: string;
  } | null>(null);
  const fileInputId = useId();

  const asset: AssetRequest = scene.assets?.find(
    (a) => a.id === scene.content.assetId,
  ) ?? {
    id: scene.content.assetId,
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

  const patchAsset = (patch: Partial<AssetRequest>) => {
    updateScene(scene.id, (prev) => {
      if (prev.type !== "media") return prev;
      const list = prev.assets ? [...prev.assets] : [];
      const idx = list.findIndex((a) => a.id === prev.content.assetId);
      const nextAsset = { ...asset, ...patch };
      if (idx >= 0) {
        list[idx] = nextAsset;
      } else {
        list.push(nextAsset);
      }
      return { ...prev, assets: list };
    });
  };

  const handleFileUpload = async (file: File) => {
    if (!activeProject) return;
    setUploading(true);
    try {
      const uploaded = await api.uploadAsset(activeProject.id, file);
      patchAsset({
        kind: "local-upload",
        uploadId: uploaded.uploadId,
        path: undefined,
        prompt: asset.prompt || file.name,
      });
      setStatusMessage(`已上传图片 ${file.name} (${uploaded.width}×${uploaded.height})`);
    } catch (err) {
      setStatusMessage(
        `上传失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-border bg-background/60 p-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <ImageIcon className="h-3.5 w-3.5 text-sky-400" />
          <span>视觉资产管理 ({asset.id})</span>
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
      ) : (
        resolved?.status === "ready" &&
        resolved.url && (
          <div className="overflow-hidden rounded-md border border-border bg-black/40 p-1.5">
            <img
              src={resolved.url}
              alt={asset.id}
              className="mx-auto max-h-36 rounded object-contain"
            />
          </div>
        )
      )}

      <div className="grid grid-cols-2 gap-2">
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
            <option value="local-upload">本地图片 (local-upload)</option>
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
      </div>

      <div className="space-y-1">
        <Label htmlFor={`asset-prompt-${scene.id}`} className="text-xs">
          {asset.kind === "mermaid" ? "Mermaid 源码" : "生图 Prompt / 图片描述"}
        </Label>
        <Textarea
          id={`asset-prompt-${scene.id}`}
          rows={asset.kind === "mermaid" ? 4 : 3}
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
          placeholder="资产生成失败时显示的备用文本"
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
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFileUpload(f);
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
            拖拽或点击上传本地 PNG / JPEG / WebP（≤10MB）覆盖 AI 配图
          </span>
          {asset.kind === "local-upload" && asset.uploadId && (
            <span className="font-mono text-[11px] text-emerald-400">
              当前绑定 uploadId: {asset.uploadId}
            </span>
          )}
          {asset.kind === "local-upload" && !asset.uploadId && asset.path && (
            <span className="font-mono text-[11px] text-emerald-400">
              当前绑定相对路径: {asset.path}
            </span>
          )}
        </label>
      </div>
    </div>
  );
};
