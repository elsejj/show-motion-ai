# 单一语义源，多态交付（Human + AI Dual-Friendly）架构设计方案

## 1. 背景与目标

`show motion script v1.0`（`DraftIR` / `FinalIR`）是强 Schema 约束、固定 11 套版式模板、带严格字数预算、语义与视觉解耦的演示文稿中间表示。

围绕“**异步传播看视频，同步开会用 PPTX，会后总结与整合交给 AI**”的真实工作流，本方案以 `DraftIR / FinalIR` 为**单一语义源（Single Source of Truth）**，同时打通以下交付链路，并保持纯 **Bun + TypeScript** 技术栈（不引入 Python 运行时依赖）：

1. **视频 AI 增强（`video.mp4`）**：内嵌 `mov_text` 软字幕轨、`FFMETADATA1` 章节索引、标准标签与自定义 `show_motion_digest` 结构化元数据，并同步输出伴生 `digest.md`。
2. **务实原生可编辑 PPTX（`deck.pptx`，`mode=native`）**：基于 `pptxgenjs` 将 11 套模板映射为干净、专业、可编辑、AI 友好的原生对象（文本、形状、原生表格、Shiki 语法高亮代码、基础原生图表），不强求像素级复刻 CSS 光晕/渐变特效；通过轻量 OOXML 后处理补齐页面转场、章节分组与单页内 Beat 单击动画。
3. **像素强还原快照 PPTX（`deck.pptx`，`mode=snapshot`）**：复用现有 Remotion `renderStill`（强制 `burnCaptions: false`），100% 还原原版视觉；默认采用 **1 场景 = 1 页同页叠层 Beat 动画**，保证缩略图与回退体验。
4. **结构化摘要文档（`digest.md`）**：带可选时间码的完整 Markdown 还原（表格、代码块、图表原始数值、Mermaid 源码、干净口播稿与备注），通吃任意外部 AI（Gemini / NotebookLM / ChatGPT / 企业 RAG）。
5. **外部高定 / `ppt-master` 素材包（`handoff-bundle.zip`）**：导出标准化语义蓝图 `deck.md`、`notes/total.md`（兼容 `ppt-master` 讲稿格式）、`digest.md`、`draft.ir.json`、`assets/` 原始素材及可选 `reference_slides/` 视觉参考图，彻底解耦上游 `ppt-master` 内部 SVG 方言变更。

---

## 2. 总体架构

```mermaid
flowchart LR
    IR["show motion script<br/>DraftIR / FinalIR"]

    subgraph Core["共享确定性核心层 (src/shared/export/)"]
        BP["BeatPlanner<br/>会议节拍收敛器 (1~3拍/页)"]
        DB["DigestBuilder<br/>结构化摘要 + 演讲者备注"]
        AR["ExportAssetResolver<br/>跳过TTS / 复用缓存图 / Mermaid导图"]
    end

    IR --> BP
    IR --> DB
    IR --> AR

    subgraph Targets["多态交付层"]
        V["1. video.mp4 (AI增强)<br/>+ mov_text软字幕<br/>+ FFMETADATA章节<br/>+ digest元数据"]
        P1["2. deck.pptx (mode=native)<br/>pptxgenjs 务实原生可编辑<br/>+ OOXML Beat动画/章节/转场"]
        P2["3. deck.pptx (mode=snapshot)<br/>renderStill 100%像素强还原<br/>+ 同页叠层Beat动画"]
        D["4. digest.md<br/>带时间码全文+表格/代码/数据"]
        H["5. handoff-bundle.zip<br/>deck.md + notes/total.md<br/>+ assets/ + 参考图(供ppt-master)"]
    end

    DB --> V
    DB --> D
    DB --> P1
    DB --> P2
    DB --> H
    BP --> P1
    BP --> P2
    BP --> H
    AR --> P1
    AR --> P2
    AR --> H
```

