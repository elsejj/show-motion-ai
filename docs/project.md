# AI 自动化演示视频生成系统：分阶段实施计划（`project.md`）

> **需求基线**：[spec.md](file:///home/jia/repo/ppt-to-video/docs/spec.md)  
> **技术设计基线**：[design.md](file:///home/jia/repo/ppt-to-video/docs/design.md)  
> **工程规范约束**：[AGENTS.md](file:///home/jia/repo/ppt-to-video/AGENTS.md)（严格使用 Bun 运行时与工具链：`bun`、`bun test`、`bun check`、`Bun.serve()`、`bun:sqlite`、`Bun.file()`、`Bun.$`）

---

## 第 1 章：实施总览与进度仪表盘

### 1.1 里程碑路线图与状态追踪

| 阶段 | 阶段名称 | 任务编号 | 当前状态 | 核心交付物 | 关键验收门禁 |
| --- | --- | --- | --- | --- | --- |
| **M0** | 环境准备与技术探针 | `T0.1`–`T0.4` | ⬜ 待启动 | 依赖安装、字体/BGM 资产、`.env.example`、Remotion + React 19 + Bun PoC | `ffmpeg` 可用；PoC 成功渲染静态帧且 `<Player>` 无 React 19 冲突 |
| **M1** | 共享 IR 内核与视觉引擎 | `T1.1`–`T1.8` | ⬜ 未开始 | `src/shared/` 全部内核 + `src/remotion/` 7 场景与 4 动效原语 + 单元测试 | `bun check` 0 错误；`bun test` 全绿；静态数据可 60fps 预演全 7 种场景 |
| **M2** | 主工作目录、队列与水合管线 | `T2.1`–`T2.7` | ⬜ 未开始 | 方案 A `workspace/` 目录管理、`index.db` 双池队列、LLM 自愈、豆包 3.0 TTS、Gemini 生图、Mermaid 水合 | 大纲生成合规 `DraftIR` → 真实水合产出 `FinalIR`；二次水合未改页缓存命中率 100% |
| **M3** | 视频渲染、FFmpeg 后处理、API 与 CLI | `T3.1`–`T3.4` | ⬜ 未开始 | Remotion Bundler/Renderer、BGM 闪避 + `-14 LUFS` 混音、REST/SSE API、CLI 批量工具 | Mock 端到端产出 1080p MP4 + `.srt`；`ffprobe` 验证音画流与转场防串音 |
| **M4** | Web 三栏工作台、FS 同步与视觉回归 | `T4.1`–`T4.5` | ⬜ 未开始 | 分镜墙、动态预览、强类型表单、单页试听、AI 重写、FS Access 增量同步、`renderStill` 回归 | 浏览器端完整闭环跑通；7 场景 × 3 主题极限字数 `renderStill` 全通过 |

### 1.2 关键路径与并行依赖图

```mermaid
flowchart LR
    T0["M0: 依赖安装与 Remotion PoC (T0.1-T0.4)"] --> T1_IR["T1.1-T1.4: Shared IR / Parser / Validator / Timeline"]
    T1_IR --> T1_VIS["T1.5-T1.8: 主题 / 动效原语 / 7 场景与单测"]
    T1_IR --> T2_WS["T2.1-T2.2: 主工作目录与 SQLite 双队列"]
    T2_WS --> T2_LLM["T2.3: LLM 编排与局部自愈"]
    T2_WS --> T2_TTS["T2.4-T2.5: 豆包 3.0 TTS 与可选 Gemini 对齐"]
    T2_WS --> T2_IMG["T2.6: Gemini Interactions 生图与 Mermaid"]
    T2_LLM --> T2_HYD["T2.7: 音画并行水合与缓存集成"]
    T2_TTS --> T2_HYD
    T2_IMG --> T2_HYD
    T1_VIS --> T3_REN["T3.1-T3.2: Remotion 渲染与 FFmpeg 后处理"]
    T2_HYD --> T3_REN
    T3_REN --> T3_API["T3.3-T3.4: REST/SSE API 与 CLI 端到端冒烟"]
    T1_VIS --> T4_UI["T4.1-T4.3: Web 三栏工作台与单页试听"]
    T3_API --> T4_UI
    T4_UI --> T4_SYNC["T4.4-T4.5: 批量看板 / FS Access 同步 / 视觉回归"]
```

---

## 第 2 章：M0 前置准备与高风险探针（`T0.1`–`T0.4`）

### 2.1 系统与 Bun 依赖清单

- **系统运行时检查**：
  - `bun --version`（推荐 `>= 1.2.x`，内置 `bun:sqlite`、HTML imports、`.env` 自动加载）
  - `ffmpeg -version` 与 `ffprobe -version`（需支持 `libx264`、`aac`、`sidechaincompress`、`loudnorm` 滤镜）
  - 系统 Chromium 运行库（供 `@remotion/renderer` 与 Mermaid 无头渲染使用，可通过 `bunx remotion browser ensure` 验证）
- **核心 npm 包安装（统一用 `bun add`）**：
  - 运行与协议：`zod`、`@google/genai`、`zustand`
  - Remotion 生态：`remotion`、`@remotion/player`、`@remotion/transitions`、`@remotion/paths`、`@remotion/bundler`、`@remotion/renderer`、`@remotion/media-utils`
  - 视觉与图表：`shiki`、`@mermaid-js/mermaid-cli`（或内置 `mermaid` + Playwright/Chromium 复用渲染）、`@dnd-kit/core` + `@dnd-kit/sortable`（或原生 Pointer 拖拽排序）

### 2.2 M0 任务清单

- [ ] **`T0.1` 系统环境核查与目录骨架初始化**
  - **目标文件**：`.gitignore`、`.env.example`、`assets/fonts/`、`assets/bgm/`、`workspace/`（运行期目录）
  - **实施要点**：
    1. 执行 `ffmpeg -filters | grep -E "sidechaincompress|loudnorm"` 验证滤镜可用。
    2. 在 `.gitignore` 追加 `workspace/` 与 `*.mp4` / `*.wav` 测试临时产物。
    3. 创建 `.env.example`，完整覆盖 [design.md 第 11.1 节](file:///home/jia/repo/ppt-to-video/docs/design.md) 全部环境变量（含 `WORKSPACE_DIR=./workspace`、`GEMINI_API_KEY`、`IMAGE_PROVIDER=gemini-interactions`、`TTS_PROVIDER=volcengine` 等）。
  - **前置依赖**：无
  - **验收标准**：`ffmpeg -version` 退出码 `0`；`.env.example` 与 `design.md` 变量名 100% 匹配。

- [ ] **`T0.2` 安装工程依赖与锁定 React / Remotion 兼容版本**
  - **目标文件**：[package.json](file:///home/jia/repo/ppt-to-video/package.json)、[bun.lock](file:///home/jia/repo/ppt-to-video/bun.lock)、[tsconfig.json](file:///home/jia/repo/ppt-to-video/tsconfig.json)
  - **实施要点**：
    1. 使用 `bun add` 安装 `zod`、`@google/genai`、`shiki`、`zustand` 及同版本对齐的 `remotion` / `@remotion/player` / `@remotion/transitions` / `@remotion/paths` / `@remotion/bundler` / `@remotion/renderer`。
    2. 检查 `@remotion/*` 所有包版本号严格一致（避免 Remotion 版本错配报错），确认与当前仓库 `react@^19`、`react-dom@^19` 共存无 peer 冲突。
    3. 在 `package.json` 补充 `test: "bun test"`、`cli: "bun run src/cli/index.ts"` 脚本。
  - **前置依赖**：`T0.1`
  - **验收标准**：`bun install` 与 `bun check` 零错误。

- [ ] **`T0.3` 准备静态字体与免版权 BGM 示例资产**
  - **目标文件**：`assets/fonts/NotoSansSC-*.woff2`、`assets/fonts/JetBrainsMono-*.woff2`、`assets/bgm/ambient-tech.mp3`
  - **实施要点**：
    1. 下载并落盘本地静态字体文件（Regular / Bold），避免渲染时依赖外网 Google Fonts。
    2. 放置至少 1 条规范化的免版权测试 BGM 音轨至 `assets/bgm/`，并通过 `ffprobe` 确认流信息正常。
  - **前置依赖**：`T0.1`
  - **验收标准**：字体与音频文件非空且可被本地读取。

- [ ] **`T0.4` 高风险技术探针：Bun + React 19 + Remotion Bundler/Renderer PoC**
  - **目标文件**：临时探针脚本（验证后清理，不污染正式代码）
  - **实施要点**：
    1. 在 Bun 环境下测试调用 `@remotion/bundler` 打包一个极简 React 19 `<Composition>`。
    2. 调用 `@remotion/renderer` 的 `renderStill()` 渲染 1 张 1920×1080 PNG，确认 Bun 下无 `node:` / Webpack 打包异常。
    3. 在既有 [src/App.tsx](file:///home/jia/repo/ppt-to-video/src/App.tsx) 页面临时挂载 `<Player>` 验证 `bun --hot src/index.ts` 热重载正常。
  - **前置依赖**：`T0.2`、`T0.3`
  - **验收标准**：成功产出 1 张 1920×1080 PNG，且浏览器端 `<Player>` 控制台零报错；如发现 React 19 兼容异常立即在此阶段解决。

---

## 第 3 章：M1 实施计划——共享 IR 内核与 Remotion 视觉引擎（`T1.1`–`T1.8`）

> 本阶段所有代码（`src/shared/` 与 `src/remotion/`）必须保持**纯浏览器安全（Browser-safe）**，严禁引入 `bun:sqlite`、`node:fs` 或 `Bun.file`。

- [ ] **`T1.1` 实现双阶段 IR 类型系统与 Zod / JSON Schema 契约**
  - **目标文件**：`src/shared/ir/types.ts`、`src/shared/ir/schemas.ts`、`src/shared/ir/defaults.ts`
  - **实施要点**：
    1. 定义 `ProjectMeta`（含 `voiceInstructions`、`pronunciationDict`、`burnCaptions`、`bgmVolumeDb`）、`AssetRequest`（仅允许 `ai-image` / `mermaid` / `local-upload`）及全部 7 种 `SceneContent` 判别联合（`cover` / `statement` / `steps` / `compare` / `code` / `metrics` / `media`）。
    2. 定义 `FinalIR`、`FinalScene`、`VisualCue`、`CaptionSegment`、`ResolvedAsset`、`FinalSceneAudio`（含 `leadInFrames`、`tailPaddingFrames`、`alignmentSource`）。
    3. 用 `zod` 实现严格 `.strict()` Schema（ID 正则 `/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/`），并导出 `getDraftIRJsonSchema()` 与 `getSingleSceneJsonSchema()` 供 LLM Structured Outputs 使用。
    4. 在 `defaults.ts` 为 7 种场景提供合法默认模板（供前端“新建场景”使用）。
  - **前置依赖**：`T0.2`
  - **验收标准**：`bun check` 零错误；`getDraftIRJsonSchema()` 可成功序列化为有效 JSON Schema。

- [ ] **`T1.2` 实现 Narration 内联标签解析器与 SRT 字幕格式化**
  - **目标文件**：`src/shared/narration/parser.ts`、`src/shared/narration/srt.ts`
  - **实施要点**：
    1. 实现 `parseNarration(narration: string): ParsedNarration`，精确剥离 `[show:id]`、`[mark:id]`、`[pause:Xms]`，记录每个锚点的全局 `charOffset`、`segmentIndex` 与 `localCharOffset`，收集非法 `[...]` 到 `unknownTags`。
    2. 规范空格归一化逻辑，避免标签剥离后在中文句首/词间残留多余空格影响时间戳对齐。
    3. 实现 `generateSRT(finalIR: FinalIR): string`，按 `design.md` 第 5.4 / 7.3 节公式换算全局 `HH:MM:SS,mmm`，并强制单调防重叠校正。
  - **前置依赖**：`T1.1`
  - **验收标准**：覆盖连续标签、段首/段尾 `[pause]`、英文单词空格保留等用例。

- [ ] **`T1.3` 实现编译期静态校验门禁（Validator Gate）**
  - **目标文件**：`src/shared/validator/rules.ts`、`src/shared/validator/validate.ts`
  - **实施要点**：
    1. 实现 `weightedLength(text)`（CJK/全角 `1.0`，ASCII `0.5`，向上取整）。
    2. 实现全部 8 条规则（`E_SCHEMA`、`E_NARRATION_SYNTAX`、`E_REF_INTEGRITY`、`E_OVERFLOW_TITLE`、`E_OVERFLOW_SLOTS`、`E_NARRATION_PACE`、`E_ASSET_REF`、`E_EMPHASIS_TARGET`），输出结构化 `ValidationIssue[]`。
    3. 暴露 `validateScene(scene, index)` 与 `validateDraftIR(draftIR)`，供服务端自愈重试和前端表单实时校验共用。
  - **前置依赖**：`T1.1`、`T1.2`
  - **验收标准**：单测验证每种溢出、跨类型错用（如 `[mark:box_mono]`）、缺失资产引用均能准确拦截并给出具体 `fieldPath`。

- [ ] **`T1.4` 实现三层规范化哈希、时间轴数学与前端 Mock 水合器**
  - **目标文件**：`src/shared/hydration/canonical-hash.ts`、`src/shared/hydration/timeline.ts`、`src/shared/hydration/mock-hydrator.ts`
  - **实施要点**：
    1. 基于 WebCrypto `crypto.subtle.digest` 实现浏览器/Bun 通用的 `canonicalStringify` + SHA-256，分别导出 `computeAudioHash`、`computeAssetHash`（含 Gemini 模型/尺寸/思考级别/搜索开关）、`computeSceneContentHash`。
    2. 在 `timeline.ts` 实现 `computeDeckTimeline()` 与智能字幕断行切分 `splitCaptions()`，严格落实 `leadInFrames = round(0.2 * fps)` 与 `tailPaddingFrames = max(round(0.3 * fps), transitionFrames + round(0.2 * fps))` 防串音不变式。
    3. 实现 `mockHydrate(draftIR, cachedRealScenes?)`：匹配 `contentHash` 有效者直接复用真实缓存页，其余页按 `4.2 字/秒`（受 `speechRate` 调节）估算生成，支持“单页真音画 + 其余页 Mock”的混合预览态。
  - **前置依赖**：`T1.1`、`T1.2`
  - **验收标准**：`totalDurationInFrames` 与末页 `startFrame + durationInFrames` 完全一致；修改单页旁白不改变 `assetHash`。

- [ ] **`T1.5` 实现 3 套主题 Token 系统与本地字体确定性加载**
  - **目标文件**：`src/shared/theme/tokens.ts`、`src/remotion/fonts.ts`
  - **实施要点**：
    1. 完整定义 `tech-dark`、`clean-light`、`editorial` 三套主题 Token（颜色、代码主题、Mermaid 主题、字体族）。
    2. 在 `fonts.ts` 中使用 `FontFace` API + `delayRender('load-fonts')` 加载 `assets/fonts/` 静态字体文件，完成后调用 `continueRender()`。
  - **前置依赖**：`T0.3`、`T1.1`
  - **验收标准**：无头 Chromium 下离线渲染中文与等宽代码字体不回退为系统方块/默认宋体。

- [ ] **`T1.6` 实现 Remotion 动效原语与防爆版排版组件**
  - **目标文件**：`src/remotion/primitives/{RevealSlot,EmphasisWrapper,FitText,CaptionOverlay}.tsx`
  - **实施要点**：
    1. `RevealSlot`：未在 `cues` 中出现的元素帧 `0` 即显；出现在 `show` cue 中的元素初始保持占位 `opacity: 0`，到帧执行 `spring()` 入场。
    2. `EmphasisWrapper`：纯函数 `f(frame)` 实现 `highlight`（支持 `targetText` 局部子串匹配）、`underline`（`@remotion/paths` `evolvePath`）、`circle`（`@remotion/paths` 椭圆手绘）、`zoom` 四种动效。
    3. `FitText`：纯函数基于 `weightedLength` 阶梯下调字号（最低 `0.72x`）+ `line-clamp` 兜底，禁止使用异步 `ResizeObserver`。
    4. `CaptionOverlay`：按当前局部帧高亮展示 `audio.captions` 字幕条，适配横/竖屏底部安全区。
  - **前置依赖**：`T1.4`、`T1.5`
  - **验收标准**：组件纯函数无 CSS `transition`/`@keyframes`；任意 `seekTo(frame)` 来回拖拽无动画闪烁。

- [ ] **`T1.7` 实现 7 种场景组件与 `DeckComposition` 根合成**
  - **目标文件**：`src/remotion/scenes/{Cover,Statement,Steps,Compare,Code,Metrics,Media}Scene.tsx`、`src/remotion/DeckComposition.tsx`、`src/remotion/Root.tsx`、`src/remotion/index.ts`
  - **实施要点**：
    1. 逐一实现 7 个场景组件，全部接入 `RevealSlot`、`EmphasisWrapper`、`FitText` 及 16:9 / 9:16 响应式网格与字幕安全区留白。
    2. `CodeScene` 集成 Shiki 预加载高亮器（`delayRender` 门控初始化），根据 `highlights` cue 驱动逐行聚光灯切换。
    3. `MediaScene` 支持渲染 `ai-image`/`mermaid`/`local-upload` 图片，在 `status === 'mock'` 显示 Prompt 提示框、在 `status === 'degraded'` 显示带 `fallbackText` 的优雅降级卡片。
    4. `DeckComposition` 集成 `<TransitionSeries>`、`Sequence(from=leadInFrames) + <Audio>` 及条件 `<CaptionOverlay>`。
  - **前置依赖**：`T1.5`、`T1.6`
  - **验收标准**：`bun check` 零错误；`Root.tsx` 注册 `DeckVideo` 合成成功。

- [ ] **`T1.8` 编写 M1 单元测试并完成静态预览冒烟验证**
  - **目标文件**：`tests/shared/{parser,validator,timeline,mock-hydrator}.test.ts`
  - **实施要点**：
    1. 编写并跑通覆盖 Parser、Validator 7 场景规则、Timeline 重叠与防串音不变式、SRT 生成、Canonical Hash 的全套 `bun test`。
    2. 构造包含全部 7 种场景的示例 `DraftIR`，用 `mockHydrate()` 在 `<Player>` 中播放确认流畅无报错。
  - **前置依赖**：`T1.1`–`T1.7`
  - **验收标准**：`bun test tests/shared` 100% 通过，`bun check` 0 错误。

---

## 第 4 章：M2 实施计划——主工作目录、SQLite 双队列、LLM 与水合管线（`T2.1`–`T2.7`）

- [ ] **`T2.1` 实现配置加载与方案 A 主工作目录管理（`WorkspaceService`）**
  - **目标文件**：`src/server/config.ts`、`src/server/services/workspace-service.ts`
  - **实施要点**：
    1. 解析 `.env` 配置并校验默认路径 `WORKSPACE_DIR=./workspace`。
    2. 初始化 `.ppt2vid/{cache/tts,cache/assets,tmp/remotion-bundle}` 与 `projects/` 目录结构。
    3. 实现单项目自包含目录读写（`project.json`、`source.md`、`draft.ir.json`、`hydrated-scenes.json`、`final.ir.json`、`assets/`、`audio/`、`output/`）、唯一可读 `slug` 生成、外部修改 `mtimeMs` 感知、全局缓存 **hardlink（`EXDEV` 自动回退 copy）** 物化，以及文件清单 SHA-256 计算（供 FS Access 同步使用）。
  - **前置依赖**：`T1.4`
  - **验收标准**：创建/读写/删除项目均自包含落在 `projects/<slug>/`；hardlink 验证相同 inode 生效。

- [ ] **`T2.2` 实现 `bun:sqlite` 索引库、适配器抽象与双池持久化队列**
  - **目标文件**：`src/server/db/{client,migrations,repositories}.ts`、`src/server/adapters/{storage,queue}.ts`
  - **实施要点**：
    1. 在 `<WORKSPACE_DIR>/.ppt2vid/index.db` 开启 WAL 与外键，建表 `projects`（含 `slug`, `dir_path`, `draft_mtime_ms`）、`batches`、`batch_items`、`jobs`、`tts_cache`、`asset_cache`（含 `mime_type`）、`uploads`。
    2. 实现磁盘扫描一键重建 `projects` 索引表逻辑（`reindexWorkspace()`）。
    3. 实现 `LocalStorageAdapter` 与 `SqliteJobQueue`：隔离 `io` 池（并发 3）与 `render` 池（并发 1），实现 `UPDATE ... RETURNING` 原子抢占、5s 心跳、120s 僵死锁自动恢复与指数退避重试，以及内部事件发布（供 SSE 订阅）。
  - **前置依赖**：`T2.1`
  - **验收标准**：单测验证并发抢占无重复消费、服务重启后僵死 `running` 任务自动复位、删除项目目录后 `reindex` 同步清理索引。

- [ ] **`T2.3` 实现 `LLMProvider`、脚本生成器、局部自愈与单页重写**
  - **目标文件**：`src/server/providers/llm.ts`、`src/server/services/script-generator.ts`
  - **实施要点**：
    1. 实现 `OpenAICompatibleLLMProvider`（优先 `json_schema` strict mode，不支持时自动降级 `json_object` + Zod 校验）与 `MockLLMProvider`（覆盖 7 场景合法示例）。
    2. 实现 `generateDraftIR()`：生成后执行 `validateDraftIR()`，若存在错误则仅提取出错的 `scenes[i]` 及其相邻摘要回传 LLM 做局部自愈（最多 3 轮）。
    3. 实现 `rewriteScene()`：携带前后页语境摘要 + 用户指令生成单页 `DraftScene`，通过单页校验（≤2 轮自愈）后仅更新目标页。
  - **前置依赖**：`T1.3`、`T2.2`
  - **验收标准**：注入故意超字数的 Mock LLM 响应时，验证能触发局部自愈并在 3 轮内收敛或准确落入 `validation_failed`。

- [ ] **`T2.4` 实现默认豆包 Seed TTS 3.0 流式适配器与 PCM 内存静音拼接**
  - **目标文件**：`src/server/providers/tts.ts`、`src/server/utils/wav.ts`
  - **实施要点**：
    1. 实现 `DoubaoTTS3Provider`：`POST ${TTS_BASE_URL}/api/v3/text-to-speech/${voice}/streaming`，携带 `X-Api-Key`、`X-Request-Id`，请求 `model_id: "doubao-seed-tts-3.0"`、`output_format: { format: "pcm", sample_rate: 48000 }`、`enable_subtitle: true`、`enable_inline_tag: false`、`enable_markdown_filter: false`、`voice_settings.fidelity_boost: true`、`pronunciation_dictionary`、`session_id`。
    2. 实现带行缓冲的 `ReadableStream` JSONL 分块解析器（处理半行/多行 chunk），合并多条 `alignment` 事件并将秒转毫秒；按累加 PCM 总字节数反推精确 `durationMs`。
    3. 实现基于字符锚点的单调子序列对齐算法，处理 `text_normalization: true` 带来的数字/符号读法展开回填 `charStart..charEnd`。
    4. 实现内存 PCM 按 `[pause:Xms]` 补零拼接并写入 44 字节 RIFF WAV 头工具函数（`wav.ts`），以及 `MockTTSProvider` 与 `DashScopeCosyVoiceProvider` 适配骨架。
  - **前置依赖**：`T1.2`、`T2.1`
  - **验收标准**：`tests/providers/doubao-tts.test.ts` 通过半行 JSONL 流、归一化回填及 48kHz WAV 字节时长验证。

- [ ] **`T2.5` 实现可选 Gemini 3.8 TTS 与 `ForcedAligner`（云端 Transcribe + 降级插值）**
  - **目标文件**：`src/server/providers/tts.ts`（扩展 `GeminiTTSProvider`）、`src/server/providers/aligner.ts`
  - **实施要点**：
    1. 实现 `GeminiTTSProvider`（`@google/genai` 调用 `gemini-3.8-flash-lite-tts` / `gemini-3.8-flash-tts`，请求 `audio/l16` 24kHz PCM，支持 `speech_metadata.style`）。
    2. 实现 `GeminiTranscribeAligner`（调用 `gemini-3.5-transcribe` 开启 `verbatim` + `timestamp_granularities: ["word"]`，用同一单调锚点算法回填原 `segment.text`）、预留 `WhisperXAligner` HTTP 客户端，以及纯逻辑 `weightedInterpolationAlign()` 降级器。
  - **前置依赖**：`T2.4`
  - **验收标准**：当 TTS 返回 `alignmentSource: 'none'` 时，能按 `ALIGNER_PROVIDER` 正确路由至 `GeminiTranscribeAligner` 或安全降级为加权插值。

- [ ] **`T2.6` 实现默认 Gemini Interactions 生图、Mermaid 渲染与本地上传管理**
  - **目标文件**：`src/server/providers/image.ts`、`src/server/services/mermaid-renderer.ts`
  - **实施要点**：
    1. 实现 `GeminiInteractionsImageProvider`（遵循 `Api-Revision: 2026-05-20`，使用 `@google/genai` 或 `x-goog-api-key` 请求头，严格采用新版 `response_format: { type: "image", aspect_ratio, image_size }`，支持 `IMAGE_MODEL`、`IMAGE_THINKING_LEVEL`、`IMAGE_ENABLE_SEARCH` 及 `searchSuggestionsHtml` 保存，超时 120s，无图块返回时重试并降级）。
    2. 补充 `OpenAICompatibleImageProvider`、`DashScopeWanxImageProvider` 与 `MockImageProvider`。
    3. 实现 `MermaidRenderer`（根据当前主题 `mermaidTheme` Token 渲染 2x DPR PNG 落盘缓存）。
    4. 支持 `local-upload` 图片校验（PNG/JPEG/WebP ≤ 10MB）、尺寸探测与写入 `projects/<slug>/assets/`。
  - **前置依赖**：`T2.1`、`T1.5`
  - **验收标准**：`tests/providers/gemini-image.test.ts` 通过 `Api-Revision: 2026-05-20` 请求构造、动态 MIME 提取与无图降级测试；Mermaid 源码可正确产出主题色 PNG。

- [ ] **`T2.7` 实现音画并行水合编排器与 M2 集成测试**
  - **目标文件**：`src/server/services/{audio-hydrator,asset-hydrator,scene-hydrator}.ts`、`tests/integration/hydration.test.ts`
  - **实施要点**：
    1. 实现整片并发水合（`hydrateProject()`）与单页局部水合（`hydrateSingleScene()`），按三层哈希命中 `.ppt2vid/cache/` 并 hardlink 物化至 `projects/<slug>/{audio,assets}/`，同时写回 `hydrated-scenes.json` / `final.ir.json`。
    2. 集成测试使用全 Mock Provider 跑通 `生成 -> 校验 -> 水合 -> 改单页旁白再水合`，断言未改页与视觉资产 100% 命中缓存、仅变更页重算 `audioHash`。
  - **前置依赖**：`T2.2`–`T2.6`
  - **验收标准**：`bun test` 全绿；缓存命中与 `FinalIR` 时间轴断言全部通过。

---

## 第 5 章：M3 实施计划——Remotion 渲染、FFmpeg 混音后处理、HTTP API 与 CLI（`T3.1`–`T3.4`）

- [ ] **`T3.1` 实现 Remotion 打包缓存与逐帧渲染服务**
  - **目标文件**：`src/server/services/render-service.ts`
  - **实施要点**：
    1. 计算 `src/remotion/` 与 `src/shared/` 目录指纹，缓存 bundle 至 `<WORKSPACE_DIR>/.ppt2vid/tmp/remotion-bundle/`。
    2. 渲染前校验所有场景 `hydrationState === 'real'`，并将 `FinalIR` 中的媒体 URL 改写为本地回环 `http://127.0.0.1:<PORT>/api/media/...`。
    3. 调用 `renderMedia()` 输出临时 `raw.mp4`（H.264 `yuv420p`），通过 `onProgress` 将 0~85% 进度实时写入 `jobs` 并推送 SSE。
  - **前置依赖**：`T1.7`、`T2.7`
  - **验收标准**：能用真实/Mock 水合的 `FinalIR` 成功渲染出含完整画面的 `raw.mp4`。

- [ ] **`T3.2` 实现 FFmpeg BGM 侧链闪避、`-14 LUFS` 标准化与 `.srt` 导出**
  - **目标文件**：`src/server/services/ffmpeg-post.ts`
  - **实施要点**：
    1. 通过 `Bun.spawn(['ffmpeg', ...])` 对 `raw.mp4` 执行 `-c:v copy` 视频零重编码后处理：有 BGM 时执行循环截断 + 渐入渐出 + `sidechaincompress` 侧链闪避 + `loudnorm=I=-14:TP=-1.5:LRA=11`；无 BGM 或 BGM 损坏时降级为纯人声标准化。
    2. 最终产物输出至 `projects/<slug>/output/final.mp4`，同步调用 `generateSRT()` 写入 `projects/<slug>/output/final.srt`，清理临时 `raw.mp4`。
    3. 更新进度至 100% 并更新 `project.json` 与 SQLite 索引。
  - **前置依赖**：`T3.1`、`T1.2`
  - **验收标准**：`ffprobe` 验证 `final.mp4` 为 `1920x1080` 30fps H.264 + AAC 48kHz，`loudnorm` 输出正常，`.srt` 时间码合法。

- [ ] **`T3.3` 实现完整 HTTP REST / SSE API 与安全媒体代理**
  - **目标文件**：`src/index.ts`、`src/server/routes/{workspace,projects,pipeline,uploads,batches,events,static-media}.ts`、`src/server/services/batch-service.ts`
  - **实施要点**：
    1. 在 `Bun.serve()` 注册 `design.md` 第 10.1 节全部端点，支持可选 `API_AUTH_TOKEN` Bearer 校验。
    2. 实现 `/api/workspace`（读取/切换工作区）、`/api/workspace/reindex`、`/api/projects/:id/files`（文件清单与 SHA-256）、`/api/events` SSE 推送及 `/api/batches` 批量聚合。
    3. `/api/media/*` 严格校验路径归属当前 `WORKSPACE_DIR` 内的 `projects/<slug>/*` 或 `.ppt2vid/cache/*`（拒绝 `..` 与软链逃逸），支持 HTTP `Range` 字节流播放 MP4/WAV。
  - **前置依赖**：`T2.2`、`T2.3`、`T2.7`、`T3.2`
  - **验收标准**：API 集成测试覆盖项目创建、编辑保存、文件清单、批量提交、Range 请求与路径穿越拒绝（返回 403/400）。

- [ ] **`T3.4` 实现 CLI 批量命令行入口并完成 M3 端到端冒烟**
  - **目标文件**：`src/cli/index.ts`
  - **实施要点**：
    1. 基于 `util.parseArgs` 实现 `generate`、`validate`、`render`、`batch --workspace --dir`、`workspace reindex`、`cache prune --days`。
    2. 端到端冒烟测试（`LLM=mock`, `TTS=mock`, `IMAGE=mock`）：从一份 Markdown 大纲执行 `batch` 命令，在 `workspace/projects/<slug>/output/` 下产出完整 `final.mp4` 和 `final.srt`。
  - **前置依赖**：`T3.2`、`T3.3`
  - **验收标准**：CLI 各子命令运行成功，产出视频可正常播放且含多场景转场、字幕与 BGM 混音。

---

## 第 6 章：M4 实施计划——Web 三栏预检工作台、FS Access 同步与视觉回归（`T4.1`–`T4.5`）

- [ ] **`T4.1` 搭建工作台状态管理（Store）、项目列表与大纲新建向导**
  - **目标文件**：`src/web/App.tsx`、`src/web/store/workbench-store.ts`、`src/frontend.tsx`、`src/index.html`
  - **实施要点**：
    1. 替换模板占位页面（保留 `src/components/ui/` 组件复用），实现项目列表首页（展示 `projects/<slug>` 列表、新建项目/导入大纲触发生成）与编辑工作台路由切换。
    2. 实现 `workbench-store`：150ms 防抖执行前端 `validateDraftIR()` + `mockHydrate()`；600ms 防抖静默 `PATCH /api/projects/:id/draft`；自动比对 `contentHash` 失效旧单页真实缓存；建立 `/api/events` SSE 监听。
  - **前置依赖**：`T1.4`、`T3.3`
  - **验收标准**：编辑任意表单字段后 150ms 内预览状态更新，无频繁网络请求抖动。

- [ ] **`T4.2` 实现顶部控制栏（`TopToolbar`）与分镜墙（`StoryboardWall`）**
  - **目标文件**：`src/web/components/TopToolbar.tsx`、`src/web/components/StoryboardWall.tsx`
  - **实施要点**：
    1. `TopToolbar`：显示并切换主工作目录、触发重扫建索引、切换 `theme` / 画面比例（16:9 / 9:16）/ `voice` / `bgmTrack` / `burnCaptions`、展示校验徽章、触发全量水合与导出渲染、提供“同步到本地文件夹”入口。
    2. `StoryboardWall`：使用 Remotion `<Thumbnail>` 渲染每页代表帧缩略图（支持切换首帧/终态帧），支持拖拽排序、从 7 种模板插入新场景、删除场景，展示 🟢已水合 / 🟡Mock / 🔴校验异常角标。
  - **前置依赖**：`T1.7`、`T4.1`
  - **验收标准**：拖拽排序与切换主题后所有 `<Thumbnail>` 即时同步刷新且无卡顿。

- [ ] **`T4.3` 实现动态预览器（`LivePlayerPane`）、强类型表单与资产覆盖面板**
  - **目标文件**：`src/web/components/{LivePlayerPane,SceneEditorForm,AssetOverridePanel}.tsx`
  - **实施要点**：
    1. `LivePlayerPane`：挂载 `<Player>` 支持单页/全片切换播放，在进度条可视化标记 `VisualCue` 时间点；提供**“试听当前页真实音画”**按钮调用 `/hydrate` 局部接口并在完成后播放真声真图。
    2. `SceneEditorForm`：按 7 种 `SceneType` 动态渲染对应表单、实时展示剩余可用加权字数并标红超限项；旁白框支持一键插入当前页有效 `[show:id]` / `[mark:id]` / `[pause:300ms]`；集成**AI 单页定向重写**弹窗。
    3. `AssetOverridePanel`：`media` 场景下支持改写 Prompt/Mermaid 源码重抽，或拖拽上传本地图片（`local-upload`）覆盖 AI 配图。
  - **前置依赖**：`T4.2`
  - **验收标准**：可在浏览器完成单页文案修改、旁白锚点插入、AI 单页重写、上传替换图片与单页真实音画试听。

- [ ] **`T4.4` 实现批量任务看板（`BatchDashboard`）与 Web File System Access API 同步**
  - **目标文件**：`src/web/components/BatchDashboard.tsx`、`src/web/lib/fs-sync.ts`
  - **实施要点**：
    1. `BatchDashboard`：支持一次提交多条大纲任务、实时展示每条任务在 `io`/`render` 池中的百分比进度与阶段文案、支持一键下载 `final.mp4` 与 `final.srt`。
    2. `fs-sync.ts`：在 Chrome/Edge 下调用 `window.showDirectoryPicker()` 授权本地文件夹并将 Handle 持久化到 IndexedDB；调用 `GET /api/projects/:id/files` 比对 SHA-256 增量拉取 `output/final.mp4`、`assets/` 等写入本地，或将本地修改的 `draft.ir.json`/图片推回服务端；Safari/Firefox 自动降级为普通下载/上传。
  - **前置依赖**：`T3.3`、`T4.2`
  - **验收标准**：Chromium 下可将完整项目自包含目录增量同步至本地磁盘文件夹；非 Chromium 下提示并正常走降级下载。

- [ ] **`T4.5` 视觉防爆版矩阵回归测试与最终交付验收**
  - **目标文件**：`tests/visual/render-still.test.ts`、`README.md`（补充快速启动说明）
  - **实施要点**：
    1. 编写基于 `@remotion/renderer` `renderStill()` 的回归脚本，对 `7 种场景 × 3 套主题 × 极限允许最大字数（16:9 与 9:16）` 渲染关键帧快照，验证零溢出、无崩溃、字体加载完整。
    2. 完成一次真实/全链路闭环验收（大纲生成 → 预检台微调与单页试听 → 全量水合 → 渲染带 BGM 闪避的 MP4 + SRT → FS 同步导出）。
  - **前置依赖**：`T4.3`、`T4.4`
  - **验收标准**：`bun check` 零错误；`bun test` 全部通过（含视觉回归）；`workspace/projects/<slug>/output/` 产物完整。

---

## 第 7 章：工程风险台账与缓解策略

| 风险项 | 影响等级 | 发生阶段 | 缓解与兜底方案 |
| --- | --- | --- | --- |
| **Bun + React 19 与 `@remotion/bundler`（Webpack）存在模块解析兼容问题** | 高 | `M0` / `M3` | 在 `T0.4` 最优先用最小 PoC 实测；若主进程内直接打包冲突，将 `@remotion/bundler`/`renderer` 封装为 `Bun.spawn()` 独立渲染脚本执行，与主服务彻底隔离。 |
| **无头 Chromium 中文字体缺失导致方块（Tofu）或行高爆版** | 高 | `M1` / `M3` | 强制内置 `assets/fonts/` 静态字体，通过 `delayRender()` 门控确保字体就绪后再截帧，并由 `T4.5` `renderStill` 矩阵把关。 |
| **豆包 3.0 `text_normalization` 展开导致词级时间戳长度与原文不一致** | 中 | `M2` | 实施单调字符锚点对齐回填 + 区间线性插值；同时通过 `T2.4` 单测固化数字/百分比/英文混排用例。 |
| **Gemini 生图耗时波动大（`2K` + `thinking`）或触发安全策略无图返回** | 中 | `M2` | 将单张请求超时设为 120s、开启 2 次退避重试；失败时标记 `status: 'degraded'` 渲染主题占位卡不阻断批量任务，且默认关闭 `google_search` 提速。 |
| **Mermaid 渲染额外拉起无头浏览器导致内存峰值叠加** | 中 | `M2` | 复用单例浏览器实例或限制 Mermaid 渲染并发在 `io` 池内串行队列，渲染完即刻释放页面上下文。 |
| **Web File System Access API 在非 Chromium 浏览器不可用** | 低 | `M4` | 基于方案 A，本地使用不依赖该 API；仅作为同步增强能力并在不支持浏览器自动降级为单文件/打包下载。 |

---

## 第 8 章：通用完成标准（Definition of Done）

每完成一个任务 `Tx.y` 并勾选 `- [x]` 前，必须满足：
1. **类型检查通过**：`bun check` 零报错。
2. **测试通过**：新增或受影响模块的 `bun test` 用例全部通过。
3. **规范合规**：严格遵守 [AGENTS.md](file:///home/jia/repo/ppt-to-video/AGENTS.md)，未引入 `express`、`better-sqlite3`、`vite`、`dotenv`、`ws` 等禁用依赖。
4. **文档同步**：若实施过程中发现接口字段、路径或验收命令与 [design.md](file:///home/jia/repo/ppt-to-video/docs/design.md) 产生必要微调，需同步回写更新设计文档并记录原因。
