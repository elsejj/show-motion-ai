import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  createDefaultScene,
  createSampleDeckDraftIR,
  draftIRSchema,
  getDraftIRJsonSchema,
  getSingleSceneJsonSchema,
  type SceneType,
} from "../../src/shared/ir";
import {
  analyzeDraftIR,
  validateDraftIR,
  validateScene,
  weightedLength,
} from "../../src/shared/validator";

describe("weightedLength", () => {
  test("counts CJK as 1.0 and ASCII as 0.5 rounded up", () => {
    expect(weightedLength("abcd")).toBe(2);
    expect(weightedLength("abc")).toBe(2);
    expect(weightedLength("中文ABC")).toBe(4); // 2 + 1.5 -> ceil 4
    expect(weightedLength("你好世界")).toBe(4);
  });
});

describe("default scenes & JSON schema", () => {
  test("all 11 default scenes and sample deck pass validation", () => {
    const types: SceneType[] = [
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
    for (const type of types) {
      const res = validateScene(createDefaultScene(type));
      expect(res.valid).toBe(true);
      expect(res.issues).toEqual([]);
    }

    const deckRes = validateDraftIR(createSampleDeckDraftIR());
    expect(deckRes.valid).toBe(true);
    expect(deckRes.issues).toEqual([]);
  });

  test("JSON schema helpers serialize cleanly without FSA-bloating bounds", () => {
    const draftJson = JSON.stringify(getDraftIRJsonSchema());
    const sceneJson = JSON.stringify(getSingleSceneJsonSchema());
    expect(draftJson).toContain("schemaVersion");
    expect(sceneJson).toContain("oneOf");
    for (const key of ['"pattern":', '"maxItems":', '"minimum":', '"maximum":', '"prefixItems":']) {
      expect(draftJson).not.toContain(key);
      expect(sceneJson).not.toContain(key);
    }
  });
});

describe("validator gate error rules", () => {
  test("rejects duplicate scene IDs and invalid schema via E_SCHEMA", () => {
    const deck = createSampleDeckDraftIR();
    deck.scenes[1]!.id = deck.scenes[0]!.id;
    const res = validateDraftIR(deck);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === "E_SCHEMA")).toBe(true);

    const badSchema = validateScene({ id: "bad", type: "cover" });
    expect(badSchema.valid).toBe(false);
    expect(badSchema.issues[0]!.code).toBe("E_SCHEMA");
  });

  test("catches unknown tags and out-of-range pauses via E_NARRATION_SYNTAX", () => {
    const scene = createDefaultScene("cover");
    scene.narration = "欢迎[bad_tag]来到系统介绍[pause:50ms]，这里演示全流程核心能力。";
    const res = validateScene(scene);
    expect(res.valid).toBe(false);
    const syntaxIssues = res.issues.filter((i) => i.code === "E_NARRATION_SYNTAX");
    expect(syntaxIssues).toHaveLength(2);
  });

  test("catches cross-type reference misuse like [mark:box_mono] via E_REF_INTEGRITY", () => {
    const scene = createDefaultScene("compare");
    if (scene.type === "compare") {
      scene.content.slots.left.id = "box_mono";
    }
    scene.narration =
      "这是对比场景，我们用[mark:box_mono]来尝试引用只能显现的栏位元素。";
    const res = validateScene(scene);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === "E_REF_INTEGRITY")).toBe(true);
  });

  test("catches title and slot overflows across scene types", () => {
    const cover = createDefaultScene("cover");
    if (cover.type === "cover") {
      cover.content.title = "这是一个故意超过二十个中文字符长度限制的超级大标题文本";
    }
    expect(
      validateScene(cover).issues.some((i) => i.code === "E_OVERFLOW_TITLE"),
    ).toBe(true);

    const code = createDefaultScene("code");
    if (code.type === "code") {
      code.content.code = "a".repeat(80);
      code.content.highlights = [{ id: "hl_sig", lines: [1, 3] }];
    }
    const codeIssues = validateScene(code).issues;
    expect(codeIssues.some((i) => i.code === "E_OVERFLOW_SLOTS")).toBe(true);

    const steps = createDefaultScene("steps");
    if (steps.type === "steps") {
      steps.content.steps[0]!.title = "这个步骤标题也故意超过了十六个汉字的长度";
    }
    expect(
      validateScene(steps).issues.some((i) => i.code === "E_OVERFLOW_SLOTS"),
    ).toBe(true);
  });

  test("catches narration pace out of bounds via E_NARRATION_PACE", () => {
    const shortScene = createDefaultScene("cover");
    shortScene.narration = "太短了。";
    expect(
      validateScene(shortScene).issues.some((i) => i.code === "E_NARRATION_PACE"),
    ).toBe(true);
  });

  test("catches missing media asset reference via E_ASSET_REF", () => {
    const media = createDefaultScene("media");
    if (media.type === "media") {
      media.content.assetId = "missing_asset";
    }
    expect(
      validateScene(media).issues.some((i) => i.code === "E_ASSET_REF"),
    ).toBe(true);
  });

  test("catches missing targetText substring via E_EMPHASIS_TARGET", () => {
    const stmt = createDefaultScene("statement");
    if (stmt.type === "statement") {
      stmt.content.statement.emphasis = {
        id: "stmt_mark",
        mark: "highlight",
        targetText: "不存在的词组",
      };
    }
    expect(
      validateScene(stmt).issues.some((i) => i.code === "E_EMPHASIS_TARGET"),
    ).toBe(true);
  });

  test("show-motion-guide skill example.json passes validateDraftIR and matches createSampleDeckDraftIR", async () => {
    const parsed = await Bun.file(
      ".agents/skills/show-motion-guide/references/example.json",
    ).json();
    const res = validateDraftIR(parsed);
    expect(res.issues).toEqual([]);
    expect(res.valid).toBe(true);
    expect(parsed).toEqual(createSampleDeckDraftIR());
  });

  test("compiled show-motion-script.schema.json stays in sync with draftIRSchema", async () => {
    const compiledFile = await Bun.file(
      ".agents/skills/show-motion-guide/references/show-motion-script.schema.json",
    ).json();
    const expected = z.toJSONSchema(draftIRSchema) as Record<string, unknown>;
    expect(compiledFile.$schema).toBe(expected.$schema);
    expect(compiledFile.properties).toEqual(expected.properties);
    expect(compiledFile.required).toEqual(expected.required);
    expect(compiledFile.additionalProperties).toBe(expected.additionalProperties);
  });

  test("validates designer-extended 7-scene deck and keeps legacy minimal DraftIR compatible", () => {
    const designerDeck = {
      schemaVersion: "1.0",
      meta: {
        title: "Distributed Edge Runtime",
        theme: "tech-dark",
        fps: 30,
        width: 1920,
        height: 1080,
        language: "zh",
        voice: "multi_male_taocheng_v3_uranus_bigtts",
        burnCaptions: false,
      },
      scenes: [
        {
          id: "s1_cover",
          type: "cover",
          transition: "fade",
          content: {
            badge: "KEYNOTE · 技术架构演进",
            eyebrow: "Distributed Edge Runtime",
            title: "构建毫秒级冷启动的",
            titleAccent: "边缘 Serverless 运行时",
            subtitle: "从传统容器隔离到 V8 Isolate 与 WebAssembly 沙箱的架构跃迁",
            author: "张明 · 资深基础架构工程师",
            event: "InfraCon 2026 · Track A",
            date: "2026.12.11",
            highlights: [
              { label: "Cold Start", value: "< 4.2 ms" },
              { label: "Runtime", value: "V8 + Wasm" },
            ],
            badgeId: "cover_badge",
          },
          narration:
            "欢迎参加分享。[show:cover_badge]今天我们探讨如何构建毫秒级冷启动的边缘 Serverless 运行时。",
        },
        {
          id: "s2_statement",
          type: "statement",
          transition: "fade",
          content: {
            sectionLabel: "01 · 核心设计原则",
            eyebrow: "Core Thesis",
            statement: {
              id: "stmt_1",
              text: "性能的本质不是压榨单机极限，而是消除每一层不必要的抽象税。",
              accentText: "消除每一层不必要的抽象税",
              emphasis: {
                id: "stmt_mark",
                mark: "highlight",
                targetText: "消除每一层不必要的抽象税",
              },
            },
            detail:
              "当冷启动耗时从秒级降至毫秒级，计算便不再需要预热与常驻，资源调度真正回归按需本质。",
          },
          narration:
            "[show:stmt_1]性能的本质不是压榨单机极限，而是[mark:stmt_mark]。",
        },
        {
          id: "s3_steps",
          type: "steps",
          transition: "slide-left",
          content: {
            badge: "Workflow",
            title: "请求处理的四个关键阶段",
            subtitle: "全链路零阻塞异步流水线，端到端冷启动延迟控制在 8ms 以内",
            summary: { label: "TOTAL SLA", value: "7.8 ms (P99)" },
            layout: "horizontal",
            steps: [
              {
                id: "st_1",
                label: "01",
                tag: "Ingress",
                title: "边缘路由解析",
                description: "Anycast 节点就近终结 TLS 握手并定位函数元信息",
                metricLabel: "Latency",
                metricValue: "0.4 ms",
              },
              {
                id: "st_2",
                label: "02",
                tag: "Core",
                title: "Isolate 沙箱唤醒",
                description: "从内存池挂载预编译字节码快照跳过内核初始化",
                metricLabel: "Latency",
                metricValue: "3.2 ms",
                highlighted: true,
              },
              {
                id: "st_3",
                label: "03",
                tag: "Hydrate",
                title: "上下文状态注水",
                description: "通过零拷贝共享内存注入环境变量与追踪上下文",
                metricLabel: "Latency",
                metricValue: "1.1 ms",
              },
              {
                id: "st_4",
                label: "04",
                tag: "Egress",
                title: "流式响应回传",
                description: "利用 QUIC 多路复用通道逐块输出并异步回收沙箱",
                metricLabel: "TTFB",
                metricValue: "< 8.0 ms",
              },
            ],
          },
          narration:
            "整个请求处理分为四个阶段。[show:st_1]路由解析，[show:st_2]沙箱唤醒，[show:st_3]状态注水与[show:st_4]流式回传。",
        },
        {
          id: "s4_compare",
          type: "compare",
          transition: "wipe",
          content: {
            badge: "Trade-Off",
            title: "传统容器 vs Isolate 沙箱",
            subtitle: "面向高并发短生命周期任务，从资源密度与响应延迟两个维度对比",
            slots: {
              left: {
                id: "col_l",
                eyebrow: "Baseline Architecture",
                title: "传统 Docker 容器",
                badge: "LEGACY",
                tone: "negative",
                items: [
                  { id: "l1", text: "冷启动延迟", value: "800 ms – 2.5 s" },
                  { id: "l2", text: "单实例内存开销", value: "128 MB+" },
                ],
                summary: "适合长驻型有状态服务，突发流量下扩容滞后。",
              },
              right: {
                id: "col_r",
                eyebrow: "Next-Gen Runtime",
                title: "V8 Isolate 沙箱",
                badge: "RECOMMENDED",
                tone: "positive",
                items: [
                  {
                    id: "r1",
                    text: "冷启动延迟",
                    value: "< 5 ms",
                    valueNote: "(200x faster)",
                  },
                  { id: "r2", text: "单实例内存开销", value: "~ 3 MB" },
                ],
                summary: "原生支持零冷感弹性伸缩，资源利用率提升 15 倍。",
              },
            },
          },
          narration:
            "[show:col_l]传统容器冷启动在秒级。[show:col_r]而 Isolate 沙箱冷启动小于五毫秒。",
        },
        {
          id: "s5_code",
          type: "code",
          transition: "fade",
          content: {
            badge: "Implementation",
            title: "零拷贝沙箱调度与注水",
            language: "typescript",
            filename: "runtime/isolate_pool.ts",
            code: "const isolate = pool.acquireZeroCopy(snapshot, {\n  memoryLimitMB: 16,\n  sharedBindings: ctx.createSharedBindings()\n});\nreturn await isolate.streamResponse(req.body);",
            highlights: [
              {
                id: "hl_1",
                lines: [1, 4],
                tag: "LINES 01-04",
                metric: "3.2 ms",
                label: "内存快照零拷贝挂载",
                description: "直接通过 mmap 映射只读堆快照，省去脚本解析耗时。",
              },
              {
                id: "hl_2",
                lines: [5, 5],
                tag: "STREAMING",
                label: "流式零缓冲响应",
                description: "响应体直接透传至 QUIC 发送队列降低首字节延迟。",
              },
            ],
            footerNote: { label: "微任务异步回收沙箱状态", value: "0 阻塞主线程" },
          },
          narration:
            "看核心调度实现。[show:hl_1]先零拷贝挂载内存快照，[show:hl_2]再直接透传流式响应体。",
        },
        {
          id: "s6_metrics",
          type: "metrics",
          transition: "slide-left",
          content: {
            badge: "Benchmark",
            title: "生产环境核心性能表现",
            subtitle: "基于华东区生产集群连续 30 天全链路压测观测数据",
            cards: [
              {
                id: "m1",
                eyebrow: "Cold Start P99",
                label: "P99 冷启动延迟",
                value: "3.8",
                unit: "ms",
                delta: "98.4%",
                trend: "down",
                accent: "primary",
                caption: "相比传统容器实现近 300 倍加速",
              },
              {
                id: "m2",
                eyebrow: "Throughput",
                label: "单节点并发 QPS",
                value: "142",
                unit: "k/s",
                delta: "12.5x",
                trend: "up",
                accent: "secondary",
                highlighted: true,
                caption: "单台 64 核宿主机承载十万级洪峰",
              },
              {
                id: "m3",
                eyebrow: "Availability",
                label: "边缘调度可用性",
                value: "99.99",
                unit: "%",
                delta: "SLA PASS",
                trend: "flat",
                accent: "positive",
                caption: "跨可用区毫秒级自动故障摘除",
              },
            ],
            contextItems: [
              { label: "CLUSTER", value: "64 vCPU · 128GB RAM" },
              { label: "FOOTPRINT", value: "3.1 MB / Isolate" },
            ],
          },
          narration:
            "压测表现如下：[show:m1]冷启动仅三点八毫秒，[show:m2]单节点 QPS 十四万，[show:m3]可用性四个九。",
        },
        {
          id: "s7_media",
          type: "media",
          transition: "none",
          assets: [
            {
              id: "topo",
              kind: "mermaid",
              prompt: "flowchart LR\n  Control[控制面] --> Edge[边缘节点]",
            },
          ],
          content: {
            badge: "Topology",
            title: "全局边缘控制面与",
            titleAccent: "数据面彻底解耦",
            subtitle: "将元数据分发与请求执行分离，边缘节点可在弱网下独立调度。",
            layout: "split-left-text",
            assetId: "topo",
            caption: "FIG 01 · 分布式边缘计算集群拓扑",
            captionTag: "CONTROL PLANE ⇄ EDGE NODES",
            points: [
              {
                id: "p1",
                badge: "A",
                title: "Anycast 就近接入",
                text: "全球 200+ POP 节点自动收敛用户流量",
              },
              {
                id: "p2",
                badge: "B",
                title: "无状态执行面弹性伸缩",
                text: "支持任意节点间的瞬时流量漂移",
              },
            ],
          },
          narration:
            "最后看架构拓扑。[show:p1]通过 Anycast 就近接入，[show:p2]无状态执行面可瞬间弹性伸缩。",
        },
      ],
    };

    const res = validateDraftIR(designerDeck);
    expect(res.issues).toEqual([]);
    expect(res.valid).toBe(true);

    // Legacy minimal DraftIR without any optional designer extensions or sfx/brandKit remains valid
    const legacyMinimal = {
      schemaVersion: "1.0",
      meta: designerDeck.meta,
      scenes: [
        {
          id: "legacy_cover",
          type: "cover",
          transition: "fade",
          content: { title: "最小兼容封面页" },
          narration: "这是一个不包含任何扩展字段的最小版本封面场景描述文本。",
        },
      ],
    };
    expect(validateDraftIR(legacyMinimal).valid).toBe(true);

    // Validated with sfxEnabled, sfxVolumeDb, and brandKit
    const withWave1Meta = {
      ...legacyMinimal,
      meta: {
        ...designerDeck.meta,
        sfxEnabled: true,
        sfxVolumeDb: -20,
        brandKit: {
          name: "Acme Cloud",
          primaryColor: "#FF6B00",
          secondaryColor: "#14B8A6",
          logoPosition: "bottom-right" as const,
          logoOpacity: 0.85,
          imageStylePrefix: "isometric 3D glassmorphism, clean lighting",
          fontPreset: "modern-sans" as const,
        },
      },
    };
    expect(validateDraftIR(withWave1Meta)).toEqual({ valid: true, issues: [] });

    // Invalid sfxVolumeDb or invalid brandKit hex/prefix fails schema check
    const badWave1Meta = {
      ...legacyMinimal,
      meta: {
        ...designerDeck.meta,
        sfxVolumeDb: -2,
        brandKit: {
          primaryColor: "orange",
          imageStylePrefix: "x".repeat(301),
        },
      },
    };
    const badRes = validateDraftIR(badWave1Meta);
    expect(badRes.valid).toBe(false);
    expect(badRes.issues.some((i) => i.code === "E_SCHEMA")).toBe(true);
  });

  test("catches overflows in extended optional designer fields", () => {
    const cover = createDefaultScene("cover");
    if (cover.type === "cover") {
      cover.content.highlights = [
        { label: "Metric 1", value: "100" },
        { label: "Metric 2", value: "200" },
        { label: "Metric 3", value: "300" },
      ];
    }
    expect(validateScene(cover).valid).toBe(false);

    const steps = createDefaultScene("steps");
    if (steps.type === "steps") {
      steps.content.subtitle = "测".repeat(45);
    }
    expect(
      validateScene(steps).issues.some((i) => i.code === "E_OVERFLOW_TITLE"),
    ).toBe(true);

    const compare = createDefaultScene("compare");
    if (compare.type === "compare") {
      compare.content.slots.left.summary = "测".repeat(40);
    }
    expect(
      validateScene(compare).issues.some((i) => i.code === "E_OVERFLOW_SLOTS"),
    ).toBe(true);

    const code = createDefaultScene("code");
    if (code.type === "code") {
      code.content.highlights[0]!.description = "测".repeat(55);
    }
    expect(
      validateScene(code).issues.some((i) => i.code === "E_OVERFLOW_SLOTS"),
    ).toBe(true);

    const metrics = createDefaultScene("metrics");
    if (metrics.type === "metrics") {
      metrics.content.contextItems = [
        { label: "A", value: "1" },
        { label: "B", value: "2" },
        { label: "C", value: "3" },
        { label: "D", value: "4" },
        { label: "E", value: "5" },
      ];
    }
    expect(validateScene(metrics).valid).toBe(false);

    const media = createDefaultScene("media");
    if (media.type === "media") {
      media.content.subtitle = "测".repeat(50);
    }
    expect(
      validateScene(media).issues.some((i) => i.code === "E_OVERFLOW_TITLE"),
    ).toBe(true);
  });

  test("validates local-upload relative asset paths and rejects unsafe paths", () => {
    const okScene = createDefaultScene("media");
    if (okScene.type === "media") {
      okScene.assets = [
        {
          id: okScene.content.assetId,
          kind: "local-upload",
          prompt: "Architecture diagram",
          path: "./assets/sub/arch.png",
        },
      ];
    }
    expect(validateScene(okScene)).toEqual({ valid: true, issues: [] });

    const missingRef = createDefaultScene("media");
    if (missingRef.type === "media") {
      missingRef.assets = [
        {
          id: missingRef.content.assetId,
          kind: "local-upload",
          prompt: "",
        },
      ];
    }
    expect(
      validateScene(missingRef).issues.some((i) => i.code === "E_ASSET_REF"),
    ).toBe(true);

    for (const badPath of ["../secret.png", "/etc/passwd", "other/img.png"]) {
      const badScene = createDefaultScene("media");
      if (badScene.type === "media") {
        badScene.assets = [
          {
            id: badScene.content.assetId,
            kind: "local-upload",
            prompt: "",
            path: badPath,
          },
        ];
      }
      expect(
        validateScene(badScene).issues.some((i) => i.code === "E_ASSET_REF"),
      ).toBe(true);
    }
  });

  test("validates chart scenes (bar, line, pie, funnel) and rejects structural/bounds errors", () => {
    const bar = createDefaultScene("chart");
    expect(validateScene(bar)).toEqual({ valid: true, issues: [] });

    const validLine = {
      id: "chart_line",
      type: "chart" as const,
      transition: "fade" as const,
      content: {
        title: "延迟趋势变化",
        chartType: "line" as const,
        unit: "ms",
        series: [{ id: "ser_p99", name: "P99 延迟", tone: "primary" as const }],
        data: [
          { id: "q1", label: "Q1", values: [210] },
          {
            id: "q2",
            label: "Q2",
            values: [145],
            annotation: "缓存上线",
            emphasis: { id: "q2_mark", mark: "circle" as const, targetText: "缓存上线" },
          },
          { id: "q3", label: "Q3", values: [88] },
        ],
      },
      narration:
        "看延迟走势，[show:ser_p99]从第一季度逐步下降，[show:q2][mark:q2_mark]第二季度上线缓存后显著改善。",
    };
    expect(validateScene(validLine)).toEqual({ valid: true, issues: [] });

    const validPie = {
      id: "chart_pie",
      type: "chart" as const,
      transition: "fade" as const,
      content: {
        title: "算力成本占比",
        chartType: "pie" as const,
        unit: "%",
        series: [{ id: "ser_share", name: "占比" }],
        data: [
          { id: "p_tts", label: "语音合成", values: [35] },
          { id: "p_img", label: "图像生成", values: [45], highlighted: true },
          { id: "p_llm", label: "文本编排", values: [20] },
        ],
      },
      narration:
        "从成本构成来看，[show:p_img]图像生成占比最高，达到百分之四十五，是优化重点。",
    };
    expect(validateScene(validPie)).toEqual({ valid: true, issues: [] });

    const validFunnel = {
      id: "chart_funnel",
      type: "chart" as const,
      transition: "fade" as const,
      content: {
        title: "视频生产转化漏斗",
        chartType: "funnel" as const,
        unit: "个",
        series: [{ id: "ser_cnt", name: "项目数" }],
        data: [
          { id: "f1", label: "导入大纲", values: [1000] },
          { id: "f2", label: "完成水合", values: [780] },
          { id: "f3", label: "导出成片", values: [640] },
        ],
      },
      narration:
        "在转化漏斗中，[show:f1]一千个导入大纲里，[show:f2]有七百八十个完成水合，[show:f3]最终导出成片。",
    };
    expect(validateScene(validFunnel)).toEqual({ valid: true, issues: [] });

    // 1. Pie/funnel with > 1 series fails
    const badPieSeries = structuredClone(validPie);
    badPieSeries.content.series.push({ id: "ser_extra", name: "额外" });
    expect(
      validateScene(badPieSeries).issues.some((i) => i.code === "E_OVERFLOW_SLOTS"),
    ).toBe(true);

    // 2. Funnel with < 3 stages fails
    const badFunnelCount = structuredClone(validFunnel);
    badFunnelCount.content.data = badFunnelCount.content.data.slice(0, 2);
    expect(
      validateScene(badFunnelCount).issues.some((i) => i.code === "E_OVERFLOW_SLOTS"),
    ).toBe(true);

    // 3. Mismatched values.length !== series.length fails
    const badValuesLen = createDefaultScene("chart");
    if (badValuesLen.type === "chart") {
      badValuesLen.content.data[0]!.values = [10]; // expects 2
    }
    expect(
      validateScene(badValuesLen).issues.some((i) => i.code === "E_SCHEMA"),
    ).toBe(true);

    // 4. Negative value on pie/funnel fails
    const badNegPie = structuredClone(validPie);
    badNegPie.content.data[0]!.values = [-5];
    expect(
      validateScene(badNegPie).issues.some((i) => i.code === "E_SCHEMA"),
    ).toBe(true);

    // 5. Cross-type or missing target reference fails
    const badRef = createDefaultScene("chart");
    badRef.narration = "引用不存在的标记[mark:unknown_id]来测试引用完整性检查是否生效。";
    expect(
      validateScene(badRef).issues.some((i) => i.code === "E_REF_INTEGRITY"),
    ).toBe(true);

    // 6. Overflowing data label fails
    const badLabel = createDefaultScene("chart");
    if (badLabel.type === "chart") {
      badLabel.content.data[0]!.label = "这是一个故意超过十二字的数据类目标签";
    }
    expect(
      validateScene(badLabel).issues.some((i) => i.code === "E_OVERFLOW_SLOTS"),
    ).toBe(true);
  });

  test("validates media regionZoom bounds and video trimStartSec/trimEndSec", () => {
    const validMedia = createDefaultScene("media", "s_media_w3");
    if (validMedia.type === "media") {
      validMedia.assets = [
        {
          id: validMedia.content.assetId,
          kind: "local-upload",
          prompt: "Demo recording",
          uploadId: "upl_vid_1",
          mediaType: "video",
          playbackMode: "freeze-end",
          trimStartSec: 0.5,
          trimEndSec: 4.5,
          muted: true,
        },
      ];
      validMedia.content.points[0]!.regionZoom = {
        x: 0.2,
        y: 0.25,
        width: 0.4,
        height: 0.35,
        durationFrames: 60,
      };
    }
    expect(validateScene(validMedia)).toEqual({ valid: true, issues: [] });

    const outOfBoundsZoom = structuredClone(validMedia);
    if (outOfBoundsZoom.type === "media") {
      outOfBoundsZoom.content.points[0]!.regionZoom = {
        x: 0.8,
        y: 0.5,
        width: 0.35,
        height: 0.3,
      };
    }
    expect(
      validateScene(outOfBoundsZoom).issues.some((i) => i.code === "E_SCHEMA"),
    ).toBe(true);

    const tooSmallZoom = structuredClone(validMedia);
    if (tooSmallZoom.type === "media") {
      tooSmallZoom.content.points[0]!.regionZoom = {
        x: 0.1,
        y: 0.1,
        width: 0.05,
        height: 0.2,
      };
    }
    expect(validateScene(tooSmallZoom).valid).toBe(false);

    const badTrim = structuredClone(validMedia);
    if (badTrim.type === "media" && badTrim.assets?.[0]) {
      badTrim.assets[0].trimStartSec = 3.0;
      badTrim.assets[0].trimEndSec = 2.0;
    }
    expect(
      validateScene(badTrim).issues.some((i) => i.code === "E_ASSET_REF"),
    ).toBe(true);
  });

  test("validates table cells count, highlight scope references, and budgets", () => {
    const validTable = createDefaultScene("table", "s_table_1");
    expect(validateScene(validTable)).toEqual({ valid: true, issues: [] });

    // 1. Mismatched row.cells length vs columns.length fails
    const badCellsLen = createDefaultScene("table");
    if (badCellsLen.type === "table") {
      badCellsLen.content.rows[0]!.cells = ["仅一列"];
    }
    expect(
      validateScene(badCellsLen).issues.some((i) => i.code === "E_SCHEMA"),
    ).toBe(true);

    // 2. Cell highlight missing colId fails with E_REF_INTEGRITY
    const badCellHighlight = createDefaultScene("table");
    if (badCellHighlight.type === "table") {
      badCellHighlight.content.highlights = [
        {
          id: "hl_bad_cell",
          scope: "cell",
          rowId: badCellHighlight.content.rows[0]!.id,
        },
      ];
      badCellHighlight.narration =
        "测试单元格高亮引用缺失列时的校验行为。[mark:hl_bad_cell]检查报错。";
    }
    expect(
      validateScene(badCellHighlight).issues.some(
        (i) => i.code === "E_REF_INTEGRITY",
      ),
    ).toBe(true);

    // 3. Row highlight specifying colId fails with E_REF_INTEGRITY
    const badRowHighlight = createDefaultScene("table");
    if (badRowHighlight.type === "table") {
      badRowHighlight.content.highlights = [
        {
          id: "hl_bad_row",
          scope: "row",
          rowId: badRowHighlight.content.rows[0]!.id,
          colId: badRowHighlight.content.columns[0]!.id,
        },
      ];
      badRowHighlight.narration =
        "测试整行高亮不能同时指定列 ID。[mark:hl_bad_row]检查引用完整性。";
    }
    expect(
      validateScene(badRowHighlight).issues.some(
        (i) => i.code === "E_REF_INTEGRITY",
      ),
    ).toBe(true);

    // 4. Using [show:hl_id] on a highlight ID fails with E_REF_INTEGRITY
    const showHighlightId = createDefaultScene("table");
    if (showHighlightId.type === "table") {
      showHighlightId.narration =
        "错误地使用 show 标签去引用高亮 ID：[show:hl_col_cached]应该被拦截。";
    }
    expect(
      validateScene(showHighlightId).issues.some(
        (i) => i.code === "E_REF_INTEGRITY",
      ),
    ).toBe(true);

    // 5. Using [mark:row_id] on a row ID fails with E_REF_INTEGRITY
    const markRowId = createDefaultScene("table");
    if (markRowId.type === "table") {
      markRowId.narration =
        "错误地使用 mark 标签去引用行 ID：[mark:row_latency]应该被校验拦截。";
    }
    expect(
      validateScene(markRowId).issues.some((i) => i.code === "E_REF_INTEGRITY"),
    ).toBe(true);

    // 6. Overflowing cell text fails with E_OVERFLOW_SLOTS
    const overflowCell = createDefaultScene("table");
    if (overflowCell.type === "table") {
      overflowCell.content.rows[0]!.cells[0] =
        "这是一个故意超过十八个中文字符长度限制的单元格文本";
    }
    expect(
      validateScene(overflowCell).issues.some(
        (i) => i.code === "E_OVERFLOW_SLOTS",
      ),
    ).toBe(true);
  });

  test("supports keynote timing bypass, chart log/format/referenceLine, code.points, media 6 points, and asset.fit", () => {
    // 1. Short / silent keynote narration with explicit timing
    const shortKeynote = createDefaultScene("statement", "s_short_1");
    shortKeynote.narration = "零点八二秒。";
    expect(validateScene(shortKeynote).issues.some((i) => i.code === "E_NARRATION_PACE")).toBe(true);

    shortKeynote.minDurationMs = 2500;
    expect(validateScene(shortKeynote)).toEqual({ valid: true, issues: [] });

    const silentPauseScene = createDefaultScene("statement", "s_silent_1");
    silentPauseScene.narration = "[show:stmt_main][pause:1800ms]";
    expect(validateScene(silentPauseScene)).toEqual({ valid: true, issues: [] });

    const holdAfterScene = createDefaultScene("statement", "s_hold_1");
    holdAfterScene.narration = "快了三十倍。";
    holdAfterScene.holdAfterMs = 1500;
    expect(validateScene(holdAfterScene)).toEqual({ valid: true, issues: [] });

    // 2. Chart log scale, valueFormat, and referenceLine
    const logChart = createDefaultScene("chart", "s_log_chart");
    if (logChart.type === "chart") {
      logChart.content.chartType = "bar";
      logChart.content.scaleType = "log";
      logChart.content.valueFormat = "wan";
      logChart.content.referenceLine = {
        value: 1000,
        label: "SLA 目标",
        tone: "positive",
      };
      logChart.content.series = [{ id: "ser_1", name: "延迟", tone: "primary" }];
      logChart.content.data = [
        { id: "d1", label: "MSD", values: [0.82] },
        { id: "d2", label: "Legacy", values: [42.5] },
      ];
      logChart.narration =
        "[show:d1][show:d2]对数坐标轴下即使跨越两个数量级，两根柱子依然清晰可见。";
    }
    expect(validateScene(logChart)).toEqual({ valid: true, issues: [] });

    const badLogChart = structuredClone(logChart);
    if (badLogChart.type === "chart") {
      badLogChart.content.data[0]!.values = [0];
    }
    expect(validateScene(badLogChart).issues.some((i) => i.code === "E_SCHEMA")).toBe(true);

    // 3. Code points without line bounds + narration cue tags
    const codeWithPoints = createDefaultScene("code", "s_code_pts");
    if (codeWithPoints.type === "code") {
      codeWithPoints.content.highlights = [];
      codeWithPoints.content.points = [
        {
          id: "cp_1",
          badge: "01",
          title: "零拷贝挂载",
          text: "直接通过只读内存映射降低冷启动开销。",
          emphasis: { id: "cp_mark_1", mark: "underline", targetText: "只读内存映射" },
        },
      ];
      codeWithPoints.narration =
        "这段实现的关键在于两点：[show:cp_1]通过[mark:cp_mark_1]只读内存映射消除解析开销。";
    }
    expect(validateScene(codeWithPoints)).toEqual({ valid: true, issues: [] });

    // 4. Media scene with 6 points + asset.fit = "contain"
    const mediaSix = createDefaultScene("media", "s_media_6");
    if (mediaSix.type === "media") {
      mediaSix.assets![0]!.fit = "contain";
      mediaSix.content.points = [1, 2, 3, 4, 5, 6].map((n) => ({
        id: `pt_${n}`,
        badge: String.fromCharCode(64 + n),
        text: `第 ${n} 条架构要点说明`,
      }));
      mediaSix.narration =
        "[show:pt_1][show:pt_2][show:pt_3][show:pt_4][show:pt_5][show:pt_6]下面将六条核心架构要点依次展开说明并对照分析。";
    }
    expect(validateScene(mediaSix)).toEqual({ valid: true, issues: [] });
  });

  test("validates cover hero assets, cards/timeline templates, new transitions, and analyzeDraftIR pacing/semantic warnings", () => {
    // 1. Cover with split-media assetId & missing asset check
    const coverWithAsset = createDefaultScene("cover", "s_cover_img");
    if (coverWithAsset.type === "cover") {
      coverWithAsset.transition = "iris";
      coverWithAsset.content.heroLayout = "split-media";
      coverWithAsset.content.assetId = "hero_cover";
      coverWithAsset.assets = [
        {
          id: "hero_cover",
          kind: "ai-image",
          prompt: "Futuristic glass architecture",
          focalPoint: { x: 0.5, y: 0.35 },
          themeBlend: true,
        },
      ];
    }
    expect(validateScene(coverWithAsset)).toEqual({ valid: true, issues: [] });

    const coverMissingAsset = structuredClone(coverWithAsset);
    if (coverMissingAsset.type === "cover") {
      coverMissingAsset.assets = [];
    }
    expect(
      validateScene(coverMissingAsset).issues.some((i) => i.code === "E_ASSET_REF"),
    ).toBe(true);

    // 2. Cards & Timeline defaults + transitions
    const cardsScene = createDefaultScene("cards", "s_cards");
    cardsScene.transition = "slide-up";
    const timelineScene = createDefaultScene("timeline", "s_timeline");
    timelineScene.transition = "clock-wipe";
    expect(validateScene(cardsScene)).toEqual({ valid: true, issues: [] });
    expect(validateScene(timelineScene)).toEqual({ valid: true, issues: [] });

    // 3. Semantic count mismatch + duration budget warnings via analyzeDraftIR
    const deck = createSampleDeckDraftIR({
      title: "Pacing & Semantic Analysis",
      targetTotalDurationSec: 5,
    });
    const mismatchedCards = createDefaultScene("cards", "s_cards_mismatch");
    mismatchedCards.narration = "我们重点介绍三大核心能力，[show:card_ir]逐个拆解说明。";
    deck.scenes.push(mismatchedCards);
    deck.scenes[0]!.maxDurationMs = 1500;

    const analysis = analyzeDraftIR(deck);
    expect(analysis.valid).toBe(true);
    expect(analysis.estimate).toBeDefined();
    expect(analysis.estimate!.totalDurationSec).toBeGreaterThan(5);
    expect(analysis.warnings.some((w) => w.code === "W_DECK_DURATION_BUDGET")).toBe(true);
    expect(analysis.warnings.some((w) => w.code === "W_SCENE_DURATION_BUDGET")).toBe(true);
    expect(analysis.warnings.some((w) => w.code === "W_SEMANTIC_COUNT_MISMATCH")).toBe(true);

    // 4. Single-char pronunciationDict warning vs multi-char safe entries
    const singleCharDeck = createSampleDeckDraftIR({
      title: "Pronunciation Single Char",
      pronunciationDict: ["重/(chong2)", "调/(tiao2)"],
    });
    const singleCharWarnings = analyzeDraftIR(singleCharDeck).warnings.filter(
      (w) => w.code === "W_PRONUNCIATION_SINGLE_CHAR",
    );
    expect(singleCharWarnings).toHaveLength(2);

    const multiCharDeck = createSampleDeckDraftIR({
      title: "Pronunciation Multi Char",
      pronunciationDict: ["重新/(chong2)新", "SQL/S Q L"],
    });
    const multiCharWarnings = analyzeDraftIR(multiCharDeck).warnings.filter(
      (w) => w.code === "W_PRONUNCIATION_SINGLE_CHAR",
    );
    expect(multiCharWarnings).toHaveLength(0);
  });

  test("Wave 1: negative semantic tones, colorBySign, 240 deep-dive narration, voice overrides, and sfx cues", () => {
    // 1. negative tone/accent across metrics, chart, table, cards + animateValue + sfx + scene voice overrides
    const metrics = createDefaultScene("metrics", "s_metrics_neg");
    if (metrics.type === "metrics") {
      metrics.content.cards[0]!.accent = "negative";
      metrics.content.cards[0]!.trend = "down";
      metrics.content.cards[0]!.animateValue = false;
      metrics.content.cards[0]!.emphasis = {
        id: "metric_cache_mark",
        mark: "zoom",
        sfx: "impact",
      };
      metrics.voice = "multi_female_test";
      metrics.speechRate = 1.05;
      metrics.voiceInstructions = ["冷静犀利", "重点停顿"];
    }
    expect(validateScene(metrics)).toEqual({ valid: true, issues: [] });

    const cards = createDefaultScene("cards", "s_cards_neg");
    if (cards.type === "cards") {
      cards.content.cards[0]!.tone = "negative";
    }
    expect(validateScene(cards)).toEqual({ valid: true, issues: [] });

    const table = createDefaultScene("table", "s_table_neg");
    if (table.type === "table") {
      table.content.highlights[0]!.tone = "negative";
      table.content.highlights[0]!.sfx = "impact";
    }
    expect(validateScene(table)).toEqual({ valid: true, issues: [] });

    // 2. colorBySign allowed on single-series bar, rejected on line or multi-series bar
    const chartBar = createDefaultScene("chart", "s_chart_sign");
    if (chartBar.type === "chart") {
      chartBar.content.chartType = "bar";
      chartBar.content.colorBySign = true;
      chartBar.content.series = [{ id: "ser_ret", name: "涨跌幅", tone: "negative" }];
      chartBar.content.data = chartBar.content.data.map((d, i) => ({
        ...d,
        values: [i % 2 === 0 ? 14.1 : -30.8],
      }));
      chartBar.narration = "来看各板块涨跌幅对比，[show:ser_ret]正负收益自动按红涨绿跌着色。";
    }
    expect(validateScene(chartBar)).toEqual({ valid: true, issues: [] });

    const chartLine = structuredClone(chartBar);
    if (chartLine.type === "chart") {
      chartLine.content.chartType = "line";
    }
    expect(
      validateScene(chartLine).issues.some((i) => i.fieldPath.endsWith("colorBySign")),
    ).toBe(true);

    const chartMultiBar = structuredClone(chartBar);
    if (chartMultiBar.type === "chart") {
      chartMultiBar.content.series.push({ id: "ser_2", name: "基准", tone: "secondary" });
      chartMultiBar.content.data = chartMultiBar.content.data.map((d) => ({
        ...d,
        values: [d.values[0] ?? 0, 5],
      }));
    }
    expect(
      validateScene(chartMultiBar).issues.some((i) =>
        i.fieldPath.endsWith("colorBySign"),
      ),
    ).toBe(true);

    // 3. Narration cap: 200 weighted chars valid for media/chart/table, invalid for cards/steps/statement
    const longText200 = "这是一段用于深度拆解复合数据图表的旁白内容。".repeat(9); // ~198 CJK
    const mediaLong = createDefaultScene("media", "s_media_long");
    mediaLong.narration = longText200;
    expect(validateScene(mediaLong).valid).toBe(true);

    const chartLong = createDefaultScene("chart", "s_chart_long");
    chartLong.narration = longText200;
    expect(validateScene(chartLong).valid).toBe(true);

    const tableLong = createDefaultScene("table", "s_table_long");
    tableLong.narration = longText200;
    expect(validateScene(tableLong).valid).toBe(true);

    const cardsLong = createDefaultScene("cards", "s_cards_long");
    cardsLong.narration = longText200;
    expect(
      validateScene(cardsLong).issues.some((i) => i.code === "E_NARRATION_PACE"),
    ).toBe(true);

    const stepsLong = createDefaultScene("steps", "s_steps_long");
    stepsLong.narration = longText200;
    expect(
      validateScene(stepsLong).issues.some((i) => i.code === "E_NARRATION_PACE"),
    ).toBe(true);

    const stmtLong = createDefaultScene("statement", "s_stmt_long");
    stmtLong.narration = longText200;
    expect(
      validateScene(stmtLong).issues.some((i) => i.code === "E_NARRATION_PACE"),
    ).toBe(true);

    // 4. Deep-dive pacing warning threshold is 48s instead of 32s
    const deck = createSampleDeckDraftIR({ title: "Deep Dive Pacing" });
    const chartScene = createDefaultScene("chart", "s_chart_40s");
    chartScene.narration = "这是一段用于深度拆解复合数据图表的旁白内容。".repeat(8); // ~176 chars -> ~36-40s
    deck.scenes.push(chartScene);
    const analysis = analyzeDraftIR(deck);
    expect(analysis.valid).toBe(true);
    const chartDur = analysis.estimate!.scenes.find((s) => s.sceneId === "s_chart_40s")!.durationSec;
    expect(chartDur).toBeGreaterThan(32);
    expect(chartDur).toBeLessThan(48);
    expect(
      analysis.warnings.some(
        (w) => w.code === "W_PACING_IMBALANCE" && w.sceneId === "s_chart_40s",
      ),
    ).toBe(false);

    // 5. brandKit.financeColorScheme validation
    const cnDeck = createSampleDeckDraftIR({
      title: "CN Finance Deck",
      brandKit: { financeColorScheme: "cn" },
    });
    expect(analyzeDraftIR(cnDeck).valid).toBe(true);
  });

  test("Wave 2: chart caps, events, diverging-bar, combo, dual-media, chapter, and section-divider", () => {
    // 1. 12-month bar chart valid, 16-month bar rejected
    const bar12 = createDefaultScene("chart", "s_bar12");
    if (bar12.type === "chart") {
      bar12.content.chartType = "bar";
      bar12.content.series = [{ id: "ser_vol", name: "成交额", tone: "primary" }];
      bar12.content.colorBySign = true;
      bar12.content.data = Array.from({ length: 12 }, (_, i) => ({
        id: `m_${i + 1}`,
        label: `${i + 1}月`,
        values: [i % 2 === 0 ? 12 + i : -5 - i],
      }));
      bar12.content.events = [
        { id: "ev_peak", index: 5, label: "5.14 摸顶", tone: "negative", sfx: "impact" },
      ];
      bar12.narration = "观察全年12个月波动，[show:ser_vol]在五月出现[mark:ev_peak]阶段高点。";
    }
    expect(validateScene(bar12)).toEqual({ valid: true, issues: [] });

    const bar16 = structuredClone(bar12);
    if (bar16.type === "chart") {
      bar16.content.data = Array.from({ length: 16 }, (_, i) => ({
        id: `m_${i + 1}`,
        label: `${i + 1}月`,
        values: [10],
      }));
    }
    expect(
      validateScene(bar16).issues.some((i) => i.fieldPath.endsWith(".data")),
    ).toBe(true);

    // 2. 250-point line chart with events and drawDurationMs valid; out-of-range event index rejected
    const line250 = createDefaultScene("chart", "s_line250");
    if (line250.type === "chart") {
      line250.content.chartType = "line";
      line250.content.drawDurationMs = 2400;
      line250.content.series = [{ id: "ser_idx", name: "上证指数", tone: "primary" }];
      line250.content.data = Array.from({ length: 250 }, (_, i) => ({
        id: `d_${i}`,
        label: `D${i + 1}`,
        values: [3000 + Math.sin(i / 10) * 200],
      }));
      line250.content.events = [
        { id: "ev_rev", index: 220, label: "11.27 反转", tone: "positive" },
      ];
      line250.narration = "看全年250个交易日走势，[show:ser_idx]并在[mark:ev_rev]完成情绪反转。";
    }
    expect(validateScene(line250)).toEqual({ valid: true, issues: [] });

    const badEv = structuredClone(line250);
    if (badEv.type === "chart") {
      badEv.content.events = [{ id: "ev_oob", index: 250, label: "越界" }];
      badEv.narration = "看全年走势，[show:ser_idx]并在[mark:ev_oob]越界测试。";
    }
    expect(
      validateScene(badEv).issues.some((i) => i.fieldPath.includes("events[0].index")),
    ).toBe(true);

    // 3. diverging-bar (1..2 series, <= 15 items)
    const divBar = createDefaultScene("chart", "s_divbar");
    if (divBar.type === "chart") {
      divBar.content.chartType = "diverging-bar";
      divBar.content.series = [
        { id: "ser_h1", name: "上半年", tone: "positive" },
        { id: "ser_h2", name: "下半年", tone: "negative" },
      ];
      divBar.content.data = [
        { id: "r1", label: "红利低波", values: [14.1, 6.2] },
        { id: "r2", label: "创业板指", values: [-8.5, -30.8] },
        { id: "r3", label: "中证2000", values: [18.4, -22.1] },
      ];
      divBar.narration = "上半年和下半年风格剧烈翻转，[show:ser_h1]红利稳健而[show:ser_h2]成长承压。";
    }
    expect(validateScene(divBar)).toEqual({ valid: true, issues: [] });

    // 4. combo dual-axis chart (2..3 series, <= 24 items, secondaryScaleType log validation)
    const combo = createDefaultScene("chart", "s_combo");
    if (combo.type === "chart") {
      combo.content.chartType = "combo";
      combo.content.unit = "亿";
      combo.content.secondaryUnit = "点";
      combo.content.series = [
        { id: "ser_amt", name: "成交额", renderAs: "bar", yAxis: "left", tone: "primary" },
        { id: "ser_sh", name: "上证指数", renderAs: "line", yAxis: "right", tone: "secondary" },
      ];
      combo.content.referenceLine = { value: 3200, label: "均线", tone: "positive", yAxis: "right" };
      combo.content.data = Array.from({ length: 12 }, (_, i) => ({
        id: `c_${i}`,
        label: `${i + 1}月`,
        values: [8000 + i * 300, 3000 + i * 35],
      }));
      combo.narration = "成交额柱体叠加[show:ser_amt]上证指数折线，[show:ser_sh]量价背离一目了然。";
    }
    expect(validateScene(combo)).toEqual({ valid: true, issues: [] });

    // 5. media dual-media requires secondaryAssetId declared in scene.assets
    const dualMedia = createDefaultScene("media", "s_dual");
    if (dualMedia.type === "media") {
      dualMedia.content.layout = "dual-media";
      dualMedia.content.secondaryAssetId = "sec_img";
      dualMedia.content.secondaryCaption = "SH588000 尾盘砸盘";
      dualMedia.assets = [
        { id: dualMedia.content.assetId, kind: "local-upload", path: "assets/left.png", prompt: "" },
        { id: "sec_img", kind: "local-upload", path: "assets/right.png", prompt: "" },
      ];
      dualMedia.content.points = [];
      dualMedia.narration = "对比左右双盘口走势，可以看到尾盘资金出现显著分化。";
    }
    expect(validateScene(dualMedia)).toEqual({ valid: true, issues: [] });

    const badDual = structuredClone(dualMedia);
    if (badDual.type === "media") {
      badDual.assets = badDual.assets?.slice(0, 1);
    }
    expect(
      validateScene(badDual).issues.some((i) => i.code === "E_ASSET_REF"),
    ).toBe(true);

    // 6. statement section-divider + chapter label budget
    const divider = createDefaultScene("statement", "s_div_card");
    if (divider.type === "statement") {
      divider.chapter = "01 宏观背景";
      divider.content.variant = "section-divider";
    }
    expect(validateScene(divider)).toEqual({ valid: true, issues: [] });

    const badChapter = structuredClone(divider);
    badChapter.chapter = "这是一个明显超过十四个字限制的超长章节标题名称";
    expect(
      validateScene(badChapter).issues.some((i) => i.fieldPath.endsWith(".chapter")),
    ).toBe(true);
  });

  test("Wave 3: multi-speaker meta.voices, [say:speakerId], 300-char dialogue budget, and per-scene bgmTrack", () => {
    const dialogueText =
      "[say:host]" +
      "这是一段主理人展开核心数据和结构逻辑的长篇分析内容。".repeat(4) +
      "[say:guest]" +
      "作为听众我非常想追问这背后的关键机制与风险边界是什么？".repeat(4);

    const validDeck = createSampleDeckDraftIR({
      title: "Podcast Dialogue Deck",
      voices: {
        host: { voice: "male_host_v3", name: "主理人", accentColor: "#38BDF8" },
        guest: { voice: "female_guest_v3", name: "嘉宾", accentColor: "#F59E0B" },
      },
    });
    validDeck.scenes[1]!.narration = dialogueText;
    validDeck.scenes[1]!.bgmTrack = "tense-pulse.mp3";
    validDeck.scenes[1]!.bgmVolumeDb = -20;
    validDeck.scenes[2]!.bgmTrack = "none";

    expect(validateDraftIR(validDeck)).toEqual({ valid: true, issues: [] });

    // Unknown speaker ID triggers E_REF_INTEGRITY
    const unknownSpeakerDeck = structuredClone(validDeck);
    unknownSpeakerDeck.scenes[1]!.narration =
      "[say:host]开场说明。[say:mystery]这是未注册的角色发言内容。";
    expect(
      validateDraftIR(unknownSpeakerDeck).issues.some(
        (i) => i.code === "E_REF_INTEGRITY" && i.currentValue === "[say:mystery]",
      ),
    ).toBe(true);

    // Invalid speaker key in meta.voices triggers E_SCHEMA
    const badKeyDeck = structuredClone(validDeck);
    badKeyDeck.meta.voices = { "123-bad": { voice: "v1" } };
    expect(
      validateDraftIR(badKeyDeck).issues.some(
        (i) => i.code === "E_SCHEMA" && i.fieldPath === "meta.voices.123-bad",
      ),
    ).toBe(true);

    // Over 300 weighted chars even with 2 speakers triggers E_NARRATION_PACE
    const tooLongDeck = structuredClone(validDeck);
    tooLongDeck.scenes[1]!.narration =
      "[say:host]" + "长文本分析".repeat(40) + "[say:guest]" + "长文本追问".repeat(40);
    expect(
      validateDraftIR(tooLongDeck).issues.some((i) => i.code === "E_NARRATION_PACE"),
    ).toBe(true);
  });
});
