import { Download, ExternalLink, Layers, Plus, RotateCcw, Trash2 } from "lucide-react";
import React, { useState } from "react";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Textarea } from "../../components/ui/textarea";
import { api } from "../lib/api";
import { getOutputFilename, toMediaUrl } from "../lib/api";
import { useWorkbenchStore } from "../store/workbench-store";

interface BatchDraftItem {
  title: string;
  sourceInput: string;
}

export const BatchDashboard: React.FC = () => {
  const {
    batches,
    activeJobsByProject,
    loadBatches,
    loadProjects,
    openProject,
    retryProject,
    setStatusMessage,
  } = useWorkbenchStore();

  const [batchName, setBatchName] = useState("批量演示生成任务");
  const [autoRender, setAutoRender] = useState(true);
  const [items, setItems] = useState<BatchDraftItem[]>([
    { title: "微服务架构演进", sourceInput: "# 微服务架构演进\n- 拆分原则\n- 观测体系" },
    { title: "Bun 全栈工程实践", sourceInput: "# Bun 全栈工程实践\n- SQLite\n- 性能基准" },
  ]);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = items.filter(
      (i) => i.title.trim().length > 0 && i.sourceInput.trim().length > 0,
    );
    if (validItems.length === 0) return;

    setSubmitting(true);
    try {
      await api.createBatch({
        name: batchName.trim() || "批量任务",
        autoRender,
        items: validItems,
      });
      await Promise.all([loadBatches(), loadProjects()]);
      setStatusMessage(`已提交 ${validItems.length} 个批量任务`);
    } catch (err) {
      setStatusMessage(
        `批量提交失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="workbench-scroll h-full overflow-y-auto p-6">
      <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-12">
        {/* Submit Batch Form */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="h-4 w-4 text-sky-400" />
              批量提交大纲任务
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="batch-name">批次名称</Label>
                <Input
                  id="batch-name"
                  value={batchName}
                  onChange={(e) => setBatchName(e.target.value)}
                  required
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={autoRender}
                  onChange={(e) => setAutoRender(e.target.checked)}
                  className="accent-sky-400"
                />
                <span>生成并水合后自动渲染导出 1080p MP4 + SRT</span>
              </label>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>大纲列表 ({items.length})</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setItems((prev) => [
                        ...prev,
                        {
                          title: `任务 ${prev.length + 1}`,
                          sourceInput: `# 任务 ${prev.length + 1}\n- 要点`,
                        },
                      ])
                    }
                    className="h-7 gap-1 px-2 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    添加大纲
                  </Button>
                </div>

                {items.map((item, idx) => (
                  <div
                    key={idx}
                    className="space-y-1.5 rounded-lg border border-border bg-background/50 p-3"
                  >
                    <div className="flex items-center gap-2">
                      <Input
                        aria-label={`任务 ${idx + 1} 标题`}
                        value={item.title}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((p, i) =>
                              i === idx ? { ...p, title: e.target.value } : p,
                            ),
                          )
                        }
                        placeholder="项目标题"
                        className="h-8 text-xs"
                        required
                      />
                      <button
                        type="button"
                        disabled={items.length <= 1}
                        onClick={() =>
                          setItems((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="删除条目"
                        className="text-rose-400 disabled:opacity-30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <Textarea
                      aria-label={`任务 ${idx + 1} 大纲`}
                      rows={3}
                      value={item.sourceInput}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((p, i) =>
                            i === idx ? { ...p, sourceInput: e.target.value } : p,
                          ),
                        )
                      }
                      placeholder="输入 Markdown 大纲"
                      className="text-xs"
                      required
                    />
                  </div>
                ))}
              </div>

              <Button type="submit" disabled={submitting} className="w-full">
                {submitting ? "提交中..." : `提交 ${items.length} 条任务`}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Active Batches List */}
        <div className="space-y-4 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">批次执行看板 ({batches.length})</h2>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void loadBatches()}
              className="h-8 text-xs"
            >
              刷新状态
            </Button>
          </div>

          {batches.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                暂无批量任务，可在左侧提交一组大纲开始并发水合与串行渲染。
              </CardContent>
            </Card>
          ) : (
            batches.map((detail) => (
              <Card key={detail.batch.id}>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm font-semibold">
                        {detail.batch.name}
                      </CardTitle>
                      <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                        {detail.batch.id} · 完成 {detail.completedCount}/
                        {detail.batch.total_count}
                        {detail.failedCount > 0
                          ? ` · 失败 ${detail.failedCount}`
                          : ""}
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold text-sky-400">
                      {detail.progress}%
                    </span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full bg-sky-400 transition-all"
                      style={{ width: `${detail.progress}%` }}
                    />
                  </div>
                </CardHeader>

                <CardContent className="space-y-2.5">
                  {detail.items.map((item) => {
                    const proj = item.project;
                    if (!proj) return null;
                    const liveEvt = activeJobsByProject[proj.id];
                    const isRunning =
                      liveEvt?.status === "queued" || liveEvt?.status === "running";
                    const isFailed =
                      !isRunning &&
                      (proj.status === "failed" || item.latestJob?.status === "failed");
                    const progress = liveEvt?.progress ?? item.latestJob?.progress ?? 0;
                    const stage =
                      liveEvt?.stageMessage ??
                      item.latestJob?.stage_message ??
                      proj.status;
                    const pool = liveEvt?.pool ?? item.latestJob?.pool ?? "io";

                    const mp4Url = toMediaUrl(proj.output_video_path);
                    const srtUrl = toMediaUrl(proj.output_srt_path);
                    const mp4Filename = getOutputFilename(
                      proj.output_video_path,
                      `${proj.slug}.mp4`,
                    );
                    const srtFilename = getOutputFilename(
                      proj.output_srt_path,
                      `${proj.slug}.srt`,
                    );

                    return (
                      <div
                        key={proj.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/50 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate font-medium">
                              {proj.title}
                            </span>
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                              {proj.status}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
                            <span>[{pool}]</span>
                            <span>{progress}%</span>
                            <span className="truncate">{stage}</span>
                          </div>
                          {isFailed && (liveEvt?.errorMessage || proj.error_message) && (
                            <div className="mt-1 line-clamp-2 break-words text-[11px] text-rose-400">
                              {liveEvt?.errorMessage ?? proj.error_message}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {isFailed && (
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={isRunning}
                              onClick={() => void retryProject(proj.id)}
                              className="h-7 gap-1 px-2 text-[11px]"
                            >
                              <RotateCcw className="h-3 w-3" />
                              重试
                            </Button>
                          )}
                          {mp4Url && (
                            <a
                              href={mp4Url}
                              download={mp4Filename}
                              className="inline-flex h-7 items-center gap-1 rounded bg-emerald-600 px-2 text-[11px] font-medium text-white hover:bg-emerald-500"
                            >
                              <Download className="h-3 w-3" />
                              MP4
                            </a>
                          )}
                          {srtUrl && (
                            <a
                              href={srtUrl}
                              download={srtFilename}
                              className="inline-flex h-7 items-center gap-1 rounded border border-border bg-secondary px-2 text-[11px] font-medium hover:bg-secondary/80"
                            >
                              <Download className="h-3 w-3" />
                              SRT
                            </a>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void openProject(proj.id)}
                            className="h-7 gap-1 px-2 text-[11px]"
                          >
                            <ExternalLink className="h-3 w-3" />
                            打开
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