### 核心设计原则
- **单一语义源不分裂**：所有产物均由 `DraftIR`（及可选 `FinalIR`）确定性编译，改稿回到 `show-motion-ai` 即可一键同步。
- **PPTX / Digest / Handoff 完全跳过 TTS**：开会由真人讲述，不依赖音频 Hydration，零语音合成费用、秒级响应。
- **Human + AI 双友好**：文本、表格、代码、数值与口播逻辑在 XML、Speaker Notes、MP4 容器元数据及 `digest.md` 中均为无损机器可读形态。
- **避免重复维护多套排版引擎**：内置仅维护一套极简、规整的 `pptxgenjs` 原生积木层；100% 像素强还原复用 Remotion `renderStill`；`ppt-master` 高定协作走语义素材包，不维护第二套私有 SVG 编译器。

---

## 3. 共享核心模块设计

### 3.1 会议节拍规划器（`src/shared/export/beat-planner.ts`）

针对真人开会“随时被打断、回退、跳页”的特点，避免把视频里 40+ 个原子 `[show]` / `[mark]` Cue 机械拆成几十步或几十页。所有 PPTX 导出与 Handoff 蓝图共用同一套纯函数收敛逻辑：

```ts
export type PptxStepMode = "final" | "progressive";

export interface SceneBeat {
  beatIndex: number;          // 0 = 初始态, 1..N = 单击推进态
  label: string;              // Speaker Notes 分拍提示
  revealIds: string[];        // 本拍新显示的元素 ID
  markIds: string[];          // 本拍附带触发的强调/聚光 ID
  cumulativeShowIds: string[];
  cumulativeMarkIds: string[];
  notesExcerpt: string;       // 本拍对应的清洗后口播片段
  anchorOffsetStart: number;  // cleanText 起始偏移
  anchorOffsetEnd: number;    // cleanText 结束偏移
  snapshotFrame?: number;     // snapshot 模式的稳定渲染帧
}

export interface SceneBeatPlan {
  sceneId: string;
  sceneIndex: number;
  sceneType: SceneType;
  stepMode: PptxStepMode;
  beats: SceneBeat[];         // final 恒为 1 拍；progressive 收敛为 1..4 拍
}
```

#### 11 套模板默认收敛规则（`stepMode: "progressive"`）

| 场景类型 | 收敛策略 | 单页点击上限 |
| :--- | :--- | :--- |
| `cover`, `statement` | 始终合并为 1 拍全显 | 0 次点击（1 拍） |
| `chart` | 拍 0：完整图表与全部系列全显；拍 1（仅有 `events`/`insights` 时）：叠加事件标注与结论洞察 | ≤ 1 次点击（2 拍） |
| `table` | 拍 0：完整表格全显；拍 1..2：按 `highlights` 顺序聚光（超过 2 条时拍 2 合并余项） | ≤ 2 次点击（3 拍） |
| `compare` | 拍 0：左栏；拍 1：右栏 + 总结 | 1 次点击（2 拍） |
| `code` | 拍 0：完整代码窗；拍 1..3：按 `highlights` 聚光区（无高亮但有 `points` 时拍 1 合并展示 `points`） | ≤ 3 次点击（4 拍） |
| `media` | 拍 0：主媒体 + 标题；有 `regionZoom` 时按特写点拆最多 3 拍；否则 `1..3` 个 points 逐项、`4..6` 个分 2 批 | ≤ 3 次点击（4 拍） |
| `steps`, `cards`, `metrics`, `timeline` | `≤ 1` 项：1 拍全显；`2..3` 项：拍 0 出第 1 项（避免空页），随后逐项揭示；`4..6` 项：折半为 2 批 | ≤ 2 次点击（2~3 拍） |
| 行内 `[mark:<id>]` | 附着在元素文案上的强调**不单独占拍**，随所属元素所在拍触发 | 0 额外点击 |

---

### 3.2 结构化摘要与演讲者备注生成器（`src/shared/export/digest-builder.ts`）

