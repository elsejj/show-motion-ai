import { AlertCircle, Plus, Trash2, Wand2 } from "lucide-react";
import React, { useMemo, useRef, useState } from "react";
import type {
  ChartAxisSide,
  ChartReferenceLineTone,
  ChartScaleType,
  ChartSeriesRenderAs,
  ChartSeriesTone,
  ChartType,
  ChartValueFormat,
  CodeLanguage,
  DraftScene,
  EmphasisMark,
  MarkType,
  SceneType,
  SfxCueKind,
  TableColumnAlign,
  TableHighlightScope,
  TableHighlightTone,
  TransitionType,
} from "../../shared/ir/types";
import { parseNarration } from "../../shared/narration/parser";
import {
  collectSceneTargets,
  getMaxNarrationWeightedLength,
  weightedLength,
} from "../../shared/validator/rules";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Textarea } from "../../components/ui/textarea";
import { useWorkbenchStore } from "../store/workbench-store";
import { AssetOverridePanel } from "./AssetOverridePanel";
import { NativeModal } from "./NativeModal";

function WeightedBadge({ value, max }: { value: string | undefined; max: number }) {
  const len = weightedLength(value ?? "");
  const over = len > max;
  return (
    <span
      className={`font-mono text-[11px] ${
        over ? "font-semibold text-rose-400" : "text-muted-foreground"
      }`}
    >
      {len}/{max}
    </span>
  );
}

const EmphasisEditor: React.FC<{
  idPrefix: string;
  emphasis: EmphasisMark | undefined;
  defaultMarkId: string;
  onChange: (next: EmphasisMark | undefined) => void;
}> = ({ idPrefix, emphasis, defaultMarkId, onChange }) => {
  return (
    <div className="mt-2 rounded border border-border/70 bg-background/50 p-2">
      <div className="flex items-center justify-between text-[11px]">
        <label className="flex cursor-pointer items-center gap-1.5 font-medium">
          <input
            type="checkbox"
            checked={Boolean(emphasis)}
            onChange={(e) => {
              if (e.target.checked) {
                onChange({ id: defaultMarkId, mark: "highlight" });
              } else {
                onChange(undefined);
              }
            }}
            className="accent-sky-400"
          />
          <span>强调动效 ([mark:{emphasis?.id ?? defaultMarkId}])</span>
        </label>
      </div>
      {emphasis && (
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <Input
            aria-label="Mark ID"
            value={emphasis.id}
            onChange={(e) => onChange({ ...emphasis, id: e.target.value })}
            placeholder="mark_id"
            className="h-7 font-mono text-[11px]"
          />
          <select
            aria-label="动效类型"
            value={emphasis.mark}
            onChange={(e) =>
              onChange({ ...emphasis, mark: e.target.value as MarkType })
            }
            className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
          >
            <option value="highlight">highlight 荧光笔</option>
            <option value="underline">underline 下划线</option>
            <option value="circle">circle 手绘圈选</option>
            <option value="zoom">zoom 脉冲放大</option>
          </select>
          <Input
            id={`${idPrefix}-target`}
            aria-label="局部高亮词组"
            value={emphasis.targetText ?? ""}
            onChange={(e) =>
              onChange({
                ...emphasis,
                targetText: e.target.value || undefined,
              })
            }
            placeholder="局部词组(可选)"
            className="h-7 text-[11px]"
          />
          <select
            aria-label="强调音效"
            value={emphasis.sfx ?? ""}
            onChange={(e) =>
              onChange({
                ...emphasis,
                sfx: (e.target.value || undefined) as SfxCueKind | undefined,
              })
            }
            className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
          >
            <option value="">默认音效</option>
            <option value="impact">impact 重音</option>
            <option value="zoom">zoom 缩放音</option>
            <option value="pop">pop 弹出音</option>
            <option value="tick">tick 轻击音</option>
            <option value="none">none 静音</option>
          </select>
        </div>
      )}
    </div>
  );
};

