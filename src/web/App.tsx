import {
  Clapperboard,
  FolderOpen,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import React, { useEffect, useState } from "react";
import type { ThemeId } from "../shared/ir/types";
import { DEFAULT_DOUBAO_VOICE_ID } from "../shared/voice";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { BatchDashboard } from "./components/BatchDashboard";
import { LivePlayerPane } from "./components/LivePlayerPane";
import { NativeModal } from "./components/NativeModal";
import { SceneEditorForm } from "./components/SceneEditorForm";
import { StoryboardWall } from "./components/StoryboardWall";
import { TopToolbar } from "./components/TopToolbar";
import { VoiceSelect } from "./components/VoiceSelect";
import { useWorkbenchStore } from "./store/workbench-store";

export function App() {
  const {
    view,
    projects,
    workspaceInfo,
    activeProject,
    activeJobsByProject,
    statusMessage,
    bootstrap,
    setView,
    openProject,
    createProject,
    deleteProject,
    retryProject,
    reindexWorkspace,
  } = useWorkbenchStore();

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [title, setTitle] = useState("AI 自动化演示系统介绍");
  const [outline, setOutline] = useState(
    "# AI 自动化演示系统\n\n- 声明式双阶段 IR 架构\n- 豆包 Seed TTS 3.0 词级对齐\n- Remotion 同源渲染与 BGM 自动闪避",
  );
  const [theme, setTheme] = useState<ThemeId>("tech-dark");
  const [aspect, setAspect] = useState<"16:9" | "9:16">("16:9");
  const [voice, setVoice] = useState<string>(DEFAULT_DOUBAO_VOICE_ID);
  const [mode, setMode] = useState<"ai" | "sample">("sample");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void bootstrap().then((fn) => {
      if (disposed) {
        fn();
      } else {
        cleanup = fn;
      }
    });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [bootstrap]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      await createProject({
        title: title.trim(),
        sourceInput: outline,
        meta: {
          theme,
          voice,
          width: aspect === "9:16" ? 1080 : 1920,
          height: aspect === "9:16" ? 1920 : 1080,
        },
        useSampleDeck: mode === "sample",
        generateWithAI: mode === "ai",
      });
      setNewModalOpen(false);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      {/* Top Global Nav */}
      <header className="flex shrink-0 items-center justify-between border-b border-border bg-card px-4 py-2.5">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 font-semibold tracking-tight">
            <Clapperboard className="h-5 w-5 text-sky-400" />
            <span>PPT-to-Video Studio</span>
          </div>

          <nav aria-label="主导航" className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setView("projects")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                view === "projects"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              项目列表
            </button>
            <button
              type="button"
              disabled={!activeProject}
              onClick={() => setView("editor")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 ${
                view === "editor"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              预检工作台
            </button>
            <button
              type="button"
              onClick={() => setView("batches")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                view === "batches"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              批量任务中心
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {workspaceInfo && (
            <span className="hidden font-mono text-xs text-muted-foreground md:inline">
              {workspaceInfo.workspaceDir} ({workspaceInfo.projectCount} 项)
            </span>
          )}
          <Button
            type="button"
            size="sm"
            onClick={() => setNewModalOpen(true)}
            className="h-8 gap-1.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            新建演示项目
          </Button>
        </div>
      </header>

      {/* Main Content */}
      <main className="min-h-0 flex-1 overflow-hidden">
        {view === "projects" && (
          <div className="workbench-scroll h-full overflow-y-auto p-6">
            <div className="mx-auto max-w-6xl space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold tracking-tight">
                    工作区项目列表
                  </h1>
                  <p className="text-xs text-muted-foreground">
                    每个项目均独立保存在主工作目录的{" "}
                    <code className="rounded bg-muted px-1 py-0.5">
                      projects/&lt;slug&gt;/
                    </code>{" "}
                    文件夹内
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void reindexWorkspace()}
                    className="gap-1.5 text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    扫描重建索引
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setView("batches")}
                    className="gap-1.5 text-xs"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    批量生产看板
                  </Button>
                </div>
              </div>

              {statusMessage && (
                <div
                  role="status"
                  className="rounded-lg border border-border bg-card px-4 py-2.5 text-xs text-muted-foreground"
                >
                  {statusMessage}
                </div>
              )}

              {projects.length === 0 ? (
                <Card>
                  <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
                    <FolderOpen className="h-10 w-10 text-muted-foreground/60" />
                    <div className="text-sm font-medium">
                      当前工作区暂无演示项目
                    </div>
                    <p className="max-w-md text-xs text-muted-foreground">
                      点击右上角“新建演示项目”，可导入 Markdown 大纲触发 AI
                      编排，或使用内置 7 场景示例快速进入三栏预检台。
                    </p>
                    <Button
                      type="button"
                      onClick={() => setNewModalOpen(true)}
                      className="mt-1 gap-1.5 text-xs"
                    >
                      <Plus className="h-4 w-4" />
                      立即创建项目
                    </Button>
                  </CardContent>
                </Card>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {projects.map((proj) => {
                    const liveJob = activeJobsByProject[proj.id];
                    const isRunning =
                      liveJob?.status === "queued" || liveJob?.status === "running";
                    const isFailed =
                      !isRunning &&
                      (proj.status === "failed" || liveJob?.status === "failed");

                    return (
                      <Card
                        key={proj.id}
                        className="flex flex-col justify-between transition-colors hover:border-sky-500/60"
                      >
                        <CardHeader className="pb-2">
                          <div className="flex items-start justify-between gap-2">
                            <CardTitle className="line-clamp-1 text-base">
                              {proj.title}
                            </CardTitle>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] ${
                                isRunning
                                  ? "bg-sky-500/15 text-sky-300"
                                  : isFailed
                                    ? "bg-rose-500/15 text-rose-300"
                                    : "bg-muted"
                              }`}
                            >
                              {isRunning
                                ? `${liveJob.jobType} ${liveJob.progress}%`
                                : proj.status}
                            </span>
                          </div>
                          <div className="truncate font-mono text-[11px] text-muted-foreground">
                            {proj.slug}
                          </div>
                          {isFailed && (liveJob?.errorMessage || proj.error_message) && (
                            <p
                              title={liveJob?.errorMessage ?? proj.error_message ?? undefined}
                              className="mt-1 line-clamp-2 break-words text-[11px] text-rose-400"
                            >
                              {liveJob?.errorMessage ?? proj.error_message}
                            </p>
                          )}
                        </CardHeader>
                        <CardContent className="flex items-center justify-between gap-2 pt-2">
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => void openProject(proj.id)}
                              className="h-8 text-xs"
                            >
                              进入预检台
                            </Button>
                            {isFailed && (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={isRunning}
                                onClick={() => void retryProject(proj.id)}
                                className="h-8 gap-1 text-xs"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                重新运行
                              </Button>
                            )}
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`删除 ${proj.title}`}
                            onClick={() => void deleteProject(proj.id)}
                            className="h-8 px-2 text-rose-400 hover:bg-rose-500/15"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {view === "editor" && (
          <div className="flex h-full min-h-0 flex-col">
            <TopToolbar />
            <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)_380px]">
              <StoryboardWall />
              <LivePlayerPane />
              <SceneEditorForm />
            </div>
          </div>
        )}

        {view === "batches" && <BatchDashboard />}
      </main>

      {/* New Project Wizard Modal */}
      <NativeModal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        title="新建演示视频项目"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4 text-sm">
          <div className="space-y-1.5">
            <Label htmlFor="new-proj-title">项目标题 *</Label>
            <Input
              id="new-proj-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="new-proj-theme">主题风格</Label>
              <select
                id="new-proj-theme"
                value={theme}
                onChange={(e) => setTheme(e.target.value as ThemeId)}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="tech-dark">科技深色 (tech-dark)</option>
                <option value="clean-light">极简浅色 (clean-light)</option>
                <option value="editorial">杂志社论 (editorial)</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-proj-aspect">画面比例</Label>
              <select
                id="new-proj-aspect"
                value={aspect}
                onChange={(e) => setAspect(e.target.value as "16:9" | "9:16")}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="16:9">16:9 横屏 (1920×1080)</option>
                <option value="9:16">9:16 竖屏 (1080×1920)</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="new-proj-voice">配音音色</Label>
            <VoiceSelect
              id="new-proj-voice"
              value={voice}
              onChange={setVoice}
              wrapperClassName="flex w-full"
              className="h-9 min-w-0 flex-1"
              showPreviewButton
            />
          </div>

          <fieldset className="space-y-2 rounded-lg border border-border p-3">
            <legend className="px-1 text-xs font-medium">初始脚本来源</legend>
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="radio"
                name="init-mode"
                checked={mode === "sample"}
                onChange={() => setMode("sample")}
                className="accent-sky-400"
              />
              <span>使用内置 7 场景完整示例模板（立即可 60fps 预演）</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="radio"
                name="init-mode"
                checked={mode === "ai"}
                onChange={() => setMode("ai")}
                className="accent-sky-400"
              />
              <span>调用 LLM 根据下方大纲自动编排并自愈校验</span>
            </label>
          </fieldset>

          <div className="space-y-1.5">
            <Label htmlFor="new-proj-outline">Markdown 大纲 / 参考资料</Label>
            <Textarea
              id="new-proj-outline"
              rows={5}
              value={outline}
              onChange={(e) => setOutline(e.target.value)}
              className="font-mono text-xs"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setNewModalOpen(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={creating}>
              {creating ? "创建中..." : "创建并进入工作台"}
            </Button>
          </div>
        </form>
      </NativeModal>
    </div>
  );
}

export default App;
