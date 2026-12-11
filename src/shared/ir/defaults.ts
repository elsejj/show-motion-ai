import type { DraftIR, DraftScene, ProjectMeta, SceneType } from "./types";
import { DEFAULT_DOUBAO_VOICE_ID } from "../voice";

export function createDefaultMeta(overrides?: Partial<ProjectMeta>): ProjectMeta {
  return {
    title: "AI 自动化演示视频系统",
    theme: "tech-dark",
    fps: 30,
    width: 1920,
    height: 1080,
    language: "zh",
    voice: DEFAULT_DOUBAO_VOICE_ID,
    speechRate: 1.0,
    bgmTrack: "ambient-tech.mp3",
    bgmVolumeDb: -18,
    burnCaptions: false,
    ...overrides,
  };
}

export function createDefaultScene(type: SceneType, id?: string): DraftScene {
  const sceneId = id ?? `scene_${type}`;

  switch (type) {
    case "cover":
      return {
        id: sceneId,
        type: "cover",
        transition: "fade",
        content: {
          eyebrow: "ARCHITECTURE",
          title: "AI 自动化视频生成系统",
          subtitle: "从技术大纲到音画同步成片的声明式管线",
          author: "Engineering Deck",
          badgeId: "cover_badge",
        },
        narration:
          "欢迎观看本期技术分享。[pause:250ms][show:cover_badge]我们将介绍如何用结构化 IR 自动生成音画同步的演示视频。",
      };

    case "statement":
      return {
        id: sceneId,
        type: "statement",
        transition: "fade",
        content: {
          eyebrow: "CORE PRINCIPLE",
          statement: {
            id: "stmt_main",
            text: "让 AI 输出结构化语义剧本，由确定性引擎渲染每一帧",
            emphasis: {
              id: "stmt_mark",
              mark: "highlight",
              targetText: "结构化语义剧本",
            },
          },
          attribution: "Compiler-Style Video Pipeline",
        },
        narration:
          "核心原则非常简单。[show:stmt_main]让模型只负责[mark:stmt_mark]结构化语义剧本，像素排版交给确定性引擎。",
      };

    case "steps":
      return {
        id: sceneId,
        type: "steps",
        transition: "slide-left",
        content: {
          title: "四步全自动生产流水线",
          layout: "vertical",
          steps: [
            {
              id: "step_1",
              label: "Step 01",
              title: "大纲编译与校验",
              description: "生成双阶段 IR 并通过静态门禁检查字数与引用",
            },
            {
              id: "step_2",
              label: "Step 02",
              title: "语音合成与对齐",
              description: "分段合成 48kHz 音频并生成词级时间戳",
              emphasis: {
                id: "step_2_mark",
                mark: "underline",
                targetText: "词级时间戳",
              },
            },
            {
              id: "step_3",
              label: "Step 03",
              title: "同源预览与抽检",
              description: "在浏览器工作台即时微调并试听单页真声",
            },
            {
              id: "step_4",
              label: "Step 04",
              title: "逐帧渲染与混音",
              description: "输出 1080p MP4、闪避 BGM 与独立字幕",
            },
          ],
        },
        narration:
          "整条管线分为四个阶段。[show:step_1]首先是编译与校验。[show:step_2]接着合成音频并获取[mark:step_2_mark]词级时间戳。[show:step_3]随后在工作台抽检微调，[show:step_4]最后自动完成渲染与混音。",
      };

    case "compare":
      return {
        id: sceneId,
        type: "compare",
        transition: "wipe",
        content: {
          title: "传统手工剪辑 vs IR 驱动",
          slots: {
            left: {
              id: "col_old",
              title: "传统录屏剪辑",
              tone: "negative",
              items: [
                {
                  id: "old_1",
                  text: "修改一句旁白需要重录整页并重对时间轴",
                },
                {
                  id: "old_2",
                  text: "动画参数与字体样式难以跨项目统一复用",
                },
              ],
            },
            right: {
              id: "col_new",
              title: "IR 声明式引擎",
              tone: "positive",
              items: [
                {
                  id: "new_1",
                  text: "三层哈希缓存仅重算变更页音频",
                  emphasis: {
                    id: "new_1_mark",
                    mark: "circle",
                    targetText: "三层哈希缓存",
                  },
                },
                {
                  id: "new_2",
                  text: "浏览器预览与服务端渲染共享同一套组件",
                },
              ],
            },
          },
        },
        narration:
          "[show:col_old]过去修改一句话往往要重对整条时间轴。[pause:200ms][show:col_new]而通过[mark:new_1_mark]三层哈希缓存与同源组件，局部修改可以秒级刷新。",
      };

    case "code":
      return {
        id: sceneId,
        type: "code",
        transition: "fade",
        content: {
          title: "转场防串音时间轴计算",
          language: "typescript",
          filename: "timeline.ts",
          code: `export function computeTailPadding(
  transitionFrames: number,
  fps: number,
) {
  const minTail = Math.round(0.3 * fps);
  const safeGap = transitionFrames + Math.round(0.2 * fps);
  return Math.max(minTail, safeGap);
}`,
          highlights: [
            {
              id: "hl_sig",
              lines: [1, 4],
              label: "接收转场重叠帧与帧率",
            },
            {
              id: "hl_guard",
              lines: [6, 7],
              label: "确保人声早于转场结束",
              emphasis: {
                id: "hl_guard_mark",
                mark: "zoom",
              },
            },
          ],
        },
        narration:
          "这段时间轴代码保证转场绝不串音。[show:hl_sig]函数接收转场帧数与帧率，[mark:hl_guard]并强制尾部留出足够静音缓冲。",
      };

    case "metrics":
      return {
        id: sceneId,
        type: "metrics",
        transition: "slide-left",
        content: {
          title: "核心工程指标提升",
          cards: [
            {
              id: "metric_cache",
              label: "二次水合命中率",
              value: "100%",
              delta: "未改页零重算",
              trend: "up",
              caption: "音画哈希完全解耦",
              emphasis: {
                id: "metric_cache_mark",
                mark: "zoom",
              },
            },
            {
              id: "metric_sync",
              label: "音画对齐误差",
              value: "< 1帧",
              delta: "33ms @ 30fps",
              trend: "flat",
              caption: "由真实音频字节反推时长",
            },
            {
              id: "metric_lufs",
              label: "成片响度标准",
              value: "-14 LUFS",
              delta: "EBU R128",
              trend: "up",
              caption: "人声自动闪避背景音乐",
            },
          ],
        },
        narration:
          "来看最终工程表现。[show:metric_cache]改稿二次水合[mark:metric_cache_mark]命中率可达百分之百，[show:metric_sync]音画同步误差小于一帧，[show:metric_lufs]成片自动标准化至负十四响度。",
      };

    case "media":
      return {
        id: sceneId,
        type: "media",
        transition: "none",
        assets: [
          {
            id: "arch_diagram",
            kind: "mermaid",
            prompt:
              "flowchart LR\n  Outline[Markdown大纲] --> DraftIR\n  DraftIR --> Hydrator[音画水合器]\n  Hydrator --> FinalIR --> Render[Remotion + FFmpeg]",
            aspectRatio: "16:9",
            fallbackText: "系统架构流程图：大纲 -> DraftIR -> 水合器 -> 渲染成片",
          },
        ],
        content: {
          title: "混合渲染与资产水合架构",
          layout: "split-right-text",
          assetId: "arch_diagram",
          caption: "支持 AI 配图、Mermaid 架构图与本地图片覆盖",
          points: [
            {
              id: "pt_1",
              text: "文字与图表分离哈希，改旁白不重绘配图",
              emphasis: {
                id: "pt_1_mark",
                mark: "highlight",
                targetText: "改旁白不重绘配图",
              },
            },
            {
              id: "pt_2",
              text: "单张配图异常自动优雅降级，不阻断整片渲染",
            },
          ],
        },
        narration:
          "最后看资产水合架构。[show:pt_1]系统将图文哈希隔离，做到[mark:pt_1_mark]改旁白不重绘配图。[show:pt_2]即使外部生图失败也能优雅降级出片。",
      };
  }
}

export function createSampleDeckDraftIR(overrides?: Partial<ProjectMeta>): DraftIR {
  const types: SceneType[] = [
    "cover",
    "statement",
    "steps",
    "compare",
    "code",
    "metrics",
    "media",
  ];
  return {
    schemaVersion: "1.0",
    meta: createDefaultMeta(overrides),
    scenes: types.map((t, i) => createDefaultScene(t, `s${i + 1}_${t}`)),
  };
}
