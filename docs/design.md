# AI 自动化演示视频生成系统：详细技术设计文档（`design.md`）

> **对应需求基线**：[spec.md](file:///home/jia/repo/ppt-to-video/docs/spec.md)  
> **运行基座约束**：严格遵循 [AGENTS.md](file:///home/jia/repo/ppt-to-video/AGENTS.md)（Bun 原生运行时与工具链优先）

---

## 第 1 章：设计目标、范围与核心架构决策（ADR）

### 1.1 设计目标

本系统面向**个人及小团队工作台与批量自动化生产**场景，将大纲或参考文档自动转化为音画精准同步的 1080p 类 PPT 演示视频（兼容 9:16 竖屏与 60fps），并在耗时/高成本算力消耗（TTS 合成、AI 生图、无头浏览器逐帧渲染）之前，提供零 API 成本的交互式预检与低成本单页局部试听能力。

核心工程指标：
- **确定性与零漂移**：视频渲染基于纯函数 `UI = f(frame)`，音画触发误差控制在 ±1 帧内（30fps 下约 33.3ms）。
- **防爆版容错**：通过“编译期加权字数校验 + 渲染期确定性缩放排版”双保险，杜绝 AI 文本溢出与遮挡。
- **细粒度增量缓存**：将音频哈希（`audioHash`）与视觉资产哈希（`assetHash`）解耦，改旁白不重画图，改配图不重合成语音。
- **单机开箱即用，云原生可演进**：V1 单机全栈跑通，通过适配器接口保留向 S3/OSS、Redis/BullMQ、PostgreSQL 扩展的路径。

### 1.2 V1 范围界定（In-Scope vs. Out-of-Scope）

| 能力维度 | V1 实装范围（In-Scope） | V1 边界外 / 预留扩展（Out-of-Scope） |
| --- | --- | --- |
| **运行时与服务** | 单机进程：`Bun.serve()` + React 19 + Tailwind CSS v4 + **主工作目录（`WORKSPACE_DIR`）单项目自包含结构** + `bun:sqlite` 队列/可重建索引 + 可选 Web File System Access API 同步/导出 | 多节点分布式集群（通过 `StorageAdapter` / `JobQueueAdapter` / `StateStore` 抽象预留） |
| **用户与鉴权** | 个人/小团队工作台，本地免登录（可选单 Token 保护 HTTP API） | 多租户 RBAC、OAuth、计费配额系统 |
| **LLM 编排** | `LLMProvider`（默认 OpenAI-compatible Structured Outputs），全量生成、局部自愈重试（≤3 次）、单页定向重写 | 多 Agent 长篇文档 RAG 知识库检索 |
| **语音合成与对齐** | `TTSProvider` 默认采用**豆包 Seed TTS 3.0**（原生词/字级时间戳），亦支持 **Gemini 3.8 TTS + `gemini-3.5-transcribe` 云端对齐**、CosyVoice；`[pause:Xms]` 采用分段合成+内存 PCM 静音拼接；提供句级加权插值降级 | 强制部署独立 WhisperX GPU Sidecar（V1 仅定义 `ForcedAligner` 接口与云端/占位实现） |
| **视觉资产** | `ai-image`（`ImageProvider` 默认采用 **Gemini Interactions API / Nano Banana**，亦兼容 OpenAI Images 与通义万相适配器）、`mermaid`（本地无头渲染）、`local-upload`（预检台手动上传覆盖） | `stock-image`（Unsplash/Pexels 外部图库检索，V1 不实装） |
| **预检控制台** | 分镜墙（`<Thumbnail>`）、动态预览（`<Player>`）、表单微调与旁白锚点插入、场景增删/拖拽排序、主题与转场切换、**单页局部水合试听**、**AI 单页重写** | 多人实时协同编辑（CRDT）、关键帧自由拖拽时间轴编辑器 |
| **渲染与后处理** | Remotion 逐帧渲染 MP4（默认 1920×1080 30fps，支持 1080×1920 竖屏与 60fps）、可选烧录硬字幕（`burnCaptions`）、独立 `.srt` 导出、FFmpeg BGM 侧链闪避与 `-14 LUFS` 响度标准化 | 硬件 GPU NVENC 分布式切片渲染集群（预留独立 Render Worker 抽象） |
| **批量生产入口** | Web 工作台批量视图 + HTTP REST/SSE API + CLI 命令行工具 | 定时 Cron 订阅源自动抓取生成 |

### 1.3 系统分层架构图

```mermaid
flowchart TD
    subgraph Client["接入与交互层"]
        Web["Web 预检控制台 (React 19 + Remotion Player)"]
        CLI["CLI 批量命令行 (bun run src/cli/index.ts)"]
        API["HTTP REST + SSE 接口 (Bun.serve)"]
    end

    subgraph Orchestration["编排与门禁层"]
        Gen["脚本生成器 (LLMProvider Structured Outputs)"]
        Val["静态校验门禁 (Zod + 引用/字数/节奏校验)"]
        Heal["局部自愈器 (最多 3 轮场景级修复)"]
        Rewrite["单页定向重写器 (rewriteScene)"]
    end

    subgraph Hydration["水合与缓存层"]
        MockH["前端 Mock 水合器 (4.2字/秒实时估算)"]
        Hyd["服务端水合器 (全量 / 单页局部水合)"]
        AudioPipe["音频分支: 分段TTS + 原生时间戳 + 静音拼接"]
        AssetPipe["视觉分支: ai-image / mermaid / local-upload"]
        Cache["本地内容寻址缓存 (tts_cache / asset_cache)"]
    end

    subgraph Execution["队列、渲染与存储层"]
        Queue["SQLite 持久化双队列 (IO 池 / Render 池)"]
        Render["Remotion 渲染器 (DeckComposition + FFmpeg)"]
        DB["主工作目录 (File-as-Truth) + bun:sqlite 索引/队列"]
    end

    Web -->|"实时 Draft IR 编辑"| MockH
    Web -->|"HTTP / SSE"| API
    CLI -->|"直接调用服务 / API"| API
    API --> Gen
    Gen --> Val
    Val -->|"校验失败"| Heal
    Heal --> Val
    Val -->|"Draft IR 通过"| DB
    API --> Rewrite
    Rewrite --> Val
    API -->|"提交任务"| Queue
    Queue -->|"IO 池并发"| Hyd
    Hyd --> AudioPipe
    Hyd --> AssetPipe
    AudioPipe <--> Cache
    AssetPipe <--> Cache
    Hyd -->|"产出 Final IR"| DB
    Queue -->|"Render 池串行/低并发"| Render
    Render -->|"MP4 + SRT"| DB
```

### 1.4 核心架构决策记录（ADR）

#### ADR-001：单机优先 + 适配器抽象，严格遵循 Bun 全栈栈
- **决策**：使用 `Bun.serve()` 同时承载静态页面（HTML imports + `bun-plugin-tailwind`）、REST/SSE API 与本地缓存资源代理；持久化使用 `bun:sqlite`（WAL 模式）；文件读写与子进程调用优先使用 `Bun.file()` / `Bun.write()` / `Bun.$` / `Bun.spawn()`；进程内通过 SQLite 实现双池任务队列。
- **接口抽象**：定义 `StorageAdapter`、`JobQueueAdapter`、`StateStore`、`LLMProvider`、`TTSProvider`、`ImageProvider`、`ForcedAligner`。V1 注入本地实现（`LocalStorageAdapter`、`SqliteJobQueue`、`SqliteStateStore`），后续扩展只需替换工厂注入，业务编排层零改动。

#### ADR-002：三层细粒度内容哈希（解耦音/画重算）
- **决策**：在单页粒度拆分为三个独立哈希：
  1. `audioHash`：仅由 `voice` + `language` + `narration` 决定；
  2. `assetHash`：仅由 `asset.kind` + `asset.prompt` + `theme`（Mermaid 受主题影响）+ `width/height` + 上传文件摘要决定；
  3. `sceneContentHash`：由整页 `DraftScene` 结构 + `meta.theme` + `meta.fps` + `meta.width/height` 决定。
- **收益**：用户微调标题文字不触发 TTS 重合成；修改旁白不重新 AI 生图；修改布局类型无需重新生成音频与图片。

#### ADR-003：`[pause:Xms]` 采用分段合成 + 内存 PCM 精确静音拼接
- **决策**：不同厂商对 SSML `<break time="Xms"/>` 支持与时间戳偏移行为不一。水合引擎将包含 `[pause:Xms]` 的旁白按停顿标签切分为多个纯文本片段，逐段合成语音并获取段内字词级时间戳。对于豆包 Seed TTS 3.0 等直接支持 `48kHz 16-bit PCM` 裸流输出的厂商，直接在内存中按 `[pause:Xms]` 补入对应样本数的零字节后封装 44 字节 WAV 头落盘（无需拉起单页 FFmpeg 拼接子进程，也规避 MP3 encoder delay 漂移）；仅返回压缩格式的厂商回退 FFmpeg 拼接。
- **语调连贯与缓存权衡**：支持通过 `TTS_USE_SESSION_ID=true` 在同一场景各分段串行请求中共享 `session_id`（UUID）以维持整页连贯语调（开启时以整页 `audioHash` 缓存；关闭时可按单段 `segmentHash` 跨页复用）。

#### ADR-004：Remotion 预览渲染同源与 Bun 打包策略
- **决策**：`src/shared/` 与 `src/remotion/` 保持纯浏览器安全（Browser-safe）代码，不含任何 `node:fs` / `bun:sqlite` 引用，同时被 Web 预检台（`@remotion/player` / `<Thumbnail>`）和服务端渲染器（`@remotion/bundler` + `@remotion/renderer`）直接消费。
- **工程化处理**：服务端启动或首次渲染前，调用 `@remotion/bundler` 将 `src/remotion/index.ts` 打包至 `<WORKSPACE_DIR>/.ppt2vid/tmp/remotion-bundle` 并按代码构建指纹缓存，避免每次渲染任务重复执行 Webpack 打包。

#### ADR-005：`<TransitionSeries>` 转场重叠帧与音频防串音模型
- **决策**：Remotion 的 `@remotion/transitions` 中 `<TransitionSeries>` 会使相邻场景重叠 `transitionDurationFrames`（默认 15 帧 = 0.5s）。若音频充满整个场景帧数，转场期间上一页尾音会与下一页首音重叠串音。
- **约束**：规定每页音频前置缓冲 `leadInFrames`（默认 6 帧，转场进入完成后开口），且尾部缓冲 `tailPaddingFrames >= transitionDurationFrames + 6`（默认 21 帧，转场退出前已闭口）。由此确保相邻场景的人声永不重叠。

#### ADR-006：主工作目录 + 单项目自包含目录（File-as-Source-of-Truth）与可选 Web FS Access API 同步
- **决策（方案 A）**：系统以可配置的主工作目录（`WORKSPACE_DIR`）为根，每个项目在 `projects/<projectSlug>/` 下独占一个**完全自包含的文件夹**（包含 `project.json`、`source.md`、`draft.ir.json`、`final.ir.json`、`assets/`、`audio/`、`output/`）。`bun:sqlite`（`.ppt2vid/index.db`）退居为任务队列与可一键重建的快速索引；全局跨项目缓存放在 `.ppt2vid/cache/`，命中后通过 **hardlink（跨盘自动回退 copy）** 物化进项目目录，兼顾“零重复 API 费用、省磁盘空间”与“单项目随时完整打包/Git 管理/外部编辑器直改”。
- **Web File System Access API 边界与定位**：由于浏览器安全沙箱限制，`FileSystemDirectoryHandle` 无法向服务端暴露操作系统真实绝对路径，若强行作为唯一真源会导致 Remotion/FFmpeg 渲染大文件需经浏览器双向中转。因此采用**本地单机由 `Bun.serve()` 直接读写主目录（零拷贝、全浏览器兼容、CLI 共享）+ Web 端提供可选 `window.showDirectoryPicker()` 增量同步/导出本机文件夹**（适合远程服务端部署场景把项目成果拉回本地硬盘）。

---

## 第 2 章：工程目录结构与模块职责

基于现有仓库结构（已包含 [package.json](file:///home/jia/repo/ppt-to-video/package.json)、[tsconfig.json](file:///home/jia/repo/ppt-to-video/tsconfig.json)、[build.ts](file:///home/jia/repo/ppt-to-video/build.ts)、[src/index.ts](file:///home/jia/repo/ppt-to-video/src/index.ts)、[src/index.html](file:///home/jia/repo/ppt-to-video/src/index.html)、[src/frontend.tsx](file:///home/jia/repo/ppt-to-video/src/frontend.tsx)、`src/components/ui/*`），规划演进目录如下：

```text
ppt-to-video/
├── AGENTS.md
├── build.ts
├── package.json
├── tsconfig.json
├── docs/
│   ├── spec.md
│   └── design.md
├── assets/
│   ├── fonts/                       # 本地静态字体（NotoSansSC / JetBrainsMono / Inter）
│   └── bgm/                         # 预置免版权 BGM 音轨（ambient-tech.mp3 等）
├── workspace/                       # 默认主工作目录（可通过 WORKSPACE_DIR 或 Web 设置切换）
│   ├── .ppt2vid/                    # 工作区系统目录（可忽略进 Git）
│   │   ├── index.db                 # bun:sqlite：任务队列(jobs/batches)、缓存索引与项目快速索引
│   │   ├── cache/
│   │   │   ├── tts/                 # 全局去重音频缓存：<hash>.wav
│   │   │   └── assets/              # 全局去重视觉缓存：<hash>.<ext>
│   │   └── tmp/
│   │       └── remotion-bundle/     # Remotion 预打包产物缓存
│   └── projects/
│       └── <projectSlug>/           # 单项目完全自包含目录（File-as-Source-of-Truth）
│           ├── project.json         # 项目元信息、状态、时间、校验摘要
│           ├── source.md            # 原始大纲/参考资料（可外部直接编辑）
│           ├── draft.ir.json        # Draft IR 真源（人类可读、支持 Git diff）
│           ├── final.ir.json        # 水合后的 Final IR
│           ├── assets/              # 本项目配图 / Mermaid / 手动拖入素材（缓存命中用 hardlink 物化）
│           ├── audio/               # 本项目各页音频（缓存命中用 hardlink 物化）
│           └── output/              # 最终产出：final.mp4, final.srt
└── src/
    ├── index.ts                     # 服务主入口（重构：挂载 API、SSE、静态代理与前端 HTML）
    ├── index.html                   # Web 工作台入口 HTML
    ├── frontend.tsx                 # React 19 挂载入口
    ├── index.css                    # Tailwind CSS v4 全局样式
    ├── components/
    │   └── ui/                      # 既有 shadcn/ui 基础组件（Button, Card, Input, Select, Textarea...）
    ├── shared/                      # 【纯 TS 共享内核：前后端 + Remotion 共用，禁止 Node/Bun 专属 API】
    │   ├── ir/
    │   │   ├── types.ts             # DraftIR, FinalIR, 7 种 SceneContent, VisualCue, CaptionSegment
    │   │   ├── schemas.ts           # Zod 运行时校验 Schema 与 OpenAI JSON Schema 导出
    │   │   └── defaults.ts          # 各场景类型默认模板（用于前端新建页面）
    │   ├── narration/
    │   │   ├── parser.ts            # [show:id] / [mark:id] / [pause:Xms] 解析与纯文本剥离
    │   │   └── srt.ts               # FinalIR -> SRT 字幕文本格式化
    │   ├── validator/
    │   │   ├── rules.ts             # 加权字数、7 场景上限、引用完整性、旁白节奏、资产引用规则
    │   │   └── validate.ts          # validateDraftIR() 入口与结构化 ValidationError
    │   ├── hydration/
    │   │   ├── timeline.ts          # 帧数计算、TransitionSeries 全局 startFrame、cue 映射、字幕切分
    │   │   ├── mock-hydrator.ts     # 前端零成本 mockHydrate() 与混合态部分水合 merge
    │   │   └── canonical-hash.ts    # 纯 JS SHA-256 / 规范化 JSON（浏览器 WebCrypto + Bun 兼容）
    │   └── theme/
    │       └── tokens.ts            # tech-dark / clean-light / editorial 主题 Token 定义
    ├── remotion/                    # 【视觉引擎：Web 预览与服务端渲染严格同源】
    │   ├── index.ts                 # registerRoot 入口
    │   ├── Root.tsx                 # <Composition> 注册与 calculateMetadata
    │   ├── DeckComposition.tsx      # TransitionSeries + SceneAudio + CaptionOverlay
    │   ├── fonts.ts                 # 本地字体加载与 delayRender 门控
    │   ├── primitives/
    │   │   ├── RevealSlot.tsx       # 基于 cues 的 show 入场显现容器
    │   │   ├── EmphasisWrapper.tsx  # highlight / underline / circle / zoom 纯函数动效原语
    │   │   ├── FitText.tsx          # 基于加权字数的确定性自适应缩放组件
    │   │   └── CaptionOverlay.tsx   # 底部硬字幕叠加层
    │   └── scenes/
    │       ├── CoverScene.tsx
    │       ├── StatementScene.tsx
    │       ├── StepsScene.tsx
    │       ├── CompareScene.tsx
    │       ├── CodeScene.tsx        # 含静态语法高亮与逐行聚光灯
    │       ├── MetricsScene.tsx
    │       └── MediaScene.tsx       # 支持 ai-image / mermaid / local-upload 及降级占位
    ├── server/                      # 【服务端：Bun.serve + SQLite + 队列 + Providers】
    │   ├── config.ts                # 环境变量解析（Bun 自动加载 .env）
    │   ├── db/
    │   │   ├── client.ts            # bun:sqlite 连接与 WAL 初始化
    │   │   ├── migrations.ts        # 表结构迁移脚本
    │   │   └── repositories.ts      # Project / Batch / Job / Cache / Upload 仓储层
    │   ├── adapters/
    │   │   ├── storage.ts           # StorageAdapter 接口 + LocalStorageAdapter
    │   │   └── queue.ts             # JobQueueAdapter 接口 + SqliteJobQueue（IO 池 + Render 池）
    │   ├── providers/
    │   │   ├── llm.ts               # LLMProvider 接口 + OpenAICompatibleLLMProvider
    │   │   ├── tts.ts               # TTSProvider 接口 + DoubaoTTS3 / GeminiTTS / CosyVoice + MockTTS
    │   │   ├── aligner.ts           # ForcedAligner 接口（GeminiTranscribeAligner / 预留 WhisperX）+ 插值降级器
    │   │   └── image.ts             # ImageProvider 接口 + GeminiInteractionsImage（默认） / OpenAICompatibleImage / DashScopeWanx
    │   ├── services/
    │   │   ├── script-generator.ts  # 生成 DraftIR、局部自愈循环（≤3次）、单页重写
    │   │   ├── audio-hydrator.ts    # 分段合成、FFmpeg PCM 静音拼接、缓存读写
    │   │   ├── asset-hydrator.ts    # ai-image / mermaid（无头渲染）/ local-upload 水合与降级
    │   │   ├── scene-hydrator.ts    # 整片并发水合 & 单页局部水合编排
    │   │   ├── workspace-service.ts # 主工作目录管理、项目目录读写、索引重建与 hardlink 物化
    │   │   ├── render-service.ts    # @remotion/bundler 缓存 + @remotion/renderer 执行
    │   │   ├── ffmpeg-post.ts       # BGM sidechaincompress 闪避 + EBU R128 -14 LUFS 混音
    │   │   └── batch-service.ts     # 批量任务提交、聚合进度与重试
    │   └── routes/
    │       ├── workspace.ts         # 主工作目录读取、切换与重扫建索引
    │       ├── projects.ts          # 项目 CRUD、Draft IR 更新、校验与文件清单
    │       ├── pipeline.ts          # generate / rewrite / hydrate(scene|all) / render
    │       ├── uploads.ts           # 图片上传（local-upload）与 BGM 列表
    │       ├── batches.ts           # 批量任务与 Job 查询
    │       ├── events.ts            # SSE 实时事件流
    │       └── static-media.ts      # 受控的 projects / cache 安全读取端点
    ├── web/                         # 【Web 预检控制台】
    │   ├── App.tsx                  # 工作台根路由（项目列表 / 编辑器 / 批量队列）
    │   ├── lib/
    │   │   └── fs-sync.ts           # 可选 Web File System Access API 本地目录同步与降级下载
    │   ├── store/
    │   │   └── workbench-store.ts   # Draft IR 状态、Undo/Redo、局部水合缓存叠加、SSE 同步
    │   └── components/
    │       ├── TopToolbar.tsx       # 工作区切换/同步、全局 Meta、Theme/Voice/BGM、校验状态、水合/渲染按钮
    │       ├── StoryboardWall.tsx   # <Thumbnail> 分镜墙、增删场景、拖拽排序、状态角标
    │       ├── LivePlayerPane.tsx   # <Player> 动态预览、Mock/真实试听切换、Cue 时间指示
    │       ├── SceneEditorForm.tsx  # 按 SceneType 切换的表单编辑、旁白标签插入、AI 重写弹框
    │       ├── AssetOverridePanel.tsx # Prompt 编辑重抽 & local-upload 图片上传覆盖
    │       └── BatchDashboard.tsx   # 批量任务进度监控与成品下载
    └── cli/
        └── index.ts                 # CLI 批量入口（generate / validate / hydrate / render / batch / serve / cache）
```

---

## 第 3 章：双阶段 IR 完整契约与 Zod Schema 设计

### 3.1 基础枚举与元信息（Meta）

```typescript
// src/shared/ir/types.ts

export type SchemaVersion = '1.0';

export type SceneType =
  | 'cover'
  | 'statement'
  | 'steps'
  | 'compare'
  | 'code'
  | 'metrics'
  | 'media';

export type MarkType = 'highlight' | 'underline' | 'circle' | 'zoom';

export type TransitionType = 'none' | 'fade' | 'slide-left' | 'wipe';

export type ThemeId = 'tech-dark' | 'clean-light' | 'editorial';

export interface ProjectMeta {
  title: string;
  theme: ThemeId;
  fps: 30 | 60;
  width: number;             // 默认 1920（竖屏可用 1080）
  height: number;            // 默认 1080（竖屏可用 1920）
  language: 'zh-CN' | 'en-US' | 'mixed' | string; // 'mixed' 在豆包 3.0 映射为 'auto'，亦支持方言代码如 'zh-CN-x-sichuan'
  voice: string;             // TTS 音色标识（豆包 3.0 仅支持 3.0 音色 ID）
  speechRate?: number;       // 语速倍率，范围 [0.8, 1.3]，默认 1.0（豆包 3.0 范围 0.5~2.0）
  voiceInstructions?: string[]; // 可选：表达指令数组，如 ["专业沉稳"]
  pronunciationDict?: string[]; // 可选：发音纠偏规则，如 ["重新/(chong2)新", "SQL/S Q L"]
  bgmTrack?: string;         // assets/bgm 下的文件名或自定义路径，空表示无 BGM
  bgmVolumeDb?: number;      // BGM 基准衰减，默认 -18（dB），范围 [-36, -6]
  burnCaptions: boolean;     // 是否将字幕烧录进 MP4 硬字幕（默认 false，始终输出独立 .srt）
}

export interface EmphasisMark {
  id: string;                // 场景内唯一，供 narration 中 [mark:id] 引用
  mark: MarkType;
  targetText?: string;       // 可选：局部匹配词组（如 "强耦合"）；不传则作用于整条文本/卡片
}
```

### 3.2 全部 7 种 `SceneContent` 判别联合类型

为保证编译期类型安全与 LLM Structured Outputs 的严格约束，每种 `SceneType` 对应唯一确定的 `content` 结构。所有可被 `[show:id]` 触发显现的区块或条目均显式携带 `id: string`：

```typescript
// 1. cover：封面 / 章节过渡页
export interface CoverContent {
  title: string;             // 主标题，加权长度 <= 20
  subtitle?: string;         // 副标题，加权长度 <= 40
  eyebrow?: string;          // 眉题/标签，加权长度 <= 16
  author?: string;           // 作者/日期/系列标识
  badgeId?: string;          // 可选：用于 [show:badgeId] 控制副标题/标签组显现
}

// 2. statement：核心金句 / 单观点居中放大
export interface StatementContent {
  eyebrow?: string;          // 引导小标题，加权长度 <= 18
  statement: {
    id: string;              // 可供 [show:id] 控制
    text: string;            // 核心观点，加权长度 <= 45
    emphasis?: EmphasisMark;
  };
  attribution?: string;      // 补充说明或出处，加权长度 <= 30
}

// 3. steps：流程 / 分步列表（最多 5 步）
export interface StepsContent {
  title: string;             // 加权长度 <= 20
  layout?: 'vertical' | 'horizontal'; // 默认 vertical；步骤 <= 3 时可用 horizontal
  steps: Array<{
    id: string;              // 供 [show:id] 控制分步显现
    label?: string;          // 步骤序号/阶段短词，如 "Step 01"
    title: string;           // 步骤标题，加权长度 <= 16
    description?: string;    // 步骤说明，加权长度 <= 32
    emphasis?: EmphasisMark;
  }>;
}

// 4. compare：左右双栏对比（每侧最多 4 条）
export interface CompareColumn {
  id: string;                // 整栏显现 ID，供 [show:id] 使用
  title: string;             // 栏标题，加权长度 <= 14
  tone?: 'neutral' | 'positive' | 'negative';
  items: Array<{
    id?: string;             // 可选：支持栏内逐条 [show:id]；省略则随栏一起显示
    text: string;            // 每条加权长度 <= 25
    emphasis?: EmphasisMark;
  }>;
}

export interface CompareContent {
  title: string;             // 加权长度 <= 20
  slots: {
    left: CompareColumn;
    right: CompareColumn;
  };
}

// 5. code：代码块与逐行聚光灯聚焦
export interface CodeContent {
  title: string;             // 加权长度 <= 20
  language: 'typescript' | 'javascript' | 'python' | 'go' | 'rust' | 'sql' | 'bash' | 'json' | 'yaml';
  filename?: string;         // 右上角/标签文件名
  code: string;              // 建议 <= 14 行，每行 <= 68 字符
  highlights: Array<{
    id: string;              // 供 [show:id] 或 [mark:id] 引用以切换代码聚焦区间
    lines: [number, number]; // 1-based 闭区间 [startLine, endLine]
    label?: string;          // 右侧/底部注解短语，加权长度 <= 24
    emphasis?: EmphasisMark; // 对该聚焦注解卡片附加 mark 动效
  }>;
}

// 6. metrics：核心数据指标卡片（2~4 张）
export interface MetricsContent {
  title: string;             // 加权长度 <= 20
  cards: Array<{
    id: string;              // 供 [show:id] 控制卡片显现
    label: string;           // 指标名，加权长度 <= 14
    value: string;           // 核心数值，如 "99.95%" / "-42%"，加权长度 <= 12
    delta?: string;          // 变化趋势，如 "+18.4% YoY"
    trend?: 'up' | 'down' | 'flat';
    caption?: string;        // 一句话解释，加权长度 <= 24
    emphasis?: EmphasisMark;
  }>;
}

// 7. media：图文混排 / Mermaid 架构图解说
export interface MediaContent {
  title: string;             // 加权长度 <= 20
  layout: 'split-left-text' | 'split-right-text' | 'hero-media';
  assetId: string;           // 必须匹配当前场景 assets[].id
  caption?: string;          // 图片下方说明，加权长度 <= 28
  points: Array<{
    id: string;              // 供 [show:id] 控制要点显现
    text: string;            // 要点文案，加权长度 <= 26（最多 4 条）
    emphasis?: EmphasisMark;
  }>;
}
```

### 3.3 `DraftScene` 与 `DraftIR` 联合类型

由于 `type` 与 `content` 存在强绑定关系，采用带标签的判别联合（Discriminated Union）：

```typescript
export type AssetKind = 'ai-image' | 'mermaid' | 'local-upload';
// 注：spec.md 中提及的 'stock-image' 在 V1 暂不实装，Zod Schema 显式仅允许上述三类

export interface AssetRequest {
  id: string;                // 如 "img_arch"，在 MediaContent.assetId 中引用
  kind: AssetKind;
  prompt: string;            // ai-image 为生图提示词；mermaid 为 Mermaid 源码；local-upload 为上传描述
  aspectRatio?: '16:9' | '4:3' | '1:1' | '9:16';
  uploadId?: string;         // kind === 'local-upload' 时必填，指向 uploads 表主键
  fallbackText?: string;     // 若资产生成失败，降级卡片显示的简短文案
}

interface DraftSceneBase {
  id: string;                // 唯一场景 ID，如 "s1"
  transition: TransitionType;
  assets?: AssetRequest[];
  /**
   * 支持三种内联控制标签：
   * - [show:targetId]  触发区块/条目显现
   * - [mark:targetId]  触发重点突出动效（highlight/underline/circle/zoom）或 code 行聚焦
   * - [pause:300ms]    显式停顿（范围 100ms ~ 3000ms）
   */
  narration: string;
  notes?: string;            // 仅供人工审校参考的备注，不参与校验与播报
}

export type DraftScene =
  | (DraftSceneBase & { type: 'cover'; content: CoverContent })
  | (DraftSceneBase & { type: 'statement'; content: StatementContent })
  | (DraftSceneBase & { type: 'steps'; content: StepsContent })
  | (DraftSceneBase & { type: 'compare'; content: CompareContent })
  | (DraftSceneBase & { type: 'code'; content: CodeContent })
  | (DraftSceneBase & { type: 'metrics'; content: MetricsContent })
  | (DraftSceneBase & { type: 'media'; content: MediaContent });

export interface DraftIR {
  schemaVersion: SchemaVersion;
  meta: ProjectMeta;
  scenes: DraftScene[];
}
```

### 3.4 `FinalIR`（渲染契约与水合增量）

`FinalIR` 保留全部 `DraftIR` 内容并注入时间轴、资源地址与三层哈希：

```typescript
export type AlignmentSource = 'tts-native' | 'forced-aligner' | 'weighted-interpolation' | 'mock';

export interface ResolvedAsset {
  id: string;
  kind: AssetKind;
  assetHash: string;
  status: 'ready' | 'mock' | 'degraded'; // degraded 时前端渲染优雅占位卡，不崩溃
  url: string | null;        // 服务端本地代理 URL（如 "/api/media/assets/sha256_xxx.png"）或 Mock 时 null
  width?: number;
  height?: number;
  errorMessage?: string;
}

export interface CaptionSegment {
  text: string;              // 清洗过标签的纯展示字幕，单行建议 <= 22 个汉字
  startFrame: number;        // 相对于当前场景局部第 0 帧
  endFrame: number;
}

export interface VisualCue {
  frame: number;             // 相对于当前场景局部第 0 帧
  action: 'show' | 'mark';
  targetId: string;
  style?: MarkType;          // action === 'mark' 时必填（code 行聚焦默认为 'highlight'）
}

export interface FinalSceneAudio {
  audioHash: string;
  url: string | null;        // Mock 模式下为 null
  durationMs: number;        // 拼接停顿后的总音频时长
  leadInFrames: number;      // 音频起播相对场景第 0 帧的延迟，默认 6 帧（避开入场转场）
  tailPaddingFrames: number; // 尾部静音缓冲，必须 >= transitionDurationFrames + 6（默认 21 帧）
  alignmentSource: AlignmentSource;
  captions: CaptionSegment[];
}

export type FinalScene = DraftScene & {
  hydrationState: 'real' | 'mock'; // 支持“单页局部真实水合 + 其余页 Mock”的混合预览态
  contentHash: string;             // sha256:<hex>
  startFrame: number;              // 全局起始帧（已扣除前序 TransitionSeries 重叠帧）
  durationInFrames: number;        // leadInFrames + ceil(durationMs/1000*fps) + tailPaddingFrames
  transitionDurationFrames: number; // transition === 'none' 时为 0，否则默认 15 (30fps) / 30 (60fps)
  resolvedAssets: Record<string, ResolvedAsset>;
  audio: FinalSceneAudio;
  cues: VisualCue[];               // 按 frame 升序，同帧时 show 排在 mark 之前
};

export interface FinalIR {
  schemaVersion: SchemaVersion;
  meta: ProjectMeta & {
    totalDurationInFrames: number;
    isMock: boolean;               // 只要存在任一场景 hydrationState === 'mock' 即为 true
  };
  scenes: FinalScene[];
}
```

### 3.5 Zod Schema 与 OpenAI JSON Schema 兼容规范

`src/shared/ir/schemas.ts` 使用 `zod`（v3/v4）定义上述全部结构的运行时验证器，并遵守以下约束以兼容 LLM Structured Outputs（`strict: true`）：
1. 所有对象显式禁止额外未知属性（`.strict()`），且避免使用过深的动态 `Record<string, unknown>`。
2. `DraftScene` 在 Zod 中定义为 `z.discriminatedUnion('type', [...])`。
3. 所有 ID 强制正则 `/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/`，避免空格或冒号破坏 `[show:id]` 语法。
4. 导出 `getDraftIRJsonSchema()`（使用 `zod-to-json-schema` 或 Zod v4 原生 `z.toJSONSchema()`）作为 LLM `response_format` 的 `json_schema`。

### 3.6 Narration 内联标签词法与解析 AST

`src/shared/narration/parser.ts` 负责无歧义剥离控制标签并建立字符偏移映射：

- **正则词法**：`/\[(show|mark):([a-zA-Z][a-zA-Z0-9_-]{0,31})\]|\[pause:(\d{2,4})ms\]/g`。
- **容错规则**：
  - 连续空格自动归一化为单空格；
  - 紧邻标签前后的多余空格按中文排版规则清理（避免产生孤立前置空格影响分词偏移）；
  - 若 `[pause:Xms]` 出现在段首或段尾，仍计入显式停顿，不截断有效词段。
- **输出结构 `ParsedNarration`**：

```typescript
export interface NarrationCueAnchor {
  action: 'show' | 'mark';
  targetId: string;
  charOffset: number;        // 在 cleanText（不含任何控制标签）中的 UTF-16 索引
  segmentIndex: number;      // 属于按 [pause] 切分后的第几段语音
  localCharOffset: number;   // 在当前 speechSegment.text 中的字符索引
}

export interface SpeechSegment {
  index: number;
  text: string;              // 需送入 TTS 合成的纯文本（trim 后非空）
  pauseAfterMs: number;      // 该段结束后的静音时长（ms），无停顿为 0
  globalStartCharOffset: number; // 在 cleanText 中的起始偏移
}

export interface ParsedNarration {
  cleanText: string;         // 拼接所有 speechSegments.text 的完整纯文本
  anchors: NarrationCueAnchor[];
  segments: SpeechSegment[];
  leadingPauseMs: number;    // 句首若出现 [pause:Xms]，记入前置静音
  totalPauseMs: number;
  unknownTags: string[];     // 形如 [...] 但不符合词法的残留标签，用于校验报错
}
```

---

## 第 4 章：脚本生成、静态校验门禁（Validator Gate）与自愈重试

### 4.1 `LLMProvider` 接口与调用策略

```typescript
// src/server/providers/llm.ts
export interface LLMJsonRequest<T> {
  systemPrompt: string;
  userPrompt: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
}

export interface LLMProvider {
  readonly name: string;
  generateStructured<T>(req: LLMJsonRequest<T>): Promise<{
    data: T;
    usage?: { promptTokens: number; completionTokens: number };
  }>;
}
```

- **默认实现**：`OpenAICompatibleLLMProvider`，直接通过 `fetch()` 调用 `/chat/completions`（无需重型 SDK 强绑），支持 DeepSeek / Qwen / OpenAI / OpenRouter 等兼容接口。
- **Structured Outputs 降级策略**：优先传 `response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } }`；若目标兼容网关返回不支持 `json_schema` 的 400 错误，自动回退为 `response_format: { type: 'json_object' }` 并在 Prompt 末尾附带精简 Schema 示例，再由本地 Zod 严格兜底解析。

### 4.2 静态校验门禁规则（Validator Gate）

`src/shared/validator/validate.ts` 在生成后、局部自愈后、以及用户保存编辑时执行全量纯同步校验。

#### 1. 中英文加权字符长度函数 `weightedLength(text: string): number`
为避免英文字母（半角）与汉字（全角）等宽误判，定义确定性加权长度：
- CJK 统一表意文字、全角标点：计 `1.0`；
- ASCII 字母、数字、半角符号、空格：计 `0.5`；
- 最终向上取整 `Math.ceil(sum)`。

#### 2. 完整校验规则矩阵

| 规则编码 | 校验维度 | 具体约束条件 |
| --- | --- | --- |
| `E_SCHEMA` | Zod 结构合法性 | 符合 `DraftIR` 判别联合与枚举限制；`scenes.length` 建议 1~40 页；全局 `scene.id` 不可重复。 |
| `E_NARRATION_SYNTAX` | 旁白标签语法 | `ParsedNarration.unknownTags` 必须为空；`[pause:Xms]` 的 `X` 必须在 `[100, 3000]` 之间。 |
| `E_REF_INTEGRITY` | 锚点引用完整性 | ① 场景内所有元素 `id` 必须唯一；<br>② `[show:X]` 中的 `X` 必须在当前场景的显隐节点集合中存在；<br>③ `[mark:Y]` 中的 `Y` 必须在当前场景的 `EmphasisMark.id` 或 `code.highlights[].id` 中存在，不可跨类型误引用（例如把 `show` 目标写进 `[mark:]`）。 |
| `E_OVERFLOW_TITLE` | 标题防爆版字数锁 | `cover.title` 及各场景主 `title` 加权长度 `<= 20`；`cover.subtitle <= 40`；`statement.statement.text <= 45`。 |
| `E_OVERFLOW_SLOTS` | 场景容量与条目锁 | - `steps`: `1 <= steps.length <= 5`，单步 `title <= 16`，`description <= 32`；<br>- `compare`: 左右 `items.length <= 4`，单条 `text <= 25`；<br>- `metrics`: `2 <= cards.length <= 4`，`label <= 14`，`value <= 12`，`caption <= 24`；<br>- `code`: 代码行数 `<= 16`（推荐 ≤14 行），单行字符 `<= 72`，`highlights.lines` 在 `[1, totalLines]` 范围内且 `start <= end`；<br>- `media`: `points.length <= 4`，单条 `text <= 26`。 |
| `E_NARRATION_PACE` | 旁白节奏锁 | `cleanText` 加权字数必须在 `[15, 160]` 之间（中文约 4~38 秒）；`speechSegments` 不可全为空。 |
| `E_ASSET_REF` | 资产声明一致性 | `media` 场景必须在 `assets` 中声明 `id === content.assetId` 的 `AssetRequest`；非 `local-upload` 类型的 `prompt.trim()` 非空；`local-upload` 必须携带有效 `uploadId`。 |
| `E_EMPHASIS_TARGET` | 局部文本匹配校验 | 若 `EmphasisMark.targetText` 非空，则宿主 `text` 必须包含该子串（`text.includes(targetText)`），否则在渲染高亮定位时退化或报错提示修正。 |

#### 3. 显隐（`[show:id]`）确定性语义约定
- **初始可见**：场景内**未被任何 `[show:id]` 引用**的可显隐元素（例如 `cover` 标题、`compare` 某栏若未写 `[show:...]`），在局部第 `0` 帧起即处于可见状态（带默认轻微入场动画）；
- **延迟显现**：凡被 `[show:id]` 引用的元素，在第 `0` 帧处于隐藏占位状态（保留布局空间不跳动 `opacity: 0`），直至 `frame >= cue.frame` 触发显现。若同一 `id` 被重复 `[show]`，取首次出现帧。

### 4.3 结构化错误与局部自愈重试（≤ 3 轮）

```typescript
export interface ValidationIssue {
  code: string;              // 如 "E_OVERFLOW_SLOTS"
  sceneIndex?: number;       // null 表示全局 meta 错误
  sceneId?: string;
  fieldPath: string;         // 如 "scenes[2].content.slots.left.items"
  message: string;           // 面向 LLM 的清晰修复指引
  currentValue?: unknown;
}
```

```mermaid
sequenceDiagram
    participant Orchestrator as ScriptGenerator
    participant LLM as LLMProvider
    participant Gate as ValidatorGate

    Orchestrator->>LLM: 全量生成 DraftIR (Schema + 字数约束 Prompt)
    LLM-->>Orchestrator: DraftIR v0
    Orchestrator->>Gate: validateDraftIR(v0)
    loop 最多 3 轮局部自愈 (attempt = 1..3)
        alt 存在 ValidationIssue
            Gate-->>Orchestrator: 失败场景索引列表 + Issues
            Note over Orchestrator: 仅提取出错的 scenes[i] 及相邻场景摘要，不重传整本脚本
            Orchestrator->>LLM: 修复请求 (scene + issues + SingleSceneSchema)
            LLM-->>Orchestrator: 修复后的单页 DraftScene[]
            Orchestrator->>Orchestrator: 原位替换 DraftIR.scenes[i]
            Orchestrator->>Gate: 重新校验完整 DraftIR
        else 校验通过
            Gate-->>Orchestrator: valid = true
        end
    end
    alt 第 3 轮仍未通过
        Orchestrator-->>Orchestrator: 标记项目状态为 validation_failed，保留 DraftIR 与 Issues 供人工在预检台微调
    end
```

### 4.4 AI 单页定向重写（`rewriteScene`）

当用户在 Web 预检台对某一页点击“AI 重写”并输入指令（如“换成 `compare` 对比布局，语气更口语化”或“精简右侧条目”）：
1. 组装上下文：目标页当前 `DraftScene` + 前一页/后一页的 `title` 与 `narration` 摘要（保持承上启下连贯性）+ 项目 `meta`（`theme`/`language`）+ 用户指令 `instruction` + 可选锁定目标 `targetType`。
2. 调用 `LLMProvider.generateStructured` 输出单个 `DraftScene`。
3. 复用 `validateScene()` 执行门禁校验，失败自动触发最多 2 轮单页自愈。
4. 仅返回新 `DraftScene` 给前端预览区或直接覆写该页，**不影响其他页面已有哈希与缓存**。

---

## 第 5 章：水合引擎（真实水合 / 局部水合 / Mock 水合）与时间轴数学

### 5.1 三层规范化哈希（Canonical Hash）

`src/shared/hydration/canonical-hash.ts` 对对象键按字典序递归排序后序列化（`canonicalStringify`），使用 SHA-256 取前 32 位十六进制（或完整 64 位）作为内容指纹：

1. **音频哈希 `audioHash`**：
   ```text
   audioHash = sha256(canonical({
     voice: meta.voice,
     speechRate: meta.speechRate ?? 1.0,
     language: meta.language,
     ttsProvider: config.ttsProvider,
     ttsModelId: config.ttsModelId,
     voiceInstructions: meta.voiceInstructions ?? [],
     pronunciationDict: meta.pronunciationDict ?? [],
     narration: scene.narration
   }))
   ```
   当 `TTS_USE_SESSION_ID=false` 独立合成短句时，每个语音片段还可按 `segmentHash = sha256(canonical({ voice, speechRate, ttsProvider, ttsModelId, voiceInstructions, pronunciationDict, text: segment.text }))` 跨页复用。

2. **视觉资产哈希 `assetHash`**：
   ```text
   assetHash = sha256(canonical({
     kind: asset.kind,
     prompt: asset.prompt,
     aspectRatio: asset.aspectRatio ?? '16:9',
     theme: asset.kind === 'mermaid' ? meta.theme : 'na',
     uploadId: asset.kind === 'local-upload' ? asset.uploadId : 'na',
     provider: asset.kind === 'ai-image' ? config.imageProvider : 'local',
     imageModel: asset.kind === 'ai-image' ? config.imageModel : 'na',
     imageSize: asset.kind === 'ai-image' ? config.imageSize : 'na',
     thinkingLevel: asset.kind === 'ai-image' ? config.imageThinkingLevel : 'na',
     enableGoogleSearch: asset.kind === 'ai-image' ? config.imageEnableSearch : false
   }))
   ```

3. **场景总哈希 `contentHash`**：
   ```text
   contentHash = sha256(canonical({
     meta: { theme, fps, width, height, language, voice, speechRate },
     scene: draftScene
   }))
   ```

### 5.2 真实水合并行流水线

```mermaid
sequenceDiagram
    participant Hyd as SceneHydrator
    participant Cache as "CacheStore (SQLite + LocalFS)"
    participant TTS as "TTSProvider (Doubao / CosyVoice)"
    participant Aligner as "ForcedAligner / Fallback"
    participant Img as "ImageProvider / MermaidRenderer"

    par 音频分支 (每页并行，受 IO 并发池控制)
        Hyd->>Hyd: parseNarration(scene.narration)
        loop 每个 speechSegment
            Hyd->>Cache: 查询 tts_cache(segmentHash)
            alt 缓存未命中
                Hyd->>TTS: synthesize(segment.text, voice, rate)
                TTS-->>Hyd: audioBuffer (pcm/wav/mp3) + wordTimings[] + durationMs
                opt 无原生词级时间戳且启用了 Aligner
                    Hyd->>Aligner: align(audioBuffer, segment.text)
                    Aligner-->>Hyd: wordTimings[]
                end
                Hyd->>Cache: 写入音频文件与 tts_cache
            end
        end
        Hyd->>Hyd: 按 [pause:Xms] 内存补零拼接 PCM 并封装 WAV（MP3 厂商走 FFmpeg 回退）
        Hyd->>Cache: hardlink/copy 音频物化至 projects/<slug>/audio/
        Hyd->>Hyd: 映射 anchors.charOffset -> frame，切分 CaptionSegment[]
    and 视觉分支 (scene.assets 并行)
        loop 每个 AssetRequest
            Hyd->>Cache: 查询 asset_cache(assetHash)
            alt 缓存未命中
                alt kind === 'ai-image'
                    Hyd->>Img: generate(prompt, aspectRatio)
                else kind === 'mermaid'
                    Hyd->>Img: renderMermaidToPng(prompt, themeTokens)
                else kind === 'local-upload'
                    Hyd->>Cache: 读取 projects/<slug>/assets/ 上传文件
                end
                Hyd->>Cache: 写入 asset_cache (失败重试后标记 degraded)
            end
            Hyd->>Cache: hardlink/copy 资产物化至 projects/<slug>/assets/
        end
    end
    Hyd->>Hyd: 合并 FinalScene 写入 final.ir.json 并计算全片 TransitionSeries 时间轴
```

### 5.3 TTS 语音对齐与 AI 生图供应商协议规范

```typescript
// src/server/providers/tts.ts
export interface WordTiming {
  word: string;
  charStart: number;         // 在当前送入 TTS 的 segment.text 中的 UTF-16 起始位置
  charEnd: number;
  startMs: number;
  endMs: number;
}

export interface TTSSynthesisResult {
  audioBytes: Uint8Array;
  format: 'pcm' | 'wav' | 'mp3';
  sampleRate: number;
  durationMs: number;
  wordTimings: WordTiming[];
  alignmentSource: 'tts-native' | 'none';
}

export interface TTSProvider {
  readonly name: string;
  synthesize(input: {
    text: string;
    voice: string;
    speechRate: number;
    language: string;
    instructions?: string[];
    pronunciationDict?: string[];
    sessionId?: string;
  }): Promise<TTSSynthesisResult>;
}
```

```typescript
// src/server/providers/aligner.ts
export interface ForcedAligner {
  readonly name: string;
  isAvailable(): Promise<boolean>;
  align(audioBytes: Uint8Array, format: 'pcm' | 'wav' | 'mp3', text: string): Promise<WordTiming[]>;
}
```

**三层对齐优先级与 TTS 供应商协议规范**：
1. **`tts-native`（V1 默认首选：豆包 Seed TTS 3.0）**：
   - **豆包 Seed TTS 3.0（HTTP 单向流式，V1 默认）**：
     - 端点与鉴权：`POST ${TTS_BASE_URL}/api/v3/text-to-speech/${encodeURIComponent(voice)}/streaming`，请求头携带 `X-Api-Key`、`Content-Type: application/json` 与随机 UUID `X-Request-Id`（仅支持 3.0 音色，无需老版 AppId）。
     - 请求体关键参数：`model_id: "doubao-seed-tts-3.0"`、`language_code`（`'mixed'` 映射为 `'auto'`）、`output_format: { format: "pcm", sample_rate: 48000 }`（16-bit LE 单声道裸流）、`voice_settings: { speed: speechRate, fidelity_boost: true, instructions }`、`enable_subtitle: true`、`enable_inline_tag: false`（**关键：禁止将正文中偶发的 `[0]` / `[注]` 当作情绪标签吞掉，避免破坏字符偏移**）、`enable_markdown_filter: false`、`text_normalization: true`、`silence_duration: 0`、以及可选 `pronunciation_dictionary: { tone }` 与 `session_id`。
     - JSONL 流式解析与时长计算：服务端返回 `text/plain` JSONL 流，单个 HTTP chunk 可能包含半行或多行，必须通过 `ReadableStream` 行缓冲逐行解析 `event`：`ready` → `audio`（Base64 解码累加裸 PCM 字节）→ `alignment`（合并多条 `alignment.words`，将 `startTime` / `endTime` 由**秒乘 1000** 转为毫秒并校验单调递增）→ `final`（`reason === "TTS_STREAM_FINAL_REASON_CLOSED"`）→ `error`（结构化报错）。**精确音频总时长 `durationMs` 由累加 PCM 总字节数反推**：`Math.round((pcmBytes.length / 2 / sampleRate) * 1000)`，严禁直接取末尾词 `endTime`（会漏掉尾音静音导致累积漂移）。
     - `text_normalization` 对齐回填：开启文本归一化后，`2026年` / `99.95%` 等会被展开为口语文本，导致 `alignment.words` 与原始 `segment.text` 不等长。适配器采用**基于相同字符锚点的单调子序列对齐算法**将口语词时间戳回填至原始 `segment.text` 的 `charStart..charEnd`（无法精确匹配的展开区间按区间线性插值）。
   - **阿里云 DashScope CosyVoice**：通过 `word_timestamp_enabled=true` 获取原生字词时间戳并转换为统一的 `TTSSynthesisResult`。
   - **Gemini 3.8 TTS（可选多语种/定制音色适配器，`TTS_PROVIDER=gemini`）**：调用 `@google/genai` Interactions API（`model: "gemini-3.8-flash-lite-tts"` 或 `"gemini-3.8-flash-tts"`），`response_format: { type: "audio", mime_type: "audio/l16", sample_rate: 24000 }`，`generation_config: { speech_config: [{ voice }] }`，通过 `annotations: [{ type: "speech_metadata", style }]` 控制语速与语气；其返回的 24kHz 裸 PCM 同样走内存静音补零拼接（最终混音时由 FFmpeg 统一升采至 48kHz）。注意 Gemini 3.8 TTS **不原生返回词级时间戳**（`alignmentSource: 'none'`），需配合下方的 `ForcedAligner`（推荐 `GeminiTranscribeAligner`）或降级插值使用。
2. **`forced-aligner`（云端 / 本地扩展）**：若 `TTSProvider` 返回 `alignmentSource === 'none'`：
   - **`GeminiTranscribeAligner`（`ALIGNER_PROVIDER=gemini-transcribe`，零本地 GPU 部署）**：调用 `gemini-3.5-transcribe`（`generation_config.transcription_config.mode: { type: "verbatim", timestamp_granularities: ["word"] }`）获取词级时间戳；由于开启词级时间戳时转写字准可能轻微波动，**绝不以转写文本替换原字幕**，而是沿用单调锚点对齐算法将词时间戳回填到原 `segment.text`。
   - **本地 WhisperX Sidecar（`ALIGNER_PROVIDER=whisperx`）**：通过 `ALIGNER_ENDPOINT` 调用独立部署的 WhisperX 服务执行强制对齐。
3. **`weighted-interpolation`（零外部依赖安全降级）**：当 TTS 未返回词时间戳且未启用 `ForcedAligner` 时（例如测试 Mock TTS 或某音色/语种不支持字幕时间戳），基于已知精确音频总时长 `durationMs`，按标点停顿权重（逗号 `1.8`、顿号 `1.4`、句末 `2.5`）与字符发音权重（汉字 `1.0`、ASCII 词节 `0.6`）对 `segment.text` 执行单调加权插值，确保动效仍在真实音频时长内合理分布、任务不失败。

**`ImageProvider` 接口与默认 Gemini Interactions 生图规范**：

```typescript
// src/server/providers/image.ts
export interface ImageGenerationResult {
  imageBytes: Uint8Array;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  width?: number;
  height?: number;
  searchSuggestionsHtml?: string; // 启用 Google Search 溯源时的展示元数据
}

export interface ImageProvider {
  readonly name: string;
  generate(input: {
    prompt: string;
    aspectRatio: '16:9' | '4:3' | '1:1' | '9:16';
  }): Promise<ImageGenerationResult>;
}
```

- **默认实现 `GeminiInteractionsImageProvider`（`IMAGE_PROVIDER=gemini-interactions`）**：
  - **协议版本（`Api-Revision: 2026-05-20`）**：优先通过官方 `@google/genai` SDK 的 `ai.interactions.create(...)` 调用，或直接 `POST https://generativelanguage.googleapis.com/v1beta/interactions` 并携带请求头 `x-goog-api-key: ${GEMINI_API_KEY}`、`Content-Type: application/json`、`Api-Revision: 2026-05-20`（不将 Key 拼入 URL 查询参数，避免落入日志）。
  - **严格采用新版 `response_format` 契约**：遵循 2026-05 Interactions API 规范，将画幅与分辨率置于顶层多态字段 `response_format` 中（**不使用已废弃的 `generation_config.image_config` 与 `response_modalities` 旧字段**）：
    ```json
    {
      "model": "gemini-nano-banana-2.1",
      "input": "<prompt>",
      "response_format": {
        "type": "image",
        "aspect_ratio": "16:9",
        "image_size": "2K"
      }
    }
    ```
    其中 `model` 由 `IMAGE_MODEL` 注入（默认 `gemini-nano-banana-2.1`，可按账号权限配置为 `gemini-nano-banana-3` 等，不硬编码 `models/` 前缀）；`aspect_ratio` 透传 `AssetRequest.aspectRatio`（`16:9` 在 `2K` 下产出 `2752×1536`，`9:16` 产出 `1536×2752`）；若 `IMAGE_THINKING_LEVEL` 非空，按对应模型能力在 `generation_config.thinking_level` 中透传。
  - **可选联网视觉检索工具**：当 `IMAGE_ENABLE_SEARCH=true` 时，在请求体注入 `tools: [{ type: "google_search", search_types: ["web_search", "image_search"] }]`（适用于时事/真实产品外观类配图；默认关闭以缩短延迟），并在结果中保存 `google_search_result.search_suggestions` 以便前端合规展示来源提示。
  - **响应提取、动态格式与降级**：从 `interaction.output_image`（或遍历 `steps[].content[]` 查找首个 `type === "image"` 块）提取 Base64 数据与 `mime_type`（`image/png` / `image/jpeg` / `image/webp`），按真实 MIME 后缀落盘并记录到 `asset_cache`。若响应未产出图片块（如触发安全拦截仅返回文本）或超过 `IMAGE_TIMEOUT_MS`（默认 `120000` ms），触发最多 2 次指数退避重试；仍失败则标记 `status: 'degraded'` 由前端渲染主题风格降级卡片，绝不阻断批量成片。
- **扩展实现**：保留 `OpenAICompatibleImageProvider`（`/v1/images/generations`）与 `DashScopeWanxImageProvider`（通义万相）以支持纯国内环境切换。

### 5.4 全局时间轴数学与转场重叠公式

这是保证音画不漂移、转场不串音的唯一数学真源（实现在 `src/shared/hydration/timeline.ts`，被服务端水合与前端 Mock 水合共同调用）：

设当前场景索引为 $i$（$0 \le i < M$），项目帧率为 $F \in \{30, 60\}$：

1. **缓冲帧常量**：
   - 场景入场缓冲：$L_i = \text{leadInFrames} = \text{Math.round}(0.2 \times F)$（30fps 下为 6 帧，确保转场渐入时语音不抢跑）。
   - 转场重叠帧：$T_i = \text{transitionDurationFrames} = (\text{scene.transition} === \text{'none'} \lor i === M - 1) ? 0 : \text{Math.round}(0.5 \times F)$（30fps 下为 15 帧）。注意在 Remotion `<TransitionSeries>` 中，第 $i$ 页与第 $i+1$ 页之间放置的 `<Transition>` 会使全片缩短 $T_i$ 帧。
   - 场景尾部缓冲：$P_i = \text{tailPaddingFrames} = \max(\text{Math.round}(0.3 \times F),\; T_i + \text{Math.round}(0.2 \times F))$（有转场时 30fps 下为 $15 + 6 = 21$ 帧，无转场时为 9 帧）。这样上一页语音在转场开始前至少 6 帧已经结束，**绝对杜绝两页人声重叠**。

2. **单页总帧数**：
   $$\text{audioFrames}_i = \text{Math.ceil}\left(\frac{\text{audio.durationMs}_i}{1000} \times F\right)$$
   $$\text{durationInFrames}_i = L_i + \text{audioFrames}_i + P_i$$

3. **Cue 局部帧号映射**：
   对每个 `anchor`，在拼接后的完整音频时间轴上定位毫秒值 $t_{\text{ms}}$：
   $$t_{\text{ms}} = \text{leadingPauseMs} + \sum_{k < \text{segIdx}} (\text{segDurationMs}_k + \text{pauseAfterMs}_k) + \text{lookupWordStartMs}(\text{segIdx}, \text{localCharOffset})$$
   $$\text{cue.frame} = L_i + \text{Math.round}\left(\frac{t_{\text{ms}}}{1000} \times F\right)$$
   约束 $\text{cue.frame} \in [0,\; L_i + \text{audioFrames}_i - 1]$；同一帧内排序规则为 `'show'` 优先于 `'mark'`。

4. **全局起始帧与总时长**：
   $$\text{startFrame}_0 = 0$$
   $$\text{startFrame}_i = \text{startFrame}_{i-1} + \text{durationInFrames}_{i-1} - T_{i-1} \quad (i \ge 1)$$
   $$\text{totalDurationInFrames} = \sum_{i=0}^{M-1} \text{durationInFrames}_i - \sum_{i=0}^{M-2} T_i$$

5. **全局 SRT 时间映射**：
   对第 $i$ 页的每条 `CaptionSegment`：
   $$\text{globalStartMs} = \frac{\text{startFrame}_i + \text{seg.startFrame}}{F} \times 1000,\quad \text{globalEndMs} = \frac{\text{startFrame}_i + \text{seg.endFrame}}{F} \times 1000$$

### 5.5 字幕智能断行切分算法

为防止字幕在屏幕上换行过长遮挡画面，水合器将每段 `speechSegment` 切分为多条短 `CaptionSegment`：
1. 优先按中文标点（`，。！？；：、`）或英文句逗号切分；
2. 若单句展示长度超过 20 个加权字符，按分词边界或等长均匀切分为 $\le 18$ 字的子段，避免生硬切在双字词/英文单词中间；
3. 子段起止时间直接读取首尾字符对应的 `wordTimings`，加上 `leadInFrames` 偏移换算为局部 `startFrame` / `endFrame`，保证 `endFrame >= startFrame + 1` 且相邻段不交叉。

### 5.6 Mock 水合与单页局部水合协同

- **Mock 水合（`mockHydrate(draftIR, cachedRealScenes?)`）**：
  - 在浏览器端同步执行，耗时 < 2ms。
  - 若 `cachedRealScenes` 中存在某个 `scene.id` 且其 `contentHash` 与当前编辑器中的 `DraftScene` 计算结果一致，则直接复用该页的**真实水合结果**（`hydrationState: 'real'`，带真实 `audio.url`、`resolvedAssets`、`cues`）；
  - 其余未水合或内容已修改过期的页面，按中文 `4.2 字/秒`（英文 `2.6 词/秒`，受 `meta.speechRate` 缩放）估算每个片段时长，线性映射 `cues` 与 `captions`，标记 `hydrationState: 'mock'`；
  - 调用同一套 `computeDeckTimeline()` 计算全局 `startFrame` 与 `totalDurationInFrames`，立即刷新 `<Player>`。
- **单页局部水合（`POST /api/projects/:id/scenes/:sceneId/hydrate`）**：
  - 仅针对当前选中页触发真实 TTS + 视觉资产水合，结果持久化到 `projects/<slug>/hydrated-scenes.json`（并 hardlink 对应单页音频与素材进项目目录）后返回给前端存入 `cachedRealScenes`。审校者可在预检台实现“零等待 Mock 浏览 + 重点页面 1 秒真声真图抽检”。

---

## 第 6 章：Remotion 视觉引擎、主题系统与防爆版排版

### 6.1 `DeckComposition` 渲染架构

```tsx
// 概念结构（src/remotion/DeckComposition.tsx）
<AbsoluteFill style={{ backgroundColor: theme.bgCanvas, fontFamily: theme.fontBody }}>
  <TransitionSeries>
    {ir.scenes.map((scene, index) => (
      <React.Fragment key={scene.id}>
        <TransitionSeries.Sequence durationInFrames={scene.durationInFrames}>
          <SceneFrame scene={scene} theme={theme} width={ir.meta.width} height={ir.meta.height} />
          {/* 仅在真实水合态下挂载音频；leadInFrames 延迟起播 */}
          {scene.audio.url && (
            <Sequence from={scene.audio.leadInFrames}>
              <Audio src={scene.audio.url} />
            </Sequence>
          )}
          {/* 条件渲染硬字幕（或 Preview 调试字幕开关开启时） */}
          {(ir.meta.burnCaptions || previewShowCaptions) && (
            <CaptionOverlay captions={scene.audio.captions} theme={theme} />
          )}
        </TransitionSeries.Sequence>
        {index < ir.scenes.length - 1 && scene.transition !== 'none' && (
          <TransitionSeries.Transition
            presentation={mapPresentation(scene.transition)}
            timing={linearTiming({ durationInFrames: scene.transitionDurationFrames })}
          />
        )}
      </React.Fragment>
    ))}
  </TransitionSeries>
</AbsoluteFill>
```

### 6.2 3 套内置主题 Design Token 表

`src/shared/theme/tokens.ts` 集中管理所有视觉 Token，场景组件禁止硬编码颜色值：

| Token 键名 | `tech-dark`（科技深色） | `clean-light`（极简浅色） | `editorial`（杂志社论） |
| --- | --- | --- | --- |
| `bgCanvas` | `#0B1020` | `#F8FAFC` | `#F6F2EA` |
| `bgSurface` | `#131B33` | `#FFFFFF` | `#FFFDF8` |
| `bgElevated` | `#1C2747` | `#EEF2F7` | `#ECE5D8` |
| `borderSubtle` | `rgba(148,163,184,0.22)` | `rgba(15,23,42,0.10)` | `rgba(41,37,36,0.14)` |
| `textPrimary` | `#F1F5F9` | `#0F172A` | `#1C1917` |
| `textSecondary` | `#94A3B8` | `#475569` | `#57534E` |
| `accentPrimary` | `#38BDF8`（电光青） | `#2563EB`（钴蓝） | `#C2410C`（赤陶橙） |
| `accentPositive` | `#34D399` | `#059669` | `#15803D` |
| `accentNegative` | `#FB7185` | `#DC2626` | `#B91C1C` |
| `highlightFill` | `rgba(56,189,248,0.28)` | `rgba(250,204,21,0.45)` | `rgba(251,146,60,0.34)` |
| `strokeEmphasis` | `#FACC15` | `#EA580C` | `#B45309` |
| `codeTheme` | `github-dark` | `github-light` | `vitesse-light` |
| `mermaidTheme` | `dark` | `neutral` | `base` |

### 6.3 7 种场景布局与横竖屏安全区规范

- **画面比例自适应**：通过 `isPortrait = height > width` 切换主网格方向。例如：
  - `compare`：16:9 下为左右 2 列（`grid-cols-2`），9:16 竖屏下自动折叠为上下 2 行；
  - `media`：16:9 下为 55%/45% 左右分栏，9:16 下为上方大图 + 下方要点；
  - `metrics`：16:9 下为 2~4 列横向卡片，9:16 下为 2×2 网格。
- **底部字幕安全区**：所有场景容器统一预留底部 `paddingBottom: meta.burnCaptions ? 140 : 72`（按 1080p 基准缩放），确保 `<CaptionOverlay>` 永不遮挡正文或卡片底部文字。

### 6.4 防爆版第二道防线：确定性 `FitText` 缩放

Remotion 逐帧渲染绝对禁止使用依赖多次异步重排的 `ResizeObserver` 循环，否则会导致帧输出不确定。`FitText` 采用纯函数映射：
1. 输入文本 `text`、容器最大宽度/行数预算及基准字号 `baseFontSize`；
2. 计算 `len = weightedLength(text)`；
3. 当 `len` 超过安全阈值（如卡片单行理想长度）时，按分段阶梯函数确定性下调字号（最低不低于基准字号的 `0.72` 倍），并配合 CSS `line-clamp` + `overflow-wrap: anywhere` 兜底。
4. 结果 100% 仅依赖输入文本与主题参数，任意帧号渲染像素完全一致。

### 6.5 动效原语（纯函数 `f(frame)`）

所有动画严格由 `useCurrentFrame()` + `spring()` / `interpolate()` 驱动，**禁止使用任何 CSS `transition` 或 `@keyframes`**：

1. **元素显现（`RevealSlot`）**：
   - 查找 `cues` 中 `action === 'show' && targetId === id` 的最小 `frame`（记为 `triggerFrame`；若未在 `cues` 中出现则 `triggerFrame = 0`）。
   - `progress = spring({ frame: frame - triggerFrame, fps, config: { damping: 18, stiffness: 160 } })`。
   - 映射 `opacity: interpolate(progress, [0, 1], [0, 1])` 与 `translateY: interpolate(progress, [0, 1], [18, 0])`。
2. **4 种重点突出原语（`EmphasisWrapper`）**：
   - `highlight`：在文字（或匹配 `targetText` 的 `<span>`）底层渲染荧光笔色块，随 `progress` 驱动 `transform: scaleX(0 -> 1)`（`transformOrigin: 'left center'`）。
   - `underline`：使用 `@remotion/paths` 的 `evolvePath(progress, pathD)` 绘制微弧度手绘波浪下划线 SVG。
   - `circle`：使用 `@remotion/paths` 的 `evolvePath(progress, ellipsePathD)` 绘制椭圆手绘圈选框。
   - `zoom`：容器脉冲放大 `scale: interpolate(progress, [0, 0.5, 1], [1, 1.06, 1.03])` 并高亮边框投影。
3. **`code` 逐行聚焦**：
   - 渲染期使用 **Shiki** 的同步/预加载高亮器（在 `delayRender` 期间完成语言包初始化）生成带行号的词法 Token；
   - 根据当前已触发的最后一个 `highlights` cue，高亮区间行 `opacity = 1` 且左侧出现主题色指示条，非聚焦行平滑过渡至 `opacity = 0.35`。
4. **本地字体确定性加载**：
   - `src/remotion/fonts.ts` 在模块初始化时通过 `delayRender('load-fonts')` 注册静态加载 `assets/fonts/` 下的 `NotoSansSC` 与 `JetBrainsMono`（不依赖外网 Google Fonts，保证离线与高并发渲染零网络抖动），加载完成调用 `continueRender()`。

---

## 第 7 章：逐帧渲染、FFmpeg 音频后处理与字幕导出

### 7.1 Bun 环境下的 Remotion 渲染管线

`src/server/services/render-service.ts` 协调 `@remotion/bundler` 与 `@remotion/renderer`：
1. **Bundle 预打包与指纹缓存**：
   - 启动渲染任务前，计算 `src/remotion/` 与 `src/shared/` 的文件修改时间/哈希指纹，若 `<WORKSPACE_DIR>/.ppt2vid/tmp/remotion-bundle/.fingerprint` 匹配则直接复用，否则调用 `bundle({ entryPoint: 'src/remotion/index.ts' })` 写入缓存目录。
2. **Chromium 资源与并发控制**：
   - 调用 `selectComposition({ serveUrl: bundlePath, id: 'DeckVideo', inputProps: { ir: finalIR } })`。
   - 渲染器参数：`codec: 'h264'`、`pixelFormat: 'yuv420p'`、`concurrency` 由环境变量 `RENDER_FRAME_CONCURRENCY` 控制（默认 `Math.max(2, Math.floor(cpus / 2))`）。
   - 为避免 Chrome 沙箱或 OOM 影响主 `Bun.serve()` API 响应，Render 队列池默认单机并发 `MAX_CONCURRENT_RENDERS = 1`（或 2），且通过 `onProgress` 将渲染百分比（0~85% 分配给 Remotion，85~100% 分配给 FFmpeg 后处理）写入 `jobs` 表并推送 SSE。
3. **Mock 资产兜底**：
   - 执行正式渲染前，强制校验所有 `FinalScene` 均已完成真实水合（无 `hydrationState === 'mock'`），并且渲染静态资源 URL 转为 `http://127.0.0.1:<PORT>/api/media/...` 供无头 Chromium 本地高速回环拉取。

### 7.2 FFmpeg BGM 闪避（Sidechain Ducking）与 `-14 LUFS` 响度标准化

Remotion 输出包含逐帧对齐人声的 `raw.mp4` 至临时路径后，由 `src/server/services/ffmpeg-post.ts` 通过 `Bun.spawn(['ffmpeg', ...])` 执行后处理，**视频流使用 `-c:v copy` 零重编码**，仅处理音轨：

- **分支 A：无 BGM（`!meta.bgmTrack`）**
  仅对人声音轨执行 EBU R128 两遍或单遍响度标准化至 `-14 LUFS`（True Peak `-1.5 dBTP`）：
  ```bash
  ffmpeg -y -i raw.mp4 \
    -af "loudnorm=I=-14:TP=-1.5:LRA=11" \
    -c:v copy -c:a aac -b:a 192k -movflags +faststart \
    final.mp4
  ```

- **分支 B：有 BGM（自动闪避 + 渐入渐出 + 标准化）**
  1. BGM 输入开启 `-stream_loop -1` 无限循环并按总时长 `totalDurationSec` 截断；
  2. 通过 `volume=${bgmVolumeDb}dB` 压低基准音量（默认 `-18dB`），结尾 2 秒执行 `afade=t=out`；
  3. 使用 `sidechaincompress` 以人声音轨 `[0:a]` 作为侧链触发器动态压低 BGM，人声停顿区间 BGM 自然回升；
  4. 混合音轨后接 `loudnorm=I=-14:TP=-1.5:LRA=11`：
  ```bash
  ffmpeg -y -i raw.mp4 -stream_loop -1 -i bgm.mp3 \
    -filter_complex "\
      [0:a]asplit=2[voice_sc][voice_mix];\
      [1:a]atrim=0:${DURATION_SEC},asetpts=PTS-STARTPTS,volume=${BGM_VOL_DB}dB,afade=t=in:st=0:d=1.0,afade=t=out:st=${FADE_OUT_ST}:d=2.0[bgm_pre];\
      [bgm_pre][voice_sc]sidechaincompress=threshold=0.02:ratio=6:attack=80:release=450[bgm_ducked];\
      [voice_mix][bgm_ducked]amix=inputs=2:duration=first:dropout_transition=2,loudnorm=I=-14:TP=-1.5:LRA=11[aout]" \
    -map 0:v -map "[aout]" -c:v copy -c:a aac -b:a 192k -movflags +faststart \
    final.mp4
  ```
- **产物输出**：写入 `<WORKSPACE_DIR>/projects/<projectSlug>/output/final.mp4`，并清理临时 `raw.mp4`。

### 7.3 独立 `.srt` 字幕生成

`src/shared/narration/srt.ts` 根据第 5.4 节全局时间换算公式遍历所有场景的 `audio.captions`，生成标准 UTF-8 `.srt` 文件写入 `<WORKSPACE_DIR>/projects/<projectSlug>/output/final.srt`：
- 序号从 `1` 递增；
- 时间码严格格式化为 `HH:MM:SS,mmm`；
- 保证后一条字幕起始时间 $\ge$ 前一条结束时间（若有帧舍入重叠则顺延 1ms），兼容所有播放器与视频平台上传。

---

## 第 8 章：数据模型（`bun:sqlite`）、任务队列与存储适配层

### 8.1 SQLite 数据库 Schema（`<WORKSPACE_DIR>/.ppt2vid/index.db`，`src/server/db/migrations.ts`）

采用 **File-as-Source-of-Truth** 原则：`projects/<slug>/` 下的文件系统是项目内容真源，SQLite 仅存储任务队列、缓存索引及可随时扫描重建的项目索引。启动时执行 `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;`：

```sql
-- 1. 演示项目快速索引表（可由磁盘扫描 projects/*/project.json 一键重建）
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,               -- 项目目录名，如 2026-12-11_microservices-intro
  dir_path TEXT NOT NULL,                  -- 相对 WORKSPACE_DIR 的路径：projects/<slug>
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN (
    'draft', 'generating', 'validation_failed', 'ready_for_review',
    'hydrating', 'hydrated', 'rendering', 'completed', 'failed'
  )),
  draft_mtime_ms INTEGER,                  -- 用于检测外部编辑器是否修改了 draft.ir.json
  validation_issues_json TEXT,             -- ValidationIssue[]
  output_video_path TEXT,                  -- projects/<slug>/output/final.mp4
  output_srt_path TEXT,                    -- projects/<slug>/output/final.srt
  error_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 2. 批量生产任务批次表
CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  total_count INTEGER NOT NULL,
  auto_render INTEGER NOT NULL DEFAULT 1,  -- 1: 生成->校验->水合->渲染全自动; 0: 停留在预检态
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS batch_items (
  batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  PRIMARY KEY (batch_id, project_id)
);

-- 3. SQLite 持久化双池任务队列
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  batch_id TEXT REFERENCES batches(id) ON DELETE SET NULL,
  pool TEXT NOT NULL CHECK(pool IN ('io', 'render')),
  type TEXT NOT NULL CHECK(type IN ('generate', 'hydrate_all', 'hydrate_scene', 'render')),
  payload_json TEXT NOT NULL,              -- 如 { "sceneId": "s2" } 或 { "autoRender": true }
  status TEXT NOT NULL CHECK(status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  progress INTEGER NOT NULL DEFAULT 0,     -- 0..100
  stage_message TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_after INTEGER NOT NULL,              -- 支持指数退避重排
  worker_id TEXT,
  heartbeat_at INTEGER,
  error_message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_dequeue ON jobs(pool, status, run_after, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_project ON jobs(project_id, created_at DESC);

-- 4. TTS 语音分段缓存表（按 segmentHash 寻址）
CREATE TABLE IF NOT EXISTS tts_cache (
  segment_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  voice TEXT NOT NULL,
  text TEXT NOT NULL,
  file_path TEXT NOT NULL,                 -- .ppt2vid/cache/tts/<hash>.wav
  duration_ms INTEGER NOT NULL,
  word_timings_json TEXT NOT NULL,
  alignment_source TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  last_accessed_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- 5. 视觉资产缓存表（按 assetHash 寻址）
CREATE TABLE IF NOT EXISTS asset_cache (
  asset_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('ai-image', 'mermaid', 'local-upload')),
  mime_type TEXT NOT NULL,                 -- 如 image/png, image/jpeg, image/webp
  file_path TEXT NOT NULL,                 -- .ppt2vid/cache/assets/<hash>.<ext>
  width INTEGER,
  height INTEGER,
  size_bytes INTEGER NOT NULL,
  last_accessed_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- 6. 手动上传图片记录表（local-upload）
CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_path TEXT NOT NULL,                 -- projects/<slug>/assets/<id>.<ext>
  sha256 TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  size_bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
```

### 8.2 SQLite 双队列并发隔离与原子抢占

为防止重内存的 Chromium 渲染任务阻塞轻量的 LLM/TTS 网络 IO 任务，队列按 `pool` 隔离运行两个独立执行循环：
- **`io` 池**（处理 `generate`、`hydrate_all`、`hydrate_scene`）：默认并发 `IO_WORKER_CONCURRENCY = 3`。
- **`render` 池**（处理 `render`）：默认并发 `RENDER_WORKER_CONCURRENCY = 1`，避免无头浏览器争抢 CPU/内存。

**原子抢占与崩溃恢复**：
1. 抢占 SQL（利用 SQLite `UPDATE ... RETURNING` 事务原子性）：
   ```sql
   UPDATE jobs
   SET status = 'running',
       worker_id = ?,
       heartbeat_at = ?,
       updated_at = ?,
       attempts = attempts + 1
   WHERE id = (
     SELECT id FROM jobs
     WHERE pool = ? AND status = 'queued' AND run_after <= ?
     ORDER BY created_at ASC
     LIMIT 1
   )
   RETURNING *;
   ```
2. 执行中每 5 秒刷新 `heartbeat_at`；服务重启或后台巡检时，将 `status = 'running'` 且 `heartbeat_at < now - 120_000` 的僵死任务自动复位为 `queued`（若未超过 `max_attempts`）或标为 `failed`。

### 8.3 分布式演进适配器接口

```typescript
// src/server/adapters/storage.ts
export interface StorageAdapter {
  put(key: string, data: Uint8Array | Blob, contentType?: string): Promise<string>;
  getBytes(key: string): Promise<Uint8Array | null>;
  exists(key: string): Promise<boolean>;
  delete(key: string): Promise<void>;
  getPublicOrProxyUrl(key: string): string; // 本地返回 "/api/media/<key>"；S3 返回签名 URL / CDN URL
}

// src/server/adapters/queue.ts
export interface JobQueueAdapter {
  enqueue(input: EnqueueJobInput): Promise<JobRecord>;
  cancel(jobId: string): Promise<boolean>;
  getJob(jobId: string): Promise<JobRecord | null>;
  subscribe(listener: (event: JobEvent) => void): () => void;
}
```
后续迁移至分布式架构时，仅需实现 `S3StorageAdapter`（替代 `.ppt2vid/cache` 与 `projects/<slug>/output` 本地读写）与 `BullMQQueueAdapter` + `PostgresStateStore`（替代 `bun:sqlite`），即可无缝横向扩容独立无头渲染节点。

### 8.4 主工作目录管理与 Web File System Access API 同步机制

1. **项目目录生命周期（`WorkspaceService`）**：
   - **创建**：生成可读且唯一的 `slug`（如 `2026-12-11_microservices-intro`），原子写入 `project.json`、`source.md` 并创建 `assets/`、`audio/`、`output/` 子目录。
   - **局部缓存映射**：单页局部水合结果同步写入 `projects/<slug>/hydrated-scenes.json`（或增量合并入 `final.ir.json`）并 hardlink 对应单页音画文件进项目目录，确保目录可随时完整迁移。
   - **外部修改感知与索引重建**：读取项目时校验磁盘 `draft.ir.json` 的 `mtimeMs`，若外部编辑器修改了文件则自动重新校验并刷新索引；支持 `POST /api/workspace/reindex` 或 CLI `workspace reindex` 扫描重建 `projects` 表。
   - **硬链接（Hardlink）去重物化**：当全局 `.ppt2vid/cache/` 命中时，调用 `fs.link()` 将文件链接到 `projects/<slug>/assets/` 或 `audio/`，仅在跨文件系统（`EXDEV`）时自动回退拷贝，做到零冗余空间占用与单项目彻底自包含兼得。

2. **Web File System Access API 增量同步（`src/web/lib/fs-sync.ts`）**：
   - **适用场景**：当系统部署在远程主机/容器、用户希望直接把项目文件夹同步到本地硬盘操作，或导出自包含工程包时启用（单机本地使用无需开启，服务端已直连同一目录）。
   - **目录句柄持久化**：在支持 `window.showDirectoryPicker` 的浏览器（Chrome / Edge）中授权选择本地目标文件夹后，将 `FileSystemDirectoryHandle` 存入浏览器 IndexedDB，下次打开仅需调用 `requestPermission({ mode: 'readwrite' })` 即可复用。
   - **双向增量同步协议**：
     - **拉取同步（Server → Local FS）**：前端请求 `GET /api/projects/:id/files` 获取当前项目文件清单（`path`, `sha256`, `size`），仅对本地缺失或 SHA-256 不一致的文件通过 `/api/media/...` 流式拉取并调用 `writable.write()` 写入本地对应子目录（支持大体积 `final.mp4` 边下边写）。
     - **推送同步（Local FS → Server）**：若用户在本地修改了 `source.md` / `draft.ir.json` 或向本地 `assets/` 拖入了图片，点击“从本地目录同步更新”即可比对哈希并调用 `PATCH /api/projects/:id/draft` 与 `/uploads` 回传服务端。
   - **非 Chromium 降级**：检测到不支持 `showDirectoryPicker`（如 Safari / Firefox）时，自动退化为传统“打包下载 ZIP / 单文件下载 + 拖拽上传”。

---

## 第 9 章：Web 预检控制台交互与前端架构

### 9.1 三栏工作台信息架构

在既有 React 19 + Tailwind CSS v4 + shadcn/ui 基座上构建三栏沉浸式控制台（支持在顶部切换“工作台”与“批量任务中心”）：

1. **顶部全局控制栏（`TopToolbar`）**：
   - **工作区入口**：显示当前主工作目录路径（支持切换服务端工作区目录、触发重扫建索引，以及可选“同步到本地文件夹（Web File System Access API）”状态按钮）。
   - 项目标题、全局风格切换（`tech-dark` / `clean-light` / `editorial`，实时重绘全片预览）、比例切换（16:9 / 9:16）、音色/语速/BGM 选择、硬字幕开关（`burnCaptions`）。
   - 全局校验健康度徽章（`0 错误` / `N 处警告待修`）。
   - 操作按钮：**全量水合**、**导出渲染 MP4**、**下载成片 / SRT**（完成后亮起）。

2. **左侧：分镜墙（`StoryboardWall`）**：
   - 使用 `@remotion/player` 的 `<Thumbnail>` 渲染每页代表帧（如首帧或全部 cue 激活后的终态缩略图，支持切换），实现与成片完全一致的防爆版视觉抽检；
   - 支持 HTML5/Pointer 拖拽排序、上/下移、插入空白场景（从 7 种模板选择）、删除场景；
   - 每张卡片展示状态角标：
     - 🟢 **已真实水合**（含有效缓存，试听即真声）
     - 🟡 **Mock 估算**（改过内容或未水合）
     - 🔴 **校验异常**（定位到报错页）

3. **中区：动态预览器（`LivePlayerPane`）**：
   - 集成 Remotion `<Player>`，输入由 `mockHydrate(draftIR, cachedRealScenes)` 实时生成的 `FinalIR`；
   - 支持单页预览与全片连播切换、播放进度条标记出每页的 `VisualCue` 触发时间点；
   - 顶部提供 **“试听当前页真实音画”** 按钮：一键触发 `POST /api/projects/:id/scenes/:sceneId/hydrate`，仅花费单页极低 TTS/生图成本即可在 `<Player>` 内验证真实语音断句与手绘高亮是否严丝合缝。

4. **右侧：场景结构化编辑与 AI 助手（`SceneEditorForm`）**：
   - 根据当前页 `scene.type` 渲染强类型表单（实时高亮 Zod 字数超限字段，展示剩余可用加权字数）；
   - 旁白编辑器提供快捷标签插入条（一键插入 `[show:可选ID]`、`[mark:可选ID]`、`[pause:300ms]`），自动列出当前页已定义的所有 ID 供点击插入，防止拼写错；
   - **AI 单页定向重写面板**：输入自然语言调整要求（如“改为 3 个数据指标卡片”、“精简到 12 秒内”）提交 `rewrite`；
   - **视觉资产管理（`AssetOverridePanel`）**：当 `type === 'media'` 时，支持直接编辑生图 `prompt` 或 Mermaid 源码、单页重抽资产，或**拖拽/上传本地图片（`local-upload`）覆盖 AI 配图**。

### 9.2 实时同步与防抖策略

- 表单输入即时更新客户端 Zustand/Context Store 并防抖 150ms 触发前端 `validateDraftIR()` + `mockHydrate()` 刷新 `<Player>`；
- 表单停止输入 600ms 后自动通过 `PATCH /api/projects/:id/draft` 静默保存至 SQLite；
- 当某页文本或旁白修改导致 `contentHash` 变更时，前端自动比对 `cachedRealScenes[id].contentHash`，若失效则降回 Mock 估算并把角标切回“🟡 Mock 估算”，避免用户误听过期旧音频。

---

## 第 10 章：HTTP REST/SSE API 与 CLI 批量接口规范

### 10.1 HTTP API 端点清单（`Bun.serve()`）

| 方法 | 路径 | 用途说明 | 关键请求 / 响应 |
| --- | --- | --- | --- |
| `GET` | `/api/health` | 健康检查与环境能力探测 | 返回 `{ ok, ffmpeg, workspaceDir, providers: { llm, tts, image } }` |
| `GET` | `/api/workspace` | 获取当前主工作目录信息与统计 | 返回 `{ workspaceDir, projectCount, cacheSizeBytes }` |
| `PUT` | `/api/workspace` | 切换主工作目录并自动初始化/建索引 | Body: `{ workspaceDir }` → `200 WorkspaceInfo` |
| `POST` | `/api/workspace/reindex` | 扫描主工作目录并重建 `projects` SQLite 索引 | `200 { indexedCount }` |
| `GET` | `/api/projects` | 分页获取项目列表 | Query: `status`, `limit`, `offset` |
| `POST` | `/api/projects` | 创建项目自包含目录或带大纲创建 | Body: `{ title, slug?, sourceInput, meta? }` → `201 Project` |
| `GET` | `/api/projects/:id` | 获取项目完整详情（读取 `draft.ir.json` / `final.ir.json` / 局部水合缓存） | `200 ProjectDetail` |
| `GET` | `/api/projects/:id/files` | 获取项目目录下全部文件清单与 SHA-256（供 Web FS Access API 增量同步） | `200 [{ path, sha256, size, mtimeMs }]` |
| `PATCH` | `/api/projects/:id/draft` | 保存人工修改的 `DraftIR` 写入 `draft.ir.json` 并执行静态校验 | Body: `{ draftIR }` → `{ draftIR, issues, sceneHashes }` |
| `DELETE` | `/api/projects/:id` | 删除项目目录及索引记录 | `204` |
| `POST` | `/api/projects/:id/generate` | 投递脚本生成+自愈任务至 `io` 队列 | Body: `{ autoHydrate?: boolean, autoRender?: boolean }` → `202 { jobId }` |
| `POST` | `/api/projects/:id/scenes/:sceneId/rewrite` | AI 单页定向重写（同步等待或短任务返回） | Body: `{ instruction, targetType? }` → `{ scene, issues }` |
| `POST` | `/api/projects/:id/scenes/:sceneId/hydrate` | **单页局部水合**（低成本抽检真实音画） | `202 { jobId }`（或小超时同步返回 `FinalScene`） |
| `POST` | `/api/projects/:id/hydrate` | 投递全量水合任务至 `io` 队列 | Body: `{ forceRefresh?: boolean }` → `202 { jobId }` |
| `POST` | `/api/projects/:id/render` | 投递逐帧渲染与 FFmpeg 后处理至 `render` 队列 | `202 { jobId }` |
| `POST` | `/api/projects/:id/uploads` | 上传图片至 `projects/<slug>/assets/` 用于 `local-upload` 覆盖 | `multipart/form-data`（限制 PNG/JPEG/WebP ≤ 10MB）→ `{ uploadId, url, width, height }` |
| `GET` | `/api/bgm` | 列出 `assets/bgm/` 可用背景音乐清单 | `200 [{ id, name, durationSec }]` |
| `POST` | `/api/batches` | 批量提交多个大纲/参考文档任务 | Body: `{ name, autoRender, items: [{ title, sourceInput, meta? }] }` → `202 { batchId, projectIds, jobIds }` |
| `GET` | `/api/batches/:id` | 查询批次聚合进度与单项状态 | `200 BatchDetail` |
| `GET` | `/api/jobs/:id` | 查询单个队列任务进度与错误信息 | `200 JobRecord` |
| `POST` | `/api/jobs/:id/cancel` | 取消排队中任务 | `200` |
| `GET` | `/api/events` | SSE 实时事件流（推送 `job.progress`, `job.completed`, `job.failed`） | `text/event-stream`，支持可选 `?projectId=` 过滤 |
| `GET` | `/api/media/*` | 安全读取主工作目录下 `projects/<slug>/*` 或 `.ppt2vid/cache/*` 文件 | 白名单校验路径前缀并规范化防穿越（`..` 与软链逃逸拒绝），支持 HTTP `Range` 请求（MP4/MP3 拖拽播放） |

### 10.2 CLI 命令行批量接口（`src/cli/index.ts`）

基于 `Bun.argv` / `util.parseArgs` 实现零额外依赖的 CLI 入口，既可独立运行流水线，也可与 Web 服务共享同一套 SQLite 库与缓存目录：

```bash
# 1. 指定主工作目录启动 Web 工作台与后台双池队列 Worker
bun run src/index.ts --workspace ~/Videos/ppt-workspace

# 2. 从大纲文件生成并校验 Draft IR，输出 JSON
bun run src/cli/index.ts generate --input ./outline.md --theme tech-dark --voice zh_female_qingxin --out ./draft.json

# 3. 校验本地 Draft IR JSON 文件（退出码 0/1，适合 CI 检查）
bun run src/cli/index.ts validate --input ./draft.json

# 4. 从 Draft IR 直接水合并渲染输出 MP4 + SRT
bun run src/cli/index.ts render --input ./draft.json --out ./output/demo.mp4 --srt ./output/demo.srt --burn-captions

# 5. 批量模式：读取目录中的多个大纲文件，按主工作区独立建项目目录并串行渲染
bun run src/cli/index.ts batch --workspace ~/Videos/ppt-workspace --dir ./tasks/ --concurrency-io 3

# 6. 重建工作区 SQLite 索引（例如手动拷贝或编辑过项目目录后）
bun run src/cli/index.ts workspace reindex --workspace ~/Videos/ppt-workspace

# 7. 缓存清理：清理超过 30 天未访问的 tts_cache / asset_cache
bun run src/cli/index.ts cache prune --days 30
```

---

## 第 11 章：配置管理、错误处理、可观测性与测试验证策略

### 11.1 环境变量配置（Bun 自动加载 `.env`）

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | `Bun.serve()` 监听端口 |
| `WORKSPACE_DIR` | `./workspace` | 主工作目录根路径（包含 `.ppt2vid/` 与 `projects/<slug>/`） |
| `API_AUTH_TOKEN` | `""`（空=关闭） | 可选：非空时要求 API 请求头携带 `Authorization: Bearer <token>` |
| `LLM_PROVIDER` | `openai-compatible` | `openai-compatible` \| `mock` |
| `LLM_BASE_URL` | `https://api.openai.com/v1` | OpenAI 兼容端点 |
| `LLM_API_KEY` | `""` | LLM 密钥 |
| `LLM_MODEL` | `gpt-4.1-mini` | 默认编排模型 |
| `TTS_PROVIDER` | `volcengine` | `volcengine` \| `gemini` \| `cosyvoice` \| `mock` |
| `TTS_BASE_URL` | `https://voice.cn-beijing.volces.com` | 豆包 Seed TTS 3.0 服务基地址 |
| `TTS_MODEL_ID` | `doubao-seed-tts-3.0` | 合成模型版本（需与音色 ID 匹配；Gemini 可设为 `gemini-3.8-flash-lite-tts`） |
| `TTS_API_KEY` | `""` | TTS 鉴权密钥（豆包 3.0 通过请求头 `X-Api-Key` 传入；`TTS_PROVIDER=gemini` 时可回退 `GEMINI_API_KEY`） |
| `TTS_USE_SESSION_ID` | `true` | 是否同页各 `[pause]` 分段共享 `session_id` 以保持连贯语调 |
| `ALIGNER_PROVIDER` | `none` | `none` \| `gemini-transcribe` \| `whisperx`（当 TTS 无原生时间戳时启用） |
| `ALIGNER_ENDPOINT` | `""` | `ALIGNER_PROVIDER=whisperx` 时的外部 WhisperX Sidecar URL |
| `GEMINI_API_KEY` | `""` | Gemini API 密钥（用于默认 `gemini-interactions` 生图及可选 Gemini TTS / Transcribe） |
| `IMAGE_PROVIDER` | `gemini-interactions` | `gemini-interactions` \| `openai-compatible` \| `dashscope-wanx` \| `mock` |
| `IMAGE_MODEL` | `gemini-nano-banana-2.1` | 生图模型标识（亦支持 `gemini-nano-banana-3` 等账号可用模型） |
| `IMAGE_SIZE` | `2K` | 生图分辨率档位（`1K` \| `2K` \| `4K`） |
| `IMAGE_THINKING_LEVEL` | `medium` | Gemini 生图思考强度（留空则不传） |
| `IMAGE_ENABLE_SEARCH` | `false` | 是否开启 Google Search Grounding（`web_search` + `image_search`） |
| `IMAGE_TIMEOUT_MS` | `120000` | 单张 AI 生图超时阈值（ms） |
| `IMAGE_BASE_URL` / `IMAGE_API_KEY` | `""` | 切换至 `openai-compatible` / `dashscope-wanx` 时的生图服务端点与密钥 |
| `IO_WORKER_CONCURRENCY` | `3` | 水合/LLM 并发数 |
| `RENDER_WORKER_CONCURRENCY` | `1` | 无头 Chromium 渲染并发数 |
| `RENDER_FRAME_CONCURRENCY` | `2` | 单条视频内部 Remotion 并行截图线程数 |

### 11.2 错误处理与优雅降级矩阵

| 故障点 | 处理策略 | 是否阻断整条视频 / 批次 |
| --- | --- | --- |
| LLM JSON 格式错误或校验失败 | 携带 `ValidationIssue[]` 触发局部自愈重试（最多 3 次） | 3 次仍失败时暂停于 `validation_failed`，保留现场待人工微调；批量模式记录单项失败继续其余项 |
| TTS 单片段请求限流/超时 | 指数退避重试 3 次（1s / 3s / 7s）；仍失败则标错暂停 | 是（无音频无法保证成片质量） |
| TTS 未返回词级时间戳 | 检查 `ALIGNER_PROVIDER`（`gemini-transcribe` / `whisperx`），未启用或对齐失败则自动降级为 `weighted-interpolation` 标点加权插值 | 否（记录告警标记，顺利出片） |
| `ai-image` / `mermaid` 生成失败 | 重试 2 次；仍失败时将该资产标为 `status: 'degraded'`，`<MediaScene>` 自动渲染带 `fallbackText` 的主题风格卡片占位 | 否（保证批量生产不因单张配图崩盘） |
| FFmpeg BGM 文件损坏或缺失 | 记录 Warn 日志并降级为无 BGM 分支（仅对人声做 `-14 LUFS` 标准化） | 否 |

### 11.3 可观测性与结构化日志

- 所有服务端日志以单行 JSON 输出（含 `timestamp`、`level`、`projectId`、`jobId`、`sceneId`、`stage`、`durationMs`、`cacheHit`），便于本地排查与后续接入日志采集。
- 水合与渲染任务在 `jobs.stage_message` 记录细分阶段（如 `tts:3/8 (cache 2 hit)`、`remotion:45%`、`ffmpeg:loudnorm`），通过 SSE 实时反映在前端。

### 11.4 基于 `bun test` 的三层测试策略

1. **纯逻辑单元测试（零外部依赖，毫秒级）**：
   - `narration/parser.test.ts`：覆盖中英混排、`[show]/[mark]/[pause]` 连续嵌套、非法标签捕获；
   - `validator/rules.test.ts`：覆盖 7 类场景字数锁、ID 重复、跨类型引用错配、`targetText` 不存在拦截；
   - `hydration/timeline.test.ts`：验证 `<TransitionSeries>` 重叠扣减后总帧数与 `startFrame` 严丝合缝，验证 `tailPaddingFrames >= transitionDurationFrames + 6` 防串音不变式，以及 `.srt` 时间码格式；
   - `providers/doubao-tts.test.ts`：验证 JSONL 半行/多行分块流解析、秒级转毫秒、PCM 字节数反推 `durationMs` 以及 `text_normalization` 展开场景下的单调锚点对齐回填；
   - `providers/gemini-image.test.ts`：验证 Interactions `Api-Revision: 2026-05-20` 请求构造（`response_format`）、多模态 `outputs` 图片块提取、动态 MIME 落盘及无图返回降级处理。
2. **Mock Provider 集成测试**：
   - 使用 `LLMProvider=mock`、`TTSProvider=mock`（输出内存生成静音 WAV + 模拟时间戳）、`ImageProvider=mock` 跑通 `SQLite队列 -> 生成 -> 校验 -> 水合 -> 缓存命中验证`，验证改旁白仅失效 `audioHash`、不重触发 `asset_cache`。
3. **视觉渲染防爆版回归测试**：
   - 使用 `@remotion/renderer` 的 `renderStill()` 对 `7 种场景 × 3 套主题 × 极限最大允许字数（16:9 与 9:16）` 渲染关键帧 PNG 快照，在 CI/本地验证无运行时异常、字体正确加载、无组件崩溃。

---

## 第 12 章：分阶段实施里程碑（M1–M4）

| 阶段 | 目标与核心交付物 | 关键依赖与验收标准 |
| --- | --- | --- |
| **M1：共享 IR 内核与视觉引擎基座** | 1. 完成 `src/shared/` 全部类型、Zod Schema、Narration Parser、Validator Gate、Timeline Math、Mock Hydrator；<br>2. 完成 `src/remotion/` 的 3 套主题、4 种动效原语、7 种场景组件与 `DeckComposition`；<br>3. 建立 M1 单元测试套件。 | `bun check` 零错误；`bun test` 全绿；能以静态 Mock 数据在 `@remotion/player` 中 60fps 流畅预演全部 7 种场景。 |
| **M2：服务端持久化、LLM 编排与水合管线** | 1. 完成 `bun:sqlite` Schema 与 `SqliteJobQueue` 双池队列；<br>2. 实装 `OpenAICompatibleLLMProvider` + 3 轮局部自愈 + 单页重写；<br>3. 实装默认 **豆包 Seed TTS 3.0**（+ 内存 PCM 静音拼接）与默认 **Gemini Interactions** 生图 + `mermaid` / `local-upload` 水合与缓存（含 `GeminiTTS` + `GeminiTranscribeAligner` 可选适配）。 | 提交大纲可自动生成合规 `DraftIR`，完成真实水合并输出精确 `FinalIR`；二次水合未修改页缓存命中率 100%。 |
| **M3：Remotion 渲染与 FFmpeg 后处理 + CLI** | 1. 集成 `@remotion/bundler` 缓存与 `@remotion/renderer`；<br>2. 完成 `ffmpeg-post.ts`（BGM `sidechaincompress` + `-14 LUFS`）与 `.srt` 导出（支持 `burnCaptions`）；<br>3. 实装 `src/cli/index.ts` 批量命令。 | CLI 端到端产出 1080p 30fps MP4 与 `.srt`，音画触发偏差 ≤ 1 帧，人声与 BGM 闪避听感自然。 |
| **M4：Web 预检工作台与批量中心** | 1. 搭建三栏预检工作台（`<Thumbnail>` 分镜墙拖拽增删、`<Player>`、强类型表单+锚点插入）；<br>2. 接通单页局部水合试听、AI 单页重写、本地图片上传覆盖；<br>3. 完善 SSE 实时进度与批量任务看板，补充 `renderStill` 回归测试。 | 用户可在浏览器内完成“生成→分镜抽检→微调/单页试听→局部重写/传图→导出成片”全闭环。 |