- `buildDeckDigestMarkdown(ir)`：生成带 YAML Frontmatter、章节目录（含可选时间码）与 11 种模板无损 Markdown 还原的 `digest.md`（`table` → Markdown 表格、`chart` → 数值表、`code` → 围栏代码块、`media` → 含 `mermaid` 源码、干净多说话人口播稿与作者备注）。
- `buildCompactVideoMetadataDigest(ir, maxBytes)`：生成适合写入 MP4 自定义 Tag `show_motion_digest` 的紧凑 Markdown（默认上限约 48 KB）。
- `buildSlideSpeakerNotes(scene, beatPlan, voices)`：`final` 模式输出干净讲稿与备注；`progressive` 模式按 `【初始视图 · ...】` / `【点击 k · ...】` 分节输出，打断后低头即刻找回进度。
- `buildPptMasterNotesMarkdown(ir, plans)`：生成兼容 `ppt-master` 约定的 `notes/total.md`。
- `buildHandoffDeckMarkdown(ir, plans, assetFiles)`：生成包含 Design System 精确色板/字体、画布尺寸、逐页语义数据、素材映射路径与 Beat 建议的 `deck.md` 蓝图。

---

## 4. 四大交付产物详细设计

### 4.1 视频 AI 友好增强（`src/server/services/ffmpeg-post.ts`）
- **内嵌 `mov_text` 软字幕轨**：在 FFmpeg 封装前先生成 `.srt`，非空时通过 `-sub_charenc UTF-8 -i <tmpSrt>` 与 `-c:s mov_text` 合入 MP4，同时保留外挂 `.srt`。
- **内嵌 `FFMETADATA1` 章节表**：按 `FinalIR` 每场景帧范围以 `TIMEBASE=1/1000` 写入 `[CHAPTER]`。
- **内嵌标准与自定义元数据**：通过 `-movflags +faststart+use_metadata_tags` 写入 `title`、`comment`、`synopsis` 与 `show_motion_digest`。严格转义 `\`、`=`、`;`、`#` 与换行。
- **显式流映射安全**：所有分支（含无 BGM 有音频、无音频）均显式 `-map 0:v`（及有音频时的 `-map 0:a` / `-map [aout]`）防止开启字幕 `-map` 后丢失主音视频轨。
- **同步落盘 `output/digest.md`**：每次渲染自动更新伴生结构化摘要文档。

### 4.2 务实原生可编辑 PPTX（`mode=native`，规划于 M3）
- 仅新增轻量纯 JS/TS 依赖 `pptxgenjs`：
  - `theme-adapter.ts`：复用 `getThemeTokens()`、`computeFitFontSize()`（叠加 `0.90` 安全系数与跨平台字体回退）。
  - `chrome-builder.ts`：章节进度条、徽章、页码、Logo、标题副标题、页脚。
  - `builders/` 6 类积木：`hero.ts`（`cover`/`statement`）、`cards-grid.ts`（`steps`/`cards`/`compare`/`metrics`/`timeline`）、`table.ts`（原生表格）、`code.ts`（复用 `shiki-highlighter.ts` 同步生成原生可编辑彩色 runs）、`media.ts`（图片 + Mermaid 高 DPI 图）、`chart.ts`（`auto` 模式下常规 `bar`/`line`/`pie`/`combo` 原生图表，复杂图表导出高 DPI 图 + 备注附数据）。
  - `ooxml-postprocess.ts`：复用 `src/server/utils/zip.ts` 注入 `<p:transition>`、`<p14:sectionLst>` 及基于 `shapeName="sm:<elementId>:<seq>"` 绑定的 `<p:timing>` 单页递进动画。

### 4.3 像素强还原快照 PPTX（`mode=snapshot`，规划于 M2）
- 复用 `renderStill`（强制 `burnCaptions: false`，无需 TTS）：
  - `final`：每场景 1 张终态 PNG。
  - `progressive`：默认同页叠层（1 场景 = 1 页，顶层永远是终态，缩略图与回退即完整画面），可选 `compatSplitSlides: true` 拆页兼容模式。
  - 可选 `embedSearchableText: true` 在底图下方写入隐藏原生文本层提升检索与 AI 兼容性。

