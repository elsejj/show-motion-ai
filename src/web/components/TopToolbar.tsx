import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CopyPlus,
  Download,
  Film,
  FolderSync,
  FolderTree,
  Palette,
  Presentation,
  Redo2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Undo2,
} from "lucide-react";
import React, { useEffect, useState } from "react";
import type { ThemeId } from "../../shared/ir/types";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { getOutputFilename, toMediaUrl } from "../lib/api";
import {
  getSavedDirectoryHandle,
  isFsAccessSupported,
  pickAndAuthorizeDirectory,
  pullProjectToLocalDirectory,
  pushLocalDirectoryToServer,
  triggerBrowserDownload,
} from "../lib/fs-sync";
import { useWorkbenchStore } from "../store/workbench-store";
import { BrandSfxSettingsModal } from "./BrandSfxSettingsModal";
import { ExportDeckModal } from "./ExportDeckModal";
import { NativeModal } from "./NativeModal";
import { VoiceSelect } from "./VoiceSelect";

export const TopToolbar: React.FC = () => {
  const {
    workspaceInfo,
    bgmList,
    activeProject,
    draftIR,
    validationIssues,
    validationWarnings,
    deckEstimate,
    saveState,
    past,
    future,
    activeJobsByProject,
    updateMeta,
    undo,
    redo,
    selectScene,
    hydrateAll,
    deriveProject,
    triggerRender,
    retryProject,
    switchWorkspace,
    reindexWorkspace,
    openProject,
  } = useWorkbenchStore();

  const [wsModalOpen, setWsModalOpen] = useState(false);
  const [wsInput, setWsInput] = useState(workspaceInfo?.workspaceDir ?? "./workspace");
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [linkedDirName, setLinkedDirName] = useState<string | null>(null);
  const [brandModalOpen, setBrandModalOpen] = useState(false);
  const [deriveModalOpen, setDeriveModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [deriveBusy, setDeriveBusy] = useState(false);
  const [teaserSec, setTeaserSec] = useState(15);
  const [teaserPortrait, setTeaserPortrait] = useState(false);

  useEffect(() => {
    if (workspaceInfo?.workspaceDir) {
      setWsInput(workspaceInfo.workspaceDir);
    }
  }, [workspaceInfo?.workspaceDir]);

  useEffect(() => {
    if (!activeProject || !isFsAccessSupported()) {
      setLinkedDirName(null);
      return;
    }
    void getSavedDirectoryHandle(activeProject.id).then((h) => {
      setLinkedDirName(h ? h.name : null);
    });
  }, [activeProject]);

  if (!activeProject) return null;

  const activeJob = activeJobsByProject[activeProject.id];
  const isJobRunning =
    activeJob?.status === "queued" || activeJob?.status === "running";
  const isFailed =
    !isJobRunning &&
    (activeProject.status === "failed" || activeJob?.status === "failed");

  if (!draftIR) {
    return (
      <div className="border-b border-border bg-card/85 px-4 py-2.5 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold">{activeProject.title}</span>
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px]">
              {isJobRunning
                ? `${activeJob.jobType} ${activeJob.progress}%`
                : activeProject.status}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant={isFailed ? "default" : "secondary"}
            disabled={isJobRunning}
            onClick={() => void retryProject(activeProject.id)}
            className="h-8 gap-1.5 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{isJobRunning ? "任务执行中..." : "重新运行"}</span>
          </Button>
        </div>
      </div>
    );
  }

  const { meta } = draftIR;
  const isPortrait = meta.height > meta.width;

  const videoUrl = toMediaUrl(activeProject.output_video_path);
  const srtUrl = toMediaUrl(activeProject.output_srt_path);
  const videoFilename = getOutputFilename(
    activeProject.output_video_path,
    `${activeProject.slug}.mp4`,
  );
  const srtFilename = getOutputFilename(
    activeProject.output_srt_path,
    `${activeProject.slug}.srt`,
  );

  const handleJumpFirstError = () => {
    const first = validationIssues[0];
    if (!first) return;
    if (first.sceneId) {
      selectScene(first.sceneId);
    } else if (
      first.sceneIndex !== undefined &&
      draftIR.scenes[first.sceneIndex]
    ) {
      selectScene(draftIR.scenes[first.sceneIndex]!.id);
    }
  };

  const handlePullSync = async (pickNew = false) => {
    setSyncBusy(true);
    setSyncMessage("正在检查本地目录权限...");
    try {
      let handle = pickNew
        ? null
        : await getSavedDirectoryHandle(activeProject.id);
      if (!handle) {
        handle = await pickAndAuthorizeDirectory(activeProject.id);
      }
      setLinkedDirName(handle.name);
      const res = await pullProjectToLocalDirectory(
        activeProject.id,
        activeProject.slug,
        handle,
        (msg) => setSyncMessage(msg),
      );
      setSyncMessage(
        `拉取同步完成：下载 ${res.downloaded} 个，跳过未变更 ${res.skipped} 个（共 ${res.total} 个）`,
      );
    } catch (err) {
      setSyncMessage(
        `同步失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setSyncBusy(false);
    }
  };

  const handlePushSync = async () => {
    setSyncBusy(true);
    setSyncMessage("正在扫描本地改动并回传服务端...");
    try {
      let handle = await getSavedDirectoryHandle(activeProject.id);
      if (!handle) {
        handle = await pickAndAuthorizeDirectory(activeProject.id);
      }
      setLinkedDirName(handle.name);
      const res = await pushLocalDirectoryToServer(activeProject.id, handle);
      await openProject(activeProject.id);
      setSyncMessage(
        `回传完成：draft.ir.json ${res.draftPushed ? "已同步" : "未发现"}，上传新素材 ${res.uploadedAssets} 个`,
      );
    } catch (err) {
      setSyncMessage(
        `回传失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setSyncBusy(false);
    }
  };

  return (
    <div className="border-b border-border bg-card/85 px-4 py-2.5 backdrop-blur">
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Workspace trigger */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setWsModalOpen(true)}
          title={workspaceInfo?.workspaceDir}
          className="max-w-[210px] justify-start gap-1.5 text-xs"
        >
          <FolderTree className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <span className="truncate">
            {workspaceInfo?.workspaceDir.split("/").slice(-2).join("/") ||
              "workspace"}
          </span>
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void reindexWorkspace()}
          title="重新扫描主工作目录重建 SQLite 索引"
          className="h-8 px-2 text-xs"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </Button>

        {/* Project Title */}
        <Input
          aria-label="项目标题"
          value={meta.title}
          onChange={(e) => updateMeta({ title: e.target.value })}
          className="h-8 w-44 text-xs font-medium"
        />

        {/* Theme */}
        <select
          aria-label="视觉主题"
          value={meta.theme}
          onChange={(e) => updateMeta({ theme: e.target.value as ThemeId })}
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="tech-dark">科技深色 (tech-dark)</option>
          <option value="clean-light">极简浅色 (clean-light)</option>
          <option value="editorial">杂志社论 (editorial)</option>
        </select>

        {/* Aspect Ratio */}
        <select
          aria-label="画面比例"
          value={isPortrait ? "9:16" : "16:9"}
          onChange={(e) => {
            const portrait = e.target.value === "9:16";
            updateMeta({
              width: portrait ? 1080 : 1920,
              height: portrait ? 1920 : 1080,
            });
          }}
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="16:9">16:9 横屏 (1080p)</option>
          <option value="9:16">9:16 竖屏 (1080p)</option>
        </select>

        {/* Voice */}
        <VoiceSelect
          value={meta.voice}
          onChange={(voice) => updateMeta({ voice })}
          ariaLabel="TTS 音色"
          className="h-8 max-w-[220px]"
          showPreviewButton
        />

        {/* BGM */}
        <select
          aria-label="背景音乐"
          value={meta.bgmTrack ?? ""}
          onChange={(e) =>
            updateMeta({ bgmTrack: e.target.value || undefined })
          }
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="">无背景音乐</option>
          {bgmList.map((b) => (
            <option key={b.id} value={b.id}>
              BGM: {b.name} ({b.durationSec}s)
            </option>
          ))}
        </select>

        {/* Burn Captions */}
        <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs">
          <input
            type="checkbox"
            checked={meta.burnCaptions}
            onChange={(e) => updateMeta({ burnCaptions: e.target.checked })}
            className="accent-sky-400"
          />
          <span>烧录硬字幕</span>
        </label>

        {/* SFX & Brand Kit */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setBrandModalOpen(true)}
          className="h-8 gap-1.5 text-xs"
        >
          <Palette className="h-3.5 w-3.5 text-sky-400" />
          <span>SFX &amp; 品牌</span>
          {Boolean(
            meta.brandKit?.primaryColor ||
              meta.brandKit?.secondaryColor ||
              meta.brandKit?.canvasColor ||
              meta.brandKit?.logoUrl ||
              meta.brandKit?.imageStylePrefix ||
              (meta.brandKit?.fontPreset &&
                meta.brandKit.fontPreset !== "modern-sans"),
          ) && (
            <span
              className="h-2 w-2 rounded-full bg-emerald-400"
              aria-hidden="true"
            />
          )}
        </Button>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {/* Deck Duration & Cost Estimate Pill */}
          {deckEstimate && (
            <span
              title={`预估音频 ${deckEstimate.totalSpokenChars} 字 / ${deckEstimate.totalTtsSegments} 语段，AI 生图 ${deckEstimate.aiImageCount} 张，Mermaid ${deckEstimate.mermaidCount} 张${
                validationWarnings.length > 0
                  ? `\n\n提示 (${validationWarnings.length}):\n${validationWarnings.map((w) => "• " + w.message).join("\n")}`
                  : ""
              }`}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-[11px] font-medium ${
                deckEstimate.overDeckBudget || validationWarnings.length > 0
                  ? "bg-amber-500/15 text-amber-300"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              <Clock className="h-3 w-3" />
              <span>
                {Math.floor(deckEstimate.totalDurationSec / 60)}:
                {String(Math.round(deckEstimate.totalDurationSec % 60)).padStart(2, "0")}
              </span>
              {deckEstimate.aiImageCount > 0 && (
                <span>· {deckEstimate.aiImageCount}图</span>
              )}
              {validationWarnings.length > 0 && (
                <span>· {validationWarnings.length}提示</span>
              )}
            </span>
          )}

          {/* Validation Badge */}
          {validationIssues.length === 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              0 错误
            </span>
          ) : (
            <button
              type="button"
              onClick={handleJumpFirstError}
              className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-xs font-medium text-rose-400 hover:bg-rose-500/25"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              {validationIssues.length} 处待修
            </button>
          )}

          {/* Save status live region */}
          <span role="status" className="text-xs text-muted-foreground">
            {saveState === "saving"
              ? "保存中..."
              : saveState === "dirty"
                ? "待保存"
                : saveState === "error"
                  ? "保存异常"
                  : "已保存"}
          </span>

          {/* Undo / Redo */}
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={past.length === 0}
              onClick={undo}
              title="撤销"
              className="h-8 px-2"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={future.length === 0}
              onClick={redo}
              title="重做"
              className="h-8 px-2"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setSyncMessage(null);
              setSyncModalOpen(true);
            }}
            className="h-8 gap-1.5 text-xs"
          >
            <FolderSync className="h-3.5 w-3.5 text-sky-400" />
            <span>{linkedDirName ? `同步: ${linkedDirName}` : "同步本地目录"}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setDeriveModalOpen(true)}
            className="h-8 gap-1.5 text-xs"
          >
            <CopyPlus className="h-3.5 w-3.5 text-sky-400" />
            <span>派生版本</span>
          </Button>

          {deckEstimate &&
            deckEstimate.cachedRealSceneCount > 0 &&
            deckEstimate.pendingHydrationSceneCount > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={validationIssues.length > 0 || isJobRunning}
                onClick={() => void hydrateAll({ onlyFailed: true })}
                className="h-8 gap-1.5 text-xs"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                <span>补跑未完成 ({deckEstimate.pendingHydrationSceneCount})</span>
              </Button>
            )}

          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={validationIssues.length > 0 || isJobRunning}
            onClick={() => void hydrateAll()}
            className="h-8 gap-1.5 text-xs"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>全量水合</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={validationIssues.length > 0}
            onClick={() => setExportModalOpen(true)}
            className="h-8 gap-1.5 text-xs"
          >
            <Presentation className="h-3.5 w-3.5 text-sky-400" />
            <span>导出 PPTX / AI</span>
          </Button>

          <Button
            type="button"
            size="sm"
            disabled={validationIssues.length > 0 || isJobRunning}
            onClick={() => void triggerRender()}
            className="h-8 gap-1.5 text-xs"
          >
            <Film className="h-3.5 w-3.5" />
            <span>导出渲染 MP4</span>
          </Button>

          {isFailed && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isJobRunning}
              onClick={() => void retryProject(activeProject.id)}
              className="h-8 gap-1.5 border-rose-500/40 text-xs text-rose-300 hover:bg-rose-500/15"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重新运行</span>
            </Button>
          )}

          {videoUrl && (
            <a
              href={videoUrl}
              download={videoFilename}
              className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-xs font-medium text-white hover:bg-emerald-500"
            >
              <Download className="h-3.5 w-3.5" />
              MP4
            </a>
          )}
          {srtUrl && (
            <a
              href={srtUrl}
              download={srtFilename}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-secondary px-2.5 text-xs font-medium hover:bg-secondary/80"
            >
              <Download className="h-3.5 w-3.5" />
              SRT
            </a>
          )}
        </div>
      </div>

      {/* Workspace Switch Modal */}
      <NativeModal
        open={wsModalOpen}
        onClose={() => setWsModalOpen(false)}
        title="切换服务端主工作目录"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!wsInput.trim()) return;
            await switchWorkspace(wsInput.trim());
            setWsModalOpen(false);
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="workspace-path-input">主工作目录路径</Label>
            <Input
              id="workspace-path-input"
              value={wsInput}
              onChange={(e) => setWsInput(e.target.value)}
              placeholder="./workspace"
              required
            />
            <p className="text-xs text-muted-foreground">
              所有项目自包含目录（projects/&lt;slug&gt;）与去重缓存（.ppt2vid/）均存放于该目录。
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setWsModalOpen(false)}
            >
              取消
            </Button>
            <Button type="submit">确认切换</Button>
          </div>
        </form>
      </NativeModal>

      {/* Web File System Access Sync Modal */}
      <NativeModal
        open={syncModalOpen}
        onClose={() => setSyncModalOpen(false)}
        title="同步项目到本地文件夹 (FS Access API)"
      >
        <div className="space-y-4 text-sm">
          {isFsAccessSupported() ? (
            <>
              <p className="text-muted-foreground">
                通过浏览器 File System Access API 按 SHA-256 增量拉取或回传{" "}
                <code className="rounded bg-muted px-1 py-0.5 text-xs">
                  projects/{activeProject.slug}/
                </code>
                。
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  disabled={syncBusy}
                  onClick={() => void handlePullSync(false)}
                >
                  {linkedDirName ? `增量拉取至 ${linkedDirName}` : "选择目录并拉取"}
                </Button>
                {linkedDirName && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={syncBusy}
                    onClick={() => void handlePullSync(true)}
                  >
                    更换本地文件夹
                  </Button>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  disabled={syncBusy}
                  onClick={() => void handlePushSync()}
                >
                  从本地目录回传改动
                </Button>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-muted-foreground">
                当前浏览器不支持原生目录句柄授权（推荐 Chrome / Edge），已自动降级为单文件下载：
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    triggerBrowserDownload(
                      `/api/media/projects/${encodeURIComponent(activeProject.slug)}/draft.ir.json`,
                      "draft.ir.json",
                    )
                  }
                >
                  下载 draft.ir.json
                </Button>
                {videoUrl && (
                  <Button
                    type="button"
                    onClick={() =>
                      triggerBrowserDownload(videoUrl, videoFilename)
                    }
                  >
                    下载 {videoFilename}
                  </Button>
                )}
                {srtUrl && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      triggerBrowserDownload(srtUrl, srtFilename)
                    }
                  >
                    下载 {srtFilename}
                  </Button>
                )}
              </div>
            </div>
          )}

          {syncMessage && (
            <div
              role="status"
              className="rounded-md border border-border bg-muted/60 px-3 py-2 text-xs text-foreground"
            >
              {syncMessage}
            </div>
          )}
        </div>
      </NativeModal>

      <BrandSfxSettingsModal
        open={brandModalOpen}
        onClose={() => setBrandModalOpen(false)}
        projectId={activeProject.id}
        meta={meta}
        onUpdateMeta={updateMeta}
      />

      <ExportDeckModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        projectId={activeProject.id}
        projectSlug={activeProject.slug}
        projectTitle={meta.title}
      />

      <NativeModal
        open={deriveModalOpen}
        onClose={() => setDeriveModalOpen(false)}
        title="派生独立副本项目"
      >
        <div className="space-y-4 text-sm">
          <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2">
            <div className="font-medium">9:16 竖屏副本</div>
            <p className="text-xs text-muted-foreground">
              复制当前剧本与本地素材创建独立的 1080×1920 竖屏项目，自动调整 AI 配图比例，不影响原横屏项目。
            </p>
            <Button
              type="button"
              size="sm"
              disabled={deriveBusy}
              onClick={async () => {
                setDeriveBusy(true);
                try {
                  await deriveProject({ mode: "portrait" });
                  setDeriveModalOpen(false);
                } finally {
                  setDeriveBusy(false);
                }
              }}
            >
              一键派生 9:16 竖屏版
            </Button>
          </div>

          <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2.5">
            <div className="font-medium">短预告切片副本</div>
            <p className="text-xs text-muted-foreground">
              精选高信息密度页面并压缩口播旁白，快速生成适合社交媒体预热的短预告剧本。
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs">
                <span>目标时长</span>
                <select
                  value={teaserSec}
                  onChange={(e) => setTeaserSec(Number(e.target.value))}
                  className="h-7 rounded border border-input bg-background px-2 text-xs"
                >
                  <option value={15}>15 秒预告</option>
                  <option value={30}>30 秒预告</option>
                  <option value={45}>45 秒预告</option>
                </select>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={teaserPortrait}
                  onChange={(e) => setTeaserPortrait(e.target.checked)}
                  className="accent-sky-400"
                />
                <span>同时转为 9:16 竖屏</span>
              </label>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={deriveBusy}
              onClick={async () => {
                setDeriveBusy(true);
                try {
                  await deriveProject({
                    mode: "teaser",
                    targetDurationSec: teaserSec,
                    portrait: teaserPortrait,
                  });
                  setDeriveModalOpen(false);
                } finally {
                  setDeriveBusy(false);
                }
              }}
            >
              生成 {teaserSec}s 预告副本
            </Button>
          </div>
        </div>
      </NativeModal>
    </div>
  );
};
