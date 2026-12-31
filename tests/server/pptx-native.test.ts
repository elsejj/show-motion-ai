import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  buildNativePptxBuffer,
  normalizeSlideShapeIds,
  toHex6,
} from "../../src/server/services/pptx";
import { parseZipEntries } from "../../src/server/utils/zip";
import { planDeckBeats } from "../../src/shared/export";
import type { DraftIR } from "../../src/shared/ir/types";

function assertUniqueSlideShapeIds(slideXml: string, label: string): void {
  const spTreeStart = slideXml.indexOf("<p:spTree");
  const spTreeEnd = slideXml.lastIndexOf("</p:spTree>");
  expect(spTreeStart).toBeGreaterThanOrEqual(0);
  const spTree = slideXml.slice(spTreeStart, spTreeEnd);
  const ids = [...spTree.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map(
    (m) => m[1]!,
  );
  const unique = new Set(ids);
  if (unique.size !== ids.length) {
    throw new Error(`Duplicate cNvPr IDs in ${label}: ${ids.join(", ")}`);
  }
}

function buildAllTemplatesAndChartsDraft(width = 1920, height = 1080): DraftIR {
  return {
    schemaVersion: "1.0",
    meta: {
      title: "M3 全模板原生 PPTX 验证",
      theme: "tech-dark",
      fps: 30,
      width,
      height,
      language: "zh",
      voice: "multi_male_taocheng_v3_uranus_bigtts",
      burnCaptions: false,
    },
    scenes: [
      {
        id: "s01_cover",
        chapter: "开场",
        type: "cover",
        transition: "fade",
        content: {
          badge: "NATIVE PPTX",
          eyebrow: "EDITABLE + AI FRIENDLY",
          title: "务实原生可编辑",
          titleAccent: "11 模板全覆盖",
          subtitle: "Shiki 高亮 + 原生表格 + 原生图表",
          author: "show-motion-ai",
          date: "2026.12",
          highlights: [{ label: "Editability", value: "100%" }],
        },
        narration: "欢迎观看原生可编辑 PPTX 演示。",
      },
      {
        id: "s02_stmt",
        chapter: "开场",
        type: "statement",
        transition: "fade",
        content: {
          sectionLabel: "理念",
          statement: {
            id: "stmt1",
            text: "原生结构化 PPTX 让人类与 AI 同时受益",
            accentText: "同时受益",
            emphasis: { id: "stmt_m", mark: "highlight", targetText: "原生结构化" },
          },
          detail: "双层价值：人可编辑，AI 零误差解析。",
          attribution: "show-motion-ai",
        },
        narration: "[show:stmt1]原生结构化 PPTX 让[mark:stmt_m]人类与 AI 同时受益。",
      },
      {
        id: "s03_steps",
        chapter: "模板",
        type: "steps",
        transition: "slide-left",
        content: {
          title: "三步工作流",
          steps: [
            { id: "st1", title: "编写剧本", description: "单一语义源" },
            { id: "st2", title: "收敛节拍", description: "每页 ≤ 3 次点击", highlighted: true },
            { id: "st3", title: "一键导出", description: "零 TTS 秒出" },
          ],
          summary: { label: "SPEED", value: "< 1s" },
        },
        narration: "[show:st1]编写剧本，[show:st2]收敛节拍，[show:st3]一键导出。",
      },
      {
        id: "s04_compare",
        chapter: "模板",
        type: "compare",
        transition: "fade",
        content: {
          title: "模式对比",
          slots: {
            left: {
              id: "cmp_l",
              title: "快照版",
              tone: "neutral",
              items: [{ id: "li1", text: "像素 100% 还原", value: "Snapshot" }],
            },
            right: {
              id: "cmp_r",
              title: "原生版",
              tone: "positive",
              items: [{ id: "ri1", text: "可编辑且 AI 友好", value: "Native" }],
            },
          },
        },
        narration: "[show:cmp_l]快照版强还原。[show:cmp_r]原生版可编辑。",
      },
      {
        id: "s05_code",
        chapter: "模板",
        type: "code",
        transition: "fade",
        content: {
          title: "Shiki 语法高亮",
          language: "typescript",
          filename: "demo.ts",
          code: 'export const greet = (name: string): string => {\n  return `Hello, ${name}!`;\n};',
          highlights: [
            { id: "hl1", lines: [1, 1], label: "导出箭头函数" },
            { id: "hl2", lines: [2, 2], label: "模板字符串返回" },
          ],
        },
        narration: "看这段代码，[show:hl1]导出函数，[show:hl2]返回问候。",
      },
      {
        id: "s06_metrics",
        chapter: "模板",
        type: "metrics",
        transition: "fade",
        content: {
          title: "关键指标",
          cards: [
            { id: "m1", label: "模板覆盖", value: "11", unit: "套", delta: "+100%", trend: "up" },
            { id: "m2", label: "Python 依赖", value: "0", unit: "个", delta: "纯 TS", trend: "flat" },
          ],
          contextItems: [{ label: "Runtime", value: "Bun 1.5" }],
        },
        narration: "[show:m1]11 套模板全覆盖，[show:m2]零 Python 依赖。",
      },
      {
        id: "s07_media",
        chapter: "模板",
        type: "media",
        transition: "fade",
        assets: [{ id: "arch", kind: "mermaid", prompt: "flowchart LR\n  A --> B", fallbackText: "架构图占位" }],
        content: {
          title: "架构展示",
          layout: "split-left-text",
          assetId: "arch",
          caption: "系统架构",
          points: [{ id: "mp1", title: "解耦", text: "无强绑定" }],
        },
        narration: "这是架构图，[show:mp1]保持解耦。",
      },
      {
        id: "s08_table",
        chapter: "数据",
        type: "table",
        transition: "fade",
        content: {
          title: "原生数据表",
          columns: [
            { id: "c1", label: "特性", align: "left" },
            { id: "c2", label: "Native", align: "center" },
            { id: "c3", label: "备注", align: "right" },
          ],
          rows: [
            { id: "r1", cells: ["可编辑文字", "支持", "双击即改"] },
            { id: "r2", cells: ["原生表格", "支持", "真实 a:tbl"] },
          ],
          highlights: [{ id: "th1", scope: "cell", rowId: "r2", colId: "c2", label: "核心亮点" }],
        },
        narration: "[show:c1]查看表格，[show:r1]文字可编辑，[show:r2]表格也是原生的。[mark:th1]亮点突出。",
      },
      {
        id: "s09_cards",
        chapter: "模板",
        type: "cards",
        transition: "fade",
        content: {
          title: "卡片网格",
          columns: 3,
          cards: [
            { id: "k1", title: "卡片一", description: "说明 A", metric: "10x" },
            { id: "k2", title: "卡片二", description: "说明 B", metric: "0 误差" },
            { id: "k3", title: "卡片三", description: "说明 C", metric: "100%" },
          ],
        },
        narration: "[show:k1]卡片一，[show:k2]卡片二，[show:k3]卡片三。",
      },
      {
        id: "s10_timeline",
        chapter: "模板",
        type: "timeline",
        transition: "fade",
        content: {
          title: "演进里程碑",
          milestones: [
            { id: "t1", timeLabel: "M1", title: "AI 底座", status: "done" },
            { id: "t2", timeLabel: "M2", title: "快照版", status: "done" },
            { id: "t3", timeLabel: "M3", title: "原生版", status: "active" },
          ],
        },
        narration: "[show:t1]M1 完成，[show:t2]M2 完成，[show:t3]M3 推进中。",
      },
      {
        id: "s11_chart_bar",
        chapter: "数据",
        type: "chart",
        transition: "fade",
        content: {
          title: "柱状图",
          chartType: "bar",
          unit: "万",
          series: [{ id: "sb1", name: "营收" }],
          data: [
            { id: "db1", label: "Q1", values: [120] },
            { id: "db2", label: "Q2", values: [180] },
            { id: "db3", label: "Q3", values: [260] },
          ],
          insights: [{ id: "ib1", label: "增速", value: "+116%" }],
        },
        narration: "[show:db1]Q1 120 到 [show:db3]Q3 260，[show:ib1]增速显著。",
      },
      {
        id: "s12_chart_line",
        chapter: "数据",
        type: "chart",
        transition: "fade",
        content: {
          title: "折线图",
          chartType: "line",
          series: [{ id: "sl1", name: "留存" }],
          data: [
            { id: "dl1", label: "W1", values: [80] },
            { id: "dl2", label: "W2", values: [72] },
            { id: "dl3", label: "W3", values: [69] },
          ],
        },
        narration: "[show:dl1]看留存曲线变化趋势。",
      },
      {
        id: "s13_chart_pie",
        chapter: "数据",
        type: "chart",
        transition: "fade",
        content: {
          title: "饼图",
          chartType: "pie",
          series: [{ id: "sp1", name: "占比" }],
          data: [
            { id: "dp1", label: "原生", values: [70] },
            { id: "dp2", label: "快照", values: [30] },
          ],
        },
        narration: "[show:dp1]原生占比七成。",
      },
      {
        id: "s14_chart_combo",
        chapter: "数据",
        type: "chart",
        transition: "fade",
        content: {
          title: "组合图",
          chartType: "combo",
          unit: "亿",
          secondaryUnit: "%",
          series: [
            { id: "sc1", name: "规模", renderAs: "bar", yAxis: "left" },
            { id: "sc2", name: "增速", renderAs: "line", yAxis: "right" },
          ],
          data: [
            { id: "dc1", label: "2024", values: [10, 12] },
            { id: "dc2", label: "2025", values: [15, 50] },
          ],
        },
        narration: "[show:dc1]规模与增速双轴对比。",
      },
      {
        id: "s15_chart_funnel",
        chapter: "数据",
        type: "chart",
        transition: "fade",
        content: {
          title: "漏斗图",
          chartType: "funnel",
          series: [{ id: "sf1", name: "用户" }],
          data: [
            { id: "df1", label: "访问", values: [1000] },
            { id: "df2", label: "试用", values: [350] },
            { id: "df3", label: "导出", values: [120] },
          ],
        },
        narration: "[show:df1]从访问到最终导出的转化漏斗。",
      },
      {
        id: "s16_chart_div",
        chapter: "数据",
        type: "chart",
        transition: "fade",
        content: {
          title: "双向柱图",
          chartType: "diverging-bar",
          unit: "%",
          series: [{ id: "sd1", name: "涨跌幅" }],
          data: [
            { id: "dd1", label: "科技", values: [18.5] },
            { id: "dd2", label: "地产", values: [-9.2] },
          ],
        },
        narration: "[show:dd1]板块强弱对比非常清晰。",
      },
    ],
  };
}

describe("M3 Native PPTX Exporter", () => {
  test("toHex6 blends rgba colors and strips #", () => {
    expect(toHex6("#38bdf8", "000000")).toBe("38BDF8");
    expect(toHex6("rgba(255, 255, 255, 0.5)", "000000", "000000")).toBe("808080");
    expect(toHex6(undefined, "#112233")).toBe("112233");
  });

  test("normalizeSlideShapeIds fixes duplicate cNvPr IDs inside spTree", () => {
    const dupXml = `<p:sld><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/></p:nvGrpSpPr><p:sp><p:cNvPr id="2" name="a"/></p:sp><p:graphicFrame><p:cNvPr id="2" name="Table 0"/></p:graphicFrame><p:sp><p:cNvPr id="5" name="b"/></p:sp></p:spTree></p:cSld></p:sld>`;
    const fixed = normalizeSlideShapeIds(dupXml);
    assertUniqueSlideShapeIds(fixed, "dup-test");
    expect(fixed).toContain('id="1" name=""');
    expect(fixed).toContain('id="2" name="a"');
    expect(fixed).toContain('id="3" name="Table 0"');
    expect(fixed).toContain('id="4" name="b"');
  });

  test("exports all 11 templates and 6 chart types with unique IDs, native tables, charts, xlsx, and Shiki colors", async () => {
    const draft = buildAllTemplatesAndChartsDraft();
    const plans = planDeckBeats(draft, "progressive");
    const res = await buildNativePptxBuffer({
      ir: draft,
      plans,
      includeNotes: true,
    });

    expect(res.slideCount).toBe(16);

    const entries = parseZipEntries(res.pptxBytes);
    const dec = new TextDecoder();
    const byPath = new Map(entries.map((e) => [e.path, dec.decode(e.bytes)]));

    // Every single slide must have strictly unique shape IDs
    for (let i = 1; i <= 16; i++) {
      const xml = byPath.get(`ppt/slides/slide${i}.xml`);
      expect(xml).toBeDefined();
      assertUniqueSlideShapeIds(xml!, `slide${i}.xml`);
      // Verify all animated spids exist on the slide
      const validIds = new Set(
        [...xml!.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => m[1]!),
      );
      for (const m of xml!.matchAll(/<p:spTgt spid="(\d+)"\/>/g)) {
        expect(validIds.has(m[1]!)).toBe(true);
      }
    }

    // Native table (<a:tbl>)
    const tableXml = byPath.get("ppt/slides/slide8.xml")!;
    expect(tableXml).toContain("<a:tbl>");
    expect(tableXml).toContain("原生表格");
    expect((tableXml.match(/nodeType="clickEffect"/g) ?? []).length).toBe(1);

    // Shiki syntax-highlighted native code runs (multiple distinct srgbClr values)
    const codeXml = byPath.get("ppt/slides/slide5.xml")!;
    expect(codeXml).toContain("export");
    expect(codeXml).toContain("greet");
    const codeColors = new Set([...codeXml.matchAll(/<a:srgbClr val="([0-9A-F]{6})"/g)].map((m) => m[1]!));
    expect(codeColors.size).toBeGreaterThan(4);

    // Native charts & embedded xlsx workbooks (bar, line, pie, combo => 4 charts)
    const chartXmls = entries.filter((e) => /^ppt\/charts\/chart\d+\.xml$/.test(e.path));
    const xlsxFiles = entries.filter((e) => /^ppt\/embeddings\/.*\.xlsx$/.test(e.path));
    expect(chartXmls.length).toBe(4);
    expect(xlsxFiles.length).toBe(4);

    // Native vector funnel & diverging-bar text
    expect(byPath.get("ppt/slides/slide15.xml")!).toContain("访问");
    expect(byPath.get("ppt/slides/slide16.xml")!).toContain("科技");
    expect(byPath.get("ppt/slides/slide16.xml")!).toContain("地产");

    // Sections present
    expect(byPath.get("ppt/presentation.xml")!).toContain("<p14:sectionLst");

    // Speaker notes present
    expect(byPath.get("ppt/notesSlides/notesSlide4.xml")!).toContain("【初始视图");
  });

  test("handles portrait 1080x1920 cleanly across all templates", async () => {
    const draft = buildAllTemplatesAndChartsDraft(1080, 1920);
    const plans = planDeckBeats(draft, "final");
    const res = await buildNativePptxBuffer({ ir: draft, plans });
    expect(res.slideCount).toBe(16);

    const entries = parseZipEntries(res.pptxBytes);
    const presXml = new TextDecoder().decode(
      entries.find((e) => e.path === "ppt/presentation.xml")!.bytes,
    );
    const m = /<p:sldSz\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"/.exec(presXml);
    expect(m).not.toBeNull();
    expect(Number(m![2])).toBeGreaterThan(Number(m![1]));
  });

  test("compiles all real workspace projects into valid native PPTX decks with zero duplicate IDs", async () => {
    const projectsDir = path.resolve("workspace/projects");
    if (!existsSync(projectsDir)) return;

    const dec = new TextDecoder();
    for (const slug of readdirSync(projectsDir)) {
      const draftPath = path.join(projectsDir, slug, "draft.ir.json");
      if (!existsSync(draftPath)) continue;
      const ir = JSON.parse(readFileSync(draftPath, "utf8")) as DraftIR;
      const plans = planDeckBeats(ir, "progressive");
      const res = await buildNativePptxBuffer({ ir, plans });
      expect(res.slideCount).toBe(ir.scenes.length);

      const entries = parseZipEntries(res.pptxBytes);
      for (let i = 1; i <= ir.scenes.length; i++) {
        const entry = entries.find((e) => e.path === `ppt/slides/slide${i}.xml`);
        expect(entry).toBeDefined();
        assertUniqueSlideShapeIds(dec.decode(entry!.bytes), `${slug}/slide${i}.xml`);
      }
    }
  });
});
