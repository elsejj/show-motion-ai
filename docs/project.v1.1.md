# 演动AI（Show-Motion AI）v1.1 实施计划（`project.v1.1.md`）

> **前置基线**：[project.md](file:///home/jia/repo/ppt-to-video/docs/project.md)（M0–M4 已完成）  
> **工程规范约束**：[AGENTS.md](file:///home/jia/repo/ppt-to-video/AGENTS.md)（严格使用 Bun 工具链：`bun`、`bun test`、`bun check`、`Bun.serve()`、`bun:sqlite`、`Bun.file()`、`Bun.$`）  
> **外部脚本协议**：[show-motion-guide SKILL.md](file:///home/jia/repo/ppt-to-video/.agents/skills/show-motion-guide/SKILL.md)

---

## 第 1 章：v1.1 实施总览与里程碑路线图

### 1.1 版本目标与范围边界

v1.1 聚焦三项高价值产品演进：
1. **听觉与媒体质感增强（P0）**：复用现有 `cues[]` 帧号驱动 **SFX 动效微音效**；扩展 `media` 场景支持**本地/录屏短视频（`video` 资产）**与**静态图区域缩放（`regionZoom`）**。
2. **数据表达跃升（P0）**：新增第 8 种核心场景 **`chart`**（柱状图 / 折线图 / 饼环图 / 漏斗图），由结构化 JSON 数据 + 纯受控 SVG + Remotion 确定性动画渲染，彻底取代 AI 生图画假图表。
3. **商业与团队可用性（P1）**：引入轻量 **Brand Kit**（基座主题 + 主副品牌色派生、Logo 角标、全局 AI 生图风格前缀、内置精选字体预设、Workspace 级品牌模板复用）。

### 1.2 里程碑路线图与状态追踪

| 波次 | 里程碑名称 | 任务编号 | 预计工期 | 状态 | 核心交付物 | 关键验收门禁 |
|---|---|---|---|---|---|---|
| **Wave 1** | SFX 微音效与 Brand Kit 轻内核（Part A） | `T5.1`–`T5.5` | 1~3 天 | ✅ 已完成 | `assets/sfx/`、SFX 冷却触发器、`BrandKitConfig` 色板派生、Logo 角标、AI 生图风格前缀 + 缓存联动 | 预览与导出 MP4 均听到节制自然的 SFX；改全局风格前缀后自动重绘且不改 100% 命中缓存 |
| **Wave 2** | 第 8 种核心场景 `chart` | `T6.1`–`T6.4` | 4~6 天 | ✅ 已完成 | `ChartContent` IR/Zod/Validator、`ChartScene` 纯受控 SVG 动画、LLM Prompt、表单编辑器、视觉回归 | 4 类图表 × 3 主题 × 横竖屏无标签重叠/爆版；`[show:id]`/`[mark:id]` 精准触发动画 |
| **Wave 3** | `media` 视频资产、`regionZoom` 与 Brand Kit 完善 | `T7.1`–`T7.4` | 3~5 天 | ✅ 已完成 | 视频上传与 `ffprobe` 探测、`<OffthreadVideo>` 循环/定格播放、`regionZoom` 框选器、内置字体包与 Workspace 品牌预设 | 30MB MP4 录屏导入预览 & 导出不卡顿不串音；图片局部放大聚焦准确；旧项目快照可复现 |
| **Wave 4** | Schema 编译、Skill 同步与全量回归 | `T8.1`–`T8.2` | 0.5~1 天 | ⬜ 待开始 | `show-motion-script.schema.json`、`example.json`、`SKILL.md` 更新、全量单测与端到端渲染检查 | `bun check` 0 错误；`bun test` 全绿；`bun run schema:build` 无漂移 |

### 1.3 关键路径与并行依赖图

```mermaid
flowchart LR
    W1_SFX["Wave 1: T5.1-T5.2 SFX 资产与 cues 触发器"] --> W4["Wave 4: T8.1-T8.2 Schema 编译与全量回归"]
    W1_BK["Wave 1: T5.3-T5.5 Brand Kit 轻内核 (配色/Logo/生图前缀)"] --> W3_BK["Wave 3: T7.4 内置字体包与 Workspace 品牌预设"]
    W1_BK --> W2_VIS["Wave 2: T6.2 ChartScene SVG 渲染"]

    W2_IR["Wave 2: T6.1 Chart IR / Schema / Validator"] --> W2_VIS
    W2_IR --> W2_LLM["Wave 2: T6.3 LLM 编排与表单编辑器"]
    W2_VIS --> W2_TEST["Wave 2: T6.4 视觉回归与单测"]
    W2_LLM --> W2_TEST
    W2_TEST --> W4

    W3_UP["Wave 3: T7.1 视频上传与 ffprobe 探测"] --> W3_VID["Wave 3: T7.2 MediaScene 视频与时长对齐"]
    W3_ZOOM["Wave 3: T7.3 regionZoom 动效与框选 UI"] --> W4
    W3_VID --> W4
    W3_BK --> W4
```

### 1.4 架构不变量（v1.1 严守红线）

1. **向后兼容性**：保持 `schemaVersion: "1.0"`，所有新增字段（`meta.sfxEnabled`、`meta.sfxVolumeDb`、`meta.brandKit`、`regionZoom`、视频播放参数）均为可选或带安全默认值，确保存量 `draft.ir.json` 与外部导入脚本 100% 正常解析与渲染。
2. **Strict Schema 同步**：[schemas.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/schemas.ts) 继续使用 `z.strictObject`，任何结构变更后必须运行 `bun run schema:build` 更新导出的 JSON Schema。
3. **确定性逐帧渲染**：`chart` 与 `regionZoom` 动画**严禁**依赖 CSS `transition`、`requestAnimationFrame` 或第三方图表库的异步动画状态，必须完全由 Remotion `useCurrentFrame()` + `spring()` / `interpolate()` 驱动。
4. **缓存一致性**：任何影响产物的全局配置（如 Brand Kit `imageStylePrefix`）必须纳入 [canonical-hash.ts](file:///home/jia/repo/ppt-to-video/src/shared/hydration/canonical-hash.ts) 的 `computeAssetHash` 或场景哈希计算，杜绝脏缓存。

---

## 第 2 章：Wave 1 — SFX 动效微音效与 Brand Kit 轻内核（`T5.1`–`T5.5`）

> 目标：以最小改动量显著提升视频听觉节奏与商业视觉一致性。

### 2.1 任务清单

- [x] **`T5.1` 准备本地轻量化 SFX 音效资产与 `ProjectMeta` 配置扩展**
  - **目标文件**：`assets/sfx/*.wav`（或 `.mp3`）、[types.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/types.ts)、[schemas.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/schemas.ts)、[defaults.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/defaults.ts)
  - **实施要点**：
    1. 在 `assets/sfx/` 内置 4 个极短（`80ms–250ms`）、48kHz、无版权干净微音效：`pop.wav`（元素显隐 `show`）、`tick.wav`（高亮/圈选 `mark`）、`zoom.wav`（缩放/聚焦）、`whoosh.wav`（场景转场）。
    2. 在 `ProjectMeta` 新增可选字段：
       - `sfxEnabled?: boolean`（默认 `true`）
       - `sfxVolumeDb?: number`（范围 `-36..-6`，默认 `-20`，明显低于人声与 BGM 压限阈值）
    3. 更新 `projectMetaSchema` 与 `createDefaultMeta`。
  - **前置依赖**：无
  - **验收标准**：`bun check` 通过；现有项目缺失 `sfx*` 字段时校验仍返回 `valid: true`。

- [x] **`T5.2` 实现基于 `cues[]` 的 SFX 调度器与 Remotion 同源混音**
  - **目标文件**：`src/remotion/primitives/SfxTrack.tsx`（新增）、[DeckComposition.tsx](file:///home/jia/repo/ppt-to-video/src/remotion/DeckComposition.tsx)、[ffmpeg-post.ts](file:///home/jia/repo/ppt-to-video/src/server/services/ffmpeg-post.ts)
  - **实施要点**：
    1. 编写纯函数 `planSceneSfxEvents(scene, fps)`：
       - 遍历 `scene.cues`，按 `action === "show"` → `pop`、`action === "mark"`（若 `style === "zoom"` → `zoom`，否则 `tick`）映射音效。
       - **冷却防抖**：同一 scene 内若两次触发间隔 `< Math.round(0.4 * fps)`（约 12~15 帧），合并/跳过后者，避免 `steps` 连续揭示导致听觉轰炸。
       - 若 `scene.transition !== "none"` 且 `sceneIndex > 0`，在帧 `0` 挂载轻 `whoosh`（可配置开关）。
    2. 通过静态打包导入 `assets/sfx/*.wav`，在 `DeckComposition.tsx` 的 `<TransitionSeries.Sequence>` 内渲染 `<SfxTrack>`（基于 `<Sequence from={ev.frame}><Audio src={...} volume={dbToLinear(sfxVolumeDb)} /></Sequence>`），确保浏览器 `@remotion/player` 实时预览与服务端 `renderMedia` 导出声音完全一致。
    3. 验证 `ffmpeg-post.ts` 中 `sidechaincompress` 阈值（`threshold=0.02`）与 `-20dB` SFX 混音后的实际听感，确保不会出现异常 BGM 抽吸。
  - **前置依赖**：`T5.1`
  - **验收标准**：编写单测覆盖 `planSceneSfxEvents` 冷却去重与音量转换；导出 MP4 用 `ffprobe` 检查音轨完整且无爆音削波。

- [x] **`T5.3` 设计轻量 Brand Kit 模型与主题色板派生引擎**
  - **目标文件**：[types.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/types.ts)、[schemas.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/schemas.ts)、[tokens.ts](file:///home/jia/repo/ppt-to-video/src/shared/theme/tokens.ts)、[DeckComposition.tsx](file:///home/jia/repo/ppt-to-video/src/remotion/DeckComposition.tsx)
  - **实施要点**：
    1. 定义 `BrandKitConfig`（挂载在 `ProjectMeta.brandKit?: BrandKitConfig`）：
       - `name?: string`
       - `primaryColor?: string`（Hex `#RRGGBB`）
       - `secondaryColor?: string`（Hex `#RRGGBB`）
       - `canvasColor?: string`（可选背景覆写，需做深浅主题明度/对比度校验）
       - `logoUploadId?: string` / `logoPath?: string` / `logoUrl?: string`
       - `logoPosition?: "top-left" | "top-right" | "bottom-right"`（默认 `"top-right"`）
       - `logoOpacity?: number`（`0.2..1.0`，默认 `0.85`）
       - `imageStylePrefix?: string`（限制长度 `<= 300` 字符）
       - `fontPreset?: "modern-sans" | "tech-mono" | "editorial-serif"`（Wave 3 `T7.4` 接入字体文件）
    2. 升级 `getThemeTokens(themeId, brandKit?)`：以 `THEMES[themeId]` 为基底，仅覆写 `accentPrimary` / `accentSecondary`（及合规的 `bgCanvas`），自动派生 `accentPrimaryLight`、`highlightFill`、`glowPrimary`、`glowSecondary`、`titleGradient`、`borderStrong`，避免用户手配出低对比度不可读色彩。
  - **前置依赖**：无
  - **验收标准**：`getThemeTokens` 单元测试覆盖默认主题、自定义主副色派生、非法 Hex 回退。

- [x] **`T5.4` 接入全局 AI 生图风格前缀与资产哈希联动**
  - **目标文件**：[canonical-hash.ts](file:///home/jia/repo/ppt-to-video/src/shared/hydration/canonical-hash.ts)、[asset-hydrator.ts](file:///home/jia/repo/ppt-to-video/src/server/services/asset-hydrator.ts)
  - **实施要点**：
    1. 在 `computeAssetHash(meta, asset, config)` 中，当 `asset.kind === "ai-image"` 时纳入 `meta.brandKit?.imageStylePrefix?.trim() ?? ""`。
    2. 在 `asset-hydrator.ts` 调用 `imageProvider.generate()` 前，将 `imageStylePrefix` 与 `asset.prompt` 规范化拼接（如 `Style: ${prefix}\n\nSubject: ${asset.prompt}`）。
    3. 保持 `mermaid` 与 `local-upload` 资产哈希不受 `imageStylePrefix` 影响（避免误失效）。
  - **前置依赖**：`T5.3`
  - **验收标准**：修改 `imageStylePrefix` 后仅 `ai-image` 哈希变化并触发重绘；未修改时二次水合命中缓存。

- [x] **`T5.5` 在 `SceneContainer` 接入 Logo 角标与工作台品牌配置入口**
  - **目标文件**：[SceneContainer.tsx](file:///home/jia/repo/ppt-to-video/src/remotion/scenes/SceneContainer.tsx)、[DeckComposition.tsx](file:///home/jia/repo/ppt-to-video/src/remotion/DeckComposition.tsx)、[render-service.ts](file:///home/jia/repo/ppt-to-video/src/server/services/render-service.ts)、`src/web/components/TopToolbar.tsx`
  - **实施要点**：
    1. 在 `SceneContainer` 增加可选 `brandLogo` 渲染层：
       - 若 `logoPosition === "top-left"`，渲染在 `topChromeLeft` 槽位（注意与 `badgeLabel` 协调间距）；若为 `top-right`，避开 `slideCounter`；若为 `bottom-right` 且开启 `burnCaptions`，自动上移避让硬字幕区域（`bottomWithCaptions`）。
       - 对 `cover` 场景默认展示或允许按 `hideOnCover` 规则处理。
    2. 在 `render-service.ts` 的 `rewriteMediaUrlsForRender` 中同步重写 `finalIR.meta.brandKit?.logoUrl`，确保无头渲染期间 loopback 媒体服务可正常拉取 Logo。
    3. 在工作台顶部工具栏（或项目设置弹窗）增加「SFX 与品牌设置」轻量抽屉/弹窗：支持 SFX 开关与音量滑块、主副色选择器、Logo 上传、全局 AI 生图风格前缀输入框。
  - **前置依赖**：`T5.3`
  - **验收标准**：16:9 与 9:16 预览中 Logo 不与页码、标题及硬字幕重叠；导出 MP4 正确包含品牌 Logo 与配色。

---

## 第 3 章：Wave 2 — 第 8 种核心场景 `chart`（数据驱动动态图表）（`T6.1`–`T6.4`）

> 目标：用结构化 JSON 数据 + 纯受控 SVG 渲染可与旁白同步的动态数据图表，彻底替代静态贴图。

### 3.1 任务清单

- [x] **`T6.1` 定义 `ChartContent` IR、Zod Schema 与防爆版校验规则**
  - **目标文件**：[types.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/types.ts)、[schemas.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/schemas.ts)、[rules.ts](file:///home/jia/repo/ppt-to-video/src/shared/validator/rules.ts)
  - **实施要点**：
    1. 扩展 `SceneType` 为 `"cover" | "statement" | "steps" | "compare" | "code" | "metrics" | "media" | "chart"`。
    2. 设计严格且易被 LLM 生成的 `ChartContent` 结构：
       - 公共字段：`badge?`（`<= 16`）、`title`（`<= 20`）、`subtitle?`（`<= 42`）、`unit?`（`<= 8`）、`sourceNote?`（`<= 24`）
       - `chartType`: `"bar" | "line" | "pie" | "funnel"`
       - `series`: `1..3` 组（仅 `bar`/`line` 允许多系列；`pie`/`funnel` 强制 1 组），每组 `{ id, name (<= 14), tone?: "primary" | "secondary" | "positive" }`
       - `data`: `2..8` 项（`pie` 限制 `2..6` 项，`funnel` 限制 `3..6` 层），每项 `{ id, label (<= 12), values: number[], annotation? (<= 14), highlighted?, emphasis? }`
       - 可选 `insights?`: `0..2` 条右侧/底部结论卡 `{ id, label (<= 14), value (<= 16), emphasis? }`
    3. 在 `rules.ts` 的 `collectSceneTargets` 注册 `chart` 场景的可显隐 ID（`series[].id`、`data[].id`、`insights[].id` 归入 `showIds`；各条目 `emphasis.id` 归入 `markIds`），并校验 `values.length === series.length` 及数值合法性（非 `NaN`/有限数，`pie`/`funnel` 要求非负数）。
  - **前置依赖**：无
  - **验收标准**：`validator.test.ts` 新增 `chart` 正常与越界/引用错误/维度不匹配用例并全绿。

- [x] **`T6.2` 实现纯受控 SVG 动态图表组件 `ChartScene`**
  - **目标文件**：`src/remotion/scenes/ChartScene.tsx`（新增）、`src/remotion/scenes/index.ts`、[DeckComposition.tsx](file:///home/jia/repo/ppt-to-video/src/remotion/DeckComposition.tsx)、[scene-theme.ts](file:///home/jia/repo/ppt-to-video/src/shared/theme/scene-theme.ts)
  - **实施要点**：
    1. **动画与时间轴联动**：
       - **柱状图（`bar`）**：柱体高度由 `spring({ frame: frame - triggerFrame, ... })` 从 `0` 生长至目标值，支持 `[show:<data.id>]` 分批拉起或未指定 cue 时默认错峰 Stagger 入场；数值标签随动淡入。
       - **折线图（`line`）**：使用 `@remotion/paths` 的 `evolvePath(progress, pathD)` 逐帧绘制曲线与渐变面积填充，节点圆点配合 `[mark:<data.id>]` 触发脉冲放大圈与标注气泡。
       - **饼/环图（`pie`）**：使用 SVG `<circle strokeDasharray / strokeDashoffset>` 或极坐标 `<path>` 按角度逐帧扫掠展开，图例与百分比自动排版，高亮扇区外扩偏移。
       - **漏斗图（`funnel`）**：梯形层级自上而下依次展开，自动计算并显示层间转化率百分比标签。
    2. **确定性防爆版布局**：
       - 不依赖外部图表库，纯数学计算 `viewBox` 坐标系；预留充足的 Y 轴数字宽度与 X 轴标签安全高度；X 轴类目 `> 5` 或在 9:16 竖屏下自动切换为适度倾斜或紧凑水平排布。
       - 全部颜色与字体读取 `ThemeTokens`（自动适配 `tech-dark` / `clean-light` / `editorial` 及 Brand Kit 主副色）。
  - **前置依赖**：`T5.3`、`T6.1`
  - **验收标准**：4 种图表在 1920×1080 与 1080×1920 下均无文字裁切与重叠；导出视频无闪烁或未完成帧。

- [x] **`T6.3` 扩展默认模板、LLM 编排与工作台图表编辑器**
  - **目标文件**：[defaults.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/defaults.ts)、[script-generator.ts](file:///home/jia/repo/ppt-to-video/src/server/services/script-generator.ts)、[SceneEditorForm.tsx](file:///home/jia/repo/ppt-to-video/src/web/components/SceneEditorForm.tsx)、`src/web/components/StoryboardWall.tsx`
  - **实施要点**：
    1. 在 `createDefaultScene("chart")` 提供开箱即用的柱状图示例，并在 `createSampleDeckDraftIR`（可选）或模板菜单加入 `chart` 选项。
    2. 更新 `SCRIPT_SYSTEM_PROMPT` 与 `getSingleSceneJsonSchema` 指引，明确何时应选用 `chart`（趋势、对比、占比、漏斗数据）而非 `metrics` 或 `media`，并强调类目数与标签预算。
    3. 在 `SceneEditorForm.tsx` 为 `type === "chart"` 实现结构化编辑表单（切换 `chartType`、增删系列与数据行、编辑数值与标注、配置 `emphasis`）。
  - **前置依赖**：`T6.1`、`T6.2`
  - **验收标准**：工作台新建/切换 `chart` 场景可实时预览动画，AI 生成与单页重写支持产出合规 `chart` 场景。

- [x] **`T6.4` `chart` 场景渲染回归与自动化测试**
  - **目标文件**：[render-still.test.ts](file:///home/jia/repo/ppt-to-video/tests/visual/render-still.test.ts)、[mock-hydrator.test.ts](file:///home/jia/repo/ppt-to-video/tests/shared/mock-hydrator.test.ts)
  - **实施要点**：
    1. 在 `render-still.test.ts` 增加 `bar` / `line` / `pie` / `funnel` 在终态帧的静帧渲染用例（覆盖极限字数与多系列场景）。
    2. 验证 `cues[]` 中 `[show:data_id]` 和 `[mark:data_mark_id]` 在水合后的时间线正确映射到 `FinalScene.cues`。
  - **前置依赖**：`T6.2`、`T6.3`
  - **验收标准**：`bun test` 全量通过。

---

## 第 4 章：Wave 3 — `media` 视频资产、`regionZoom` 与 Brand Kit 预设体系（`T7.1`–`T7.4`）

> 目标：支持录屏短视频与局部聚焦运镜，并完成团队级 Brand Kit 预设与字体包沉淀。

### 4.1 任务清单

- [x] **`T7.1` 扩展上传服务、ZIP 导入与水合器以支持视频资产**
  - **目标文件**：[types.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/types.ts)、[schemas.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/schemas.ts)、[upload-service.ts](file:///home/jia/repo/ppt-to-video/src/server/services/upload-service.ts)、[zip.ts](file:///home/jia/repo/ppt-to-video/src/server/utils/zip.ts)、[asset-hydrator.ts](file:///home/jia/repo/ppt-to-video/src/server/services/asset-hydrator.ts)、`src/server/db/migrations.ts`
  - **实施要点**：
    1. 区分媒体形态：在 `AssetRequest` 或 `ResolvedAsset` 明确 `mediaType?: "image" | "video"`（或新增 `kind` / 复用 `local-upload` 并根据 MIME/扩展名识别视频，同时支持 `playbackMode?: "loop" | "freeze-end"`、`trimStartSec?: number`、`trimEndSec?: number`、`muted?: boolean` 默认 `true`）。
    2. 在 `upload-service.ts` 放开 `video/mp4`、`video/webm`（`quicktime` 可选），将视频上传大小上限从图片 `10 MB` 独立提升至 `100 MB`（图片仍保持 `10 MB`）；上传时调用 `probeMediaInfo` 写入宽高与时长（可在 `ResolvedAsset` 增加 `durationSec?: number`、`mediaType?: "image" | "video"`）。
    3. 在 `zip.ts` 的 `ALLOWED_ASSET_EXTENSIONS` 补充 `.mp4`、`.webm`，并同步调大 ZIP 单个文件/总大小校验配额。
    4. 在 `asset-hydrator.ts` 中对本地视频文件调用 `probeMediaInfo` 校验 `hasVideo === true`，若损坏则优雅降级为 `degraded`。
  - **前置依赖**：无
  - **验收标准**：可通过 API 与 ZIP 上传合法 MP4，数据库与 `ResolvedAsset` 准确记录宽高与 `durationSec`；损坏文件安全降级。

- [x] **`T7.2` `MediaScene` 接入视频渲染与旁白时长对齐**
  - **目标文件**：[MediaScene.tsx](file:///home/jia/repo/ppt-to-video/src/remotion/scenes/MediaScene.tsx)、[DeckComposition.tsx](file:///home/jia/repo/ppt-to-video/src/remotion/DeckComposition.tsx)、[AssetOverridePanel.tsx](file:///home/jia/repo/ppt-to-video/src/web/components/AssetOverridePanel.tsx)
  - **实施要点**：
    1. 在 `MediaScene` 的 `AssetVisualFrame` 中判断 `resolved?.mediaType === "video"`：
       - **渲染阶段 vs 预览阶段区分**：利用 Remotion `getRemotionEnvironment().isRendering`，导出时使用 `<OffthreadVideo>`（由 FFmpeg 精确抽帧，避免多并发 Chromium 解码错位），浏览器 `<Player>` 实时预览时使用 `<Video>` 保证交互流畅。
       - **时长对齐**：
         - `loop` 模式：用 Remotion `<Loop durationInFrames={clipDurationFrames}>` 循环播放裁剪区间，直至该页旁白结束。
         - `freeze-end` 模式：视频播完停留在最后一帧（或按 `trimStartSec..trimEndSec` 裁剪后定格），确保不因视频短于旁白而黑屏。
       - 默认设置 `muted`（或 `volume={0}`），防止录屏环境杂音破坏配音与 BGM。
    2. 更新 `AssetOverridePanel.tsx`：支持拖放上传 MP4/WebM，显示视频时长标签及 `loop` / `freeze-end` 切换开关。
  - **前置依赖**：`T7.1`
  - **验收标准**：带录屏 MP4 的多页视频端到端导出成功，画面流畅无黑屏，与旁白/字幕/转场完全同步。

- [x] **`T7.3` 实现 `regionZoom` 静态图局部缩放与可视化框选器**
  - **目标文件**：[types.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/types.ts)、[schemas.ts](file:///home/jia/repo/ppt-to-video/src/shared/ir/schemas.ts)、[MediaScene.tsx](file:///home/jia/repo/ppt-to-video/src/remotion/scenes/MediaScene.tsx)、[AssetOverridePanel.tsx](file:///home/jia/repo/ppt-to-video/src/web/components/AssetOverridePanel.tsx)
  - **实施要点**：
    1. **IR 数据结构**：在 `MediaPoint`（或 `MediaContent.zoomRegions`）增加可选 `regionZoom`:
       - `{ x: number; y: number; width: number; height: number; durationFrames?: number }`（全部为 `0..1` 归一化坐标，满足 `x + width <= 1`、`y + height <= 1`、`width >= 0.1`、`height >= 0.1`）。
    2. **动效绑定**：当与该 `point.id` 关联的 `[show:<point.id>]` 或 `[mark:<emphasis.id>]` cue 触发时，使用 Remotion `spring` 将图片从全览态（`scale=1, translate(0,0)`）平滑推进到聚焦目标框中心并放大至贴合视口（并限制最大放大倍率避免过度糊化，如 `<= 3.2x`）；多要点依次触发时支持镜头在焦点间平滑平移（pan & zoom）。
    3. **工作台可视化框选 UI**：在 `AssetOverridePanel.tsx` 为已就绪的图片资产提供「框选放大区域」交互模式——用户在图片缩略图上拖拽矩形框，自动换算归一化坐标写入对应 `point.regionZoom` 并支持一键清除与预览触发。
  - **前置依赖**：无
  - **验收标准**：浏览器端拖拽框选后，Player 播放到对应台词瞬间平滑推镜聚焦到选定 UI 区域，导出 MP4 与预览位置误差 `< 2px`。

- [x] **`T7.4` Brand Kit 内置字体预设与 Workspace 级品牌模板管理**
  - **目标文件**：`assets/fonts/`、[fonts.ts](file:///home/jia/repo/ppt-to-video/src/remotion/fonts.ts)、[tokens.ts](file:///home/jia/repo/ppt-to-video/src/shared/theme/tokens.ts)、`src/server/routes/workspace.ts`、`src/server/services/workspace-service.ts`、`src/web/components/`
  - **实施要点**：
    1. **内置字体预设（替代任意字体上传）**：评估增补 2 套轻量、许可友好的本地字体子集（如衬线标题或圆体/科技标题字重），在 `fonts.ts` 注册 `fontPreset` 映射，确保 `delayRender` 离线可靠加载，并实测验证 `FitText.tsx` 在各预设下无溢出。
    2. **Workspace 级预设存储**：在 `workspace/.ppt2vid/brand-kits/` 保存团队品牌模板 JSON，提供 `GET /api/brand-kits`、`PUT /api/brand-kits/:id`、`DELETE /api/brand-kits/:id` 路由。
    3. **快照固化机制**：创建项目或应用 Brand Kit 时，将配置深拷贝固化进项目 `draftIR.meta.brandKit`；后续修改团队级 Brand Kit 不破坏已生成/已水合历史项目的复现性。
  - **前置依赖**：`T5.3`、`T5.5`
  - **验收标准**：切换团队 Brand Kit 模板后，新建项目自动带入配色、Logo、字体预设与生图前缀；历史项目导出结果保持不变。

---

## 第 5 章：Wave 4 — Schema 同步、文档更新与全量验收门禁（`T8.1`–`T8.2`）

- [ ] **`T8.1` 重新编译 JSON Schema 与更新外部集成文档**
  - **目标文件**：[show-motion-script.schema.json](file:///home/jia/repo/ppt-to-video/.agents/skills/show-motion-guide/references/show-motion-script.schema.json)、[example.json](file:///home/jia/repo/ppt-to-video/.agents/skills/show-motion-guide/references/example.json)、[SKILL.md](file:///home/jia/repo/ppt-to-video/.agents/skills/show-motion-guide/SKILL.md)、`docs/spec.md`、`docs/design.md`
  - **实施要点**：
    1. 执行 `bun run schema:build`，将包含 `chart`、SFX、`BrandKitConfig`、`regionZoom` 与视频参数的最新 `draftIRSchema` 导出为 JSON Schema。
    2. 更新 `SKILL.md`：补充第 8 种场景 `chart` 的字段规范与 weighted length 预算、更新 `media` 的视频与 `regionZoom` 说明、补充 `meta.sfx*` 与 `meta.brandKit` 字段说明。
  - **前置依赖**：Wave 1–Wave 3 全部代码任务
  - **验收标准**：使用生成的 `show-motion-script.schema.json` 对 `example.json` 及新增 `chart` 示例校验全部通过。

- [ ] **`T8.2` v1.1 全量自动化测试与端到端冒烟门禁**
  - **目标文件**：`tests/` 全量测试套件
  - **实施要点**：
    1. 运行 `bun check` 确保全仓 TypeScript 零报错。
    2. 运行 `bun test` 验证所有单元测试、API 路由测试、水合缓存测试及 `render-still.test.ts` 视觉回归全绿。
    3. 运行一次覆盖全特性（含 `chart` 场景 + 带视频/`regionZoom` 的 `media` 场景 + `sfxEnabled` + `brandKit`）的 Mock 端到端渲染（参考 [render-pipeline.test.ts](file:///home/jia/repo/ppt-to-video/tests/integration/render-pipeline.test.ts)），用 `ffprobe` 验证输出 MP4 视频流、48kHz 立体声音频流与 `.srt` 字幕完整性。
  - **前置依赖**：`T8.1`
  - **验收标准**：`bun check` 退出码 `0`；`bun test` 0 失败、0 跳过关键断言；产出 MP4 音画同步且无报错日志。
