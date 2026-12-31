import {
  Check,
  Copy,
  Download,
  FileArchive,
  FileText,
  Presentation,
} from "lucide-react";
import React, { useState } from "react";
import { Button } from "../../components/ui/button";
import type { PptxExportMode } from "../../shared/ir/publish";
import { api } from "../lib/api";
import { triggerBrowserDownload } from "../lib/fs-sync";
import { NativeModal } from "./NativeModal";

export interface ExportDeckModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectSlug: string;
  projectTitle: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ExportDeckModal: React.FC<ExportDeckModalProps> = ({
  open,
  onClose,
  projectId,
  projectSlug,
  projectTitle,
}) => {
  const [pptxMode, setPptxMode] = useState<PptxExportMode>("native");
  const [stepMode, setStepMode] = useState<"progressive" | "final">("progressive");
  const [compatSplitSlides, setCompatSplitSlides] = useState(false);
  const [embedSearchableText, setEmbedSearchableText] = useState(false);
  const [includeRefPngs, setIncludeRefPngs] = useState(false);

  const [busyTask, setBusyTask] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedDigest, setCopiedDigest] = useState(false);

  const isBusy = busyTask !== null;

  const handleExportPptx = async () => {
    setBusyTask("pptx");
    setErrorMsg(null);
    setStatusMsg(
      pptxMode === "native"
        ? "正在生成原生可编辑 PPTX（跳过 TTS，无需语音合成）..."
        : "正在渲染高保真快照 PPTX（无需 TTS，请稍候）...",
    );
    try {
      const res = await api.exportProjectPptx(projectId, {
        mode: pptxMode,
        stepMode,
        includeNotes: true,
        ...(pptxMode === "snapshot"
          ? { compatSplitSlides, embedSearchableText }
          : {}),
      });
      triggerBrowserDownload(res.pptx.file.url, res.pptx.file.name);
      setStatusMsg(
        `PPTX 已导出：${res.pptx.slideCount} 页 / ${res.pptx.totalBeats} 个节拍（${formatBytes(res.pptx.file.sizeBytes)}）`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setStatusMsg(null);
    } finally {
      setBusyTask(null);
    }
  };

  const handleCopyDigest = async () => {
    setBusyTask("digest-copy");
    setErrorMsg(null);
    try {
      const res = await api.getProjectDigest(projectId);
      await navigator.clipboard.writeText(res.digest.markdown);
      setCopiedDigest(true);
      setStatusMsg(
        `已复制结构化摘要 Markdown（${res.digest.sceneCount} 个场景，${res.digest.charCount} 字符）`,
      );
      window.setTimeout(() => setCopiedDigest(false), 2000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleDownloadDigest = async () => {
    setBusyTask("digest-dl");
    setErrorMsg(null);
    try {
      const res = await api.getProjectDigest(projectId);
      triggerBrowserDownload(res.digest.file.url, `${projectSlug}-digest.md`);
      setStatusMsg(
        `digest.md 已准备完成（${res.digest.sceneCount} 个场景，${formatBytes(res.digest.file.sizeBytes)}）`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyTask(null);
    }
  };

  const handleExportHandoff = async () => {
    setBusyTask("handoff");
    setErrorMsg(null);
    setStatusMsg(
      includeRefPngs
        ? "正在打包高定素材蓝图包并渲染视觉参考图..."
        : "正在打包高定素材蓝图包 (handoff-bundle.zip)...",
    );
    try {
      const res = await api.exportProjectHandoff(projectId, {
        stepMode,
        includeReferencePngs: includeRefPngs,
      });
      triggerBrowserDownload(res.handoff.file.url, `${projectSlug}-handoff.zip`);
      setStatusMsg(
        `素材包已导出：包含 ${res.handoff.includedFiles.length} 个文件（${formatBytes(res.handoff.file.sizeBytes)}）`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setStatusMsg(null);
    } finally {
      setBusyTask(null);
    }
  };

  return (
    <NativeModal
      open={open}
      onClose={onClose}
      title={`多态导出 · ${projectTitle}`}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4 text-sm">
        {/* Section 1: Meeting PPTX */}
        <section className="space-y-3 rounded-lg border border-border bg-muted/30 p-3.5">
          <div className="flex items-center gap-2 font-medium">
            <Presentation className="h-4 w-4 text-sky-400" />
            <span>导出开会 PPTX（跳过 TTS，无需语音合成）</span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label
              className={`flex cursor-pointer flex-col gap-1 rounded-md border p-2.5 text-xs transition ${
                pptxMode === "native"
                  ? "border-sky-500/70 bg-sky-500/10"
                  : "border-border bg-background/60 hover:bg-muted/50"
              }`}
            >
              <div className="flex items-center gap-1.5 font-medium">
                <input
                  type="radio"
                  name="pptxMode"
                  checked={pptxMode === "native"}
                  onChange={() => setPptxMode("native")}
                  className="accent-sky-400"
                />
                <span>务实原生可编辑（推荐）</span>
              </div>
              <span className="text-[11px] text-muted-foreground">
                文字/表格/代码/图表全原生，体积小、秒出、AI 友好
              </span>
            </label>

            <label
              className={`flex cursor-pointer flex-col gap-1 rounded-md border p-2.5 text-xs transition ${
                pptxMode === "snapshot"
                  ? "border-sky-500/70 bg-sky-500/10"
                  : "border-border bg-background/60 hover:bg-muted/50"
              }`}
            >
              <div className="flex items-center gap-1.5 font-medium">
                <input
                  type="radio"
                  name="pptxMode"
                  checked={pptxMode === "snapshot"}
                  onChange={() => setPptxMode("snapshot")}
                  className="accent-sky-400"
                />
                <span>像素强还原快照版</span>
              </div>
              <span className="text-[11px] text-muted-foreground">
                100% 复刻视频视觉与光晕字体，跨设备投屏绝不跑版
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="text-muted-foreground">翻页节奏：</span>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="stepMode"
                checked={stepMode === "progressive"}
                onChange={() => setStepMode("progressive")}
                className="accent-sky-400"
              />
              <span>互动递进（1 场景 = 1 页，≤ 3 拍）</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="stepMode"
                checked={stepMode === "final"}
                onChange={() => setStepMode("final")}
                className="accent-sky-400"
              />
              <span>每场景一页定稿版</span>
            </label>
          </div>

          {pptxMode === "snapshot" && (
            <div className="flex flex-wrap items-center gap-4 rounded-md border border-border/70 bg-background/40 px-2.5 py-2 text-xs">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={compatSplitSlides}
                  onChange={(e) => setCompatSplitSlides(e.target.checked)}
                  className="accent-sky-400"
                />
                <span>无动画环境拆页兼容</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={embedSearchableText}
                  onChange={(e) => setEmbedSearchableText(e.target.checked)}
                  className="accent-sky-400"
                />
                <span>双层可检索文本（AI/搜索友好）</span>
              </label>
            </div>
          )}

          <Button
            type="button"
            size="sm"
            disabled={isBusy}
            onClick={() => void handleExportPptx()}
            className="gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{busyTask === "pptx" ? "正在生成 PPTX..." : "生成并下载 PPTX"}</span>
          </Button>
        </section>

        {/* Section 2: AI Digest Markdown */}
        <section className="space-y-2.5 rounded-lg border border-border bg-muted/30 p-3.5">
          <div className="flex items-center gap-2 font-medium">
            <FileText className="h-4 w-4 text-emerald-400" />
            <span>AI 友好结构化摘要（digest.md）</span>
          </div>
          <p className="text-xs text-muted-foreground">
            完整还原所有表格、代码块、图表数值、Mermaid 源码与干净口播讲稿（有时间码时自动附带），适合直接喂给外部 AI 总结或整合分析。
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={isBusy}
              onClick={() => void handleCopyDigest()}
              className="gap-1.5"
            >
              {copiedDigest ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedDigest ? "已复制" : "复制 Markdown"}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isBusy}
              onClick={() => void handleDownloadDigest()}
              className="gap-1.5"
            >
              <Download className="h-3.5 w-3.5" />
              <span>下载 digest.md</span>
            </Button>
          </div>
        </section>

        {/* Section 3: Handoff Bundle for ppt-master / external tools */}
        <section className="space-y-2.5 rounded-lg border border-border bg-muted/30 p-3.5">
          <div className="flex items-center gap-2 font-medium">
            <FileArchive className="h-4 w-4 text-amber-400" />
            <span>外部高定 / ppt-master 素材包（handoff-bundle.zip）</span>
          </div>
          <p className="text-xs text-muted-foreground">
            打包 <code className="rounded bg-muted px-1 py-0.5 text-[11px]">deck.md</code>、
            <code className="rounded bg-muted px-1 py-0.5 text-[11px]">digest.md</code>、
            <code className="rounded bg-muted px-1 py-0.5 text-[11px]">notes/total.md</code>、
            <code className="rounded bg-muted px-1 py-0.5 text-[11px]">draft.ir.json</code> 及全部素材原件，用于套企业母版或交给 ppt-master 精修。
          </p>
          <label className="flex cursor-pointer items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={includeRefPngs}
              onChange={(e) => setIncludeRefPngs(e.target.checked)}
              className="accent-sky-400"
            />
            <span>附带每页 1080p 视觉参考图（reference_slides/）</span>
          </label>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isBusy}
            onClick={() => void handleExportHandoff()}
            className="gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            <span>
              {busyTask === "handoff"
                ? "正在打包素材包..."
                : "打包并下载 handoff-bundle.zip"}
            </span>
          </Button>
        </section>

        {statusMsg && (
          <div
            role="status"
            className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200"
          >
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
          >
            导出失败：{errorMsg}
          </div>
        )}
      </div>
    </NativeModal>
  );
};
