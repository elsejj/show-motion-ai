import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  FileUp,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import appLogo from "../brand/logo.png";
import type { DraftIR, ThemeId } from "../shared/ir/types";
import { validateDraftIR } from "../shared/validator/validate";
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

interface MaterialAttachment {
  id: string;
  file: File;
  kind: "text" | "image";
  textContent?: string;
  sizeBytes: number;
}

const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_MATERIAL_CHARS = 30_000;
const IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
]);
const TEXT_EXTENSIONS = new Set([
  ".md",
  ".markdown",
  ".txt",
  ".json",
  ".yaml",
  ".yml",
  ".csv",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".py",
  ".go",
  ".rs",
  ".sql",
  ".sh",
  ".html",
  ".xml",
  ".toml",
  ".log",
]);

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx).toLowerCase() : "";
}

function isImageMaterialFile(file: File): boolean {
  const mime = file.type.toLowerCase();
  if (IMAGE_MIME_TYPES.has(mime)) return true;
  const ext = getFileExtension(file.name);
  return ext === ".png" || ext === ".jpg" || ext === ".jpeg" || ext === ".webp";
}

function isTextMaterialFile(file: File): boolean {
  const mime = file.type.toLowerCase();
  if (mime.startsWith("text/") || mime === "application/json") return true;
  return TEXT_EXTENSIONS.has(getFileExtension(file.name));
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function App() {
  const {
    view,
    projects,
    workspaceInfo,
    brandKits,
    activeProject,
    activeJobsByProject,
    statusMessage,
    barePlayerMode,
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
  const [selectedBrandKitId, setSelectedBrandKitId] = useState<string>("");
  const [mode, setMode] = useState<"ai" | "sample" | "draft-ir" | "zip">("sample");
  const [titleDirty, setTitleDirty] = useState(false);
  const [materialFiles, setMaterialFiles] = useState<MaterialAttachment[]>([]);
  const [draftIrText, setDraftIrText] = useState("");
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [zipDragOver, setZipDragOver] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const materialInputRef = useRef<HTMLInputElement>(null);
  const draftIrInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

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

  const draftIrAnalysis = useMemo(() => {
    if (mode !== "draft-ir") {
      return {
        loadableDraftIR: null as DraftIR | null,
        parseError: null as string | null,
        validation: null as ReturnType<typeof validateDraftIR> | null,
      };
    }
    const trimmed = draftIrText.trim();
    if (!trimmed) {
      return {
        loadableDraftIR: null,
        parseError: null,
        validation: null,
      };
    }
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const isObj =
        Boolean(parsed) && typeof parsed === "object" && !Array.isArray(parsed);
      const rec = isObj ? (parsed as Record<string, unknown>) : null;
      const hasMeta =
        Boolean(rec?.meta) &&
        typeof rec?.meta === "object" &&
        !Array.isArray(rec?.meta);
      const hasScenes =
        Array.isArray(rec?.scenes) && (rec?.scenes as unknown[]).length > 0;
      if (!hasMeta || !hasScenes) {
        return {
          loadableDraftIR: null,
          parseError: "Draft IR JSON 必须包含 meta 对象与非空 scenes 数组",
          validation: null,
        };
      }
      const validation = validateDraftIR(parsed);
      return {
        loadableDraftIR: parsed as DraftIR,
        parseError: null,
        validation,
      };
    } catch (err) {
      return {
        loadableDraftIR: null,
        parseError: `JSON 解析失败: ${err instanceof Error ? err.message : String(err)}`,
        validation: null,
      };
    }
  }, [mode, draftIrText]);

  const handleAddMaterialFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setModalError(null);
    const added: MaterialAttachment[] = [];
    const rejected: string[] = [];

    for (const file of Array.from(fileList)) {
      if (isImageMaterialFile(file)) {
        if (file.size === 0 || file.size > MAX_IMAGE_UPLOAD_BYTES) {
          rejected.push(`${file.name}（图片大小须在 1B~10MB 之间）`);
          continue;
        }
        added.push({
          id: `${file.name}-${file.size}-${crypto.randomUUID().slice(0, 8)}`,
          file,
          kind: "image",
          sizeBytes: file.size,
        });
      } else if (isTextMaterialFile(file)) {
        try {
          const rawText = await file.text();
          const textContent =
            rawText.length > MAX_TEXT_MATERIAL_CHARS
              ? `${rawText.slice(0, MAX_TEXT_MATERIAL_CHARS)}\n...[内容过长已截断]`
              : rawText;
          added.push({
            id: `${file.name}-${file.size}-${crypto.randomUUID().slice(0, 8)}`,
            file,
            kind: "text",
            textContent,
            sizeBytes: file.size,
          });
        } catch {
          rejected.push(`${file.name}（文本读取失败）`);
        }
      } else {
        rejected.push(
          `${file.name}（仅支持 Markdown/文本/代码/JSON/CSV 或 PNG/JPEG/WebP 图片）`,
        );
      }
    }

    if (added.length > 0) {
      setMaterialFiles((prev) => [...prev, ...added]);
    }
    if (rejected.length > 0) {
      setModalError(`部分文件未添加：${rejected.join("；")}`);
    }
  };

  const handleSelectZipFile = (file: File | undefined) => {
    if (!file) return;
    setModalError(null);
    const ext = getFileExtension(file.name);
    const mime = file.type.toLowerCase();
    const looksLikeZip =
      ext === ".zip" ||
      mime === "application/zip" ||
      mime === "application/x-zip-compressed" ||
      mime === "application/x-zip";
    if (!looksLikeZip) {
      setModalError("请选择 .zip 格式的项目压缩包");
      return;
    }
    if (file.size === 0) {
      setModalError("选择的 ZIP 文件为空");
      return;
    }
    setZipFile(file);
  };

  const handleDraftIrFileChange = async (file: File | undefined) => {
    if (!file) return;
    if (getFileExtension(file.name) === ".zip") {
      setMode("zip");
      handleSelectZipFile(file);
      return;
    }
    setModalError(null);
    try {
      const text = await file.text();
      setDraftIrText(text);
      try {
        const parsed = JSON.parse(text) as { meta?: { title?: string } };
        if (typeof parsed?.meta?.title === "string" && parsed.meta.title.trim()) {
          setTitle(parsed.meta.title.trim());
          setTitleDirty(true);
        }
      } catch {
        // Parse errors are shown in live draftIrAnalysis
      }
    } catch (err) {
      setModalError(
        `读取 Draft IR 文件失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode !== "zip" && !title.trim()) return;
    setModalError(null);

    if (mode === "draft-ir") {
      if (!draftIrAnalysis.loadableDraftIR) {
        setModalError(
          draftIrAnalysis.parseError ?? "请上传或粘贴有效的 Draft IR JSON 内容",
        );
        return;
      }
    }

    if (mode === "zip" && !zipFile) {
      setModalError("请先选择或拖拽一个项目 ZIP 压缩包");
      return;
    }

    if (mode === "ai" && !outline.trim() && materialFiles.length === 0) {
      setModalError("请填写大纲说明或至少添加一个参考素材文件");
      return;
    }

    setCreating(true);
    try {
      const textMaterials = materialFiles
        .filter((m) => m.kind === "text" && m.textContent !== undefined)
        .map((m) => ({ name: m.file.name, content: m.textContent! }));
      const imageFiles = materialFiles
        .filter((m) => m.kind === "image")
        .map((m) => m.file);

      await createProject({
        title: mode === "zip" ? (titleDirty ? title.trim() : "") : title.trim(),
        sourceInput: outline,
        meta: {
          theme,
          voice,
          width: aspect === "9:16" ? 1080 : 1920,
          height: aspect === "9:16" ? 1920 : 1080,
        },
        brandKitId: selectedBrandKitId || undefined,
        draftIR:
          mode === "draft-ir"
            ? draftIrAnalysis.loadableDraftIR ?? undefined
            : undefined,
        zipFile: mode === "zip" ? zipFile ?? undefined : undefined,
        useSampleDeck: mode === "sample",
        generateWithAI: mode === "ai",
        textMaterials: textMaterials.length > 0 ? textMaterials : undefined,
        imageFiles: imageFiles.length > 0 ? imageFiles : undefined,
      });
      setMaterialFiles([]);
      setDraftIrText("");
      setZipFile(null);
      setTitleDirty(false);
      setModalError(null);
      setNewModalOpen(false);
    } catch (err) {
      setModalError(
        `创建项目失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setCreating(false);
    }
  };

  const isBareEditor = view === "editor" && barePlayerMode;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      {/* Top Global Nav */}
      {!isBareEditor && (
      <header className="flex shrink-0 items-center justify-between border-b border-border bg-card px-4 py-2.5">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5 font-semibold tracking-tight">
            <img
              src={appLogo}
              alt="Show Motion Studio "
              className="h-7 w-7 shrink-0 select-none object-contain"
            />
            <span>Show Motion Studio</span>
          </div>

          <nav aria-label="主导航" className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setView("projects")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${view === "projects"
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
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 ${view === "editor"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
            >
              预检工作台
            </button>
            <button
              type="button"
              onClick={() => setView("batches")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${view === "batches"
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
      )}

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
                              className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] ${isRunning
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
          isBareEditor ? (
            <div className="h-full min-h-0">
              <LivePlayerPane />
            </div>
          ) : (
            <div className="flex h-full min-h-0 flex-col">
              <TopToolbar />
              <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)_380px]">
                <StoryboardWall />
                <LivePlayerPane />
                <SceneEditorForm />
              </div>
            </div>
          )
        )}

        {view === "batches" && <BatchDashboard />}
      </main>

      {/* New Project Wizard Modal */}
      <NativeModal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        title="新建演示视频项目"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4 text-sm">
          <div className="space-y-1.5">
            <Label htmlFor="new-proj-title">
              {mode === "zip" ? "项目标题（可选，留空自动使用 ZIP 内标题）" : "项目标题 *"}
            </Label>
            <Input
              id="new-proj-title"
              value={mode === "zip" && !titleDirty ? "" : title}
              onChange={(e) => {
                setTitle(e.target.value);
                setTitleDirty(true);
              }}
              placeholder={
                mode === "zip"
                  ? "留空则自动读取 draft.ir.json 中的 meta.title"
                  : undefined
              }
              required={mode !== "zip"}
            />
          </div>

          <fieldset className="space-y-2 rounded-lg border border-border p-3">
            <legend className="px-1 text-xs font-medium">初始脚本来源</legend>
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="radio"
                name="init-mode"
                checked={mode === "sample"}
                onChange={() => {
                  setMode("sample");
                  setModalError(null);
                }}
                className="accent-sky-400"
              />
              <span>使用内置 7 场景完整示例模板（立即可 60fps 预演）</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="radio"
                name="init-mode"
                checked={mode === "ai"}
                onChange={() => {
                  setMode("ai");
                  setModalError(null);
                }}
                className="accent-sky-400"
              />
              <span>调用 LLM 根据大纲与参考素材自动编排并自愈校验</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="radio"
                name="init-mode"
                checked={mode === "draft-ir"}
                onChange={() => {
                  setMode("draft-ir");
                  setModalError(null);
                }}
                className="accent-sky-400"
              />
              <span>直接导入 Draft IR 文件（上传 .json 或粘贴 JSON）</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="radio"
                name="init-mode"
                checked={mode === "zip"}
                onChange={() => {
                  setMode("zip");
                  setModalError(null);
                }}
                className="accent-sky-400"
              />
              <span>导入项目 ZIP 压缩包（含 draft.ir.json 与 assets/ 图片目录）</span>
            </label>
          </fieldset>

          {mode === "sample" || mode === "ai" ? (
            <>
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

              {brandKits.length > 0 && (
                <div className="space-y-1.5">
                  <Label htmlFor="new-proj-brandkit">团队 Brand Kit 模板（可选）</Label>
                  <select
                    id="new-proj-brandkit"
                    value={selectedBrandKitId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedBrandKitId(nextId);
                      const found = brandKits.find((b) => b.id === nextId);
                      if (found?.theme) {
                        setTheme(found.theme);
                      }
                    }}
                    className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="">不使用团队模板（默认主题）</option>
                    {brandKits.map((bk) => (
                      <option key={bk.id} value={bk.id}>
                        {bk.name}
                        {bk.theme ? ` (${bk.theme})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="new-proj-outline">Markdown 大纲 / 编排说明</Label>
                <Textarea
                  id="new-proj-outline"
                  rows={4}
                  value={outline}
                  onChange={(e) => setOutline(e.target.value)}
                  placeholder="输入大纲或主题要求；若已附加文档素材，可在此补充重点与受众说明"
                  className="font-mono text-xs"
                />
              </div>

              {mode === "ai" && (
                <div className="space-y-2 rounded-lg border border-border/80 bg-background/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-medium">
                        参考素材文件（可选，供 LLM 提取内容或图片引用）
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        支持 .md / .txt / .json / .csv / 代码文档，以及 PNG / JPEG / WebP 图片（单图 ≤ 10MB）
                      </div>
                    </div>
                    <input
                      ref={materialInputRef}
                      type="file"
                      multiple
                      accept=".md,.markdown,.txt,.json,.yaml,.yml,.csv,.ts,.tsx,.js,.jsx,.py,.go,.rs,.sql,.sh,.html,.xml,.toml,.log,image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        void handleAddMaterialFiles(e.target.files);
                        e.currentTarget.value = "";
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => materialInputRef.current?.click()}
                      className="h-8 shrink-0 gap-1.5 text-xs"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      添加素材
                    </Button>
                  </div>

                  {materialFiles.length > 0 && (
                    <ul className="space-y-1.5 pt-1">
                      {materialFiles.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {item.kind === "image" ? (
                              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                            ) : (
                              <FileText className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                            )}
                            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px]">
                              {item.kind === "image" ? "图片" : "文档"}
                            </span>
                            <span className="truncate font-mono text-[11px]">
                              {item.file.name}
                            </span>
                            <span className="shrink-0 text-[11px] text-muted-foreground">
                              {formatFileSize(item.sizeBytes)}
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-label={`移除 ${item.file.name}`}
                            onClick={() =>
                              setMaterialFiles((prev) =>
                                prev.filter((p) => p.id !== item.id),
                              )
                            }
                            className="text-muted-foreground hover:text-rose-400"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          ) : mode === "draft-ir" ? (
            <div className="space-y-3 rounded-lg border border-border/80 bg-background/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-muted-foreground">
                  将直接使用导入 Draft IR 中的 <code className="rounded bg-muted px-1">meta</code>（主题、分辨率、音色）与分镜结构。
                </div>
                <input
                  ref={draftIrInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    void handleDraftIrFileChange(e.target.files?.[0]);
                    e.currentTarget.value = "";
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => draftIrInputRef.current?.click()}
                  className="h-8 gap-1.5 text-xs"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  选择 .json 文件
                </Button>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="new-proj-draft-ir">Draft IR JSON 内容</Label>
                <Textarea
                  id="new-proj-draft-ir"
                  rows={8}
                  value={draftIrText}
                  onChange={(e) => {
                    setDraftIrText(e.target.value);
                    setModalError(null);
                  }}
                  placeholder='{"schemaVersion":"1.0","meta":{...},"scenes":[...]}'
                  className="font-mono text-xs"
                />
              </div>

              {draftIrAnalysis.parseError && (
                <div className="flex items-start gap-2 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{draftIrAnalysis.parseError}</span>
                </div>
              )}

              {draftIrAnalysis.loadableDraftIR && draftIrAnalysis.validation && (
                draftIrAnalysis.validation.valid ? (
                  <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      校验通过：{draftIrAnalysis.loadableDraftIR.scenes.length} 个场景 · 主题{" "}
                      {draftIrAnalysis.loadableDraftIR.meta.theme} · 音色{" "}
                      {draftIrAnalysis.loadableDraftIR.meta.voice}
                    </span>
                  </div>
                ) : (
                  <div className="space-y-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    <div className="flex items-center gap-2 font-medium">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        发现 {draftIrAnalysis.validation.issues.length} 项校验提示（仍可导入，进入预检台后可一键定位修正）
                      </span>
                    </div>
                    <ul className="list-disc space-y-0.5 pl-5 font-mono text-[11px] text-amber-300/90">
                      {draftIrAnalysis.validation.issues.slice(0, 5).map((issue, idx) => (
                        <li key={idx}>
                          {issue.fieldPath}: {issue.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              )}
            </div>
          ) : (
            <div className="space-y-3 rounded-lg border border-border/80 bg-background/40 p-3">
              <div className="text-xs text-muted-foreground">
                上传与项目目录结构一致的 <code className="rounded bg-muted px-1">.zip</code> 压缩包：需包含{" "}
                <code className="rounded bg-muted px-1">draft.ir.json</code>，可选包含{" "}
                <code className="rounded bg-muted px-1">assets/</code> 图片目录（PNG/JPEG/WebP/SVG）与{" "}
                <code className="rounded bg-muted px-1">source.md</code>；脚本中可通过{" "}
                <code className="rounded bg-muted px-1">"path": "assets/..."</code> 相对路径引用图片。
              </div>

              <input
                ref={zipInputRef}
                type="file"
                accept=".zip,application/zip,application/x-zip-compressed"
                className="hidden"
                onChange={(e) => {
                  handleSelectZipFile(e.target.files?.[0]);
                  e.currentTarget.value = "";
                }}
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setZipDragOver(true);
                }}
                onDragLeave={() => setZipDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setZipDragOver(false);
                  handleSelectZipFile(e.dataTransfer.files[0]);
                }}
                className={`flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-5 text-center transition-colors ${
                  zipDragOver
                    ? "border-sky-400 bg-sky-500/10"
                    : "border-border bg-card/50"
                }`}
              >
                <FileUp className="h-5 w-5 text-sky-400" />
                {zipFile ? (
                  <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                    <span className="font-mono font-medium text-emerald-300">
                      {zipFile.name}
                    </span>
                    <span className="text-muted-foreground">
                      ({formatFileSize(zipFile.size)})
                    </span>
                    <button
                      type="button"
                      onClick={() => setZipFile(null)}
                      aria-label="移除 ZIP 文件"
                      className="text-muted-foreground hover:text-rose-400"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="text-xs text-muted-foreground">
                    拖拽 <code className="rounded bg-muted px-1">.zip</code> 项目包到此处，或点击下方按钮选择文件
                  </div>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => zipInputRef.current?.click()}
                  className="h-8 gap-1.5 text-xs"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  {zipFile ? "重新选择 .zip 文件" : "选择 .zip 文件"}
                </Button>
              </div>
            </div>
          )}

          {modalError && (
            <div
              role="alert"
              className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
            >
              {modalError}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setNewModalOpen(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              disabled={
                creating ||
                (mode !== "zip" && !title.trim()) ||
                (mode === "draft-ir" && !draftIrAnalysis.loadableDraftIR) ||
                (mode === "zip" && !zipFile)
              }
            >
              {creating
                ? "创建中..."
                : mode === "draft-ir"
                  ? "导入并进入预检台"
                  : mode === "zip"
                    ? "导入 ZIP 并进入工作台"
                    : "创建并进入工作台"}
            </Button>
          </div>
        </form>
      </NativeModal>
    </div>
  );
}

export default App;
