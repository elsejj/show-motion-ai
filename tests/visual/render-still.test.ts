import { afterAll, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { openBrowser, renderStill, selectComposition } from "@remotion/renderer";
import { loadConfig } from "../../src/server/config";
import { RenderService } from "../../src/server/services/render-service";
import { WorkspaceService } from "../../src/server/services/workspace-service";
import { createSolidPng, probeImageDimensions } from "../../src/server/utils/image-probe";
import { mockHydrate } from "../../src/shared/hydration/mock-hydrator";
import { createDefaultMeta, createDefaultScene } from "../../src/shared/ir/defaults";
import type { DraftIR, DraftScene, SceneType, ThemeId } from "../../src/shared/ir/types";
import { validateDraftIR } from "../../src/shared/validator/validate";

function createMaxLengthScenes(): DraftScene[] {
  return [
    {
      id: "s1_cover",
      type: "cover",
      transition: "fade",
      content: {
        eyebrow: "全极限测试十六字眉题标签文案展示",
        title: "极限二十字主标题测试全场景防爆版排版效果",
        subtitle:
          "这是一段用于验证副标题最大允许长度四十个中文字符时在横屏和竖屏下绝不溢出的文案",
        author: "Visual Regression Suite · 2026",
        badgeId: "cover_badge",
      },
      narration:
        "欢迎进入视觉防爆版回归测试。[show:cover_badge]我们将验证极限字数下的封面排版与字幕安全区。",
    },
    {
      id: "s2_statement",
      type: "statement",
      transition: "fade",
      content: {
        eyebrow: "十八字极限引导小标题文案展示",
        statement: {
          id: "stmt_max",
          text: "这是一句刚好达到四十五个中文字符上限的超级核心观点金句测试文本用来验证居中自适应缩放效果",
          emphasis: {
            id: "stmt_mark",
            mark: "highlight",
            targetText: "超级核心观点金句",
          },
        },
        attribution: "来源：三十字上限出处说明测试文案内容演示效果验证",
      },
      narration:
        "[show:stmt_max]请看这句[mark:stmt_mark]超级核心观点金句，测试极长文本下的居中与荧光笔标记。",
    },
    {
      id: "s3_steps",
      type: "steps",
      transition: "slide-left",
      content: {
        title: "五步极限步骤标题二十字防爆版测试",
        layout: "vertical",
        steps: [1, 2, 3, 4, 5].map((n) => ({
          id: `st_${n}`,
          label: `Step 0${n}`,
          title: `第十六字极限步骤标题测试第${n}项`,
          description: `三十二字极限说明文本测试五条同时展示时不会溢出第${n}项内容验证`,
        })),
      },
      narration:
        "[show:st_1][show:st_2][show:st_3][show:st_4][show:st_5]五步极限测试流程已全部展开，确认排版紧凑清晰。",
    },
    {
      id: "s4_compare",
      type: "compare",
      transition: "wipe",
      content: {
        title: "左右对比极限二十字标题测试展示页",
        slots: {
          left: {
            id: "cmp_l",
            title: "十四字左栏极限标题展示",
            tone: "negative",
            items: [1, 2, 3, 4].map((n) => ({
              id: `li_${n}`,
              text: `左栏二十五字极限对比条目测试文案内容第${n}条完整展示`,
            })),
          },
          right: {
            id: "cmp_r",
            title: "十四字右栏极限标题展示",
            tone: "positive",
            items: [1, 2, 3, 4].map((n) => ({
              id: `ri_${n}`,
              text: `右栏二十五字极限对比条目测试文案内容第${n}条完整展示`,
              ...(n === 1
                ? {
                    emphasis: {
                      id: "cmp_mark",
                      mark: "underline" as const,
                      targetText: "极限对比条目",
                    },
                  }
                : {}),
            })),
          },
        },
      },
      narration:
        "[show:cmp_l][show:cmp_r]双栏极限四条对比全部显示，并触发[mark:cmp_mark]手绘下划线效果。",
    },
    {
      id: "s5_code",
      type: "code",
      transition: "fade",
      content: {
        title: "十六行超宽代码块防爆版回归测试页",
        language: "typescript",
        filename: "max-lines-stress-test.ts",
        code: Array.from(
          { length: 16 },
          (_, i) =>
            `export const line${String(i + 1).padStart(2, "0")} = "line_${i + 1}_padding_to_verify_72_char_width_safe_ok";`,
        ).join("\n"),
        highlights: [
          {
            id: "hl_max",
            lines: [1, 4],
            label: "二十四字极限代码高亮注解说明文案展示测试",
            emphasis: { id: "hl_mark", mark: "zoom" },
          },
        ],
      },
      narration:
        "代码场景支持最多十六行与七十二字符宽度，[show:hl_max]现在高亮前四行并展示底部的注解卡片。",
    },
    {
      id: "s6_metrics",
      type: "metrics",
      transition: "slide-left",
      content: {
        title: "四张核心指标卡片极限字数测试页面",
        cards: [1, 2, 3, 4].map((n) => ({
          id: `mc_${n}`,
          label: `十四字指标名第${n}项测试展示`,
          value: n === 1 ? "99.999999%" : `+${n * 123}.45%`,
          delta: "+24.8% YoY",
          trend: n % 2 === 0 ? ("down" as const) : ("up" as const),
          caption: `二十四字指标极限说明文案测试第${n}张卡片完整展示`,
        })),
      },
      narration:
        "[show:mc_1][show:mc_2][show:mc_3][show:mc_4]四张核心指标卡片同时排列，验证横竖屏网格自适应不遮挡字幕。",
    },
    {
      id: "s7_media",
      type: "media",
      transition: "none",
      assets: [
        {
          id: "hero_img",
          kind: "ai-image",
          prompt:
            "Isometric high-tech cloud architecture diagram with glowing cyan pipelines and dark slate background",
          aspectRatio: "16:9",
          fallbackText: "降级占位卡片测试文案：即使无配图也保持优雅对齐",
        },
      ],
      content: {
        title: "图文混排极限字数与四要点测试页面",
        layout: "split-right-text",
        assetId: "hero_img",
        caption: "二十八字极限图注说明文字测试在底部安全区上方清晰展示",
        points: [1, 2, 3, 4].map((n) => ({
          id: `mp_${n}`,
          text: `二十六字极限图文解说要点测试文案第${n}条完整内容展示`,
        })),
      },
      narration:
        "[show:mp_1][show:mp_2][show:mp_3][show:mp_4]最后验证图文混排场景的四个极限要点以及底部字幕安全区。",
    },
    {
      id: "s8_chart_bar",
      type: "chart",
      transition: "fade",
      content: {
        badge: "Data Chart",
        title: "极限八类目三系列柱状图压测展示",
        subtitle: "验证多系列柱状图与倾斜横轴标签在横竖屏下不重叠不裁切",
        chartType: "bar",
        unit: "ms",
        sourceNote: "Benchmark · 2026 Q4",
        series: [
          { id: "bar_s1", name: "基准方案延迟", tone: "secondary" },
          { id: "bar_s2", name: "增量缓存方案", tone: "primary" },
          { id: "bar_s3", name: "目标阈值线", tone: "positive" },
        ],
        data: Array.from({ length: 8 }, (_, i) => ({
          id: `bd_${i + 1}`,
          label: `阶段类目第${i + 1}项`,
          values: [120 + i * 18, 42 + i * 6, 65],
          ...(i === 4
            ? {
                annotation: "关键拐点",
                highlighted: true,
                emphasis: {
                  id: "bd_5_mark",
                  mark: "highlight" as const,
                  targetText: "关键拐点",
                },
              }
            : {}),
        })),
        insights: [
          {
            id: "bi_1",
            label: "平均降幅",
            value: "-64.5%",
            emphasis: { id: "bi_1_mark", mark: "zoom" as const },
          },
          { id: "bi_2", label: "样本总量", value: "12,800" },
        ],
      },
      narration:
        "[show:bar_s1][show:bar_s2][show:bar_s3]八组三系列柱状图依次升起，[show:bd_5][mark:bd_5_mark]第五项出现关键拐点，[show:bi_1][mark:bi_1_mark]平均降幅超过六成。",
    },
    {
      id: "s9_chart_line",
      type: "chart",
      transition: "fade",
      content: {
        title: "双系列折线趋势与节点标注压测",
        chartType: "line",
        unit: "%",
        series: [
          { id: "ln_s1", name: "线上命中率", tone: "primary" },
          { id: "ln_s2", name: "基线对照", tone: "secondary" },
        ],
        data: [1, 2, 3, 4, 5, 6].map((n) => ({
          id: `ld_${n}`,
          label: `第${n}周数据`,
          values: [52 + n * 7, 45 + n * 2],
          ...(n === 4
            ? {
                annotation: "版本发布",
                highlighted: true,
                emphasis: {
                  id: "ld_4_mark",
                  mark: "circle" as const,
                  targetText: "版本发布",
                },
              }
            : {}),
        })),
      },
      narration:
        "[show:ln_s1][show:ln_s2]双折线随时间演化绘制，[show:ld_4][mark:ld_4_mark]第四周版本发布后命中率显著拉开差距。",
    },
    {
      id: "s10_chart_pie",
      type: "chart",
      transition: "fade",
      content: {
        title: "六分片环图与长标签图例压测页",
        chartType: "pie",
        unit: "%",
        series: [{ id: "pie_s1", name: "成本占比" }],
        data: [
          { id: "pd_1", label: "音频合成服务", values: [28], annotation: "48kHz" },
          {
            id: "pd_2",
            label: "视觉资产水合",
            values: [32],
            annotation: "主力开销",
            highlighted: true,
            emphasis: { id: "pd_2_mark", mark: "zoom" as const },
          },
          { id: "pd_3", label: "大纲剧本编排", values: [15] },
          { id: "pd_4", label: "无头帧渲染", values: [14] },
          { id: "pd_5", label: "后处理混音", values: [7] },
          { id: "pd_6", label: "存储与分发", values: [4] },
        ],
      },
      narration:
        "[show:pie_s1]看六分片环图分布，[show:pd_2][mark:pd_2_mark]视觉资产水合占三十二个百分点，外扩高亮清晰可辨。",
    },
    {
      id: "s11_chart_funnel",
      type: "chart",
      transition: "none",
      content: {
        title: "六层漏斗转化率自动计算压测页",
        chartType: "funnel",
        unit: "人",
        series: [{ id: "fn_s1", name: "用户数" }],
        data: [
          { id: "fn_1", label: "访问落地页", values: [10000] },
          { id: "fn_2", label: "注册登录", values: [6200] },
          { id: "fn_3", label: "创建项目", values: [4100] },
          {
            id: "fn_4",
            label: "完成首片水合",
            values: [2850],
            annotation: "核心激活",
            highlighted: true,
            emphasis: { id: "fn_4_mark", mark: "highlight" as const, targetText: "核心激活" },
          },
          { id: "fn_5", label: "导出高清成片", values: [1920] },
          { id: "fn_6", label: "七日复访留存", values: [1150] },
        ],
      },
      narration:
        "最后是六层漏斗图，[show:fn_1][show:fn_4][mark:fn_4_mark]完成首片水合作为核心激活节点，右侧自动展示层级转化率。",
    },
    {
      id: "s12_table",
      type: "table",
      transition: "none",
      content: {
        badge: "Data Table",
        title: "六列八行极限数据表格高亮压测页",
        subtitle: "验证最大行列容量与旁白驱动的行列单元格聚光灯在横竖屏下不溢出",
        highlightFirstColumn: true,
        columns: [
          { id: "tc_1", label: "十四字核心维度名称列", align: "left" },
          { id: "tc_2", label: "基准延迟数值", align: "center" },
          { id: "tc_3", label: "优化延迟数值", align: "center" },
          { id: "tc_4", label: "吞吐量对比列", align: "center" },
          { id: "tc_5", label: "缓存命中率列", align: "center" },
          { id: "tc_6", label: "综合提升幅度", align: "right" },
        ],
        rows: Array.from({ length: 8 }, (_, idx) => ({
          id: `tr_${idx + 1}`,
          cells: [
            `测试阶段维度第${idx + 1}行指标`,
            `${120 + idx * 15} ms`,
            `${18 + idx * 3} ms`,
            `${420 + idx * 40} req/s`,
            `${88 + idx}%`,
            `-${78 + idx}%`,
          ],
        })),
        highlights: [
          {
            id: "thl_col",
            scope: "column",
            colId: "tc_3",
            tone: "primary",
            tag: "核心列",
            label: "优化后延迟全览",
            note: "全链路平均耗时稳定控制在三十毫秒以内",
          },
          {
            id: "thl_row",
            scope: "row",
            rowId: "tr_4",
            tone: "secondary",
            tag: "关键阶段",
            label: "第四阶段重点对比",
            note: "吞吐与命中率在第四阶段实现同步跃升",
          },
          {
            id: "thl_cell",
            scope: "cell",
            rowId: "tr_6",
            colId: "tc_6",
            tone: "positive",
            tag: "最优单点",
            label: "综合降幅达八十三",
            note: "第六阶段综合延迟下降幅度达到全表峰值",
          },
        ],
        sourceNote: "Benchmark · 6x8 Table",
      },
      narration:
        "来看六列八行极限表格。[mark:thl_col]先聚焦第三列优化后延迟，[mark:thl_row]再看第四行关键阶段表现，[mark:thl_cell]最后锁定第六行最右侧综合提升单元格。",
    },
  ];
}

const cleanups: Array<() => Promise<void>> = [];

afterAll(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

describe("T4.5 + Wave 2 Visual anti-overflow regression matrix (12 scenes × 3 themes × 16:9 & 9:16)", () => {
  test("renders 72 extreme-length stills across 3 themes and both aspect ratios without crashes", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-vis-"));
    cleanups.push(() => rm(tmpDir, { recursive: true, force: true }));

    const config = loadConfig({ WORKSPACE_DIR: tmpDir });
    const workspace = new WorkspaceService(tmpDir);
    await workspace.ensureInitialized();
    const renderService = new RenderService(config, workspace);

    // Seed stale artifacts + outdated fingerprint to verify ensureRemotionBundle clears them.
    const staleChunkPath = path.join(workspace.remotionBundleDir, "stale-old.bundle.js");
    await Bun.write(staleChunkPath, "// stale chunk");
    await Bun.write(path.join(workspace.remotionBundleDir, ".fingerprint"), "stale-fp");

    const serveUrl = await renderService.ensureRemotionBundle();
    expect(await Bun.file(staleChunkPath).exists()).toBe(false);
    expect(await Bun.file(path.join(workspace.remotionBundleDir, "index.html")).exists()).toBe(true);
    const browser = await openBrowser("chrome");
    cleanups.push(() => browser.close({ silent: true }));

    const themes: ThemeId[] = ["tech-dark", "clean-light", "editorial"];
    const ratios = [
      { label: "16x9", width: 1920, height: 1080 },
      { label: "9x16", width: 1080, height: 1920 },
    ] as const;

    const maxScenes = createMaxLengthScenes();

    for (const ratio of ratios) {
      for (const theme of themes) {
        const draftIR: DraftIR = {
          schemaVersion: "1.0",
          meta: createDefaultMeta({
            title: "Visual Matrix",
            theme,
            width: ratio.width,
            height: ratio.height,
            burnCaptions: true,
          }),
          scenes: maxScenes,
        };

        const validation = validateDraftIR(draftIR);
        expect(validation.valid).toBe(true);

        const finalIR = mockHydrate(draftIR);
        const composition = await selectComposition({
          serveUrl,
          id: "DeckVideo",
          inputProps: { ir: finalIR, previewShowCaptions: true },
          puppeteerInstance: browser,
        });

        for (const scene of finalIR.scenes) {
          // Pick a frame where captions & cues are active
          const targetFrame = Math.min(
            finalIR.meta.totalDurationInFrames - 1,
            scene.startFrame +
              Math.max(
                scene.audio.leadInFrames + 5,
                Math.floor(scene.durationInFrames * 0.55),
              ),
          );

          const outPng = path.join(
            tmpDir,
            `${ratio.label}_${theme}_${scene.id}.png`,
          );
          await renderStill({
            composition,
            serveUrl,
            output: outPng,
            frame: targetFrame,
            inputProps: { ir: finalIR, previewShowCaptions: true },
            puppeteerInstance: browser,
          });

          const pngBytes = new Uint8Array(await Bun.file(outPng).arrayBuffer());
          expect(pngBytes.byteLength).toBeGreaterThan(5_000);
          const dims = probeImageDimensions(pngBytes, "image/png");
          expect(dims.width).toBe(ratio.width);
          expect(dims.height).toBe(ratio.height);
        }
      }
    }

    // Verify Brand Kit logo rendering across top-left, top-right, bottom-right in 16:9 & 9:16
    const logoPng = createSolidPng(120, 40, [255, 107, 0, 255]);
    const logoDataUrl = `data:image/png;base64,${Buffer.from(logoPng).toString("base64")}`;
    for (const ratio of ratios) {
      for (const logoPosition of ["top-left", "top-right", "bottom-right"] as const) {
        const brandedDraft: DraftIR = {
          schemaVersion: "1.0",
          meta: createDefaultMeta({
            title: `Branded ${logoPosition}`,
            theme: "tech-dark",
            width: ratio.width,
            height: ratio.height,
            burnCaptions: true,
            brandKit: {
              name: "Acme",
              primaryColor: "#FF6B00",
              secondaryColor: "#14B8A6",
              logoUrl: logoDataUrl,
              logoPosition,
              logoOpacity: 0.85,
            },
          }),
          scenes: [maxScenes[0]!, maxScenes[2]!],
        };
        const brandedFinal = mockHydrate(brandedDraft);
        const composition = await selectComposition({
          serveUrl,
          id: "DeckVideo",
          inputProps: { ir: brandedFinal, previewShowCaptions: true },
          puppeteerInstance: browser,
        });
        const outPng = path.join(tmpDir, `brand_${ratio.label}_${logoPosition}.png`);
        await renderStill({
          composition,
          serveUrl,
          output: outPng,
          frame: Math.min(
            brandedFinal.meta.totalDurationInFrames - 1,
            brandedFinal.scenes[1]!.startFrame + 15,
          ),
          inputProps: { ir: brandedFinal, previewShowCaptions: true },
          puppeteerInstance: browser,
        });
        const pngBytes = new Uint8Array(await Bun.file(outPng).arrayBuffer());
        expect(pngBytes.byteLength).toBeGreaterThan(5_000);
        const dims = probeImageDimensions(pngBytes, "image/png");
        expect(dims.width).toBe(ratio.width);
        expect(dims.height).toBe(ratio.height);
      }
    }

    // Verify Wave 3 fontPreset variants (tech-mono, editorial-serif) & regionZoom focused frame
    const zoomImgBytes = createSolidPng(640, 360, [56, 189, 248, 255]);
    const zoomImgDataUrl = `data:image/png;base64,${Buffer.from(zoomImgBytes).toString("base64")}`;
    const mediaTemplate = structuredClone(maxScenes[6]!);
    if (mediaTemplate.type === "media") {
      mediaTemplate.content.points[0]!.regionZoom = {
        x: 0.1,
        y: 0.15,
        width: 0.35,
        height: 0.3,
      };
    }

    for (const fontPreset of ["tech-mono", "editorial-serif"] as const) {
      const fontDraft: DraftIR = {
        schemaVersion: "1.0",
        meta: createDefaultMeta({
          title: `Font ${fontPreset}`,
          theme: fontPreset === "editorial-serif" ? "editorial" : "tech-dark",
          width: 1920,
          height: 1080,
          burnCaptions: true,
          brandKit: {
            name: `Preset ${fontPreset}`,
            fontPreset,
          },
        }),
        scenes: [maxScenes[0]!, mediaTemplate],
      };
      const fontFinal = mockHydrate(fontDraft);
      if (fontFinal.scenes[1]?.type === "media") {
        fontFinal.scenes[1].resolvedAssets[fontFinal.scenes[1].content.assetId] = {
          id: fontFinal.scenes[1].content.assetId,
          kind: "ai-image",
          assetHash: "sha256:visual-zoom",
          status: "ready",
          url: zoomImgDataUrl,
          width: 640,
          height: 360,
          mediaType: "image",
        };
      }
      const composition = await selectComposition({
        serveUrl,
        id: "DeckVideo",
        inputProps: { ir: fontFinal, previewShowCaptions: true },
        puppeteerInstance: browser,
      });
      const outPng = path.join(tmpDir, `wave3_${fontPreset}_zoom.png`);
      await renderStill({
        composition,
        serveUrl,
        output: outPng,
        frame: Math.min(
          fontFinal.meta.totalDurationInFrames - 1,
          fontFinal.scenes[1]!.startFrame + 30,
        ),
        inputProps: { ir: fontFinal, previewShowCaptions: true },
        puppeteerInstance: browser,
      });
      const pngBytes = new Uint8Array(await Bun.file(outPng).arrayBuffer());
      expect(pngBytes.byteLength).toBeGreaterThan(5_000);
      const dims = probeImageDimensions(pngBytes, "image/png");
      expect(dims.width).toBe(1920);
      expect(dims.height).toBe(1080);
    }
  }, 180_000);
});

describe("checkOverflow=true regression baseline", () => {
  test("example.json and all 11 scene templates report 0 layoutIssues, while genuine text clipping is detected", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-overflow-"));
    cleanups.push(() => rm(tmpDir, { recursive: true, force: true }));

    const config = loadConfig({ WORKSPACE_DIR: tmpDir });
    const workspace = new WorkspaceService(tmpDir);
    await workspace.ensureInitialized();
    const renderService = new RenderService(config, workspace);
    cleanups.push(() => renderService.dispose());

    const examplePath = path.resolve(
      import.meta.dir,
      "../../.agents/skills/show-motion-guide/references/example.json",
    );
    const exampleDraft = JSON.parse(await readFile(examplePath, "utf8")) as DraftIR;
    const exampleRes = await renderService.renderDeckPreview({
      finalIR: mockHydrate(exampleDraft),
      frameMode: "end",
      includeSheet: false,
      checkLayoutOverflow: true,
    });
    expect(exampleRes.layoutIssues).toEqual([]);

    const allTypes: SceneType[] = [
      "cover",
      "statement",
      "steps",
      "compare",
      "code",
      "metrics",
      "media",
      "chart",
      "table",
      "cards",
      "timeline",
    ];
    const allScenes = allTypes.map((t, idx) => createDefaultScene(t, `s${idx + 1}_${t}`));
    const mermaidScene = createDefaultScene("media", "s12_mermaid");
    if (mermaidScene.type === "media") {
      mermaidScene.assets = [
        {
          id: "mmd_1",
          kind: "mermaid",
          aspectRatio: "16:9",
          prompt: "flowchart LR\n  A[自动搭环境写策略] --> B[并发回测验证]\n  B --> C[生成演动视频]",
        },
      ];
      mermaidScene.content.assetId = "mmd_1";
    }
    allScenes.push(mermaidScene);

    const allRes = await renderService.renderDeckPreview({
      finalIR: mockHydrate({
        schemaVersion: "1.0",
        meta: createDefaultMeta({ title: "All 11 Templates", theme: "tech-dark" }),
        scenes: allScenes,
      }),
      frameMode: "end",
      includeSheet: false,
      checkLayoutOverflow: true,
    });
    expect(allRes.layoutIssues).toEqual([]);

    const badScene = createDefaultScene("steps", "s_overflow");
    if (badScene.type === "steps") {
      badScene.content.layout = "horizontal";
      badScene.content.steps[0]!.description =
        "这是一段故意非常非常长用来测试真实文本被截断时溢出检测器依然能够精准捕获告警的描述文字内容，我们需要足够多的字数让它远远超过四行的限制从而触发真实的多行文本裁剪告警，确保检测门禁对真正的排版溢出保持百分百灵敏且绝不漏报！";
    }
    const badRes = await renderService.renderSceneStill({
      finalIR: mockHydrate({
        schemaVersion: "1.0",
        meta: createDefaultMeta({ title: "Intentional Overflow" }),
        scenes: [badScene],
      }),
      sceneIndex: 0,
      frameMode: "end",
      checkLayoutOverflow: true,
    });
    expect(badRes.layoutIssues?.length).toBeGreaterThan(0);
    expect(badRes.layoutIssues?.[0]?.kind).toBe("text-clipped");
  }, 120_000);

  test("Wave 2 visual anti-overflow check (diverging-bar, combo, 60pt line+events, dual-media, chapter bar, section-divider)", async () => {
    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-wave2-"));
    const config = loadConfig({ WORKSPACE_DIR: tmpRoot });
    const workspace = new WorkspaceService(config.workspaceDir);
    await workspace.ensureInitialized();
    const renderService = new RenderService(config, workspace);

    try {
      const divider = createDefaultScene("statement", "w2_divider");
      if (divider.type === "statement") {
        divider.chapter = "01 宏观总览";
        divider.content.variant = "section-divider";
        divider.content.eyebrow = "ACT II · CAPITAL FLOW";
      }

      const divBar = createDefaultScene("chart", "w2_divbar");
      if (divBar.type === "chart") {
        divBar.chapter = "02 风格翻转";
        divBar.content.title = "上半年与下半年风格翻转";
        divBar.content.chartType = "diverging-bar";
        divBar.content.unit = "%";
        divBar.content.series = [
          { id: "s_h1", name: "上半年", tone: "positive" },
          { id: "s_h2", name: "下半年", tone: "negative" },
        ];
        divBar.content.data = [
          { id: "d1", label: "红利低波", values: [14.1, 6.2] },
          { id: "d2", label: "沪深300", values: [4.8, -11.4] },
          { id: "d3", label: "创业板指", values: [-8.5, -30.8] },
          { id: "d4", label: "中证2000", values: [18.4, -22.1] },
        ];
        divBar.narration = "观察风格翻转，[show:s_h1]上半年与[show:s_h2]下半年分化显著。";
      }

      const combo = createDefaultScene("chart", "w2_combo");
      if (combo.type === "chart") {
        combo.chapter = "02 风格翻转";
        combo.content.title = "成交额与上证指数双轴图";
        combo.content.chartType = "combo";
        combo.content.unit = "亿";
        combo.content.secondaryUnit = "点";
        combo.content.series = [
          { id: "s_amt", name: "成交额", renderAs: "bar", yAxis: "left", tone: "primary" },
          { id: "s_idx", name: "上证指数", renderAs: "line", yAxis: "right", tone: "secondary" },
        ];
        combo.content.data = Array.from({ length: 12 }, (_, i) => ({
          id: `m_${i + 1}`,
          label: `${i + 1}月`,
          values: [8000 + Math.round(Math.sin(i) * 2000), 3000 + i * 35],
        }));
        combo.content.events = [
          { id: "ev_top", index: 4, label: "5.14 摸顶", tone: "negative" },
          { id: "ev_rev", index: 10, label: "11.27 反转", tone: "positive" },
        ];
        combo.narration = "成交额与指数叠加，[show:s_amt]观察[show:s_idx]在[mark:ev_top]和[mark:ev_rev]的共振。";
      }

      const line60 = createDefaultScene("chart", "w2_line60");
      if (line60.type === "chart") {
        line60.chapter = "03 趋势复盘";
        line60.content.title = "六十日趋势与关键事件";
        line60.content.chartType = "line";
        line60.content.drawDurationMs = 1800;
        line60.content.series = [{ id: "s_nav", name: "净值曲线", tone: "primary" }];
        line60.content.data = Array.from({ length: 60 }, (_, i) => ({
          id: `p_${i}`,
          label: `D${i + 1}`,
          values: [100 + Math.sin(i / 6) * 18 + i * 0.3],
        }));
        line60.content.events = [
          { id: "ev_1", index: 18, label: "阶段高点", tone: "negative" },
          { id: "ev_2", index: 48, label: "平准介入", tone: "positive" },
        ];
        line60.narration = "看六十日曲线推进，[show:s_nav]留意[mark:ev_1]与[mark:ev_2]两处关键拐点。";
      }

      const dualMedia = createDefaultScene("media", "w2_dual");
      if (dualMedia.type === "media") {
        dualMedia.chapter = "03 趋势复盘";
        dualMedia.content.title = "尾盘双盘口对比";
        dualMedia.content.layout = "dual-media";
        dualMedia.content.caption = "SH510300 尾盘拉升";
        dualMedia.content.secondaryAssetId = "sec_panel";
        dualMedia.content.secondaryCaption = "SH588000 尾盘回落";
        dualMedia.assets = [
          {
            id: dualMedia.content.assetId,
            kind: "mermaid",
            aspectRatio: "16:9",
            prompt: "flowchart LR\n  A[买盘涌入] --> B[尾盘拉升]",
          },
          {
            id: "sec_panel",
            kind: "mermaid",
            aspectRatio: "16:9",
            prompt: "flowchart LR\n  C[获利兑现] --> D[尾盘回落]",
          },
        ];
        dualMedia.content.points = [
          { id: "dp_1", title: "大盘护盘", text: "权重资金集中流入沪深300" },
          { id: "dp_2", title: "成长承压", text: "科创板尾盘出现明显抛压" },
        ];
        dualMedia.narration = "[show:dp_1]左侧大盘尾盘拉升，[show:dp_2]右侧成长同步回落。";
      }

      const wave2Scenes = [divider, divBar, combo, line60, dualMedia];
      for (const dims of [
        { width: 1920, height: 1080 },
        { width: 1080, height: 1920 },
      ]) {
        const draft: DraftIR = {
          schemaVersion: "1.0",
          meta: createDefaultMeta({
            title: "Wave 2 Verification",
            theme: "tech-dark",
            ...dims,
            showChapterBar: true,
            brandKit: { financeColorScheme: "cn" },
          }),
          scenes: wave2Scenes,
        };
        expect(validateDraftIR(draft)).toEqual({ valid: true, issues: [] });
        const res = await renderService.renderDeckPreview({
          finalIR: mockHydrate(draft),
          frameMode: "end",
          includeSheet: false,
          checkLayoutOverflow: true,
        });
        expect(res.layoutIssues).toEqual([]);
      }
    } finally {
      await renderService.dispose().catch(() => undefined);
      await rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
    }
  }, 120_000);
});
