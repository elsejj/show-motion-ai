import { AlertCircle, Plus, Trash2, Wand2 } from "lucide-react";
import React, { useMemo, useRef, useState } from "react";
import type {
  CodeLanguage,
  DraftScene,
  EmphasisMark,
  MarkType,
  SceneType,
  TransitionType,
} from "../../shared/ir/types";
import { parseNarration } from "../../shared/narration/parser";
import { collectSceneTargets, weightedLength } from "../../shared/validator/rules";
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
        <div className="mt-2 grid grid-cols-3 gap-1.5">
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
  const narrationOutOfRange =
    narrationWeightedLen < 15 || narrationWeightedLen > 160;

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

        {/* Transition selector */}
        <div className="space-y-1">
          <Label htmlFor={`trans-${scene.id}`} className="text-xs">
            转场效果 (transition)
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
            <option value="fade">fade 淡入淡出</option>
            <option value="slide-left">slide-left 左滑切换</option>
            <option value="wipe">wipe 擦除切换</option>
            <option value="none">none 无转场</option>
          </select>
        </div>

        {/* Scene-type-specific strongly typed form */}
        {scene.type === "cover" && (
          <div className="space-y-3">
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
                  作者/系列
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
          </div>
        )}

        {scene.type === "statement" && (
          <div className="space-y-3">
            <div className="space-y-1">
              <div className="flex justify-between">
                <Label htmlFor="stmt-eyebrow" className="text-xs">
                  引导小标题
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
                <Label htmlFor="stmt-attr" className="text-xs">
                  出处/补充说明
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
            <div className="space-y-1">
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

            <div className="space-y-1">
              <Label htmlFor="steps-layout" className="text-xs">
                排版方向
              </Label>
              <select
                id="steps-layout"
                value={scene.content.layout ?? "vertical"}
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
                <option value="vertical">vertical 纵向列表</option>
                <option value="horizontal">horizontal 横向卡片（≤3步生效）</option>
              </select>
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
                              label: `Step 0${n}`,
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
                    <span className="font-mono text-[11px] text-sky-400">
                      {step.id}
                    </span>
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
                  <div className="grid grid-cols-3 gap-1.5">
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
                      placeholder="Step 01"
                      className="h-7 text-[11px]"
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
            <div className="space-y-1">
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
                    <div key={idx} className="space-y-1">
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
                </div>
              );
            })}
          </div>
        )}

        {scene.type === "code" && (
          <div className="space-y-3">
            <div className="space-y-1">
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
                  className="grid grid-cols-12 items-center gap-1.5 rounded border border-border bg-background/40 p-2"
                >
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
                    aria-label="注解"
                    value={hl.label ?? ""}
                    onChange={(e) =>
                      updateScene(scene.id, (p) => {
                        if (p.type !== "code") return p;
                        const hls = [...p.content.highlights];
                        hls[idx] = { ...hl, label: e.target.value || undefined };
                        return { ...p, content: { ...p.content, highlights: hls } };
                      })
                    }
                    placeholder="注解文案"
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
              ))}
            </div>
          </div>
        )}

        {scene.type === "metrics" && (
          <div className="space-y-3">
            <div className="space-y-1">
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
                                  value: "99%",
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
                    <span className="font-mono text-[11px] text-sky-400">
                      {card.id}
                    </span>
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
                      <option value="up">up ▲</option>
                      <option value="down">down ▼</option>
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
          </div>
        )}

        {scene.type === "media" && (
          <div className="space-y-3">
            <div className="space-y-1">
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

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="media-layout" className="text-xs">
                  版式
                </Label>
                <select
                  id="media-layout"
                  value={scene.content.layout}
                  onChange={(e) =>
                    updateScene(scene.id, (p) =>
                      p.type === "media"
                        ? {
                            ...p,
                            content: {
                              ...p.content,
                              layout: e.target.value as
                                | "split-left-text"
                                | "split-right-text"
                                | "hero-media",
                            },
                          }
                        : p,
                    )
                  }
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="split-right-text">左图右文</option>
                  <option value="split-left-text">左文右图</option>
                  <option value="hero-media">大图置顶</option>
                </select>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between">
                  <Label htmlFor="media-caption" className="text-xs">
                    图注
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
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  解说要点 ({scene.content.points.length}/4)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={scene.content.points.length >= 4}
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
                <div key={pt.id} className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] text-sky-400">
                    {pt.id}
                  </span>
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
                    className="text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <AssetOverridePanel scene={scene} />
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
              纯文本 {narrationWeightedLen} / 15..160
            </span>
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
