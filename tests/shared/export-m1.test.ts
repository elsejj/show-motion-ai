import { describe, expect, test } from "bun:test";
import {
  buildCompactVideoMetadataDigest,
  buildDeckDigestMarkdown,
  buildHandoffDeckMarkdown,
  buildPptMasterNotesMarkdown,
  buildSceneMarkdownBody,
  buildSlideSpeakerNotes,
  planDeckBeats,
  planSceneBeats,
} from "../../src/shared/export";
import {
  buildFfmetadataContent,
  escapeFfmetadataValue,
  mapLanguageToIso639_2,
} from "../../src/server/services/ffmpeg-post";
import { mockHydrate } from "../../src/shared/hydration/mock-hydrator";
import type { DraftIR, DraftScene } from "../../src/shared/ir/types";

function buildFull11TemplateDraft(): DraftIR {
  return {
    schemaVersion: "1.0",
    meta: {
      title: "演动 AI 多态交付测试 = 2026 #1; demo",
      theme: "tech-dark",
      fps: 30,
      width: 1920,
      height: 1080,
      language: "zh",
      voice: "multi_male_taocheng_v3_uranus_bigtts",
      voices: {
        host: { voice: "v1", name: "主持人" },
        guest: { voice: "v2", name: "架构师" },
      },
      burnCaptions: false,
    },
    scenes: [
      {
        id: "s01_cover",
        chapter: "开场",
        type: "cover",
        transition: "fade",
        content: {
          badge: "TECH",
          title: "单一语义源",
          titleAccent: "多态交付",
          subtitle: "视频 + PPTX + AI 文档",
          author: "Core Team",
          date: "2026.12",
          badgeId: "cover_badge",
          highlights: [{ label: "Latency", value: "< 1s" }],
        },
        narration: "欢迎来到分享。[show:cover_badge]今天聊单一语义源的多态交付。",
        notes: "开场互动提问",
      },
      {
        id: "s02_stmt",
        chapter: "开场",
        type: "statement",
        transition: "fade",
        content: {
          sectionLabel: "核心观点",
          statement: {
            id: "stmt_1",
            text: "原生结构化文档是人与 AI 的共同一等公民",
            emphasis: { id: "stmt_m", mark: "highlight", targetText: "一等公民" },
          },
          detail: "改稿一次，全端同步。",
        },
        narration: "[show:stmt_1]原生结构化文档是[mark:stmt_m]一等公民。",
      },
      {
        id: "s03_steps",
        chapter: "方案",
        type: "steps",
        transition: "slide-left",
        content: {
          title: "五步流水线",
          steps: [
            { id: "st1", title: "输入", description: "编写剧本" },
            { id: "st2", title: "校验", description: "静态门禁" },
            { id: "st3", title: "节拍", description: "收敛 Beat" },
            { id: "st4", title: "渲染", description: "多态输出" },
            { id: "st5", title: "分发", description: "人机共读" },
          ],
        },
        narration:
          "[show:st1]先写剧本，[show:st2]做静态校验，[show:st3]收敛节拍，[show:st4]多态渲染，[show:st5]最后分发。",
      },
      {
        id: "s04_compare",
        chapter: "方案",
        type: "compare",
        transition: "fade",
        content: {
          title: "图片 vs 原生",
          slots: {
            left: {
              id: "cmp_l",
              title: "图片型",
              items: [{ id: "li1", text: "AI 难读取" }],
            },
            right: {
              id: "cmp_r",
              title: "原生型",
              items: [
                {
                  id: "ri1",
                  text: "人可改 AI 可读",
                  emphasis: { id: "ri1_m", mark: "underline", targetText: "AI 可读" },
                },
              ],
            },
          },
        },
        narration: "[show:cmp_l]图片型 AI 难读取。[show:cmp_r]原生型[mark:ri1_m]AI 可读且方便修改。",
      },
      {
        id: "s05_code",
        chapter: "实现",
        type: "code",
        transition: "fade",
        content: {
          title: "节拍规划函数",
          language: "typescript",
          filename: "beat-planner.ts",
          code: "export function plan(scene) {\n  return scene.beats;\n}",
          highlights: [
            { id: "hl1", lines: [1, 1], label: "入口签名" },
            { id: "hl2", lines: [2, 2], label: "返回收敛结果" },
          ],
          points: [{ id: "cp1", title: "纯函数", text: "易于单测" }],
        },
        narration: "看这段代码。[show:hl1]入口接收场景，[show:hl2]直接返回收敛后的 beats。",
      },
      {
        id: "s06_metrics",
        chapter: "效果",
        type: "metrics",
        transition: "fade",
        content: {
          title: "核心指标",
          cards: [
            { id: "m1", label: "Token 节省", value: "95", unit: "%" },
            { id: "m2", label: "每页点击", value: "≤ 3", unit: "次" },
            { id: "m3", label: "TTS 成本", value: "0", unit: "元" },
          ],
        },
        narration: "[show:m1]Token 节省 95%。[show:m2]每页点击不超过三次。[show:m3]PPT 导出零 TTS 成本。",
      },
      {
        id: "s07_media",
        chapter: "实现",
        type: "media",
        transition: "fade",
        assets: [
          {
            id: "arch_mmd",
            kind: "mermaid",
            prompt: "flowchart LR\n  IR --> PPTX\n  IR --> MP4",
          },
        ],
        content: {
          title: "总体架构图",
          layout: "split-left-text",
          assetId: "arch_mmd",
          points: [
            { id: "mp1", title: "源头唯一", text: "DraftIR 驱动" },
            { id: "mp2", title: "跳过音频", text: "秒级生成" },
          ],
        },
        narration: "架构非常简单。[show:mp1]源头唯一，[show:mp2]导出 PPT 跳过音频。",
      },
      {
        id: "s08_chart",
        chapter: "效果",
        type: "chart",
        transition: "fade",
        content: {
          title: "季度增长",
          chartType: "bar",
          unit: "万",
          series: [{ id: "ser1", name: "用户数" }],
          data: [
            { id: "d1", label: "Q1", values: [12] },
            { id: "d2", label: "Q2", values: [28] },
            { id: "d3", label: "Q3", values: [45] },
            { id: "d4", label: "Q4", values: [80], annotation: "爆发" },
            { id: "d5", label: "Q1+", values: [102] },
            { id: "d6", label: "Q2+", values: [130] },
            { id: "d7", label: "Q3+", values: [160] },
            { id: "d8", label: "Q4+", values: [210] },
            { id: "d9", label: "Target", values: [300] },
          ],
          events: [{ id: "ev1", index: 3, label: "上线多态导出" }],
          insights: [{ id: "ins1", label: "全年增速", value: "+1650%" }],
        },
        narration:
          "[show:d1]Q1 到[show:d2]Q2，[show:d3]Q3 到[show:d4]Q4 迎来爆发，[show:d5]后续持续攀升到[show:d6]130、[show:d7]160、[show:d8]210、[show:d9]300 万，[mark:ev1]关键节点是上线多态导出，[show:ins1]全年增长 1650%。",
      },
      {
        id: "s09_table",
        chapter: "效果",
        type: "table",
        transition: "fade",
        content: {
          title: "方案对比表",
          columns: [
            { id: "c1", label: "维度", align: "left" },
            { id: "c2", label: "Native", align: "center" },
            { id: "c3", label: "Snapshot", align: "right" },
          ],
          rows: [
            { id: "r1", cells: ["可编辑", "是", "否"] },
            { id: "r2", cells: ["还原度", "90%", "100%"] },
            { id: "r3", cells: ["AI 友好", "极高", "需备注"] },
          ],
          highlights: [
            { id: "th1", scope: "cell", rowId: "r1", colId: "c2", label: "核心优势" },
            { id: "th2", scope: "row", rowId: "r3", label: "AI 对比" },
            { id: "th3", scope: "column", colId: "c3", label: "保真列" },
          ],
        },
        narration:
          "[show:c1]看维度、[show:c2]Native 与[show:c3]Snapshot，[show:r1]第一行可编辑，[show:r2]第二行还原度，[show:r3]第三行 AI 友好度。[mark:th1]Native 支持直接修改，[mark:th2]AI 友好度差异很大，[mark:th3]Snapshot 胜在保真。",
      },
      {
        id: "s10_cards",
        chapter: "总结",
        type: "cards",
        transition: "fade",
        content: {
          title: "六大优势",
          cards: [
            { id: "k1", title: "快", description: "跳过 TTS" },
            { id: "k2", title: "准", description: "原数据保真" },
            { id: "k3", title: "稳", description: "不炸版" },
            { id: "k4", title: "省", description: "低 Token" },
            { id: "k5", title: "全", description: "视频+PPT+文档" },
            { id: "k6", title: "开放", description: "兼容 ppt-master" },
          ],
        },
        narration: "[show:k1]快[show:k2]准[show:k3]稳[show:k4]省[show:k5]全[show:k6]开放。",
      },
      {
        id: "s11_timeline",
        chapter: "总结",
        type: "timeline",
        transition: "fade",
        content: {
          title: "路线图",
          milestones: [
            { id: "t1", timeLabel: "M1", title: "AI 底座", status: "done" },
            { id: "t2", timeLabel: "M2", title: "Snapshot", status: "active" },
            { id: "t3", timeLabel: "M3", title: "Native", status: "upcoming" },
            { id: "t4", timeLabel: "M4", title: "UI", status: "upcoming" },
          ],
        },
        narration:
          "[say:host][show:t1]M1 完成 AI 底座，[show:t2]M2 做快照版，[say:guest][show:t3]M3 做原生可编辑，[show:t4]最后 M4 接入工作台。",
      },
    ],
  };
}