export const SceneEditorForm: React.FC = () => {
  const {
    draftIR,
    selectedSceneId,
    validationIssues,
    validationWarnings,
    deckEstimate,
    bgmList,
    updateScene,
    rewriteCurrentScene,
  } = useWorkbenchStore();

  const narrationRef = useRef<HTMLTextAreaElement>(null);
  const [rewriteOpen, setRewriteOpen] = useState(false);
  const [rewriteInstruction, setRewriteInstruction] = useState("");
  const [rewriteTargetType, setRewriteTargetType] = useState<string>("");
  const [rewriting, setRewriting] = useState(false);

  const sceneIndex = useMemo(() => {
    if (!draftIR || !selectedSceneId) return -1;
    return draftIR.scenes.findIndex((s) => s.id === selectedSceneId);
  }, [draftIR, selectedSceneId]);

  const scene: DraftScene | null =
    draftIR && sceneIndex >= 0 ? draftIR.scenes[sceneIndex]! : null;

  const sceneIssues = useMemo(() => {
    if (!scene) return [];
    return validationIssues.filter(
      (iss) => iss.sceneId === scene.id || iss.sceneIndex === sceneIndex,
    );
  }, [scene, sceneIndex, validationIssues]);

  const sceneWarnings = useMemo(() => {
    if (!scene) return [];
    return validationWarnings.filter(
      (w) => w.sceneId === scene.id || w.sceneIndex === sceneIndex,
    );
  }, [scene, sceneIndex, validationWarnings]);

  const sceneEstimate = useMemo(() => {
    if (!deckEstimate || !scene) return null;
    return deckEstimate.scenes.find((s) => s.sceneId === scene.id) ?? null;
  }, [deckEstimate, scene]);

  const targets = useMemo(() => {
    if (!scene) return null;
    return collectSceneTargets(scene, "scene");
  }, [scene]);

  if (!draftIR || !scene) {
    return (
      <aside className="flex h-full items-center justify-center border-l border-border bg-card/40 p-4 text-xs text-muted-foreground">
        请在左侧分镜墙选择一个场景进行编辑
      </aside>
    );
  }

  const parsedNarration = parseNarration(scene.narration);
  const narrationWeightedLen = weightedLength(parsedNarration.cleanText);
  const isMultiSpeaker = parsedNarration.speakersUsed.length >= 2;
  const maxNarrationLen = getMaxNarrationWeightedLength(
    scene.type,
    isMultiSpeaker,
  );
  const hasExplicitTiming =
    (scene.minDurationMs !== undefined && scene.minDurationMs >= 500) ||
    (scene.holdAfterMs !== undefined && scene.holdAfterMs > 0) ||
    parsedNarration.leadingPauseMs >= 500 ||
    parsedNarration.totalPauseMs >= 500;
  const narrationOutOfRange =
    narrationWeightedLen > maxNarrationLen ||
    (!hasExplicitTiming &&
      (parsedNarration.segments.length === 0 || narrationWeightedLen < 15));

  const insertNarrationTag = (tag: string) => {
    const el = narrationRef.current;
    if (!el) {
      updateScene(scene.id, (prev) => ({
        ...prev,
        narration: `${prev.narration}${tag}`,
      }));
      return;
    }
    const start = el.selectionStart ?? scene.narration.length;
    const end = el.selectionEnd ?? scene.narration.length;
    const nextText =
      scene.narration.slice(0, start) + tag + scene.narration.slice(end);
    updateScene(scene.id, (prev) => ({ ...prev, narration: nextText }));
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + tag.length;
      el.setSelectionRange(pos, pos);
    });
  };

  return (
    <aside className="flex h-full min-h-0 flex-col border-l border-border bg-card/40">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <div>
          <div className="font-mono text-xs font-semibold text-foreground">
            #{sceneIndex + 1} · {scene.type} ({scene.id})
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setRewriteOpen(true)}
          className="h-7 gap-1 px-2.5 text-xs"
        >
          <Wand2 className="h-3.5 w-3.5 text-sky-400" />
          AI 单页重写
        </Button>
      </div>

      {/* Scrollable form body */}
      <div className="workbench-scroll flex-1 space-y-4 overflow-y-auto p-4 text-xs">
        {/* Validation errors for this scene */}
        {sceneIssues.length > 0 && (
          <div
            role="alert"
            className="space-y-1 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-rose-200"
          >
            <div className="flex items-center gap-1.5 font-semibold text-rose-300">
              <AlertCircle className="h-3.5 w-3.5" />
              <span>当前页存在 {sceneIssues.length} 项校验问题</span>
            </div>
            <ul className="list-disc space-y-0.5 pl-4 text-[11px]">
              {sceneIssues.map((iss, i) => (
                <li key={`${iss.code}-${i}`}>
                  <span className="font-mono">[{iss.code}]</span> {iss.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Semantic & Pacing Warnings for this scene */}
        {sceneWarnings.length > 0 && (
          <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200">
            <div className="flex items-center gap-1.5 font-semibold text-amber-300">
              <AlertCircle className="h-3.5 w-3.5" />
              <span>节奏与语义提示 ({sceneWarnings.length})</span>
            </div>
            <ul className="list-disc space-y-0.5 pl-4 text-[11px]">
              {sceneWarnings.map((w, i) => (
                <li key={`${w.code}-${i}`}>
                  <span className="font-mono">[{w.code}]</span> {w.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Transition & Keynote timing controls */}
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor={`trans-${scene.id}`} className="text-xs">
              转场效果
            </Label>
            <select
              id={`trans-${scene.id}`}
              value={scene.transition}
              onChange={(e) =>
                updateScene(scene.id, (prev) => ({
                  ...prev,
                  transition: e.target.value as TransitionType,
                }))
              }
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="fade">fade 淡入</option>
              <option value="slide-left">slide-left 左滑</option>
              <option value="slide-up">slide-up 上滑</option>
              <option value="wipe">wipe 擦除</option>
              <option value="iris">iris 圆形展开</option>
              <option value="clock-wipe">clock-wipe 时钟扫过</option>
              <option value="none">none 无转场</option>
            </select>
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label htmlFor={`chapter-${scene.id}`} className="text-xs">
                章节标签 (chapter)
              </Label>
              <WeightedBadge value={scene.chapter} max={14} />
            </div>
            <Input
              id={`chapter-${scene.id}`}
              value={scene.chapter ?? ""}
              aria-invalid={weightedLength(scene.chapter ?? "") > 14}
              onChange={(e) =>
                updateScene(scene.id, (prev) => ({
                  ...prev,
                  chapter: e.target.value.trim() ? e.target.value : undefined,
                }))
              }
              placeholder="如 01 开场（可选）"
              className="h-8 text-xs"
            />
          </div>
          <div className="col-span-2 space-y-1">
            <div className="flex items-center justify-between">
              <Label htmlFor={`targetdur-${scene.id}`} className="text-xs">
                目标时长 (ms)
              </Label>
              {sceneEstimate && (
                <span className="font-mono text-[10px] text-muted-foreground">
                  预估 {sceneEstimate.durationSec}s
                </span>
              )}
            </div>
            <Input
              id={`targetdur-${scene.id}`}
              type="number"
              min={500}
              max={60000}
              step={500}
              value={scene.targetDurationMs ?? ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const val =
                  raw === ""
                    ? undefined
                    : Math.max(500, Math.min(60000, Number.parseInt(raw, 10) || 500));
                updateScene(scene.id, (prev) => ({
                  ...prev,
                  targetDurationMs: val,
                }));
              }}
              placeholder="例如 10000"
              className="h-8 font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`hold-${scene.id}`} className="text-xs">
              句后留白 (ms)
            </Label>
            <Input
              id={`hold-${scene.id}`}
              type="number"
              min={0}
              max={15000}
              step={100}
              value={scene.holdAfterMs ?? ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const val = raw === "" ? undefined : Math.max(0, Math.min(15000, Number.parseInt(raw, 10) || 0));
                updateScene(scene.id, (prev) => ({
                  ...prev,
                  holdAfterMs: val,
                }));
              }}
              placeholder="0..15000"
              className="h-8 font-mono text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`mindur-${scene.id}`} className="text-xs">
              最小时长 (ms)
            </Label>
            <Input
              id={`mindur-${scene.id}`}
              type="number"
              min={500}
              max={30000}
              step={100}
              value={scene.minDurationMs ?? ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const val = raw === "" ? undefined : Math.max(500, Math.min(30000, Number.parseInt(raw, 10) || 500));
                updateScene(scene.id, (prev) => ({
                  ...prev,
                  minDurationMs: val,
                }));
              }}
              placeholder="500..30000"
              className="h-8 font-mono text-xs"
            />
          </div>
        </div>

        {/* Scene-type-specific strongly typed form */}
        {scene.type === "cover" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="cover-badge" className="text-xs">
                    顶部胶囊 (badge)
                  </Label>
                  <WeightedBadge value={scene.content.badge} max={20} />
                </div>
                <Input
                  id="cover-badge"
                  value={scene.content.badge ?? ""}
                  aria-invalid={weightedLength(scene.content.badge ?? "") > 20}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "cover"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              badge: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="KEYNOTE · 技术架构演进"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="cover-eyebrow" className="text-xs">
                    眉题 (eyebrow)
                  </Label>
                  <WeightedBadge value={scene.content.eyebrow} max={16} />
                </div>
                <Input
                  id="cover-eyebrow"
                  value={scene.content.eyebrow ?? ""}
                  aria-invalid={weightedLength(scene.content.eyebrow ?? "") > 16}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "cover"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              eyebrow: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="cover-title" className="text-xs">
                  主标题 *
                </Label>
                <WeightedBadge value={scene.content.title} max={20} />
              </div>
              <Input
                id="cover-title"
                required
                value={scene.content.title}
                aria-invalid={weightedLength(scene.content.title) > 20}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "cover"
                      ? { ...p, content: { ...p.content, title: e.target.value } }
                      : p,
                  )
                }
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="cover-titleAccent" className="text-xs">
                  渐变强调第二行 (titleAccent)
                </Label>
                <WeightedBadge value={scene.content.titleAccent} max={18} />
              </div>
              <Input
                id="cover-titleAccent"
                value={scene.content.titleAccent ?? ""}
                aria-invalid={weightedLength(scene.content.titleAccent ?? "") > 18}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "cover"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            titleAccent: e.target.value || undefined,
                          },
                        }
                      : p,
                  )
                }
                placeholder="可选高亮副主标题行"
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="cover-subtitle" className="text-xs">
                  副标题
                </Label>
                <WeightedBadge value={scene.content.subtitle} max={40} />
              </div>
              <Textarea
                id="cover-subtitle"
                rows={2}
                value={scene.content.subtitle ?? ""}
                aria-invalid={weightedLength(scene.content.subtitle ?? "") > 40}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "cover"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            subtitle: e.target.value || undefined,
                          },
                        }
                      : p,
                  )
                }
                className="text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="cover-author" className="text-xs">
                  作者/演讲者 (author)
                </Label>
                <Input
                  id="cover-author"
                  value={scene.content.author ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "cover"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              author: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="cover-badgeId" className="text-xs">
                  副标题显隐 ID
                </Label>
                <Input
                  id="cover-badgeId"
                  value={scene.content.badgeId ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "cover"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              badgeId: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="cover-event" className="text-xs">
                    活动/场次 (event)
                  </Label>
                  <WeightedBadge value={scene.content.event} max={24} />
                </div>
                <Input
                  id="cover-event"
                  value={scene.content.event ?? ""}
                  aria-invalid={weightedLength(scene.content.event ?? "") > 24}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "cover"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              event: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="InfraCon 2026 · Track A"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="cover-date" className="text-xs">
                    日期 (date)
                  </Label>
                  <WeightedBadge value={scene.content.date} max={16} />
                </div>
                <Input
                  id="cover-date"
                  value={scene.content.date ?? ""}
                  aria-invalid={weightedLength(scene.content.date ?? "") > 16}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "cover"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              date: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="2026.12.11"
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            {/* Right Telemetry Nodes (max 2) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  右侧遥测角标 ({(scene.content.highlights ?? []).length}/2)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={(scene.content.highlights ?? []).length >= 2}
                  onClick={() =>
                    updateScene(scene.id, (p) =>
                      p.type === "cover"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              highlights: [
                                ...(p.content.highlights ?? []),
                                { label: "Metric", value: "< 5 ms" },
                              ],
                            },
                          }
                        : p,
                    )
                  }
                  className="h-6 gap-1 px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  添加角标
                </Button>
              </div>
              {(scene.content.highlights ?? []).map((hl, idx) => (
                <div key={idx} className="grid grid-cols-11 items-center gap-1.5">
                  <Input
                    aria-label={`角标 ${idx + 1} 标签`}
                    value={hl.label}
                    onChange={(e) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "cover") return p;
                        const next = [...(p.content.highlights ?? [])];
                        next[idx] = { ...hl, label: e.target.value };
                        return { ...p, content: { ...p.content, highlights: next } };
                      })
                    }
                    placeholder="Cold Start"
                    className="col-span-5 h-7 font-mono text-[11px]"
                  />
                  <Input
                    aria-label={`角标 ${idx + 1} 数值`}
                    value={hl.value}
                    onChange={(e) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "cover") return p;
                        const next = [...(p.content.highlights ?? [])];
                        next[idx] = { ...hl, value: e.target.value };
                        return { ...p, content: { ...p.content, highlights: next } };
                      })
                    }
                    placeholder="< 4.2 ms"
                    className="col-span-5 h-7 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    aria-label="删除角标"
                    onClick={() =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "cover") return p;
                        const next = (p.content.highlights ?? []).filter((_, i) => i !== idx);
                        return {
                          ...p,
                          content: {
                            ...p.content,
                            highlights: next.length > 0 ? next : undefined,
                          },
                        };
                      })
                    }
                    className="col-span-1 text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-2 border-t border-border/60 pt-2">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="cover-heroLayout" className="text-xs">
                    封面视觉版式
                  </Label>
                  <select
                    id="cover-heroLayout"
                    value={scene.content.heroLayout ?? (scene.content.assetId ? "split-media" : "rings")}
                    onChange={(e) => {
                      const val = e.target.value as "rings" | "split-media" | "bg-scrim";
                      updateScene(scene.id, (p) =>
                        p.type === "cover"
                          ? { ...p, content: { ...p.content, heroLayout: val } }
                          : p,
                      );
                    }}
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="rings">几何雷达装饰 (rings)</option>
                    <option value="split-media">右图主视觉分栏 (split-media)</option>
                    <option value="bg-scrim">全屏海报底图 (bg-scrim)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="cover-assetId" className="text-xs">
                    封面资产 ID (assetId)
                  </Label>
                  <Input
                    id="cover-assetId"
                    value={scene.content.assetId ?? ""}
                    onChange={(e) => {
                      const val = e.target.value.trim() || undefined;
                      updateScene(scene.id, (p) => {
                        if (p.type !== "cover") return p;
                        const nextAssets =
                          val && !(p.assets ?? []).some((a) => a.id === val)
                            ? [
                                ...(p.assets ?? []),
                                {
                                  id: val,
                                  kind: "ai-image" as const,
                                  prompt: "Keynote cover hero visual illustration",
                                  aspectRatio: "16:9" as const,
                                },
                              ]
                            : p.assets;
                        return {
                          ...p,
                          assets: nextAssets,
                          content: { ...p.content, assetId: val },
                        };
                      });
                    }}
                    placeholder="例如 cover_hero"
                    className="h-8 font-mono text-xs"
                  />
                </div>
              </div>
              {scene.content.assetId && (
                <AssetOverridePanel scene={scene} />
              )}
            </div>
          </div>
        )}

        {scene.type === "statement" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="stmt-section" className="text-xs">
                    顶部章节标签 (sectionLabel)
                  </Label>
                  <WeightedBadge value={scene.content.sectionLabel} max={20} />
                </div>
                <Input
                  id="stmt-section"
                  value={scene.content.sectionLabel ?? ""}
                  aria-invalid={weightedLength(scene.content.sectionLabel ?? "") > 20}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "statement"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              sectionLabel: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="01 · 核心设计原则"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="stmt-variant" className="text-xs">
                  版式变体 (variant)
                </Label>
                <select
                  id="stmt-variant"
                  value={scene.content.variant ?? "default"}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "statement"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              variant:
                                e.target.value === "section-divider"
                                  ? "section-divider"
                                  : undefined,
                            },
                          }
                        : p,
                    )
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="default">default 标准金句</option>
                  <option value="section-divider">section-divider 章节转场卡</option>
                </select>
              </div>
              <div className="col-span-2 space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="stmt-eyebrow" className="text-xs">
                    居中胶囊 (eyebrow)
                  </Label>
                  <WeightedBadge value={scene.content.eyebrow} max={18} />
                </div>
                <Input
                  id="stmt-eyebrow"
                  value={scene.content.eyebrow ?? ""}
                  aria-invalid={weightedLength(scene.content.eyebrow ?? "") > 18}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "statement"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              eyebrow: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="stmt-text" className="text-xs">
                  核心金句 * ({scene.content.statement.id})
                </Label>
                <WeightedBadge value={scene.content.statement.text} max={45} />
              </div>
              <Textarea
                id="stmt-text"
                rows={3}
                value={scene.content.statement.text}
                aria-invalid={weightedLength(scene.content.statement.text) > 45}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "statement"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            statement: {
                              ...p.content.statement,
                              text: e.target.value,
                            },
                          },
                        }
                      : p,
                  )
                }
                className="text-xs"
              />
              <div className="space-y-1 pt-1">
                <div className="flex justify-between">
                  <Label htmlFor="stmt-accentText" className="text-[11px]">
                    渐变强调子串 (accentText)
                  </Label>
                  <WeightedBadge value={scene.content.statement.accentText} max={24} />
                </div>
                <Input
                  id="stmt-accentText"
                  value={scene.content.statement.accentText ?? ""}
                  aria-invalid={
                    weightedLength(scene.content.statement.accentText ?? "") > 24
                  }
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "statement"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              statement: {
                                ...p.content.statement,
                                accentText: e.target.value || undefined,
                              },
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="金句内需渐变高亮的子串(可选)"
                  className="h-7 text-[11px]"
                />
              </div>
              <EmphasisEditor
                idPrefix="stmt"
                emphasis={scene.content.statement.emphasis}
                defaultMarkId="stmt_mark"
                onChange={(next) =>
                  updateScene(scene.id, (p) =>
                    p.type === "statement"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            statement: { ...p.content.statement, emphasis: next },
                          },
                        }
                      : p,
                  )
                }
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="stmt-detail" className="text-xs">
                  支撑论据说明 (detail)
                </Label>
                <WeightedBadge value={scene.content.detail} max={55} />
              </div>
              <Textarea
                id="stmt-detail"
                rows={2}
                value={scene.content.detail ?? ""}
                aria-invalid={weightedLength(scene.content.detail ?? "") > 55}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "statement"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            detail: e.target.value || undefined,
                          },
                        }
                      : p,
                  )
                }
                placeholder="分隔线下方辅助阐释文案(可选)"
                className="text-xs"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="stmt-attr" className="text-xs">
                  出处/署名 (attribution)
                </Label>
                <WeightedBadge value={scene.content.attribution} max={30} />
              </div>
              <Input
                id="stmt-attr"
                value={scene.content.attribution ?? ""}
                aria-invalid={weightedLength(scene.content.attribution ?? "") > 30}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "statement"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            attribution: e.target.value || undefined,
                          },
                        }
                      : p,
                  )
                }
                className="h-8 text-xs"
              />
            </div>
          </div>
        )}

        {scene.type === "steps" && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="steps-badge" className="text-xs">
                    徽章 (badge)
                  </Label>
                  <WeightedBadge value={scene.content.badge} max={16} />
                </div>
                <Input
                  id="steps-badge"
                  value={scene.content.badge ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "steps"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              badge: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="Workflow"
                  className="h-8 text-xs"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="steps-title" className="text-xs">
                    页面标题 *
                  </Label>
                  <WeightedBadge value={scene.content.title} max={20} />
                </div>
                <Input
                  id="steps-title"
                  value={scene.content.title}
                  aria-invalid={weightedLength(scene.content.title) > 20}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "steps"
                        ? { ...p, content: { ...p.content, title: e.target.value } }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="steps-subtitle" className="text-xs">
                  副标题 (subtitle)
                </Label>
                <WeightedBadge value={scene.content.subtitle} max={42} />
              </div>
              <Input
                id="steps-subtitle"
                value={scene.content.subtitle ?? ""}
                aria-invalid={weightedLength(scene.content.subtitle ?? "") > 42}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "steps"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            subtitle: e.target.value || undefined,
                          },
                        }
                      : p,
                  )
                }
                placeholder="流程总览副标题(可选)"
                className="h-8 text-xs"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label htmlFor="steps-layout" className="text-xs">
                  排版方向
                </Label>
                <select
                  id="steps-layout"
                  value={scene.content.layout ?? "horizontal"}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "steps"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              layout: e.target.value as "vertical" | "horizontal",
                            },
                          }
                        : p,
                    )
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="horizontal">horizontal 横向卡片(≤4步)</option>
                  <option value="vertical">vertical 纵向列表</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="steps-sum-label" className="text-xs">
                  右上角指标名
                </Label>
                <Input
                  id="steps-sum-label"
                  value={scene.content.summary?.label ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) => {
                      if (p.type !== "steps") return p;
                      const label = e.target.value;
                      const value = p.content.summary?.value ?? "";
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          summary:
                            label || value
                              ? { label: label || "SLA", value: value || "-" }
                              : undefined,
                        },
                      };
                    })
                  }
                  placeholder="TOTAL SLA"
                  className="h-8 font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="steps-sum-val" className="text-xs">
                  右上角指标值
                </Label>
                <Input
                  id="steps-sum-val"
                  value={scene.content.summary?.value ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) => {
                      if (p.type !== "steps") return p;
                      const value = e.target.value;
                      const label = p.content.summary?.label ?? "";
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          summary:
                            label || value
                              ? { label: label || "SLA", value: value || "-" }
                              : undefined,
                        },
                      };
                    })
                  }
                  placeholder="7.8 ms (P99)"
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  步骤条目 ({scene.content.steps.length}/5)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={scene.content.steps.length >= 5}
                  onClick={() =>
                    updateScene(scene.id, (p) => {
                      if (p.type !== "steps") return p;
                      const n = p.content.steps.length + 1;
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          steps: [
                            ...p.content.steps,
                            {
                              id: `step_${n}`,
                              label: `0${n}`,
                              title: `第 ${n} 步`,
                              description: "补充步骤说明",
                            },
                          ],
                        },
                      };
                    })
                  }
                  className="h-7 gap-1 px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  添加步骤
                </Button>
              </div>

              {scene.content.steps.map((step, idx) => (
                <div
                  key={step.id}
                  className="space-y-1.5 rounded-md border border-border bg-background/40 p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-sky-400">
                        {step.id}
                      </span>
                      <label className="flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={Boolean(step.highlighted)}
                          onChange={(e) =>
                            updateScene(scene.id, (p) => {
                              if (p.type !== "steps") return p;
                              const steps = [...p.content.steps];
                              steps[idx] = {
                                ...steps[idx]!,
                                highlighted: e.target.checked || undefined,
                              };
                              return { ...p, content: { ...p.content, steps } };
                            })
                          }
                          className="accent-sky-400"
                        />
                        <span>高亮卡</span>
                      </label>
                    </div>
                    <button
                      type="button"
                      disabled={scene.content.steps.length <= 1}
                      onClick={() =>
                        updateScene(scene.id, (p) =>
                          p.type === "steps"
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  steps: p.content.steps.filter(
                                    (_, i) => i !== idx,
                                  ),
                                },
                              }
                            : p,
                        )
                      }
                      aria-label="删除步骤"
                      className="text-rose-400 hover:text-rose-300 disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    <Input
                      aria-label="步骤编号标签"
                      value={step.label ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "steps") return p;
                          const steps = [...p.content.steps];
                          steps[idx] = {
                            ...steps[idx]!,
                            label: e.target.value || undefined,
                          };
                          return { ...p, content: { ...p.content, steps } };
                        })
                      }
                      placeholder="01"
                      className="h-7 font-mono text-[11px]"
                    />
                    <Input
                      aria-label="步骤角标"
                      value={step.tag ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "steps") return p;
                          const steps = [...p.content.steps];
                          steps[idx] = {
                            ...steps[idx]!,
                            tag: e.target.value || undefined,
                          };
                          return { ...p, content: { ...p.content, steps } };
                        })
                      }
                      placeholder="Core"
                      className="h-7 font-mono text-[11px]"
                    />
                    <div className="col-span-2 flex items-center gap-1">
                      <Input
                        aria-label="步骤标题"
                        value={step.title}
                        aria-invalid={weightedLength(step.title) > 16}
                        onChange={(e) =>
                          updateScene(scene.id, (p) => {
                            if (p.type !== "steps") return p;
                            const steps = [...p.content.steps];
                            steps[idx] = { ...steps[idx]!, title: e.target.value };
                            return { ...p, content: { ...p.content, steps } };
                          })
                        }
                        className="h-7 text-[11px]"
                      />
                      <WeightedBadge value={step.title} max={16} />
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Input
                      aria-label="步骤说明"
                      value={step.description ?? ""}
                      aria-invalid={weightedLength(step.description ?? "") > 32}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "steps") return p;
                          const steps = [...p.content.steps];
                          steps[idx] = {
                            ...steps[idx]!,
                            description: e.target.value || undefined,
                          };
                          return { ...p, content: { ...p.content, steps } };
                        })
                      }
                      placeholder="说明文案"
                      className="h-7 text-[11px]"
                    />
                    <WeightedBadge value={step.description} max={32} />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Input
                      aria-label="底部指标名"
                      value={step.metricLabel ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "steps") return p;
                          const steps = [...p.content.steps];
                          steps[idx] = {
                            ...steps[idx]!,
                            metricLabel: e.target.value || undefined,
                          };
                          return { ...p, content: { ...p.content, steps } };
                        })
                      }
                      placeholder="底部指标名(如 Latency)"
                      className="h-7 font-mono text-[11px]"
                    />
                    <Input
                      aria-label="底部指标值"
                      value={step.metricValue ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "steps") return p;
                          const steps = [...p.content.steps];
                          steps[idx] = {
                            ...steps[idx]!,
                            metricValue: e.target.value || undefined,
                          };
                          return { ...p, content: { ...p.content, steps } };
                        })
                      }
                      placeholder="底部指标值(如 3.2 ms)"
                      className="h-7 font-mono text-[11px]"
                    />
                  </div>
                  <EmphasisEditor
                    idPrefix={`step-${idx}`}
                    emphasis={step.emphasis}
                    defaultMarkId={`${step.id}_mark`}
                    onChange={(next) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "steps") return p;
                        const steps = [...p.content.steps];
                        steps[idx] = { ...steps[idx]!, emphasis: next };
                        return { ...p, content: { ...p.content, steps } };
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {scene.type === "compare" && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="cmp-badge" className="text-xs">
                    徽章 (badge)
                  </Label>
                  <WeightedBadge value={scene.content.badge} max={16} />
                </div>
                <Input
                  id="cmp-badge"
                  value={scene.content.badge ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "compare"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              badge: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="Trade-Off"
                  className="h-8 text-xs"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="cmp-title" className="text-xs">
                    对比标题 *
                  </Label>
                  <WeightedBadge value={scene.content.title} max={20} />
                </div>
                <Input
                  id="cmp-title"
                  value={scene.content.title}
                  aria-invalid={weightedLength(scene.content.title) > 20}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "compare"
                        ? { ...p, content: { ...p.content, title: e.target.value } }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="cmp-subtitle" className="text-xs">
                  副标题 (subtitle)
                </Label>
                <WeightedBadge value={scene.content.subtitle} max={42} />
              </div>
              <Input
                id="cmp-subtitle"
                value={scene.content.subtitle ?? ""}
                aria-invalid={weightedLength(scene.content.subtitle ?? "") > 42}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "compare"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            subtitle: e.target.value || undefined,
                          },
                        }
                      : p,
                  )
                }
                placeholder="对比背景说明(可选)"
                className="h-8 text-xs"
              />
            </div>

            {(["left", "right"] as const).map((side) => {
              const col = scene.content.slots[side];
              return (
                <div
                  key={side}
                  className="space-y-2 rounded-md border border-border bg-background/40 p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      {side === "left" ? "左栏" : "右栏"} ({col.id})
                    </span>
                    <select
                      aria-label={`${side} 栏色调`}
                      value={col.tone ?? "neutral"}
                      onChange={(e) =>
                        updateScene(scene.id, (p) =>
                          p.type === "compare"
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  slots: {
                                    ...p.content.slots,
                                    [side]: {
                                      ...col,
                                      tone: e.target.value as
                                        | "neutral"
                                        | "positive"
                                        | "negative",
                                    },
                                  },
                                },
                              }
                            : p,
                        )
                      }
                      className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
                    >
                      <option value="neutral">neutral</option>
                      <option value="positive">positive</option>
                      <option value="negative">negative</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <Input
                      aria-label={`${side} 栏眉题`}
                      value={col.eyebrow ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) =>
                          p.type === "compare"
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  slots: {
                                    ...p.content.slots,
                                    [side]: {
                                      ...col,
                                      eyebrow: e.target.value || undefined,
                                    },
                                  },
                                },
                              }
                            : p,
                        )
                      }
                      placeholder="Baseline Architecture"
                      className="h-7 font-mono text-[11px]"
                    />
                    <Input
                      aria-label={`${side} 栏角标`}
                      value={col.badge ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) =>
                          p.type === "compare"
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  slots: {
                                    ...p.content.slots,
                                    [side]: {
                                      ...col,
                                      badge: e.target.value || undefined,
                                    },
                                  },
                                },
                              }
                            : p,
                        )
                      }
                      placeholder="LEGACY / RECOMMENDED"
                      className="h-7 font-mono text-[11px]"
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Input
                      aria-label={`${side} 栏标题`}
                      value={col.title}
                      aria-invalid={weightedLength(col.title) > 14}
                      onChange={(e) =>
                        updateScene(scene.id, (p) =>
                          p.type === "compare"
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  slots: {
                                    ...p.content.slots,
                                    [side]: { ...col, title: e.target.value },
                                  },
                                },
                              }
                            : p,
                        )
                      }
                      className="h-7 text-xs"
                    />
                    <WeightedBadge value={col.title} max={14} />
                  </div>

                  {col.items.map((item, idx) => (
                    <div key={idx} className="space-y-1 rounded border border-border/60 p-1.5">
                      <div className="flex items-center gap-1">
                        <Input
                          aria-label={`${side} 条目 ${idx + 1}`}
                          value={item.text}
                          aria-invalid={weightedLength(item.text) > 25}
                          onChange={(e) =>
                            updateScene(scene.id, (p) => {
                              if (p.type !== "compare") return p;
                              const items = [...col.items];
                              items[idx] = { ...items[idx]!, text: e.target.value };
                              return {
                                ...p,
                                content: {
                                  ...p.content,
                                  slots: {
                                    ...p.content.slots,
                                    [side]: { ...col, items },
                                  },
                                },
                              };
                            })
                          }
                          className="h-7 text-[11px]"
                        />
                        <WeightedBadge value={item.text} max={25} />
                        <button
                          type="button"
                          onClick={() =>
                            updateScene(scene.id, (p) =>
                              p.type === "compare"
                                ? {
                                    ...p,
                                    content: {
                                      ...p.content,
                                      slots: {
                                        ...p.content.slots,
                                        [side]: {
                                          ...col,
                                          items: col.items.filter(
                                            (_, i) => i !== idx,
                                          ),
                                        },
                                      },
                                    },
                                  }
                                : p,
                            )
                          }
                          aria-label="删除条目"
                          className="text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        <Input
                          aria-label={`${side} 条目数值 ${idx + 1}`}
                          value={item.value ?? ""}
                          onChange={(e) =>
                            updateScene(scene.id, (p) => {
                              if (p.type !== "compare") return p;
                              const items = [...col.items];
                              items[idx] = {
                                ...items[idx]!,
                                value: e.target.value || undefined,
                              };
                              return {
                                ...p,
                                content: {
                                  ...p.content,
                                  slots: {
                                    ...p.content.slots,
                                    [side]: { ...col, items },
                                  },
                                },
                              };
                            })
                          }
                          placeholder="右对齐数值(可选)"
                          className="h-6 font-mono text-[11px]"
                        />
                        <Input
                          aria-label={`${side} 条目备注 ${idx + 1}`}
                          value={item.valueNote ?? ""}
                          onChange={(e) =>
                            updateScene(scene.id, (p) => {
                              if (p.type !== "compare") return p;
                              const items = [...col.items];
                              items[idx] = {
                                ...items[idx]!,
                                valueNote: e.target.value || undefined,
                              };
                              return {
                                ...p,
                                content: {
                                  ...p.content,
                                  slots: {
                                    ...p.content.slots,
                                    [side]: { ...col, items },
                                  },
                                },
                              };
                            })
                          }
                          placeholder="补充短注(如 (200x))"
                          className="h-6 font-mono text-[11px]"
                        />
                      </div>
                    </div>
                  ))}

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={col.items.length >= 4}
                    onClick={() =>
                      updateScene(scene.id, (p) =>
                        p.type === "compare"
                          ? {
                              ...p,
                              content: {
                                ...p.content,
                                slots: {
                                  ...p.content.slots,
                                  [side]: {
                                    ...col,
                                    items: [
                                      ...col.items,
                                      {
                                        id: `${side}_item_${col.items.length + 1}`,
                                        text: "新增对比要点",
                                      },
                                    ],
                                  },
                                },
                              },
                            }
                          : p,
                      )
                    }
                    className="h-6 gap-1 px-2 text-[11px]"
                  >
                    <Plus className="h-3 w-3" />
                    添加条目 ({col.items.length}/4)
                  </Button>

                  <div className="flex items-center gap-1 pt-1">
                    <Input
                      aria-label={`${side} 栏总结`}
                      value={col.summary ?? ""}
                      aria-invalid={weightedLength(col.summary ?? "") > 36}
                      onChange={(e) =>
                        updateScene(scene.id, (p) =>
                          p.type === "compare"
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  slots: {
                                    ...p.content.slots,
                                    [side]: {
                                      ...col,
                                      summary: e.target.value || undefined,
                                    },
                                  },
                                },
                              }
                            : p,
                        )
                      }
                      placeholder="底部总结条(可选)"
                      className="h-7 text-[11px]"
                    />
                    <WeightedBadge value={col.summary} max={36} />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {scene.type === "code" && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="code-badge" className="text-xs">
                    徽章 (badge)
                  </Label>
                  <WeightedBadge value={scene.content.badge} max={16} />
                </div>
                <Input
                  id="code-badge"
                  value={scene.content.badge ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "code"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              badge: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="Implementation"
                  className="h-8 text-xs"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="code-title" className="text-xs">
                    代码标题 *
                  </Label>
                  <WeightedBadge value={scene.content.title} max={20} />
                </div>
                <Input
                  id="code-title"
                  value={scene.content.title}
                  aria-invalid={weightedLength(scene.content.title) > 20}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "code"
                        ? { ...p, content: { ...p.content, title: e.target.value } }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="code-subtitle" className="text-xs">
                  副标题 (subtitle)
                </Label>
                <WeightedBadge value={scene.content.subtitle} max={42} />
              </div>
              <Input
                id="code-subtitle"
                value={scene.content.subtitle ?? ""}
                aria-invalid={weightedLength(scene.content.subtitle ?? "") > 42}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "code"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            subtitle: e.target.value || undefined,
                          },
                        }
                      : p,
                  )
                }
                placeholder="代码说明副标题(可选)"
                className="h-8 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="code-lang" className="text-xs">
                  语言
                </Label>
                <select
                  id="code-lang"
                  value={scene.content.language}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "code"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              language: e.target.value as CodeLanguage,
                            },
                          }
                        : p,
                    )
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  {[
                    "typescript",
                    "javascript",
                    "python",
                    "go",
                    "rust",
                    "sql",
                    "bash",
                    "json",
                    "yaml",
                  ].map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="code-file" className="text-xs">
                  文件名
                </Label>
                <Input
                  id="code-file"
                  value={scene.content.filename ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "code"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              filename: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="code-body" className="text-xs">
                  代码内容 (≤16行, 每行≤72字符)
                </Label>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {scene.content.code.split(/\r?\n/).length}/16 行
                </span>
              </div>
              <Textarea
                id="code-body"
                rows={7}
                value={scene.content.code}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "code"
                      ? { ...p, content: { ...p.content, code: e.target.value } }
                      : p,
                  )
                }
                className="font-mono text-[11px]"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  代码聚光灯区间 ({scene.content.highlights.length})
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    updateScene(scene.id, (p) =>
                      p.type === "code"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              highlights: [
                                ...p.content.highlights,
                                {
                                  id: `hl_${p.content.highlights.length + 1}`,
                                  lines: [1, 1],
                                  label: "代码注解",
                                },
                              ],
                            },
                          }
                        : p,
                    )
                  }
                  className="h-6 gap-1 px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  添加区间
                </Button>
              </div>
              {scene.content.highlights.map((hl, idx) => (
                <div
                  key={hl.id}
                  className="space-y-1.5 rounded border border-border bg-background/40 p-2"
                >
                  <div className="grid grid-cols-12 items-center gap-1.5">
                    <span className="col-span-3 truncate font-mono text-[11px] text-sky-400">
                      {hl.id}
                    </span>
                    <Input
                      type="number"
                      min={1}
                      aria-label="起始行"
                      value={hl.lines[0]}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "code") return p;
                          const hls = [...p.content.highlights];
                          hls[idx] = {
                            ...hl,
                            lines: [Math.max(1, Number(e.target.value) || 1), hl.lines[1]],
                          };
                          return { ...p, content: { ...p.content, highlights: hls } };
                        })
                      }
                      className="col-span-2 h-7 text-[11px]"
                    />
                    <Input
                      type="number"
                      min={1}
                      aria-label="结束行"
                      value={hl.lines[1]}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "code") return p;
                          const hls = [...p.content.highlights];
                          hls[idx] = {
                            ...hl,
                            lines: [hl.lines[0], Math.max(1, Number(e.target.value) || 1)],
                          };
                          return { ...p, content: { ...p.content, highlights: hls } };
                        })
                      }
                      className="col-span-2 h-7 text-[11px]"
                    />
                    <Input
                      aria-label="注解标题"
                      value={hl.label ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "code") return p;
                          const hls = [...p.content.highlights];
                          hls[idx] = { ...hl, label: e.target.value || undefined };
                          return { ...p, content: { ...p.content, highlights: hls } };
                        })
                      }
                      placeholder="注解标题"
                      className="col-span-4 h-7 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateScene(scene.id, (p) =>
                          p.type === "code"
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  highlights: p.content.highlights.filter(
                                    (_, i) => i !== idx,
                                  ),
                                },
                              }
                            : p,
                        )
                      }
                      aria-label="删除区间"
                      className="col-span-1 text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Input
                      aria-label="右侧卡角标"
                      value={hl.tag ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "code") return p;
                          const hls = [...p.content.highlights];
                          hls[idx] = { ...hl, tag: e.target.value || undefined };
                          return { ...p, content: { ...p.content, highlights: hls } };
                        })
                      }
                      placeholder="角标(如 STREAMING)"
                      className="h-6 font-mono text-[11px]"
                    />
                    <Input
                      aria-label="右侧卡指标"
                      value={hl.metric ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "code") return p;
                          const hls = [...p.content.highlights];
                          hls[idx] = { ...hl, metric: e.target.value || undefined };
                          return { ...p, content: { ...p.content, highlights: hls } };
                        })
                      }
                      placeholder="指标(如 3.2 ms)"
                      className="h-6 font-mono text-[11px]"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <Input
                      aria-label="详细解释"
                      value={hl.description ?? ""}
                      aria-invalid={weightedLength(hl.description ?? "") > 52}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "code") return p;
                          const hls = [...p.content.highlights];
                          hls[idx] = {
                            ...hl,
                            description: e.target.value || undefined,
                          };
                          return { ...p, content: { ...p.content, highlights: hls } };
                        })
                      }
                      placeholder="右侧讲解卡片详细说明(可选)"
                      className="h-7 text-[11px]"
                    />
                    <WeightedBadge value={hl.description} max={52} />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="code-fn-label" className="text-xs">
                  右栏底注左文 (footerNote)
                </Label>
                <Input
                  id="code-fn-label"
                  value={scene.content.footerNote?.label ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) => {
                      if (p.type !== "code") return p;
                      const label = e.target.value;
                      const value = p.content.footerNote?.value ?? "";
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          footerNote:
                            label || value
                              ? { label: label || "Note", value: value || "-" }
                              : undefined,
                        },
                      };
                    })
                  }
                  placeholder="微任务异步回收沙箱状态"
                  className="h-7 text-[11px]"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="code-fn-val" className="text-xs">
                  右栏底注右值
                </Label>
                <Input
                  id="code-fn-val"
                  value={scene.content.footerNote?.value ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) => {
                      if (p.type !== "code") return p;
                      const value = e.target.value;
                      const label = p.content.footerNote?.label ?? "";
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          footerNote:
                            label || value
                              ? { label: label || "Note", value: value || "-" }
                              : undefined,
                        },
                      };
                    })
                  }
                  placeholder="0 阻塞主线程"
                  className="h-7 font-mono text-[11px]"
                />
              </div>
            </div>
          </div>
        )}

        {scene.type === "metrics" && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="metrics-badge" className="text-xs">
                    徽章 (badge)
                  </Label>
                  <WeightedBadge value={scene.content.badge} max={16} />
                </div>
                <Input
                  id="metrics-badge"
                  value={scene.content.badge ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "metrics"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              badge: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="Benchmark"
                  className="h-8 text-xs"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="metrics-title" className="text-xs">
                    指标标题 *
                  </Label>
                  <WeightedBadge value={scene.content.title} max={20} />
                </div>
                <Input
                  id="metrics-title"
                  value={scene.content.title}
                  aria-invalid={weightedLength(scene.content.title) > 20}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "metrics"
                        ? { ...p, content: { ...p.content, title: e.target.value } }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="metrics-subtitle" className="text-xs">
                  副标题 (subtitle)
                </Label>
                <WeightedBadge value={scene.content.subtitle} max={42} />
              </div>
              <Input
                id="metrics-subtitle"
                value={scene.content.subtitle ?? ""}
                aria-invalid={weightedLength(scene.content.subtitle ?? "") > 42}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "metrics"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            subtitle: e.target.value || undefined,
                          },
                        }
                      : p,
                  )
                }
                placeholder="基准环境说明(可选)"
                className="h-8 text-xs"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  指标卡片 ({scene.content.cards.length}/4)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={scene.content.cards.length >= 4}
                  onClick={() =>
                    updateScene(scene.id, (p) =>
                      p.type === "metrics"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              cards: [
                                ...p.content.cards,
                                {
                                  id: `metric_${p.content.cards.length + 1}`,
                                  label: "新指标",
                                  value: "99",
                                  unit: "%",
                                  trend: "up",
                                },
                              ],
                            },
                          }
                        : p,
                    )
                  }
                  className="h-6 gap-1 px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  添加卡片
                </Button>
              </div>
              {scene.content.cards.map((card, idx) => (
                <div
                  key={card.id}
                  className="space-y-1.5 rounded-md border border-border bg-background/40 p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-sky-400">
                        {card.id}
                      </span>
                      <label className="flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={Boolean(card.highlighted)}
                          onChange={(e) =>
                            updateScene(scene.id, (p) => {
                              if (p.type !== "metrics") return p;
                              const cards = [...p.content.cards];
                              cards[idx] = {
                                ...card,
                                highlighted: e.target.checked || undefined,
                              };
                              return { ...p, content: { ...p.content, cards } };
                            })
                          }
                          className="accent-sky-400"
                        />
                        <span>高亮卡</span>
                      </label>
                      <label className="flex cursor-pointer items-center gap-1 text-[11px] text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={card.animateValue !== false}
                          onChange={(e) =>
                            updateScene(scene.id, (p) => {
                              if (p.type !== "metrics") return p;
                              const cards = [...p.content.cards];
                              cards[idx] = {
                                ...card,
                                animateValue: e.target.checked ? undefined : false,
                              };
                              return { ...p, content: { ...p.content, cards } };
                            })
                          }
                          className="accent-sky-400"
                        />
                        <span>数字滚动</span>
                      </label>
                    </div>
                    <button
                      type="button"
                      disabled={scene.content.cards.length <= 2}
                      onClick={() =>
                        updateScene(scene.id, (p) =>
                          p.type === "metrics"
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  cards: p.content.cards.filter((_, i) => i !== idx),
                                },
                              }
                            : p,
                        )
                      }
                      aria-label="删除卡片"
                      className="text-rose-400 disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Input
                      aria-label="卡片眉题"
                      value={card.eyebrow ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "metrics") return p;
                          const cards = [...p.content.cards];
                          cards[idx] = {
                            ...card,
                            eyebrow: e.target.value || undefined,
                          };
                          return { ...p, content: { ...p.content, cards } };
                        })
                      }
                      placeholder="眉题(如 COLD START P99)"
                      className="h-7 font-mono text-[11px]"
                    />
                    <select
                      aria-label="卡片主色"
                      value={card.accent ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "metrics") return p;
                          const cards = [...p.content.cards];
                          cards[idx] = {
                            ...card,
                            accent: (e.target.value || undefined) as
                              | "primary"
                              | "secondary"
                              | "positive"
                              | "negative"
                              | undefined,
                          };
                          return { ...p, content: { ...p.content, cards } };
                        })
                      }
                      className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
                    >
                      <option value="">自动配色</option>
                      <option value="primary">primary 青蓝</option>
                      <option value="secondary">secondary 靛紫</option>
                      <option value="positive">positive 正向</option>
                      <option value="negative">negative 警示/负向</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div className="flex items-center gap-1">
                      <Input
                        aria-label="指标名"
                        value={card.label}
                        aria-invalid={weightedLength(card.label) > 14}
                        onChange={(e) =>
                          updateScene(scene.id, (p) => {
                            if (p.type !== "metrics") return p;
                            const cards = [...p.content.cards];
                            cards[idx] = { ...card, label: e.target.value };
                            return { ...p, content: { ...p.content, cards } };
                          })
                        }
                        className="h-7 text-[11px]"
                      />
                      <WeightedBadge value={card.label} max={14} />
                    </div>
                    <div className="flex items-center gap-1">
                      <Input
                        aria-label="指标数值"
                        value={card.value}
                        aria-invalid={weightedLength(card.value) > 12}
                        onChange={(e) =>
                          updateScene(scene.id, (p) => {
                            if (p.type !== "metrics") return p;
                            const cards = [...p.content.cards];
                            cards[idx] = { ...card, value: e.target.value };
                            return { ...p, content: { ...p.content, cards } };
                          })
                        }
                        className="h-7 font-mono text-[11px]"
                      />
                      <WeightedBadge value={card.value} max={12} />
                    </div>
                    <Input
                      aria-label="单位"
                      value={card.unit ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "metrics") return p;
                          const cards = [...p.content.cards];
                          cards[idx] = {
                            ...card,
                            unit: e.target.value || undefined,
                          };
                          return { ...p, content: { ...p.content, cards } };
                        })
                      }
                      placeholder="单位(ms / k/s / %)"
                      className="h-7 font-mono text-[11px]"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <Input
                      aria-label="趋势变化"
                      value={card.delta ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "metrics") return p;
                          const cards = [...p.content.cards];
                          cards[idx] = {
                            ...card,
                            delta: e.target.value || undefined,
                          };
                          return { ...p, content: { ...p.content, cards } };
                        })
                      }
                      placeholder="+18% YoY"
                      className="h-7 text-[11px]"
                    />
                    <select
                      aria-label="趋势方向"
                      value={card.trend ?? "up"}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "metrics") return p;
                          const cards = [...p.content.cards];
                          cards[idx] = {
                            ...card,
                            trend: e.target.value as "up" | "down" | "flat",
                          };
                          return { ...p, content: { ...p.content, cards } };
                        })
                      }
                      className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
                    >
                      <option value="up">up ↑</option>
                      <option value="down">down ↓</option>
                      <option value="flat">flat ●</option>
                    </select>
                    <Input
                      aria-label="指标说明"
                      value={card.caption ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "metrics") return p;
                          const cards = [...p.content.cards];
                          cards[idx] = {
                            ...card,
                            caption: e.target.value || undefined,
                          };
                          return { ...p, content: { ...p.content, cards } };
                        })
                      }
                      placeholder="说明文案"
                      className="h-7 text-[11px]"
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Bottom benchmark context strip */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  底部环境参数条 ({(scene.content.contextItems ?? []).length}/4)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={(scene.content.contextItems ?? []).length >= 4}
                  onClick={() =>
                    updateScene(scene.id, (p) =>
                      p.type === "metrics"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              contextItems: [
                                ...(p.content.contextItems ?? []),
                                { label: "CLUSTER", value: "64 vCPU · 128GB" },
                              ],
                            },
                          }
                        : p,
                    )
                  }
                  className="h-6 gap-1 px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  添加参数
                </Button>
              </div>
              {(scene.content.contextItems ?? []).map((item, idx) => (
                <div key={idx} className="grid grid-cols-11 items-center gap-1.5">
                  <Input
                    aria-label={`参数 ${idx + 1} 名`}
                    value={item.label}
                    onChange={(e) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "metrics") return p;
                        const next = [...(p.content.contextItems ?? [])];
                        next[idx] = { ...item, label: e.target.value };
                        return { ...p, content: { ...p.content, contextItems: next } };
                      })
                    }
                    className="col-span-4 h-7 font-mono text-[11px]"
                  />
                  <Input
                    aria-label={`参数 ${idx + 1} 值`}
                    value={item.value}
                    onChange={(e) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "metrics") return p;
                        const next = [...(p.content.contextItems ?? [])];
                        next[idx] = { ...item, value: e.target.value };
                        return { ...p, content: { ...p.content, contextItems: next } };
                      })
                    }
                    className="col-span-6 h-7 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    aria-label="删除参数"
                    onClick={() =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "metrics") return p;
                        const next = (p.content.contextItems ?? []).filter((_, i) => i !== idx);
                        return {
                          ...p,
                          content: {
                            ...p.content,
                            contextItems: next.length > 0 ? next : undefined,
                          },
                        };
                      })
                    }
                    className="col-span-1 text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {scene.type === "media" && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="media-badge" className="text-xs">
                    徽章 (badge)
                  </Label>
                  <WeightedBadge value={scene.content.badge} max={16} />
                </div>
                <Input
                  id="media-badge"
                  value={scene.content.badge ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "media"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              badge: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="Topology"
                  className="h-8 text-xs"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="media-title" className="text-xs">
                    图文标题 *
                  </Label>
                  <WeightedBadge value={scene.content.title} max={20} />
                </div>
                <Input
                  id="media-title"
                  value={scene.content.title}
                  aria-invalid={weightedLength(scene.content.title) > 20}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "media"
                        ? { ...p, content: { ...p.content, title: e.target.value } }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="media-titleAccent" className="text-xs">
                    高亮标题第二行 (titleAccent)
                  </Label>
                  <WeightedBadge value={scene.content.titleAccent} max={16} />
                </div>
                <Input
                  id="media-titleAccent"
                  value={scene.content.titleAccent ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "media"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              titleAccent: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="可选青色高亮尾行"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="media-layout" className="text-xs">
                  版式
                </Label>
                <select
                  id="media-layout"
                  value={scene.content.layout}
                  onChange={(e) => {
                    const nextLayout = e.target.value as
                      | "split-left-text"
                      | "split-right-text"
                      | "hero-media"
                      | "dual-media";
                    updateScene(scene.id, (p) => {
                      if (p.type !== "media") return p;
                      if (nextLayout === "dual-media") {
                        const secId =
                          p.content.secondaryAssetId ?? "media_secondary";
                        const hasSec = (p.assets ?? []).some(
                          (a) => a.id === secId,
                        );
                        return {
                          ...p,
                          assets: hasSec
                            ? p.assets
                            : [
                                ...(p.assets ?? []),
                                {
                                  id: secId,
                                  kind: "ai-image" as const,
                                  prompt: "Comparison secondary visual illustration",
                                  aspectRatio: "16:9" as const,
                                },
                              ],
                          content: {
                            ...p.content,
                            layout: nextLayout,
                            secondaryAssetId: secId,
                          },
                        };
                      }
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          layout: nextLayout,
                        },
                      };
                    });
                  }}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="split-left-text">左文右图</option>
                  <option value="split-right-text">左图右文</option>
                  <option value="hero-media">大图置顶</option>
                  <option value="dual-media">双图并排对比</option>
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="media-subtitle" className="text-xs">
                  导语简介 (subtitle)
                </Label>
                <WeightedBadge value={scene.content.subtitle} max={48} />
              </div>
              <Textarea
                id="media-subtitle"
                rows={2}
                value={scene.content.subtitle ?? ""}
                aria-invalid={weightedLength(scene.content.subtitle ?? "") > 48}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "media"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            subtitle: e.target.value || undefined,
                          },
                        }
                      : p,
                  )
                }
                placeholder="图文导语说明(可选)"
                className="text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="media-caption" className="text-xs">
                    图注 (caption)
                  </Label>
                  <WeightedBadge value={scene.content.caption} max={28} />
                </div>
                <Input
                  id="media-caption"
                  value={scene.content.caption ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "media"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              caption: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="media-captionTag" className="text-xs">
                    图注右角标 (captionTag)
                  </Label>
                  <WeightedBadge value={scene.content.captionTag} max={24} />
                </div>
                <Input
                  id="media-captionTag"
                  value={scene.content.captionTag ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "media"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              captionTag: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="CONTROL PLANE ⇄ EDGE"
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  解说要点 ({scene.content.points.length}/6)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={scene.content.points.length >= 6}
                  onClick={() =>
                    updateScene(scene.id, (p) =>
                      p.type === "media"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              points: [
                                ...p.content.points,
                                {
                                  id: `pt_${p.content.points.length + 1}`,
                                  badge: String.fromCharCode(65 + p.content.points.length),
                                  title: "新要点标题",
                                  text: "新增要点说明",
                                },
                              ],
                            },
                          }
                        : p,
                    )
                  }
                  className="h-6 gap-1 px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  添加要点
                </Button>
              </div>
              {scene.content.points.map((pt, idx) => (
                <div key={pt.id} className="space-y-1 rounded border border-border/60 p-2">
                  <div className="grid grid-cols-12 items-center gap-1.5">
                    <span className="col-span-2 truncate font-mono text-[11px] text-sky-400">
                      {pt.id}
                    </span>
                    <Input
                      aria-label={`要点徽章 ${idx + 1}`}
                      value={pt.badge ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "media") return p;
                          const pts = [...p.content.points];
                          pts[idx] = { ...pt, badge: e.target.value || undefined };
                          return { ...p, content: { ...p.content, points: pts } };
                        })
                      }
                      placeholder={String.fromCharCode(65 + idx)}
                      className="col-span-2 h-7 text-center font-mono text-[11px]"
                    />
                    <Input
                      aria-label={`要点标题 ${idx + 1}`}
                      value={pt.title ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "media") return p;
                          const pts = [...p.content.points];
                          pts[idx] = { ...pt, title: e.target.value || undefined };
                          return { ...p, content: { ...p.content, points: pts } };
                        })
                      }
                      placeholder="要点标题(可选)"
                      className="col-span-7 h-7 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateScene(scene.id, (p) =>
                          p.type === "media"
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  points: p.content.points.filter(
                                    (_, i) => i !== idx,
                                  ),
                                },
                              }
                            : p,
                        )
                      }
                      aria-label="删除要点"
                      className="col-span-1 text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      aria-label={`要点 ${idx + 1}`}
                      value={pt.text}
                      aria-invalid={weightedLength(pt.text) > 26}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "media") return p;
                          const pts = [...p.content.points];
                          pts[idx] = { ...pt, text: e.target.value };
                          return { ...p, content: { ...p.content, points: pts } };
                        })
                      }
                      className="h-7 text-[11px]"
                    />
                    <WeightedBadge value={pt.text} max={26} />
                  </div>
                </div>
              ))}
            </div>

            <AssetOverridePanel
              scene={scene}
              panelTitle={
                scene.content.layout === "dual-media"
                  ? "主图资产 (左/上)"
                  : undefined
              }
            />

            {scene.content.layout === "dual-media" &&
              scene.content.secondaryAssetId && (
                <div className="space-y-2 rounded-md border border-border/70 bg-background/30 p-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <Label htmlFor="media-sec-caption" className="text-xs">
                          副图图注 (secondaryCaption)
                        </Label>
                        <WeightedBadge
                          value={scene.content.secondaryCaption}
                          max={28}
                        />
                      </div>
                      <Input
                        id="media-sec-caption"
                        value={scene.content.secondaryCaption ?? ""}
                        onChange={(e) =>
                          updateScene(scene.id, (p) =>
                            p.type === "media"
                              ? {
                                  ...p,
                                  content: {
                                    ...p.content,
                                    secondaryCaption:
                                      e.target.value || undefined,
                                  },
                                }
                              : p,
                          )
                        }
                        placeholder="右侧/下方图片说明"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between">
                        <Label htmlFor="media-sec-tag" className="text-xs">
                          副图角标 (secondaryCaptionTag)
                        </Label>
                        <WeightedBadge
                          value={scene.content.secondaryCaptionTag}
                          max={24}
                        />
                      </div>
                      <Input
                        id="media-sec-tag"
                        value={scene.content.secondaryCaptionTag ?? ""}
                        onChange={(e) =>
                          updateScene(scene.id, (p) =>
                            p.type === "media"
                              ? {
                                  ...p,
                                  content: {
                                    ...p.content,
                                    secondaryCaptionTag:
                                      e.target.value || undefined,
                                  },
                                }
                              : p,
                          )
                        }
                        placeholder="右侧对比标签(可选)"
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                  </div>
                  <AssetOverridePanel
                    scene={scene}
                    assetIdOverride={scene.content.secondaryAssetId}
                    panelTitle="副图资产 (右/下)"
                  />
                </div>
              )}
          </div>
        )}

        {scene.type === "chart" && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="chart-badge" className="text-xs">
                    徽章 (badge)
                  </Label>
                  <WeightedBadge value={scene.content.badge} max={16} />
                </div>
                <Input
                  id="chart-badge"
                  value={scene.content.badge ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "chart"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              badge: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="Data Chart"
                  className="h-8 text-xs"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="chart-title" className="text-xs">
                    图表标题 *
                  </Label>
                  <WeightedBadge value={scene.content.title} max={20} />
                </div>
                <Input
                  id="chart-title"
                  value={scene.content.title}
                  aria-invalid={weightedLength(scene.content.title) > 20}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "chart"
                        ? { ...p, content: { ...p.content, title: e.target.value } }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="chart-subtitle" className="text-xs">
                  副标题 (subtitle)
                </Label>
                <WeightedBadge value={scene.content.subtitle} max={42} />
              </div>
              <Input
                id="chart-subtitle"
                value={scene.content.subtitle ?? ""}
                aria-invalid={weightedLength(scene.content.subtitle ?? "") > 42}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "chart"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            subtitle: e.target.value || undefined,
                          },
                        }
                      : p,
                  )
                }
                placeholder="图表结论或指标口径说明(可选)"
                className="h-8 text-xs"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label htmlFor="chart-type" className="text-xs">
                  图表类型
                </Label>
                <select
                  id="chart-type"
                  value={scene.content.chartType}
                  onChange={(e) => {
                    const nextType = e.target.value as ChartType;
                    updateScene(scene.id, (p) => {
                      if (p.type !== "chart") return p;
                      const singleSeries =
                        nextType === "pie" || nextType === "funnel";
                      let nextSeries = singleSeries
                        ? [p.content.series[0] ?? { id: "ser_1", name: "数值", tone: "primary" as const }]
                        : [...p.content.series];
                      if (nextType === "diverging-bar" && nextSeries.length > 2) {
                        nextSeries = nextSeries.slice(0, 2);
                      }
                      if (nextType === "combo" && nextSeries.length < 2) {
                        nextSeries.push({
                          id: "ser_line",
                          name: "折线指标",
                          tone: "secondary",
                          renderAs: "line",
                          yAxis: "right",
                        });
                      }
                      let nextData = p.content.data.map((d) => ({
                        ...d,
                        values: singleSeries
                          ? [Math.max(0, d.values[0] ?? 0)]
                          : nextSeries.map((_, i) => d.values[i] ?? 0),
                      }));
                      if (nextType === "pie" || nextType === "funnel") {
                        nextData = nextData.slice(0, 6);
                      } else if (
                        nextType === "bar" ||
                        nextType === "diverging-bar"
                      ) {
                        nextData = nextData.slice(0, 15);
                      } else if (nextType === "combo") {
                        nextData = nextData.slice(0, 24);
                      }
                      if (nextType === "funnel") {
                        while (nextData.length < 3) {
                          const idx = nextData.length + 1;
                          nextData.push({
                            id: `d_${idx}`,
                            label: `阶段 ${idx}`,
                            values: [Math.max(10, 100 - idx * 25)],
                          });
                        }
                      }
                      const keepColorBySign =
                        (nextType === "bar" && nextSeries.length === 1) ||
                        nextType === "diverging-bar";
                      const keepEvents =
                        nextType === "bar" ||
                        nextType === "line" ||
                        nextType === "combo";
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          chartType: nextType,
                          ...(!keepColorBySign ? { colorBySign: undefined } : {}),
                          ...(!keepEvents ? { events: undefined } : {}),
                          ...(nextType !== "combo"
                            ? {
                                secondaryUnit: undefined,
                                secondaryScaleType: undefined,
                                secondaryValueFormat: undefined,
                              }
                            : {}),
                          series: nextSeries,
                          data: nextData,
                        },
                      };
                    });
                  }}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="bar">bar 柱状图</option>
                  <option value="line">line 折线图</option>
                  <option value="diverging-bar">diverging-bar 正负镜像图</option>
                  <option value="combo">combo 双轴组合图</option>
                  <option value="pie">pie 饼环图</option>
                  <option value="funnel">funnel 漏斗图</option>
                </select>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="chart-unit" className="text-xs">
                    单位 (unit)
                  </Label>
                  <WeightedBadge value={scene.content.unit} max={8} />
                </div>
                <Input
                  id="chart-unit"
                  value={scene.content.unit ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "chart"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              unit: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="% / ms / 万"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="chart-source" className="text-xs">
                    来源备注
                  </Label>
                  <WeightedBadge value={scene.content.sourceNote} max={24} />
                </div>
                <Input
                  id="chart-source"
                  value={scene.content.sourceNote ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "chart"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              sourceNote: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="数据来源说明(可选)"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            {(scene.content.chartType === "bar" ||
              scene.content.chartType === "line" ||
              scene.content.chartType === "diverging-bar" ||
              scene.content.chartType === "combo") && (
              <div className="grid grid-cols-2 gap-2 rounded-md border border-border/70 bg-background/40 p-2.5">
                <div className="space-y-1">
                  <Label htmlFor="chart-scale" className="text-xs">
                    坐标轴尺度 (scaleType)
                  </Label>
                  <select
                    id="chart-scale"
                    value={scene.content.scaleType ?? "linear"}
                    onChange={(e) =>
                      updateScene(scene.id, (p) =>
                        p.type === "chart"
                          ? {
                              ...p,
                              content: {
                                ...p.content,
                                scaleType: e.target.value as ChartScaleType,
                              },
                            }
                          : p,
                      )
                    }
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="linear">linear 线性轴</option>
                    <option value="log">log 对数轴</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="chart-format" className="text-xs">
                    数值格式 (valueFormat)
                  </Label>
                  <select
                    id="chart-format"
                    value={scene.content.valueFormat ?? "auto"}
                    onChange={(e) =>
                      updateScene(scene.id, (p) =>
                        p.type === "chart"
                          ? {
                              ...p,
                              content: {
                                ...p.content,
                                valueFormat: e.target.value as ChartValueFormat,
                              },
                            }
                          : p,
                      )
                    }
                    className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="auto">auto 自动</option>
                    <option value="raw">raw 原值</option>
                    <option value="compact">compact (K/M/B)</option>
                    <option value="percent">percent (%)</option>
                    <option value="wan">wan (万)</option>
                    <option value="yi">yi (亿/万)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="chart-ref-val" className="text-xs">
                    基准线数值 (可选)
                  </Label>
                  <Input
                    id="chart-ref-val"
                    type="number"
                    step="any"
                    value={scene.content.referenceLine?.value ?? ""}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      updateScene(scene.id, (p) => {
                        if (p.type !== "chart") return p;
                        if (raw === "") {
                          return {
                            ...p,
                            content: { ...p.content, referenceLine: undefined },
                          };
                        }
                        const num = Number(raw);
                        if (!Number.isFinite(num)) return p;
                        return {
                          ...p,
                          content: {
                            ...p.content,
                            referenceLine: {
                              ...(p.content.referenceLine ?? { tone: "positive" }),
                              value: num,
                            },
                          },
                        };
                      });
                    }}
                    placeholder="如 100"
                    className="h-8 font-mono text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="space-y-1">
                    <Label htmlFor="chart-ref-label" className="text-xs">
                      基准线标签
                    </Label>
                    <Input
                      id="chart-ref-label"
                      disabled={!scene.content.referenceLine}
                      value={scene.content.referenceLine?.label ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) =>
                          p.type === "chart" && p.content.referenceLine
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  referenceLine: {
                                    ...p.content.referenceLine,
                                    label: e.target.value || undefined,
                                  },
                                },
                              }
                            : p,
                        )
                      }
                      placeholder="SLA 阈值"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="chart-ref-tone" className="text-xs">
                      颜色
                    </Label>
                    <select
                      id="chart-ref-tone"
                      disabled={!scene.content.referenceLine}
                      value={scene.content.referenceLine?.tone ?? "primary"}
                      onChange={(e) =>
                        updateScene(scene.id, (p) =>
                          p.type === "chart" && p.content.referenceLine
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  referenceLine: {
                                    ...p.content.referenceLine,
                                    tone: e.target.value as ChartReferenceLineTone,
                                  },
                                },
                              }
                            : p,
                        )
                      }
                      className="h-8 w-full rounded-md border border-input bg-background px-1.5 text-xs"
                    >
                      <option value="primary">primary</option>
                      <option value="positive">positive</option>
                      <option value="secondary">secondary</option>
                      <option value="negative">negative</option>
                    </select>
                  </div>
                </div>
                {((scene.content.chartType === "bar" &&
                  scene.content.series.length === 1) ||
                  scene.content.chartType === "diverging-bar") && (
                  <label className="col-span-2 flex cursor-pointer items-center gap-1.5 pt-0.5 text-[11px] text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={Boolean(scene.content.colorBySign)}
                      onChange={(e) =>
                        updateScene(scene.id, (p) =>
                          p.type === "chart"
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  colorBySign: e.target.checked || undefined,
                                },
                              }
                            : p,
                        )
                      }
                      className="accent-sky-400"
                    />
                    <span>按数值正负自动着色 (colorBySign · 跟随红涨绿跌设置)</span>
                  </label>
                )}
                {(scene.content.chartType === "line" ||
                  scene.content.chartType === "combo") && (
                  <div className="col-span-2 grid grid-cols-2 gap-2 pt-1">
                    <div className="space-y-1">
                      <Label htmlFor="chart-draw-ms" className="text-[11px]">
                        画线推进时长 ms (可选, 300..30000)
                      </Label>
                      <Input
                        id="chart-draw-ms"
                        type="number"
                        step="100"
                        min="300"
                        max="30000"
                        value={scene.content.drawDurationMs ?? ""}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          updateScene(scene.id, (p) => {
                            if (p.type !== "chart") return p;
                            if (!raw) {
                              return {
                                ...p,
                                content: { ...p.content, drawDurationMs: undefined },
                              };
                            }
                            const n = Math.round(Number(raw));
                            if (!Number.isFinite(n)) return p;
                            return {
                              ...p,
                              content: {
                                ...p.content,
                                drawDurationMs: Math.max(300, Math.min(30000, n)),
                              },
                            };
                          });
                        }}
                        placeholder="自动节奏"
                        className="h-7 font-mono text-[11px]"
                      />
                    </div>
                    {scene.content.chartType === "combo" && (
                      <div className="space-y-1">
                        <div className="flex justify-between">
                          <Label htmlFor="chart-sec-unit" className="text-[11px]">
                            右轴单位 (secondaryUnit)
                          </Label>
                          <WeightedBadge value={scene.content.secondaryUnit} max={8} />
                        </div>
                        <Input
                          id="chart-sec-unit"
                          value={scene.content.secondaryUnit ?? ""}
                          onChange={(e) =>
                            updateScene(scene.id, (p) =>
                              p.type === "chart"
                                ? {
                                    ...p,
                                    content: {
                                      ...p.content,
                                      secondaryUnit: e.target.value || undefined,
                                    },
                                  }
                                : p,
                            )
                          }
                          placeholder="如 点 / %"
                          className="h-7 text-[11px]"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Series Editor */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  数据系列 ({scene.content.series.length}/
                  {scene.content.chartType === "pie" ||
                  scene.content.chartType === "funnel"
                    ? 1
                    : scene.content.chartType === "diverging-bar"
                      ? 2
                      : 3}
                  )
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    scene.content.chartType === "pie" ||
                    scene.content.chartType === "funnel" ||
                    (scene.content.chartType === "diverging-bar" &&
                      scene.content.series.length >= 2) ||
                    scene.content.series.length >= 3
                  }
                  onClick={() =>
                    updateScene(scene.id, (p) => {
                      if (p.type !== "chart") return p;
                      const n = p.content.series.length + 1;
                      const tones: ChartSeriesTone[] = [
                        "primary",
                        "secondary",
                        "positive",
                      ];
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          colorBySign: undefined,
                          series: [
                            ...p.content.series,
                            {
                              id: `ser_${n}`,
                              name: `系列 ${n}`,
                              tone: tones[(n - 1) % tones.length],
                            },
                          ],
                          data: p.content.data.map((d) => ({
                            ...d,
                            values: [...d.values, 0],
                          })),
                        },
                      };
                    })
                  }
                  className="h-6 gap-1 px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  添加系列
                </Button>
              </div>
              {scene.content.series.map((ser, sIdx) => (
                <div
                  key={ser.id}
                  className="grid grid-cols-12 items-center gap-1.5 rounded border border-border/60 p-1.5"
                >
                  <span className="col-span-3 truncate font-mono text-[11px] text-sky-400">
                    {ser.id}
                  </span>
                  <Input
                    aria-label={`系列名称 ${sIdx + 1}`}
                    value={ser.name}
                    aria-invalid={weightedLength(ser.name) > 14}
                    onChange={(e) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "chart") return p;
                        const next = [...p.content.series];
                        next[sIdx] = { ...ser, name: e.target.value };
                        return { ...p, content: { ...p.content, series: next } };
                      })
                    }
                    className="col-span-5 h-7 text-[11px]"
                  />
                  <select
                    aria-label={`系列色调 ${sIdx + 1}`}
                    value={ser.tone ?? ""}
                    onChange={(e) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "chart") return p;
                        const next = [...p.content.series];
                        next[sIdx] = {
                          ...ser,
                          tone: (e.target.value || undefined) as
                            | ChartSeriesTone
                            | undefined,
                        };
                        return { ...p, content: { ...p.content, series: next } };
                      })
                    }
                    className="col-span-3 h-7 rounded border border-input bg-background px-1 text-[11px]"
                  >
                    <option value="">默认色调</option>
                    <option value="primary">primary 主色</option>
                    <option value="secondary">secondary 辅色</option>
                    <option value="positive">positive 正向</option>
                    <option value="negative">negative 负向</option>
                  </select>
                  <button
                    type="button"
                    disabled={scene.content.series.length <= 1}
                    onClick={() =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "chart" || p.content.series.length <= 1) {
                          return p;
                        }
                        return {
                          ...p,
                          content: {
                            ...p.content,
                            series: p.content.series.filter((_, i) => i !== sIdx),
                            data: p.content.data.map((d) => ({
                              ...d,
                              values: d.values.filter((_, i) => i !== sIdx),
                            })),
                          },
                        };
                      })
                    }
                    aria-label="删除系列"
                    className="col-span-1 text-rose-400 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  {scene.content.chartType === "combo" && (
                    <div className="col-span-12 flex items-center gap-1.5 pt-1">
                      <select
                        aria-label={`系列形态 ${sIdx + 1}`}
                        value={ser.renderAs ?? (sIdx === 0 ? "bar" : "line")}
                        onChange={(e) =>
                          updateScene(scene.id, (p) => {
                            if (p.type !== "chart") return p;
                            const next = [...p.content.series];
                            next[sIdx] = {
                              ...ser,
                              renderAs: e.target.value as ChartSeriesRenderAs,
                            };
                            return { ...p, content: { ...p.content, series: next } };
                          })
                        }
                        className="h-6 rounded border border-input bg-background px-1.5 text-[10px]"
                      >
                        <option value="bar">柱状 bar</option>
                        <option value="line">折线 line</option>
                      </select>
                      <select
                        aria-label={`系列坐标轴 ${sIdx + 1}`}
                        value={ser.yAxis ?? (sIdx === 0 ? "left" : "right")}
                        onChange={(e) =>
                          updateScene(scene.id, (p) => {
                            if (p.type !== "chart") return p;
                            const next = [...p.content.series];
                            next[sIdx] = {
                              ...ser,
                              yAxis: e.target.value as ChartAxisSide,
                            };
                            return { ...p, content: { ...p.content, series: next } };
                          })
                        }
                        className="h-6 rounded border border-input bg-background px-1.5 text-[10px]"
                      >
                        <option value="left">左轴 left</option>
                        <option value="right">右轴 right</option>
                      </select>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Chart Events Editor (bar / line / combo) */}
            {(scene.content.chartType === "bar" ||
              scene.content.chartType === "line" ||
              scene.content.chartType === "combo") && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">
                    关键事件竖线 ({scene.content.events?.length ?? 0}/8)
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={(scene.content.events?.length ?? 0) >= 8}
                    onClick={() =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "chart") return p;
                        const evs = p.content.events ?? [];
                        const n = evs.length + 1;
                        return {
                          ...p,
                          content: {
                            ...p.content,
                            events: [
                              ...evs,
                              {
                                id: `ev_${n}`,
                                index: Math.min(
                                  Math.max(0, p.content.data.length - 1),
                                  Math.floor(p.content.data.length / 2),
                                ),
                                label: `事件 ${n}`,
                                tone: "negative",
                              },
                            ],
                          },
                        };
                      })
                    }
                    className="h-6 gap-1 px-2 text-[11px]"
                  >
                    <Plus className="h-3 w-3" />
                    添加事件
                  </Button>
                </div>
                {(scene.content.events ?? []).map((ev, eIdx) => (
                  <div
                    key={ev.id}
                    className="grid grid-cols-12 items-center gap-1 rounded border border-border/60 p-1.5"
                  >
                    <span className="col-span-2 truncate font-mono text-[10px] text-amber-300">
                      [mark:{ev.id}]
                    </span>
                    <Input
                      type="number"
                      min={0}
                      max={Math.max(0, scene.content.data.length - 1)}
                      aria-label={`事件索引 ${eIdx + 1}`}
                      value={ev.index}
                      onChange={(e) => {
                        const idxVal = Math.max(
                          0,
                          Math.min(
                            Math.max(0, scene.content.data.length - 1),
                            Math.round(Number(e.target.value) || 0),
                          ),
                        );
                        updateScene(scene.id, (p) => {
                          if (p.type !== "chart") return p;
                          const events = [...(p.content.events ?? [])];
                          events[eIdx] = { ...ev, index: idxVal };
                          return { ...p, content: { ...p.content, events } };
                        });
                      }}
                      className="col-span-2 h-7 font-mono text-[11px]"
                    />
                    <Input
                      aria-label={`事件标签 ${eIdx + 1}`}
                      value={ev.label}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "chart") return p;
                          const events = [...(p.content.events ?? [])];
                          events[eIdx] = { ...ev, label: e.target.value };
                          return { ...p, content: { ...p.content, events } };
                        })
                      }
                      placeholder="5.14 摸顶"
                      className="col-span-4 h-7 text-[11px]"
                    />
                    <select
                      aria-label={`事件色调 ${eIdx + 1}`}
                      value={ev.tone ?? "primary"}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "chart") return p;
                          const events = [...(p.content.events ?? [])];
                          events[eIdx] = {
                            ...ev,
                            tone: e.target.value as ChartReferenceLineTone,
                          };
                          return { ...p, content: { ...p.content, events } };
                        })
                      }
                      className="col-span-3 h-7 rounded border border-input bg-background px-1 text-[10px]"
                    >
                      <option value="primary">primary</option>
                      <option value="secondary">secondary</option>
                      <option value="positive">positive</option>
                      <option value="negative">negative</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        updateScene(scene.id, (p) =>
                          p.type === "chart"
                            ? {
                                ...p,
                                content: {
                                  ...p.content,
                                  events: (p.content.events ?? []).filter(
                                    (_, i) => i !== eIdx,
                                  ),
                                },
                              }
                            : p,
                        )
                      }
                      className="col-span-1 text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Data Rows Editor */}
            {(() => {
              const minRows = scene.content.chartType === "funnel" ? 3 : 2;
              const maxRows =
                scene.content.chartType === "pie" ||
                scene.content.chartType === "funnel"
                  ? 6
                  : scene.content.chartType === "bar" ||
                      scene.content.chartType === "diverging-bar"
                    ? 15
                    : scene.content.chartType === "combo"
                      ? 24
                      : 250;
              return (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      数据条目 ({scene.content.data.length}/{maxRows})
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={scene.content.data.length >= maxRows}
                      onClick={() =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "chart") return p;
                          const idx = p.content.data.length + 1;
                          return {
                            ...p,
                            content: {
                              ...p.content,
                              data: [
                                ...p.content.data,
                                {
                                  id: `d_${idx}`,
                                  label: `项目 ${idx}`,
                                  values: p.content.series.map(() => 10),
                                },
                              ],
                            },
                          };
                        })
                      }
                      className="h-6 gap-1 px-2 text-[11px]"
                    >
                      <Plus className="h-3 w-3" />
                      添加数据
                    </Button>
                  </div>
                  {scene.content.data.map((item, dIdx) => (
                    <div
                      key={item.id}
                      className="space-y-1.5 rounded border border-border/60 p-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-sky-400">
                          {item.id}
                        </span>
                        <div className="flex items-center gap-2">
                          <label className="flex cursor-pointer items-center gap-1 text-[11px]">
                            <input
                              type="checkbox"
                              checked={Boolean(item.highlighted)}
                              onChange={(e) =>
                                updateScene(scene.id, (p) => {
                                  if (p.type !== "chart") return p;
                                  const next = [...p.content.data];
                                  next[dIdx] = {
                                    ...item,
                                    highlighted: e.target.checked || undefined,
                                  };
                                  return { ...p, content: { ...p.content, data: next } };
                                })
                              }
                              className="accent-sky-400"
                            />
                            重点
                          </label>
                          <button
                            type="button"
                            disabled={scene.content.data.length <= minRows}
                            onClick={() =>
                              updateScene(scene.id, (p) =>
                                p.type === "chart"
                                  ? {
                                      ...p,
                                      content: {
                                        ...p.content,
                                        data: p.content.data.filter(
                                          (_, i) => i !== dIdx,
                                        ),
                                      },
                                    }
                                  : p,
                              )
                            }
                            aria-label="删除数据行"
                            className="text-rose-400 disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="flex items-center gap-1">
                          <Input
                            aria-label={`数据标签 ${dIdx + 1}`}
                            value={item.label}
                            aria-invalid={weightedLength(item.label) > 12}
                            onChange={(e) =>
                              updateScene(scene.id, (p) => {
                                if (p.type !== "chart") return p;
                                const next = [...p.content.data];
                                next[dIdx] = { ...item, label: e.target.value };
                                return { ...p, content: { ...p.content, data: next } };
                              })
                            }
                            placeholder="类目名称"
                            className="h-7 text-[11px]"
                          />
                          <WeightedBadge value={item.label} max={12} />
                        </div>
                        <div className="flex items-center gap-1">
                          <Input
                            aria-label={`数据注释 ${dIdx + 1}`}
                            value={item.annotation ?? ""}
                            aria-invalid={
                              weightedLength(item.annotation ?? "") > 14
                            }
                            onChange={(e) =>
                              updateScene(scene.id, (p) => {
                                if (p.type !== "chart") return p;
                                const next = [...p.content.data];
                                next[dIdx] = {
                                  ...item,
                                  annotation: e.target.value || undefined,
                                };
                                return { ...p, content: { ...p.content, data: next } };
                              })
                            }
                            placeholder="标注气泡(可选)"
                            className="h-7 text-[11px]"
                          />
                          <WeightedBadge value={item.annotation} max={14} />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {scene.content.series.map((ser, sIdx) => (
                          <div key={`${item.id}-val-${ser.id}`} className="space-y-0.5">
                            <span className="block truncate text-[10px] text-muted-foreground">
                              {ser.name}
                            </span>
                            <Input
                              type="number"
                              step="any"
                              aria-label={`${item.label} ${ser.name} 数值`}
                              value={item.values[sIdx] ?? 0}
                              onChange={(e) => {
                                const parsed = Number(e.target.value);
                                const safeVal = Number.isFinite(parsed) ? parsed : 0;
                                updateScene(scene.id, (p) => {
                                  if (p.type !== "chart") return p;
                                  const next = [...p.content.data];
                                  const vals = [...item.values];
                                  vals[sIdx] = safeVal;
                                  next[dIdx] = { ...item, values: vals };
                                  return {
                                    ...p,
                                    content: { ...p.content, data: next },
                                  };
                                });
                              }}
                              className="h-7 font-mono text-[11px]"
                            />
                          </div>
                        ))}
                      </div>
                      <EmphasisEditor
                        idPrefix={`chart-data-${dIdx}`}
                        emphasis={item.emphasis}
                        defaultMarkId={`${item.id}_mark`}
                        onChange={(nextEmph) =>
                          updateScene(scene.id, (p) => {
                            if (p.type !== "chart") return p;
                            const next = [...p.content.data];
                            next[dIdx] = { ...item, emphasis: nextEmph };
                            return { ...p, content: { ...p.content, data: next } };
                          })
                        }
                      />
                    </div>
                  ))}
                </div>
              );
            })()}

            {/* Insights Editor */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  右侧结论卡 ({(scene.content.insights ?? []).length}/2)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={(scene.content.insights ?? []).length >= 2}
                  onClick={() =>
                    updateScene(scene.id, (p) => {
                      if (p.type !== "chart") return p;
                      const list = p.content.insights ?? [];
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          insights: [
                            ...list,
                            {
                              id: `ins_${list.length + 1}`,
                              label: "核心结论",
                              value: "+24%",
                            },
                          ],
                        },
                      };
                    })
                  }
                  className="h-6 gap-1 px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  添加结论
                </Button>
              </div>
              {(scene.content.insights ?? []).map((ins, iIdx) => (
                <div
                  key={ins.id}
                  className="space-y-1.5 rounded border border-border/60 p-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] text-sky-400">
                      {ins.id}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "chart") return p;
                          const next = (p.content.insights ?? []).filter(
                            (_, i) => i !== iIdx,
                          );
                          return {
                            ...p,
                            content: {
                              ...p.content,
                              insights: next.length > 0 ? next : undefined,
                            },
                          };
                        })
                      }
                      aria-label="删除结论"
                      className="text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="flex items-center gap-1">
                      <Input
                        aria-label={`结论标签 ${iIdx + 1}`}
                        value={ins.label}
                        onChange={(e) =>
                          updateScene(scene.id, (p) => {
                            if (p.type !== "chart") return p;
                            const next = [...(p.content.insights ?? [])];
                            next[iIdx] = { ...ins, label: e.target.value };
                            return { ...p, content: { ...p.content, insights: next } };
                          })
                        }
                        className="h-7 text-[11px]"
                      />
                      <WeightedBadge value={ins.label} max={14} />
                    </div>
                    <div className="flex items-center gap-1">
                      <Input
                        aria-label={`结论数值 ${iIdx + 1}`}
                        value={ins.value}
                        onChange={(e) =>
                          updateScene(scene.id, (p) => {
                            if (p.type !== "chart") return p;
                            const next = [...(p.content.insights ?? [])];
                            next[iIdx] = { ...ins, value: e.target.value };
                            return { ...p, content: { ...p.content, insights: next } };
                          })
                        }
                        className="h-7 font-mono text-[11px]"
                      />
                      <WeightedBadge value={ins.value} max={16} />
                    </div>
                  </div>
                  <EmphasisEditor
                    idPrefix={`chart-ins-${iIdx}`}
                    emphasis={ins.emphasis}
                    defaultMarkId={`${ins.id}_mark`}
                    onChange={(nextEmph) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "chart") return p;
                        const next = [...(p.content.insights ?? [])];
                        next[iIdx] = { ...ins, emphasis: nextEmph };
                        return { ...p, content: { ...p.content, insights: next } };
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {scene.type === "table" && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="table-badge" className="text-xs">
                    徽章 (badge)
                  </Label>
                  <WeightedBadge value={scene.content.badge} max={16} />
                </div>
                <Input
                  id="table-badge"
                  value={scene.content.badge ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "table"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              badge: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="Data Table"
                  className="h-8 text-xs"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="table-title" className="text-xs">
                    表格标题 *
                  </Label>
                  <WeightedBadge value={scene.content.title} max={20} />
                </div>
                <Input
                  id="table-title"
                  value={scene.content.title}
                  aria-invalid={weightedLength(scene.content.title) > 20}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "table"
                        ? { ...p, content: { ...p.content, title: e.target.value } }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="table-subtitle" className="text-xs">
                  副标题 (subtitle)
                </Label>
                <WeightedBadge value={scene.content.subtitle} max={42} />
              </div>
              <Input
                id="table-subtitle"
                value={scene.content.subtitle ?? ""}
                aria-invalid={weightedLength(scene.content.subtitle ?? "") > 42}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "table"
                      ? {
                          ...p,
                          content: {
                            ...p.content,
                            subtitle: e.target.value || undefined,
                          },
                        }
                      : p,
                  )
                }
                placeholder="表格说明或核心结论(可选)"
                className="h-8 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="table-source" className="text-xs">
                    来源备注
                  </Label>
                  <WeightedBadge value={scene.content.sourceNote} max={24} />
                </div>
                <Input
                  id="table-source"
                  value={scene.content.sourceNote ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "table"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              sourceNote: e.target.value || undefined,
                            },
                          }
                        : p,
                    )
                  }
                  placeholder="数据来源说明(可选)"
                  className="h-8 text-xs"
                />
              </div>
              <div className="flex items-end pb-1.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={scene.content.highlightFirstColumn ?? true}
                    onChange={(e) =>
                      updateScene(scene.id, (p) =>
                        p.type === "table"
                          ? {
                              ...p,
                              content: {
                                ...p.content,
                                highlightFirstColumn: e.target.checked,
                              },
                            }
                          : p,
                      )
                    }
                  />
                  首列加粗作为行标签
                </label>
              </div>
            </div>

            {/* Columns Editor */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  列定义 ({scene.content.columns.length}/6)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  disabled={scene.content.columns.length >= 6}
                  onClick={() =>
                    updateScene(scene.id, (p) => {
                      if (p.type !== "table" || p.content.columns.length >= 6) {
                        return p;
                      }
                      const idx = p.content.columns.length + 1;
                      const colId = `col_${idx}`;
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          columns: [
                            ...p.content.columns,
                            { id: colId, label: `列 ${idx}`, align: "center" },
                          ],
                          rows: p.content.rows.map((r) => ({
                            ...r,
                            cells: [...r.cells, "-"],
                          })),
                        },
                      };
                    })
                  }
                >
                  <Plus className="h-3 w-3" /> 加一列
                </Button>
              </div>

              {scene.content.columns.map((col, cIdx) => (
                <div
                  key={col.id}
                  className="grid grid-cols-[1fr_1.4fr_88px_auto] items-center gap-1.5 rounded border border-border bg-muted/20 p-1.5"
                >
                  <Input
                    aria-label={`列 ID ${cIdx + 1}`}
                    value={col.id}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const prevId = col.id;
                      updateScene(scene.id, (p) => {
                        if (p.type !== "table") return p;
                        const columns = [...p.content.columns];
                        columns[cIdx] = { ...col, id: nextId };
                        const highlights = p.content.highlights.map((hl) =>
                          hl.colId === prevId ? { ...hl, colId: nextId } : hl,
                        );
                        return {
                          ...p,
                          content: { ...p.content, columns, highlights },
                        };
                      });
                    }}
                    className="h-7 font-mono text-[11px]"
                  />
                  <div className="flex items-center gap-1">
                    <Input
                      aria-label={`列标题 ${cIdx + 1}`}
                      value={col.label}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "table") return p;
                          const columns = [...p.content.columns];
                          columns[cIdx] = { ...col, label: e.target.value };
                          return { ...p, content: { ...p.content, columns } };
                        })
                      }
                      className="h-7 text-[11px]"
                    />
                    <WeightedBadge value={col.label} max={14} />
                  </div>
                  <select
                    aria-label={`列对齐 ${cIdx + 1}`}
                    value={col.align ?? "left"}
                    onChange={(e) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "table") return p;
                        const columns = [...p.content.columns];
                        columns[cIdx] = {
                          ...col,
                          align: e.target.value as TableColumnAlign,
                        };
                        return { ...p, content: { ...p.content, columns } };
                      })
                    }
                    className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
                  >
                    <option value="left">左对齐</option>
                    <option value="center">居中</option>
                    <option value="right">右对齐</option>
                  </select>
                  <button
                    type="button"
                    aria-label={`删除列 ${cIdx + 1}`}
                    disabled={scene.content.columns.length <= 2}
                    onClick={() =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "table" || p.content.columns.length <= 2) {
                          return p;
                        }
                        const removedColId = col.id;
                        const columns = p.content.columns.filter((_, i) => i !== cIdx);
                        const rows = p.content.rows.map((r) => ({
                          ...r,
                          cells: r.cells.filter((_, i) => i !== cIdx),
                        }));
                        const highlights = p.content.highlights.filter(
                          (hl) => hl.colId !== removedColId,
                        );
                        return {
                          ...p,
                          content: { ...p.content, columns, rows, highlights },
                        };
                      })
                    }
                    className="text-rose-400 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            {/* Rows Editor */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  行数据 ({scene.content.rows.length}/8)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  disabled={scene.content.rows.length >= 8}
                  onClick={() =>
                    updateScene(scene.id, (p) => {
                      if (p.type !== "table" || p.content.rows.length >= 8) {
                        return p;
                      }
                      const idx = p.content.rows.length + 1;
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          rows: [
                            ...p.content.rows,
                            {
                              id: `row_${idx}`,
                              cells: p.content.columns.map((_, cIdx) =>
                                cIdx === 0 ? `维度 ${idx}` : "-",
                              ),
                            },
                          ],
                        },
                      };
                    })
                  }
                >
                  <Plus className="h-3 w-3" /> 加一行
                </Button>
              </div>

              {scene.content.rows.map((row, rIdx) => (
                <div
                  key={row.id}
                  className="space-y-1.5 rounded border border-border bg-muted/20 p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Row {rIdx + 1}
                      </span>
                      <Input
                        aria-label={`行 ID ${rIdx + 1}`}
                        value={row.id}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          const prevId = row.id;
                          updateScene(scene.id, (p) => {
                            if (p.type !== "table") return p;
                            const rows = [...p.content.rows];
                            rows[rIdx] = { ...row, id: nextId };
                            const highlights = p.content.highlights.map((hl) =>
                              hl.rowId === prevId ? { ...hl, rowId: nextId } : hl,
                            );
                            return {
                              ...p,
                              content: { ...p.content, rows, highlights },
                            };
                          });
                        }}
                        className="h-6 w-28 font-mono text-[11px]"
                      />
                    </div>
                    <button
                      type="button"
                      aria-label={`删除行 ${rIdx + 1}`}
                      disabled={scene.content.rows.length <= 2}
                      onClick={() =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "table" || p.content.rows.length <= 2) {
                            return p;
                          }
                          const removedRowId = row.id;
                          const rows = p.content.rows.filter((_, i) => i !== rIdx);
                          const highlights = p.content.highlights.filter(
                            (hl) => hl.rowId !== removedRowId,
                          );
                          return {
                            ...p,
                            content: { ...p.content, rows, highlights },
                          };
                        })
                      }
                      className="text-rose-400 disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {scene.content.columns.map((col, cIdx) => (
                      <div key={`${row.id}_${col.id}`} className="space-y-0.5">
                        <div className="flex justify-between">
                          <span className="truncate text-[10px] text-muted-foreground">
                            {col.label}
                          </span>
                          <WeightedBadge value={row.cells[cIdx] ?? ""} max={18} />
                        </div>
                        <Input
                          aria-label={`行 ${rIdx + 1} 列 ${col.label}`}
                          value={row.cells[cIdx] ?? ""}
                          onChange={(e) =>
                            updateScene(scene.id, (p) => {
                              if (p.type !== "table") return p;
                              const rows = [...p.content.rows];
                              const cells = [...row.cells];
                              cells[cIdx] = e.target.value;
                              rows[rIdx] = { ...row, cells };
                              return { ...p, content: { ...p.content, rows } };
                            })
                          }
                          className="h-7 text-[11px]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* Highlights Editor (旁白 [mark:id] 聚焦动作) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  旁白高亮动作 ({scene.content.highlights.length})
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  onClick={() =>
                    updateScene(scene.id, (p) => {
                      if (p.type !== "table") return p;
                      const idx = p.content.highlights.length + 1;
                      const firstRowId = p.content.rows[0]?.id;
                      const firstColId = p.content.columns[0]?.id;
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          highlights: [
                            ...p.content.highlights,
                            {
                              id: `hl_${idx}`,
                              scope: "cell",
                              rowId: firstRowId,
                              colId: firstColId,
                              tone: "primary",
                            },
                          ],
                        },
                      };
                    })
                  }
                >
                  <Plus className="h-3 w-3" /> 新增高亮
                </Button>
              </div>

              {scene.content.highlights.map((hl, hIdx) => (
                <div
                  key={`${hl.id}_${hIdx}`}
                  className="space-y-1.5 rounded border border-border bg-muted/20 p-2"
                >
                  <div className="grid grid-cols-[1fr_92px_92px_auto] items-center gap-1.5">
                    <Input
                      aria-label={`高亮 ID ${hIdx + 1}`}
                      value={hl.id}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "table") return p;
                          const highlights = [...p.content.highlights];
                          highlights[hIdx] = { ...hl, id: e.target.value };
                          return { ...p, content: { ...p.content, highlights } };
                        })
                      }
                      className="h-7 font-mono text-[11px]"
                    />
                    <select
                      aria-label={`高亮范围 ${hIdx + 1}`}
                      value={hl.scope}
                      onChange={(e) => {
                        const nextScope = e.target.value as TableHighlightScope;
                        updateScene(scene.id, (p) => {
                          if (p.type !== "table") return p;
                          const highlights = [...p.content.highlights];
                          const defaultRow = p.content.rows[0]?.id;
                          const defaultCol = p.content.columns[0]?.id;
                          highlights[hIdx] = {
                            ...hl,
                            scope: nextScope,
                            rowId:
                              nextScope === "column"
                                ? undefined
                                : (hl.rowId ?? defaultRow),
                            colId:
                              nextScope === "row"
                                ? undefined
                                : (hl.colId ?? defaultCol),
                          };
                          return { ...p, content: { ...p.content, highlights } };
                        });
                      }}
                      className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
                    >
                      <option value="cell">单元格 cell</option>
                      <option value="row">整行 row</option>
                      <option value="column">整列 column</option>
                    </select>
                    <select
                      aria-label={`高亮色调 ${hIdx + 1}`}
                      value={hl.tone ?? "primary"}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "table") return p;
                          const highlights = [...p.content.highlights];
                          highlights[hIdx] = {
                            ...hl,
                            tone: e.target.value as TableHighlightTone,
                          };
                          return { ...p, content: { ...p.content, highlights } };
                        })
                      }
                      className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
                    >
                      <option value="primary">primary</option>
                      <option value="secondary">secondary</option>
                      <option value="positive">positive</option>
                      <option value="negative">negative</option>
                    </select>
                    <button
                      type="button"
                      aria-label={`删除高亮 ${hIdx + 1}`}
                      onClick={() =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "table") return p;
                          return {
                            ...p,
                            content: {
                              ...p.content,
                              highlights: p.content.highlights.filter(
                                (_, i) => i !== hIdx,
                              ),
                            },
                          };
                        })
                      }
                      className="text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {(hl.scope === "cell" || hl.scope === "row") && (
                      <select
                        aria-label={`目标行 ${hIdx + 1}`}
                        value={hl.rowId ?? ""}
                        onChange={(e) =>
                          updateScene(scene.id, (p) => {
                            if (p.type !== "table") return p;
                            const highlights = [...p.content.highlights];
                            highlights[hIdx] = {
                              ...hl,
                              rowId: e.target.value || undefined,
                            };
                            return { ...p, content: { ...p.content, highlights } };
                          })
                        }
                        className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
                      >
                        {scene.content.rows.map((r) => (
                          <option key={r.id} value={r.id}>
                            行: {r.cells[0] || r.id} ({r.id})
                          </option>
                        ))}
                      </select>
                    )}
                    {(hl.scope === "cell" || hl.scope === "column") && (
                      <select
                        aria-label={`目标列 ${hIdx + 1}`}
                        value={hl.colId ?? ""}
                        onChange={(e) =>
                          updateScene(scene.id, (p) => {
                            if (p.type !== "table") return p;
                            const highlights = [...p.content.highlights];
                            highlights[hIdx] = {
                              ...hl,
                              colId: e.target.value || undefined,
                            };
                            return { ...p, content: { ...p.content, highlights } };
                          })
                        }
                        className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
                      >
                        {scene.content.columns.map((c) => (
                          <option key={c.id} value={c.id}>
                            列: {c.label} ({c.id})
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      aria-label={`高亮音效 ${hIdx + 1}`}
                      value={hl.sfx ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "table") return p;
                          const highlights = [...p.content.highlights];
                          highlights[hIdx] = {
                            ...hl,
                            sfx: (e.target.value || undefined) as
                              | SfxCueKind
                              | undefined,
                          };
                          return { ...p, content: { ...p.content, highlights } };
                        })
                      }
                      className="h-7 rounded border border-input bg-background px-1.5 text-[11px]"
                    >
                      <option value="">默认音效</option>
                      <option value="impact">impact 重音</option>
                      <option value="zoom">zoom 缩放音</option>
                      <option value="pop">pop 弹出音</option>
                      <option value="tick">tick 轻击音</option>
                      <option value="none">none 静音</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="flex items-center gap-1">
                      <Input
                        placeholder="角标 tag (可选)"
                        value={hl.tag ?? ""}
                        onChange={(e) =>
                          updateScene(scene.id, (p) => {
                            if (p.type !== "table") return p;
                            const highlights = [...p.content.highlights];
                            highlights[hIdx] = {
                              ...hl,
                              tag: e.target.value || undefined,
                            };
                            return { ...p, content: { ...p.content, highlights } };
                          })
                        }
                        className="h-7 text-[11px]"
                      />
                      <WeightedBadge value={hl.tag} max={14} />
                    </div>
                    <div className="flex items-center gap-1">
                      <Input
                        placeholder="标题 label (可选)"
                        value={hl.label ?? ""}
                        onChange={(e) =>
                          updateScene(scene.id, (p) => {
                            if (p.type !== "table") return p;
                            const highlights = [...p.content.highlights];
                            highlights[hIdx] = {
                              ...hl,
                              label: e.target.value || undefined,
                            };
                            return { ...p, content: { ...p.content, highlights } };
                          })
                        }
                        className="h-7 text-[11px]"
                      />
                      <WeightedBadge value={hl.label} max={20} />
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Input
                      placeholder="底部焦点说明 note (可选)"
                      value={hl.note ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "table") return p;
                          const highlights = [...p.content.highlights];
                          highlights[hIdx] = {
                            ...hl,
                            note: e.target.value || undefined,
                          };
                          return { ...p, content: { ...p.content, highlights } };
                        })
                      }
                      className="h-7 text-[11px]"
                    />
                    <WeightedBadge value={hl.note} max={28} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {scene.type === "cards" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label className="text-xs">徽标 (badge)</Label>
                  <WeightedBadge value={scene.content.badge} max={16} />
                </div>
                <Input
                  value={scene.content.badge ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "cards"
                        ? { ...p, content: { ...p.content, badge: e.target.value || undefined } }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">列数 (columns)</Label>
                <select
                  value={scene.content.columns ?? 2}
                  onChange={(e) => {
                    const cols = Number(e.target.value) === 3 ? 3 : 2;
                    updateScene(scene.id, (p) =>
                      p.type === "cards"
                        ? { ...p, content: { ...p.content, columns: cols } }
                        : p,
                    );
                  }}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value={2}>2 列卡片墙</option>
                  <option value={3}>3 列卡片墙</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between">
                <Label className="text-xs">标题 *</Label>
                <WeightedBadge value={scene.content.title} max={20} />
              </div>
              <Input
                value={scene.content.title}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "cards"
                      ? { ...p, content: { ...p.content, title: e.target.value } }
                      : p,
                  )
                }
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <div className="flex justify-between">
                <Label className="text-xs">副标题</Label>
                <WeightedBadge value={scene.content.subtitle} max={42} />
              </div>
              <Input
                value={scene.content.subtitle ?? ""}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "cards"
                      ? { ...p, content: { ...p.content, subtitle: e.target.value || undefined } }
                      : p,
                  )
                }
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">卡片 ({scene.content.cards.length}/6)</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={scene.content.cards.length >= 6}
                  onClick={() =>
                    updateScene(scene.id, (p) => {
                      if (p.type !== "cards") return p;
                      const n = p.content.cards.length + 1;
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          cards: [
                            ...p.content.cards,
                            {
                              id: `card_${n}`,
                              badge: `0${n}`,
                              title: `特性 ${n}`,
                              description: "卡片说明文案",
                            },
                          ],
                        },
                      };
                    })
                  }
                  className="h-6 gap-1 px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  添加卡片
                </Button>
              </div>
              {scene.content.cards.map((card, cIdx) => (
                <div key={card.id} className="space-y-1.5 rounded-md border border-border p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-semibold">[show:{card.id}]</span>
                    {scene.content.cards.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateScene(scene.id, (p) =>
                            p.type === "cards"
                              ? {
                                  ...p,
                                  content: {
                                    ...p.content,
                                    cards: p.content.cards.filter((_, i) => i !== cIdx),
                                  },
                                }
                              : p,
                          )
                        }
                        className="text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Input
                      placeholder="卡片标题"
                      value={card.title}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "cards") return p;
                          const cards = [...p.content.cards];
                          cards[cIdx] = { ...card, title: e.target.value };
                          return { ...p, content: { ...p.content, cards } };
                        })
                      }
                      className="h-7 text-xs"
                    />
                    <Input
                      placeholder="指标角标 (可选)"
                      value={card.metric ?? ""}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "cards") return p;
                          const cards = [...p.content.cards];
                          cards[cIdx] = { ...card, metric: e.target.value || undefined };
                          return { ...p, content: { ...p.content, cards } };
                        })
                      }
                      className="h-7 text-xs"
                    />
                  </div>
                  <Input
                    placeholder="卡片描述"
                    value={card.description}
                    onChange={(e) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "cards") return p;
                        const cards = [...p.content.cards];
                        cards[cIdx] = { ...card, description: e.target.value };
                        return { ...p, content: { ...p.content, cards } };
                      })
                    }
                    className="h-7 text-xs"
                  />
                  <select
                    aria-label={`卡片色调 ${cIdx + 1}`}
                    value={card.tone ?? ""}
                    onChange={(e) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "cards") return p;
                        const cards = [...p.content.cards];
                        cards[cIdx] = {
                          ...card,
                          tone: (e.target.value || undefined) as
                            | "primary"
                            | "secondary"
                            | "positive"
                            | "negative"
                            | undefined,
                        };
                        return { ...p, content: { ...p.content, cards } };
                      })
                    }
                    className="h-7 w-full rounded border border-input bg-background px-1.5 text-[11px]"
                  >
                    <option value="">默认色调 (primary)</option>
                    <option value="primary">primary 主色</option>
                    <option value="secondary">secondary 辅色</option>
                    <option value="positive">positive 正向</option>
                    <option value="negative">negative 警示/负向</option>
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}

        {scene.type === "timeline" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">徽标 (badge)</Label>
                <Input
                  value={scene.content.badge ?? ""}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "timeline"
                        ? { ...p, content: { ...p.content, badge: e.target.value || undefined } }
                        : p,
                    )
                  }
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">轴线方向</Label>
                <select
                  value={scene.content.orientation ?? "horizontal"}
                  onChange={(e) => {
                    const ori = e.target.value === "vertical" ? "vertical" : "horizontal";
                    updateScene(scene.id, (p) =>
                      p.type === "timeline"
                        ? { ...p, content: { ...p.content, orientation: ori } }
                        : p,
                    );
                  }}
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="horizontal">横向时间轴</option>
                  <option value="vertical">纵向时间轴</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">标题 *</Label>
              <Input
                value={scene.content.title}
                onChange={(e) =>
                  updateScene(scene.id, (p) =>
                    p.type === "timeline"
                      ? { ...p, content: { ...p.content, title: e.target.value } }
                      : p,
                  )
                }
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  里程碑 ({scene.content.milestones.length}/6)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={scene.content.milestones.length >= 6}
                  onClick={() =>
                    updateScene(scene.id, (p) => {
                      if (p.type !== "timeline") return p;
                      const n = p.content.milestones.length + 1;
                      return {
                        ...p,
                        content: {
                          ...p.content,
                          milestones: [
                            ...p.content.milestones,
                            {
                              id: `ms_${n}`,
                              timeLabel: `Phase ${n}`,
                              title: `节点 ${n}`,
                              description: "里程碑说明",
                            },
                          ],
                        },
                      };
                    })
                  }
                  className="h-6 gap-1 px-2 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  添加节点
                </Button>
              </div>
              {scene.content.milestones.map((ms, mIdx) => (
                <div key={ms.id} className="space-y-1.5 rounded-md border border-border p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-semibold">[show:{ms.id}]</span>
                    {scene.content.milestones.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateScene(scene.id, (p) =>
                            p.type === "timeline"
                              ? {
                                  ...p,
                                  content: {
                                    ...p.content,
                                    milestones: p.content.milestones.filter((_, i) => i !== mIdx),
                                  },
                                }
                              : p,
                          )
                        }
                        className="text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Input
                      placeholder="时间标签 (如 Q1 · v1.0)"
                      value={ms.timeLabel}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "timeline") return p;
                          const milestones = [...p.content.milestones];
                          milestones[mIdx] = { ...ms, timeLabel: e.target.value };
                          return { ...p, content: { ...p.content, milestones } };
                        })
                      }
                      className="h-7 font-mono text-xs"
                    />
                    <Input
                      placeholder="节点标题"
                      value={ms.title}
                      onChange={(e) =>
                        updateScene(scene.id, (p) => {
                          if (p.type !== "timeline") return p;
                          const milestones = [...p.content.milestones];
                          milestones[mIdx] = { ...ms, title: e.target.value };
                          return { ...p, content: { ...p.content, milestones } };
                        })
                      }
                      className="h-7 text-xs"
                    />
                  </div>
                  <Input
                    placeholder="节点说明 (可选)"
                    value={ms.description ?? ""}
                    onChange={(e) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "timeline") return p;
                        const milestones = [...p.content.milestones];
                        milestones[mIdx] = {
                          ...ms,
                          description: e.target.value || undefined,
                        };
                        return { ...p, content: { ...p.content, milestones } };
                      })
                    }
                    className="h-7 text-xs"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Narration Editor + Quick Inline Tag Insert Bar */}
        <div className="space-y-2 border-t border-border pt-3">
          <div className="flex items-center justify-between">
            <Label htmlFor={`narration-${scene.id}`} className="text-xs font-semibold">
              旁白脚本 (Narration)
            </Label>
            <span
              className={`font-mono text-[11px] ${
                narrationOutOfRange
                  ? "font-semibold text-rose-400"
                  : "text-muted-foreground"
              }`}
            >
              纯文本 {narrationWeightedLen} /{" "}
              {hasExplicitTiming
                ? `0..${maxNarrationLen} (已设留白/时长)`
                : `15..${maxNarrationLen}`}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5 rounded border border-border/60 bg-background/30 p-2">
            <div className="col-span-2 space-y-1">
              <Label htmlFor={`voice-inst-${scene.id}`} className="text-[10px] text-muted-foreground">
                单页语气覆写 (voiceInstructions，逗号分隔)
              </Label>
              <Input
                id={`voice-inst-${scene.id}`}
                value={(scene.voiceInstructions ?? []).join(", ")}
                onChange={(e) => {
                  const list = e.target.value
                    .split(/[,，\n]+/)
                    .map((s) => s.trim())
                    .filter((s) => s.length > 0);
                  updateScene(scene.id, (prev) => ({
                    ...prev,
                    voiceInstructions: list.length > 0 ? list : undefined,
                  }));
                }}
                placeholder="留空继承全局（如：悬念低沉, 语速放缓）"
                className="h-7 text-[11px]"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`speech-rate-${scene.id}`} className="text-[10px] text-muted-foreground">
                单页语速 (0.8–1.3)
              </Label>
              <Input
                id={`speech-rate-${scene.id}`}
                type="number"
                step="0.05"
                min="0.8"
                max="1.3"
                value={scene.speechRate ?? ""}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (!raw) {
                    updateScene(scene.id, (prev) => ({
                      ...prev,
                      speechRate: undefined,
                    }));
                    return;
                  }
                  const n = Number(raw);
                  if (!Number.isFinite(n)) return;
                  updateScene(scene.id, (prev) => ({
                    ...prev,
                    speechRate: Math.max(0.8, Math.min(1.3, n)),
                  }));
                }}
                placeholder="继承全局"
                className="h-7 font-mono text-[11px]"
              />
            </div>
            <div className="col-span-3 space-y-1">
              <Label htmlFor={`bgm-scene-${scene.id}`} className="text-[10px] text-muted-foreground">
                分幕配乐覆写 (bgmTrack · 缺省继承上一幕)
              </Label>
              <select
                id={`bgm-scene-${scene.id}`}
                value={scene.bgmTrack ?? ""}
                onChange={(e) => {
                  const v = e.target.value;
                  updateScene(scene.id, (prev) => ({
                    ...prev,
                    bgmTrack: v ? v : undefined,
                  }));
                }}
                className="h-7 w-full rounded border border-input bg-background px-1.5 text-[11px]"
              >
                <option value="">继承上一幕 / 全局默认</option>
                <option value="none">静音 (none)</option>
                {bgmList.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.durationSec}s)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <Textarea
            ref={narrationRef}
            id={`narration-${scene.id}`}
            rows={4}
            value={scene.narration}
            aria-invalid={narrationOutOfRange}
            onChange={(e) =>
              updateScene(scene.id, (prev) => ({
                ...prev,
                narration: e.target.value,
              }))
            }
            className="text-xs leading-relaxed"
          />

          <div className="space-y-1.5">
            <div className="text-[11px] text-muted-foreground">
              快捷插入锚点（点击插入到光标处）：
            </div>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => insertNarrationTag("[pause:300ms]")}
                className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] hover:bg-muted/80"
              >
                +[pause:300ms]
              </button>
              {draftIR.meta.voices &&
                Object.entries(draftIR.meta.voices).map(([spId, cfg]) => (
                  <button
                    key={`say-${spId}`}
                    type="button"
                    onClick={() => insertNarrationTag(`[say:${spId}]`)}
                    className="rounded border border-violet-500/40 bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] text-violet-300 hover:bg-violet-500/25"
                  >
                    +[say:{spId}]{cfg.name ? ` ${cfg.name}` : ""}
                  </button>
                ))}
              {targets &&
                Array.from(targets.showIds).map((id) => (
                  <button
                    key={`show-${id}`}
                    type="button"
                    onClick={() => insertNarrationTag(`[show:${id}]`)}
                    className="rounded border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] text-sky-300 hover:bg-sky-500/25"
                  >
                    +[show:{id}]
                  </button>
                ))}
              {targets &&
                Array.from(targets.markIds).map((id) => (
                  <button
                    key={`mark-${id}`}
                    type="button"
                    onClick={() => insertNarrationTag(`[mark:${id}]`)}
                    className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 hover:bg-amber-500/25"
                  >
                    +[mark:{id}]
                  </button>
                ))}
            </div>
          </div>
        </div>
      </div>

      {/* AI Single-Scene Rewrite Modal */}
      <NativeModal
        open={rewriteOpen}
        onClose={() => setRewriteOpen(false)}
        title={`AI 定向重写 · ${scene.id}`}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!rewriteInstruction.trim()) return;
            setRewriting(true);
            try {
              await rewriteCurrentScene(
                rewriteInstruction.trim(),
                (rewriteTargetType || undefined) as SceneType | undefined,
              );
              setRewriteOpen(false);
              setRewriteInstruction("");
            } finally {
              setRewriting(false);
            }
          }}
          className="space-y-4 text-sm"
        >
          <div className="space-y-1.5">
            <Label htmlFor="rewrite-type">锁定目标场景类型（可选）</Label>
            <select
              id="rewrite-type"
              value={rewriteTargetType}
              onChange={(e) => setRewriteTargetType(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">由 AI 自动决定</option>
              <option value="cover">cover 封面</option>
              <option value="statement">statement 金句</option>
              <option value="steps">steps 步骤</option>
              <option value="compare">compare 对比</option>
              <option value="code">code 代码</option>
              <option value="metrics">metrics 指标</option>
              <option value="media">media 图文</option>
              <option value="chart">chart 图表</option>
              <option value="table">table 表格</option>
              <option value="cards">cards 卡片墙</option>
              <option value="timeline">timeline 时间轴</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rewrite-inst">修改指令 *</Label>
            <Textarea
              id="rewrite-inst"
              rows={3}
              required
              value={rewriteInstruction}
              onChange={(e) => setRewriteInstruction(e.target.value)}
              placeholder="例如：换成 compare 对比布局，精简右侧条目，旁白更口语化"
              className="text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRewriteOpen(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={rewriting}>
              {rewriting ? "重写中..." : "执行重写"}
            </Button>
          </div>
        </form>
      </NativeModal>
    </aside>
  );
};
