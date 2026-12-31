import type {
  DraftIR,
  DraftScene,
  FinalIR,
  FinalScene,
  ProjectMeta,
} from "../ir/types";
import { parseNarration } from "../narration/parser";
import { getThemeTokens } from "../theme/tokens";
import { planDeckBeats, type SceneBeatPlan } from "./beat-planner";

function isFinalIR(ir: DraftIR | FinalIR): ir is FinalIR {
  return "totalDurationInFrames" in ir.meta;
}

function isFinalScene(scene: DraftScene | FinalScene): scene is FinalScene {
  return "startFrame" in scene && "durationInFrames" in scene;
}

function escapeMdCell(value: string): string {
  return value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
}

export function formatTimecode(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  if (h > 0) {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function getSceneDisplayTitle(scene: DraftScene): string {
  switch (scene.type) {
    case "cover":
      return scene.content.titleAccent
        ? `${scene.content.title} — ${scene.content.titleAccent}`
        : scene.content.title;
    case "statement":
      return scene.content.sectionLabel || scene.content.eyebrow || scene.content.statement.text.slice(0, 32);
    case "steps":
    case "compare":
    case "code":
    case "metrics":
    case "chart":
    case "table":
    case "cards":
    case "timeline":
      return scene.content.title;
    case "media":
      return scene.content.titleAccent
        ? `${scene.content.title} ${scene.content.titleAccent}`
        : scene.content.title;
  }
}

export function formatSceneCleanNarration(
  scene: DraftScene,
  voices?: ProjectMeta["voices"],
): string {
  const parsed = parseNarration(scene.narration ?? "");
  if (parsed.segments.length === 0) {
    return parsed.cleanText.trim();
  }

  const hasMultipleSpeakers = parsed.speakersUsed.length >= 2;
  if (!hasMultipleSpeakers) {
    return parsed.cleanText.trim();
  }

  const grouped: Array<{ speakerId?: string; parts: string[] }> = [];
  for (const seg of parsed.segments) {
    const text = seg.text.trim();
    if (!text) continue;
    const prev = grouped.at(-1);
    if (prev && prev.speakerId === seg.speakerId) {
      prev.parts.push(text);
    } else {
      grouped.push({ speakerId: seg.speakerId, parts: [text] });
    }
  }

  return grouped
    .map((g) => {
      const joined = g.parts.join(" ");
      if (!g.speakerId) return joined;
      const speakerName = voices?.[g.speakerId]?.name?.trim() || g.speakerId;
      return `**${speakerName}**：${joined}`;
    })
    .join("\n\n");
}

export function buildSceneMarkdownBody(scene: DraftScene): string {
  const lines: string[] = [];

  switch (scene.type) {
    case "cover": {
      if (scene.content.badge) lines.push(`> ${scene.content.badge}`);
      if (scene.content.eyebrow) lines.push(`*${scene.content.eyebrow}*`);
      lines.push(`**主标题**：${scene.content.title}`);
      if (scene.content.titleAccent) {
        lines.push(`**强调副标题**：${scene.content.titleAccent}`);
      }
      if (scene.content.subtitle) {
        lines.push(`**副标题**：${scene.content.subtitle}`);
      }
      const metaParts = [
        scene.content.author ? `作者：${scene.content.author}` : null,
        scene.content.event ? `活动：${scene.content.event}` : null,
        scene.content.date ? `日期：${scene.content.date}` : null,
      ].filter(Boolean);
      if (metaParts.length > 0) lines.push(metaParts.join(" · "));
      if (scene.content.highlights && scene.content.highlights.length > 0) {
        lines.push("");
        for (const hl of scene.content.highlights) {
          lines.push(`- **${hl.label}**：${hl.value}`);
        }
      }
      break;
    }

    case "statement": {
      if (scene.content.eyebrow) lines.push(`*${scene.content.eyebrow}*`);
      lines.push(`> **${scene.content.statement.text}**`);
      if (scene.content.detail) lines.push("", scene.content.detail);
      if (scene.content.attribution) {
        lines.push("", `— ${scene.content.attribution}`);
      }
      break;
    }

    case "steps": {
      if (scene.content.subtitle) lines.push(scene.content.subtitle, "");
      scene.content.steps.forEach((step, idx) => {
        const prefix = step.label || String(idx + 1).padStart(2, "0");
        const tag = step.tag ? ` \`[${step.tag}]\`` : "";
        const metric =
          step.metricLabel || step.metricValue
            ? `（${[step.metricLabel, step.metricValue].filter(Boolean).join(": ")}）`
            : "";
        lines.push(
          `${idx + 1}. **${prefix} ${step.title}**${tag}${metric}${step.description ? `：${step.description}` : ""}`,
        );
      });
      if (scene.content.summary) {
        lines.push(
          "",
          `> **${scene.content.summary.label}**：${scene.content.summary.value}`,
        );
      }
      break;
    }

    case "compare": {
      if (scene.content.subtitle) lines.push(scene.content.subtitle, "");
      for (const col of [scene.content.slots.left, scene.content.slots.right]) {
        const toneNote = col.badge ? ` \`[${col.badge}]\`` : "";
        lines.push(`#### ${col.title}${toneNote}`);
        if (col.eyebrow) lines.push(`*${col.eyebrow}*`);
        for (const item of col.items) {
          const val = item.value
            ? ` — **${item.value}**${item.valueNote ? `（${item.valueNote}）` : ""}`
            : "";
          lines.push(`- ${item.text}${val}`);
        }
        if (col.summary) lines.push(`> 小结：${col.summary}`);
        lines.push("");
      }
      break;
    }

    case "code": {
      if (scene.content.subtitle) lines.push(scene.content.subtitle, "");
      if (scene.content.filename) {
        lines.push(`文件：\`${scene.content.filename}\``);
      }
      lines.push(
        `\`\`\`${scene.content.language}`,
        scene.content.code,
        "\`\`\`",
      );
      if (scene.content.highlights.length > 0) {
        lines.push("", "**重点代码行：**");
        for (const hl of scene.content.highlights) {
          const range = `L${hl.lines[0]}-${hl.lines[1]}`;
          const label = [hl.tag, hl.label, hl.metric].filter(Boolean).join(" · ");
          lines.push(
            `- \`${range}\`${label ? ` **${label}**` : ""}${hl.description ? `：${hl.description}` : ""}`,
          );
        }
      }
      if (scene.content.points && scene.content.points.length > 0) {
        lines.push("", "**补充要点：**");
        for (const pt of scene.content.points) {
          lines.push(
            `- ${pt.title ? `**${pt.title}**：` : ""}${pt.text}`,
          );
        }
      }
      if (scene.content.footerNote) {
        lines.push(
          "",
          `> **${scene.content.footerNote.label}**：${scene.content.footerNote.value}`,
        );
      }
      break;
    }

    case "metrics": {
      if (scene.content.subtitle) lines.push(scene.content.subtitle, "");
      lines.push("| 指标 | 数值 | 单位 | 变化 | 说明 |");
      lines.push("| :--- | :--- | :--- | :--- | :--- |");
      for (const card of scene.content.cards) {
        lines.push(
          `| ${escapeMdCell(card.label)} | ${escapeMdCell(card.value)} | ${escapeMdCell(card.unit ?? "")} | ${escapeMdCell(card.delta ?? "")} | ${escapeMdCell(card.caption ?? card.eyebrow ?? "")} |`,
        );
      }
      if (scene.content.contextItems && scene.content.contextItems.length > 0) {
        lines.push("");
        for (const ctx of scene.content.contextItems) {
          lines.push(`- **${ctx.label}**：${ctx.value}`);
        }
      }
      break;
    }

    case "media": {
      if (scene.content.subtitle) lines.push(scene.content.subtitle, "");
      lines.push(`布局：\`${scene.content.layout}\``);
      const assetList = scene.assets ?? [];
      for (const asset of assetList) {
        if (asset.kind === "mermaid") {
          lines.push(
            "",
            `**Mermaid 图（\`${asset.id}\`）：**`,
            "\`\`\`mermaid",
            asset.prompt,
            "\`\`\`",
          );
        } else if (asset.kind === "local-upload") {
          const ref = asset.path || asset.uploadId || asset.id;
          lines.push(`- 本地资源 \`${asset.id}\`：\`${ref}\``);
        } else {
          lines.push(
            `- 配图 \`${asset.id}\`（AI 生成）：${asset.fallbackText || asset.prompt}`,
          );
        }
      }
      if (scene.content.caption) {
        lines.push(`- 图注：${scene.content.caption}`);
      }
      if (scene.content.points.length > 0) {
        lines.push("", "**要点：**");
        for (const pt of scene.content.points) {
          const zoomNote = pt.regionZoom ? "（含局部特写）" : "";
          lines.push(
            `- ${pt.title ? `**${pt.title}**：` : ""}${pt.text}${zoomNote}`,
          );
        }
      }
      break;
    }

    case "chart": {
      if (scene.content.subtitle) lines.push(scene.content.subtitle, "");
      const metaParts = [
        `图表类型：\`${scene.content.chartType}\``,
        scene.content.unit ? `单位：${scene.content.unit}` : null,
        scene.content.secondaryUnit
          ? `次轴单位：${scene.content.secondaryUnit}`
          : null,
        scene.content.sourceNote ? `来源：${scene.content.sourceNote}` : null,
      ].filter(Boolean);
      lines.push(metaParts.join(" · "), "");

      const headers = [
        "类别",
        ...scene.content.series.map((s) => escapeMdCell(s.name)),
        "备注",
      ];
      lines.push(`| ${headers.join(" | ")} |`);
      lines.push(`| ${headers.map(() => "---").join(" | ")} |`);
      for (const row of scene.content.data) {
        const vals = scene.content.series.map((_, i) =>
          row.values[i] !== undefined ? String(row.values[i]) : "",
        );
        lines.push(
          `| ${escapeMdCell(row.label)} | ${vals.join(" | ")} | ${escapeMdCell(row.annotation ?? "")} |`,
        );
      }

      if (scene.content.referenceLine) {
        lines.push(
          "",
          `- 参考线：${scene.content.referenceLine.value}${scene.content.referenceLine.label ? `（${scene.content.referenceLine.label}）` : ""}`,
        );
      }
      if (scene.content.events && scene.content.events.length > 0) {
        lines.push("", "**事件标注：**");
        for (const ev of scene.content.events) {
          const pointLabel = scene.content.data[ev.index]?.label ?? `#${ev.index}`;
          lines.push(`- ${pointLabel}：${ev.label}`);
        }
      }
      if (scene.content.insights && scene.content.insights.length > 0) {
        lines.push("", "**关键洞察：**");
        for (const ins of scene.content.insights) {
          lines.push(`- **${ins.label}**：${ins.value}`);
        }
      }
      break;
    }

    case "table": {
      if (scene.content.subtitle) lines.push(scene.content.subtitle, "");
      const headers = scene.content.columns.map((c) => escapeMdCell(c.label));
      const aligns = scene.content.columns.map((c) =>
        c.align === "center"
          ? ":---:"
          : c.align === "right"
            ? "---:"
            : ":---",
      );
      lines.push(`| ${headers.join(" | ")} |`);
      lines.push(`| ${aligns.join(" | ")} |`);
      for (const row of scene.content.rows) {
        const cells = scene.content.columns.map((_, i) =>
          escapeMdCell(row.cells[i] ?? ""),
        );
        lines.push(`| ${cells.join(" | ")} |`);
      }
      if (scene.content.highlights.length > 0) {
        lines.push("", "**重点标注：**");
        for (const hl of scene.content.highlights) {
          const desc = [hl.tag, hl.label, hl.note].filter(Boolean).join(" — ");
          lines.push(`- \`${hl.scope}\`${desc ? `：${desc}` : ""}`);
        }
      }
      if (scene.content.sourceNote) {
        lines.push("", `来源：${scene.content.sourceNote}`);
      }
      break;
    }

    case "cards": {
      if (scene.content.subtitle) lines.push(scene.content.subtitle, "");
      for (const card of scene.content.cards) {
        const tag = card.tag ? ` \`[${card.tag}]\`` : "";
        const metric = card.metric ? `（${card.metric}）` : "";
        lines.push(
          `- **${card.title}**${tag}${metric}：${card.description}`,
        );
      }
      if (scene.content.footerNote) {
        lines.push(
          "",
          `> **${scene.content.footerNote.label}**：${scene.content.footerNote.value}`,
        );
      }
      break;
    }

    case "timeline": {
      if (scene.content.subtitle) lines.push(scene.content.subtitle, "");
      for (const ms of scene.content.milestones) {
        const status = ms.status ? ` \`[${ms.status}]\`` : "";
        const tag = ms.tag ? ` (${ms.tag})` : "";
        lines.push(
          `- **${ms.timeLabel}** — **${ms.title}**${tag}${status}${ms.description ? `：${ms.description}` : ""}`,
        );
      }
      if (scene.content.summary) {
        lines.push(
          "",
          `> **${scene.content.summary.label}**：${scene.content.summary.value}`,
        );
      }
      break;
    }
  }

  return lines.join("\n").trim();
}

function getSceneTimeRangeLabel(
  scene: DraftScene | FinalScene,
  fps: number,
): string | null {
  if (!isFinalScene(scene) || fps <= 0) return null;
  const startSec = scene.startFrame / fps;
  const endSec = (scene.startFrame + scene.durationInFrames) / fps;
  return `${formatTimecode(startSec)} - ${formatTimecode(endSec)}`;
}

export function buildDeckDigestMarkdown(ir: DraftIR | FinalIR): string {
  const fps = ir.meta.fps;
  const chapters: string[] = [];
  for (const scene of ir.scenes) {
    const ch = scene.chapter?.trim();
    if (ch && !chapters.includes(ch)) chapters.push(ch);
  }
  const durationSec = isFinalIR(ir) && fps > 0
    ? Math.round((ir.meta.totalDurationInFrames / fps) * 10) / 10
    : undefined;

  const lines: string[] = [
    "---",
    `title: ${JSON.stringify(ir.meta.title)}`,
    `theme: ${ir.meta.theme}`,
    `width: ${ir.meta.width}`,
    `height: ${ir.meta.height}`,
    `sceneCount: ${ir.scenes.length}`,
  ];
  if (durationSec !== undefined) {
    lines.push(`durationSec: ${durationSec}`);
  }
  if (chapters.length > 0) {
    lines.push(`chapters: ${JSON.stringify(chapters)}`);
  }
  lines.push("---", "", `# ${ir.meta.title}`, "");

  // Table of contents
  lines.push("## 目录", "");
  ir.scenes.forEach((scene, idx) => {
    const num = String(idx + 1).padStart(2, "0");
    const title = getSceneDisplayTitle(scene);
    const tc = getSceneTimeRangeLabel(scene, fps);
    const ch = scene.chapter ? `[${scene.chapter}] ` : "";
    lines.push(
      `- ${num}. ${tc ? `\`[${tc}]\` ` : ""}${ch}${title}（\`${scene.type}\`）`,
    );
  });

  // Scene-by-scene full lossless breakdown
  ir.scenes.forEach((scene, idx) => {
    const num = String(idx + 1).padStart(2, "0");
    const title = getSceneDisplayTitle(scene);
    const tc = getSceneTimeRangeLabel(scene, fps);
    const metaTags = [
      tc ? `[${tc}]` : null,
      scene.chapter ? `章节: ${scene.chapter}` : null,
      `模板: ${scene.type}`,
    ].filter(Boolean);

    lines.push("", "---", "", `## ${num}. ${title}`);
    if (metaTags.length > 0) {
      lines.push(`*${metaTags.join(" · ")}*`);
    }

    const body = buildSceneMarkdownBody(scene);
    if (body) {
      lines.push("", "### 画面内容", "", body);
    }

    const narration = formatSceneCleanNarration(scene, ir.meta.voices);
    if (narration) {
      lines.push("", "### 口播讲稿", "", narration);
    }

    if (scene.notes?.trim()) {
      lines.push("", "### 备注", "", scene.notes.trim());
    }
  });

  return `${lines.join("\n").trimEnd()}\n`;
}

export function buildCompactVideoMetadataDigest(
  ir: FinalIR,
  maxBytes = 48 * 1024,
): string {
  const full = buildDeckDigestMarkdown(ir);
  const encoder = new TextEncoder();
  if (encoder.encode(full).byteLength <= maxBytes) {
    return full;
  }

  // Fallback to concise scene outline + key data if full digest exceeds cap
  const fps = ir.meta.fps;
  const compactLines: string[] = [
    `# ${ir.meta.title}`,
    `场景数: ${ir.scenes.length} | 时长: ${formatTimecode(ir.meta.totalDurationInFrames / Math.max(1, fps))}`,
    "",
  ];
  for (let i = 0; i < ir.scenes.length; i++) {
    const scene = ir.scenes[i]!;
    const tc = getSceneTimeRangeLabel(scene, fps);
    const title = getSceneDisplayTitle(scene);
    const narration = parseNarration(scene.narration ?? "").cleanText.trim();
    compactLines.push(
      `## ${String(i + 1).padStart(2, "0")}. ${tc ? `[${tc}] ` : ""}${title} (${scene.type})`,
      narration,
      "",
    );
  }

  let out = compactLines.join("\n").trimEnd();
  if (encoder.encode(out).byteLength <= maxBytes) {
    return out;
  }

  const suffix = "\n...(truncated)";
  const budget = Math.max(64, maxBytes - encoder.encode(suffix).byteLength);
  while (out.length > 0 && encoder.encode(out).byteLength > budget) {
    out = out.slice(0, Math.floor(out.length * 0.9));
  }
  return `${out}${suffix}`;
}

export function buildSlideSpeakerNotes(
  scene: DraftScene,
  beatPlan: SceneBeatPlan,
  voices?: ProjectMeta["voices"],
): string {
  const parts: string[] = [];

  if (beatPlan.stepMode === "progressive" && beatPlan.beats.length > 1) {
    for (const beat of beatPlan.beats) {
      const prefix =
        beat.beatIndex === 0
          ? `【初始视图 · ${beat.label}】`
          : `【点击 ${beat.beatIndex} · ${beat.label}】`;
      parts.push(
        beat.notesExcerpt ? `${prefix}\n${beat.notesExcerpt}` : prefix,
      );
    }
  } else {
    const clean = formatSceneCleanNarration(scene, voices);
    if (clean) parts.push(clean);
  }

  if (scene.notes?.trim()) {
    parts.push(`【备注】\n${scene.notes.trim()}`);
  }

  return parts.join("\n\n").trim();
}

export function buildPptMasterNotesMarkdown(
  ir: DraftIR | FinalIR,
  plans?: SceneBeatPlan[],
): string {
  const beatPlans = plans ?? planDeckBeats(ir, "progressive");
  const lines: string[] = [`# ${ir.meta.title} — Speaker Notes`, ""];

  ir.scenes.forEach((scene, idx) => {
    const num = String(idx + 1).padStart(2, "0");
    const title = getSceneDisplayTitle(scene);
    const plan = beatPlans[idx];
    const notes = plan
      ? buildSlideSpeakerNotes(scene, plan, ir.meta.voices)
      : formatSceneCleanNarration(scene, ir.meta.voices);
    lines.push(`## Slide ${num}: ${title}`, "", notes || "(无讲稿)", "");
  });

  return `${lines.join("\n").trimEnd()}\n`;
}

export function buildHandoffDeckMarkdown(
  ir: DraftIR | FinalIR,
  plans: SceneBeatPlan[],
  assetFiles: Map<string, string>,
): string {
  const tokens = getThemeTokens(ir.meta.theme, ir.meta.brandKit);
  const aspectRatio = `${ir.meta.width}x${ir.meta.height}`;
  const lines: string[] = [
    `# ${ir.meta.title} — Presentation Blueprint`,
    "",
    "## Design System",
    "",
    `- **Theme**: \`${ir.meta.theme}\` (${tokens.isDark ? "dark" : "light"})`,
    `- **Canvas**: \`${aspectRatio}\` (${ir.meta.height > ir.meta.width ? "9:16 竖屏" : "16:9 横屏"})`,
    `- **Canvas Color**: \`${tokens.bgCanvas}\``,
    `- **Surface Color**: \`${tokens.bgSurface}\``,
    `- **Heading Color**: \`${tokens.textHeading}\``,
    `- **Body Text Color**: \`${tokens.textPrimary}\``,
    `- **Muted Text Color**: \`${tokens.textMuted}\``,
    `- **Primary Accent**: \`${tokens.accentPrimary}\``,
    `- **Secondary Accent**: \`${tokens.accentSecondary}\``,
    `- **Positive / Negative**: \`${tokens.accentPositive}\` / \`${tokens.accentNegative}\``,
    `- **Fonts**: Display=${tokens.fontDisplay} | Body=${tokens.fontBody} | Mono=${tokens.fontMono}`,
    `- **Total Slides**: ${ir.scenes.length}`,
    "",
    "---",
    "",
    "## Slide Specifications",
  ];

  ir.scenes.forEach((scene, idx) => {
    const num = String(idx + 1).padStart(2, "0");
    const title = getSceneDisplayTitle(scene);
    const plan = plans[idx];
    const headerMeta = [
      `模板: \`${scene.type}\``,
      `转场: \`${scene.transition}\``,
      scene.chapter ? `章节: ${scene.chapter}` : null,
    ].filter(Boolean);

    lines.push("", `### Slide ${num}: ${title}`, "", headerMeta.join(" · "), "");

    const body = buildSceneMarkdownBody(scene);
    if (body) {
      lines.push(body, "");
    }

    const assets = scene.assets ?? [];
    if (assets.length > 0) {
      const mapped = assets
        .map((a) => {
          const filePath = assetFiles.get(`${scene.id}:${a.id}`);
          return filePath
            ? `- \`${a.id}\` (\`${a.kind}\`) → \`${filePath}\``
            : `- \`${a.id}\` (\`${a.kind}\`) → *(未打包，${a.fallbackText || a.prompt.slice(0, 60)})*`;
        })
        .join("\n");
      lines.push("**打包素材：**", mapped, "");
    }

    if (plan && plan.beats.length > 0) {
      lines.push("**建议动画节拍（Beat）：**");
      for (const beat of plan.beats) {
        const action = beat.beatIndex === 0 ? "初始" : `点击 ${beat.beatIndex}`;
        const ids = [...beat.revealIds, ...beat.markIds];
        lines.push(
          `- ${action}：${beat.label}${ids.length > 0 ? `（\`${ids.join("`, `")}\`）` : ""}`,
        );
      }
      lines.push("");
    }
  });

  return `${lines.join("\n").trimEnd()}\n`;
}
