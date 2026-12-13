import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { openBrowser, renderStill, selectComposition } from "@remotion/renderer";
import { loadConfig } from "../../src/server/config";
import { RenderService } from "../../src/server/services/render-service";
import { WorkspaceService } from "../../src/server/services/workspace-service";
import { createSolidPng, probeImageDimensions } from "../../src/server/utils/image-probe";
import { mockHydrate } from "../../src/shared/hydration/mock-hydrator";
import { createDefaultMeta } from "../../src/shared/ir/defaults";
import type { DraftIR, DraftScene, ThemeId } from "../../src/shared/ir/types";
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
  ];
}

const cleanups: Array<() => Promise<void>> = [];

afterAll(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

describe("T4.5 Visual anti-overflow regression matrix (7 scenes × 3 themes × 16:9 & 9:16)", () => {
  test("renders 42 extreme-length stills across 3 themes and both aspect ratios without crashes", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "ppt2vid-vis-"));
    cleanups.push(() => rm(tmpDir, { recursive: true, force: true }));

    const config = loadConfig({ WORKSPACE_DIR: tmpDir });
    const workspace = new WorkspaceService(tmpDir);
    await workspace.ensureInitialized();
    const renderService = new RenderService(config, workspace);

    const serveUrl = await renderService.ensureRemotionBundle();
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
  }, 180_000);
});