### 4.4 外部高定 / `ppt-master` 素材包（`handoff-bundle.zip`）
```text
<slug>-handoff.zip
├── deck.md                 # 结构化蓝图：Design System + 每页内容/表格/图表原数据 + Beat 建议
├── digest.md               # 同源完整 AI 友好摘要
├── notes/
│   └── total.md            # 兼容 ppt-master 的演讲者备注
├── assets/                 # 本地上传图 + 已生成 AI 图 + Mermaid 源码(.mmd)
├── reference_slides/       # （可选 includeReferencePngs=true）每页 1080p 视觉参考图
└── draft.ir.json           # 原始 Show Motion Script
```

---

## 5. HTTP API、CLI 与工作台规划

### 5.1 HTTP API（`src/server/routes/publish.ts` & `router.ts`）
| Endpoint | 方法 | 说明 |
| :--- | :--- | :--- |
| `/api/projects/:id/digest` | `GET` | `?format=md\|json` 返回并落盘最新 `digest.md` |
| `/api/projects/:id/export/handoff` | `POST` | `{ includeReferencePngs?, stepMode? }`；`?download=true` 返回 ZIP 二进制 |
| `/api/projects/:id/export/pptx` | `POST` | （M2/M3）导出 `native` / `snapshot` PPTX |
| `/api/projects/:id/export` | `GET` | 扩展 `artifacts`：`digest`、`handoffBundle`、`pptx[]` |

### 5.2 CLI（`src/cli/index.ts`）
```bash
bun run src/cli/index.ts export-digest --input <draft.json|projectId> [--out <digest.md>] [--workspace <dir>]
bun run src/cli/index.ts export-handoff --input <draft.json|projectId> --out <handoff.zip> [--steps final|progressive] [--with-refs] [--workspace <dir>]
# M2/M3:
bun run src/cli/index.ts export-pptx --input <draft.json|projectId> [--mode native|snapshot] [--steps final|progressive] [--charts auto|native|visual] [--out deck.pptx]
```

### 5.3 目录规划
```text
src/
├── shared/
│   ├── ir/publish.ts
│   └── export/
│       ├── beat-planner.ts
│       ├── digest-builder.ts
│       └── index.ts
├── server/
│   ├── utils/zip.ts
│   ├── services/
│   │   ├── ffmpeg-post.ts
│   │   ├── handoff-exporter.ts
│   │   └── pptx/              # M2/M3
│   └── routes/publish.ts
└── cli/index.ts
```

---

## 6. 分阶段里程碑与验收标准

| 阶段 | 交付范围 | 状态 | 验收标准 |
| :--- | :--- | :--- | :--- |
| **M1** | `BeatPlanner`、`DigestBuilder`、`ffmpeg-post.ts` 内嵌字幕/章节/元数据、`output/digest.md`、`handoff-exporter.ts`、`GET /digest`、`POST /export/handoff`、CLI `export-digest` / `export-handoff` | ✅ 已完成 | `ffprobe` 可读出 MP4 内嵌 `mov_text` 字幕、章节表与 `show_motion_digest`；真实项目可一键导出 `digest.md` 与 `handoff-bundle.zip`；全量测试通过 |
| **M2** | `ooxml-postprocess.ts` + `snapshot-exporter.ts` + `POST /export/pptx` + CLI `export-pptx` | ✅ 已完成 | PowerPoint/Keynote/WPS 正常打开，1 场景 = 1 页，每页单击 ≤ 3 次，缩略图与回退显示终态，备注栏分拍清晰 |
| **M3** | 引入 `pptxgenjs`，实现公共骨架 + 6 类积木（覆盖 11 模板 + Shiki 代码高亮 + 原生表格/基础图表）+ Beat `spId` 动画绑定 + 形状 ID 去重 + Mermaid 离线 PNG 渲染 | ✅ 已完成 | 真实项目全量导出无溢出崩溃；文本框、表格、代码块均可双击编辑；每页 `cNvPr id` 严格唯一 |
| **M4** | Web Workbench `TopToolbar.tsx` / `ExportDeckModal.tsx` 导出入口 + 更新 `SKILL.md` + 完整构建与测试验收 | ✅ 已完成 | `bun check` + `bun test` + `bun run build` 全绿，外部 Agent 可直接通过 HTTP API 触发多态导出 |