describe("BeatPlanner", () => {
  test("final mode produces exactly 1 beat for all 11 scene templates", () => {
    const draft = buildFull11TemplateDraft();
    const plans = planDeckBeats(draft, "final");
    expect(plans).toHaveLength(11);
    for (const plan of plans) {
      expect(plan.stepMode).toBe("final");
      expect(plan.beats).toHaveLength(1);
      expect(plan.beats[0]!.beatIndex).toBe(0);
    }
  });

  test("progressive mode converges dense cues into meeting-friendly beats", () => {
    const draft = buildFull11TemplateDraft();
    const plans = planDeckBeats(draft, "progressive");
    const byId = new Map(plans.map((p) => [p.sceneId, p]));

    // cover & statement always 1 beat
    expect(byId.get("s01_cover")!.beats).toHaveLength(1);
    expect(byId.get("s02_stmt")!.beats).toHaveLength(1);

    // 5-item steps -> 2 batches
    const stepsPlan = byId.get("s03_steps")!;
    expect(stepsPlan.beats).toHaveLength(2);
    expect(stepsPlan.beats[0]!.revealIds).toEqual(["st1", "st2", "st3"]);
    expect(stepsPlan.beats[1]!.revealIds).toEqual(["st4", "st5"]);

    // compare -> 2 beats (left -> right), inline emphasis stays attached
    const cmpPlan = byId.get("s04_compare")!;
    expect(cmpPlan.beats).toHaveLength(2);
    expect(cmpPlan.beats[0]!.revealIds).toContain("cmp_l");
    expect(cmpPlan.beats[1]!.revealIds).toContain("cmp_r");
    expect(cmpPlan.beats[1]!.markIds).toContain("ri1_m");

    // code -> base + 2 highlights = 3 beats
    expect(byId.get("s05_code")!.beats).toHaveLength(3);

    // 3-item metrics -> 3 beats, beat 0 non-empty
    const metricsPlan = byId.get("s06_metrics")!;
    expect(metricsPlan.beats).toHaveLength(3);
    expect(metricsPlan.beats[0]!.revealIds.length).toBeGreaterThan(0);

    // 9-bar chart with event+insight -> 2 beats (never 9 clicks!)
    const chartPlan = byId.get("s08_chart")!;
    expect(chartPlan.beats).toHaveLength(2);
    expect(chartPlan.beats[0]!.revealIds).toContain("d1");
    expect(chartPlan.beats[0]!.revealIds).toContain("d9");
    expect(chartPlan.beats[1]!.markIds).toContain("ev1");
    expect(chartPlan.beats[1]!.revealIds).toContain("ins1");

    // 8-cue table with 3 highlights -> 3 beats (full table + first hl + rest)
    const tablePlan = byId.get("s09_table")!;
    expect(tablePlan.beats).toHaveLength(3);
    expect(tablePlan.beats[1]!.markIds).toEqual(["th1"]);
    expect(tablePlan.beats[2]!.markIds).toEqual(["th2", "th3"]);

    // 6-card wall -> 2 batches
    expect(byId.get("s10_cards")!.beats).toHaveLength(2);

    // 4-item timeline -> 2 batches
    expect(byId.get("s11_timeline")!.beats).toHaveLength(2);
  });

  test("chart without events or insights collapses to 1 beat", () => {
    const scene: DraftScene = {
      id: "chart_simple",
      type: "chart",
      transition: "fade",
      content: {
        title: "Simple",
        chartType: "line",
        series: [{ id: "s1", name: "Val" }],
        data: [
          { id: "d1", label: "A", values: [1] },
          { id: "d2", label: "B", values: [2] },
        ],
      },
      narration: "[show:d1]A 到 [show:d2]B。",
    };
    const plan = planSceneBeats(scene, { stepMode: "progressive" });
    expect(plan.beats).toHaveLength(1);
  });
});

