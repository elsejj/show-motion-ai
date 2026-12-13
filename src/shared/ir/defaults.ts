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
    sfxEnabled: true,
    sfxVolumeDb: -20,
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
          badge: "KEYNOTE · 技术架构演进",
          eyebrow: "COMPILER-STYLE VIDEO ENGINE",
          title: "AI 自动化视频生成系统",
          titleAccent: "声明式音画同步管线",
          subtitle: "从技术大纲到 1080p 逐帧渲染成片的工业级流水线",
          author: "Engineering Deck · 核心架构组",
          event: "InfraCon 2026 · Track A",
          date: "2026.12.11",
          highlights: [
            { label: "Sync Drift", value: "< 33 ms" },
            { label: "Renderer", value: "Remotion + FFmpeg" },
          ],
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
          sectionLabel: "01 · 核心设计原则",
          eyebrow: "CORE PRINCIPLE",
          statement: {
            id: "stmt_main",
            text: "让 AI 输出结构化语义剧本，由确定性引擎渲染每一帧",
            accentText: "确定性引擎渲染每一帧",
            emphasis: {
              id: "stmt_mark",
              mark: "highlight",
              targetText: "结构化语义剧本",
            },
          },
          detail:
            "当语言模型专注语义结构而非像素坐标，音画同步、排版防爆与增量缓存便同时成为系统不变量。",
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
          badge: "Workflow",
          title: "四步全自动生产流水线",
          subtitle: "全链路结构化校验与三层哈希缓存，改稿局部秒级刷新",
          summary: { label: "SYNC DRIFT", value: "< 1 frame (33ms)" },
          layout: "horizontal",
          steps: [
            {
              id: "step_1",
              label: "01",
              tag: "Compile",
              title: "大纲编译与校验",
              description: "生成双阶段 IR 并通过静态门禁检查字数与引用",
              metricLabel: "Gate",
              metricValue: "Zod + 8 Rules",
            },
            {
              id: "step_2",
              label: "02",
              tag: "Core",
              title: "语音合成与对齐",
              description: "分段合成 48kHz 音频并生成词级时间戳",
              metricLabel: "Sample Rate",
              metricValue: "48 kHz",
              highlighted: true,
              emphasis: {
                id: "step_2_mark",
                mark: "underline",
                targetText: "词级时间戳",
              },
            },
            {
              id: "step_3",
              label: "03",
              tag: "Inspect",
              title: "同源预览与抽检",
              description: "在浏览器工作台即时微调并试听单页真声",
              metricLabel: "Preview",
              metricValue: "0 API Cost",
            },
            {
              id: "step_4",
              label: "04",
              tag: "Render",
              title: "逐帧渲染与混音",
              description: "输出 1080p MP4、闪避 BGM 与独立字幕",
              metricLabel: "Loudness",
              metricValue: "-14 LUFS",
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
          badge: "Trade-Off",
          title: "传统手工剪辑 vs IR 驱动",
          subtitle: "面向批量技术演示生产，从维护成本与确定性两个维度的核心对比",
          slots: {
            left: {
              id: "col_old",
              eyebrow: "BASELINE WORKFLOW",
              title: "传统录屏剪辑",
              badge: "LEGACY",
              tone: "negative",
              items: [
                {
                  id: "old_1",
                  text: "修改旁白重录成本",
                  value: "整页重录",
                  valueNote: "(重对轴)",
                },
                {
                  id: "old_2",
                  text: "样式跨项目复用",
                  value: "手工拷贝",
                },
                {
                  id: "old_3",
                  text: "高并发实时录屏",
                  value: "易掉帧漂移",
                },
              ],
              summary: "适合一次性手工精剪，但难以支撑批量生产与频繁改稿。",
            },
            right: {
              id: "col_new",
              eyebrow: "NEXT-GEN PIPELINE",
              title: "IR 声明式引擎",
              badge: "RECOMMENDED",
              tone: "positive",
              items: [
                {
                  id: "new_1",
                  text: "改稿增量重算",
                  value: "单页秒级",
                  valueNote: "(三层哈希)",
                  emphasis: {
                    id: "new_1_mark",
                    mark: "underline",
                    targetText: "单页秒级",
                  },
                },
                {
                  id: "new_2",
                  text: "预览与渲染一致性",
                  value: "100% 同源",
                },
                {
                  id: "new_3",
                  text: "音画对齐精度",
                  value: "< 33 ms",
                },
              ],
              summary: "所见即所得审校，三层哈希缓存让局部修改秒级刷新。",
            },
          },
        },
        narration:
          "[show:col_old]过去修改一句话往往要重对整条时间轴。[pause:200ms][show:col_new]而通过三层哈希与同源组件，局部修改可以[mark:new_1_mark]单页秒级刷新。",
      };

    case "code":
      return {
        id: sceneId,
        type: "code",
        transition: "fade",
        content: {
          badge: "Implementation",
          title: "转场防串音时间轴计算",
          subtitle: "通过前置静态静音填充保证相邻场景人声绝对不重叠",
          language: "typescript",
          filename: "shared/hydration/timeline.ts",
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
              tag: "INPUTS",
              metric: "O(1)",
              label: "接收转场重叠帧与帧率",
              description:
                "以场景帧率与 TransitionSeries 重叠帧数为唯一输入，纯函数确定性计算安全边界。",
            },
            {
              id: "hl_guard",
              lines: [6, 7],
              tag: "ANTI-BLEED",
              metric: "0 ms bleed",
              label: "确保人声早于转场结束",
              description:
                "尾部保留不少于转场帧数加 200ms 的静音缓冲，彻底消除相邻镜头串音。",
              emphasis: {
                id: "hl_guard_mark",
                mark: "zoom",
              },
            },
          ],
          footerNote: {
            label: "确定性纯函数时间轴计算",
            value: "0 帧漂移保障",
          },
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
          badge: "Benchmark",
          title: "核心工程指标提升",
          subtitle: "基于本地工作台与 Remotion 逐帧渲染管线实测数据",
          cards: [
            {
              id: "metric_cache",
              eyebrow: "CACHE HIT RATE",
              label: "二次水合命中率",
              value: "100",
              unit: "%",
              delta: "未改页零重算",
              trend: "up",
              accent: "primary",
              caption: "音画哈希完全解耦，改旁白不触发重绘。",
              emphasis: {
                id: "metric_cache_mark",
                mark: "zoom",
              },
            },
            {
              id: "metric_sync",
              eyebrow: "AUDIO VIDEO SYNC",
              label: "音画对齐误差",
              value: "< 1",
              unit: "帧",
              delta: "33ms @ 30fps",
              trend: "flat",
              accent: "secondary",
              highlighted: true,
              caption: "由真实音频字节反推精确帧数与词级锚点。",
            },
            {
              id: "metric_lufs",
              eyebrow: "LOUDNESS TARGET",
              label: "成片响度标准",
              value: "-14",
              unit: "LUFS",
              delta: "EBU R128",
              trend: "up",
              accent: "positive",
              caption: "人声区间自动闪避背景音乐，听感均衡。",
            },
          ],
          contextItems: [
            { label: "PIPELINE", value: "Remotion + FFmpeg" },
            { label: "RESOLUTION", value: "1080p · 30/60fps" },
            { label: "CACHE", value: "3-Layer SHA-256" },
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
          badge: "Topology",
          title: "混合渲染与",
          titleAccent: "资产水合架构",
          subtitle: "将语义剧本、语音时间戳与视觉资产通过三层哈希解耦并发水合。",
          layout: "split-left-text",
          assetId: "arch_diagram",
          caption: "FIG 01 · 音画混合渲染流水线",
          captionTag: "DRAFT IR ⇄ FINAL IR",
          points: [
            {
              id: "pt_1",
              badge: "A",
              title: "图文与语音哈希解耦",
              text: "改旁白不重绘配图，改单页不重算整片",
              emphasis: {
                id: "pt_1_mark",
                mark: "highlight",
                targetText: "改旁白不重绘配图",
              },
            },
            {
              id: "pt_2",
              badge: "B",
              title: "外部资产优雅降级",
              text: "生图异常自动回退文字卡片，不阻断出片",
            },
            {
              id: "pt_3",
              badge: "C",
              title: "多源资产统一接入",
              text: "无缝支持 AI 生图、Mermaid 图表与本地上传",
            },
          ],
        },
        narration:
          "最后看资产水合架构。[show:pt_1]系统将图文哈希隔离，做到[mark:pt_1_mark]改旁白不重绘配图。[show:pt_2]即使外部生图失败也能优雅降级，[show:pt_3]同时支持多种视觉资产。",
      };

    case "chart":
      return {
        id: sceneId,
        type: "chart",
        transition: "fade",
        content: {
          badge: "Data Chart",
          title: "多阶段渲染耗时对比",
          subtitle: "启用三层增量缓存后，单页改稿渲染耗时从分钟级降至秒级",
          chartType: "bar",
          unit: "s",
          sourceNote: "实测 · 1080p 30fps 8页视频",
          series: [
            { id: "ser_before", name: "全量重算", tone: "secondary" },
            { id: "ser_after", name: "增量缓存", tone: "primary" },
          ],
          data: [
            { id: "d_parse", label: "脚本校验", values: [2.4, 0.2] },
            { id: "d_tts", label: "语音合成", values: [18.5, 2.1] },
            {
              id: "d_asset",
              label: "资产水合",
              values: [26.0, 0.4],
              annotation: "零重绘",
              highlighted: true,
              emphasis: {
                id: "d_asset_mark",
                mark: "highlight",
                targetText: "资产水合",
              },
            },
            { id: "d_render", label: "帧序列渲染", values: [42.0, 14.5] },
          ],
          insights: [
            {
              id: "ins_speedup",
              label: "端到端提速",
              value: "5.2×",
              emphasis: { id: "ins_speedup_mark", mark: "zoom" },
            },
            {
              id: "ins_hit",
              label: "缓存命中率",
              value: "96.4%",
            },
          ],
        },
        narration:
          "来看数据对比。[show:ser_before]全量重算耗时接近九十秒。[show:ser_after]启用三层缓存后，[show:d_asset][mark:d_asset_mark]资产水合几乎零开销，[show:ins_speedup][mark:ins_speedup_mark]端到端提速超过五倍。",
      };

    case "table":
      return {
        id: sceneId,
        type: "table",
        transition: "fade",
        content: {
          badge: "Data Table",
          title: "多方案核心指标对比",
          subtitle: "覆盖延迟、吞吐、缓存命中与改稿耗时四个维度",
          highlightFirstColumn: true,
          columns: [
            { id: "col_metric", label: "评估维度", align: "left" },
            { id: "col_legacy", label: "传统全量方案", align: "center" },
            { id: "col_cached", label: "三层缓存引擎", align: "center" },
            { id: "col_gain", label: "优化幅度", align: "right" },
          ],
          rows: [
            {
              id: "row_latency",
              cells: ["单页改稿耗时", "92 秒", "4.8 秒", "-94.8%"],
            },
            {
              id: "row_asset",
              cells: ["配图重绘次数", "每次 6 张", "0 次", "100% 复用"],
            },
            {
              id: "row_hit",
              cells: ["缓存命中率", "0%", "96.4%", "+96.4pt"],
            },
          ],
          highlights: [
            {
              id: "hl_col_cached",
              scope: "column",
              colId: "col_cached",
              tone: "primary",
              tag: "核心方案",
              label: "三层增量缓存",
              note: "音频、字幕、资产与帧渲染全链路隔离",
            },
            {
              id: "hl_row_latency",
              scope: "row",
              rowId: "row_latency",
              tone: "secondary",
              tag: "改稿效率",
              label: "单页秒级出片",
              note: "旁白微调无需重新渲染整条时间线",
            },
            {
              id: "hl_cell_asset",
              scope: "cell",
              rowId: "row_asset",
              colId: "col_gain",
              tone: "positive",
              tag: "零重绘",
              label: "100% 资产复用",
              note: "内容哈希不变时直接命中本地缓存",
            },
          ],
          sourceNote: "基准测试 · 1080p 8页演示视频",
        },
        narration:
          "来看结构化对比表。[mark:hl_col_cached]三层缓存引擎全面领先传统方案。[show:row_latency][mark:hl_row_latency]单页改稿从九十二秒降到四点八秒。[show:row_asset][mark:hl_cell_asset]配图实现百分百复用。",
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