describe("DigestBuilder & FFMETADATA", () => {
  test("losslessly formats all 11 templates into Markdown digest", () => {
    const draft = buildFull11TemplateDraft();
    const md = buildDeckDigestMarkdown(draft);

    expect(md).toContain("---\ntitle:");
    expect(md).toContain("## 目录");
    expect(md).toContain("```typescript");
    expect(md).toContain("```mermaid");
    expect(md).toContain("flowchart LR");
    expect(md).toContain("| 维度 | Native | Snapshot |");
    expect(md).toContain("| Q4 | 80 | 爆发 |");
    expect(md).toContain("**主持人**：");
    expect(md).toContain("**架构师**：");
    expect(md).toContain("开场互动提问");
  });

  test("generates speaker notes, ppt-master notes/total.md, and handoff deck.md", () => {
    const draft = buildFull11TemplateDraft();
    const plans = planDeckBeats(draft, "progressive");

    const compareNotes = buildSlideSpeakerNotes(
      draft.scenes[3]!,
      plans[3]!,
      draft.meta.voices,
    );
    expect(compareNotes).toContain("【初始视图 · 图片型】");
    expect(compareNotes).toContain("【点击 1 · 原生型】");

    const totalNotes = buildPptMasterNotesMarkdown(draft, plans);
    expect(totalNotes).toContain("## Slide 01:");
    expect(totalNotes).toContain("## Slide 11:");

    const assetMap = new Map([["s07_media:arch_mmd", "assets/arch_mmd.mmd"]]);
    const deckMd = buildHandoffDeckMarkdown(draft, plans, assetMap);
    expect(deckMd).toContain("## Design System");
    expect(deckMd).toContain("#031427");
    expect(deckMd).toContain("assets/arch_mmd.mmd");
    expect(deckMd).toContain("建议动画节拍（Beat）");
  });

  test("escapes FFMETADATA1 special chars and builds monotonic chapters", () => {
    expect(escapeFfmetadataValue("a=b;c#d\\e\nf")).toBe(
      "a\\=b\\;c\\#d\\\\e\\\nf",
    );
    expect(mapLanguageToIso639_2("zh")).toBe("zho");
    expect(mapLanguageToIso639_2("zh-CN")).toBe("zho");
    expect(mapLanguageToIso639_2("en-US")).toBe("eng");
    expect(mapLanguageToIso639_2("mixed")).toBe("und");

    const draft = buildFull11TemplateDraft();
    const finalIR = mockHydrate(draft);
    const meta = buildFfmetadataContent(finalIR, finalIR.meta.totalDurationInFrames / 30);

    expect(meta.startsWith(";FFMETADATA1\n")).toBe(true);
    expect(meta).toContain("title=演动 AI 多态交付测试 \\= 2026 \\#1\\; demo");
    expect(meta).toContain("show_motion_digest=");
    const chapterCount = (meta.match(/\[CHAPTER\]/g) ?? []).length;
    expect(chapterCount).toBe(11);

    const compact = buildCompactVideoMetadataDigest(finalIR, 512);
    expect(new TextEncoder().encode(compact).byteLength).toBeLessThanOrEqual(512);
  });
});
