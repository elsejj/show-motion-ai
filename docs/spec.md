# AI 自动化演示视频生成系统：需求与技术设计文档

---

## 第一部分：需求文档（PRD）

### 1.1 项目背景与目标

建设一套面向 **AI 自动化批量生产** 的类 PPT 演示视频生成系统。人类仅需提供大纲或原始资料，系统自动完成分镜拆解、口播文案撰写、视觉布局编排、语音合成、动效对齐与视频渲染，在保证工业级成片稳定性的同时，支持低成本的人工预检与微调。

### 1.2 核心功能需求

| 模块 | 功能描述 | 核心要求 |
| --- | --- | --- |
| **1. 内容编排** | 基于大纲/文档，由 AI 自动细化为多页演示脚本 | 包含每页的语义布局、正文条目、重点标记、配图意图及带同步锚点的口播旁白。 |
| **2. 视觉表达** | 支持类 PPT 的核心演示能力 | 涵盖 6~8 种高频语义场景（封面、观点、对比、步骤、代码、数据指标等）、平滑场景切换，以及分步显现、荧光笔高亮、手绘下划线、圈出等重点突出动效。 |
| **3. 语音与同步** | 自动将旁白转为语音，并与画面动效精准对齐 | 采用“以音定画”机制，确保说到特定关键词时，画面对应元素同步触发显现或高亮；自动生成同步字幕。 |
| **4. 预检与微调** | 在消耗 TTS/生图/渲染算力前提供人工抽检台 | 支持“分镜墙”快速扫视防爆版，支持“动态预览”检查节奏，支持表单级文案/布局微调且实时生效。 |
| **5. 批量成片** | 自动化批量输出最终视频与副产物 | 稳定输出 1080p 30fps MP4 视频及独立 SRT 字幕，支持背景音乐自动闪避（Ducking）与响度标准化。 |

### 1.3 非功能需求

* **确定性与零漂移**：批量高并发渲染下绝不掉帧，音画同步误差控制在单帧（约 33ms）以内。
* **防爆版容错**：通过前置字数校验与前端自适应排版双保险，杜绝 AI 话痨导致的文字溢出、元素遮挡。
* **成本与缓存控制**：支持按单页内容哈希（Hash）缓存 TTS 音频与配图，修改单页文案时不触发整条视频重新合成。

---

## 第二部分：整体设计

### 2.1 核心架构决策

1. **放弃自定义 Markdown DSL，采用强类型双阶段 JSON IR**：
在 AI 批量生产场景下，引入自定义 Markdown 方言会带来模型格式漂移、语法转义与解析器维护成本。改由 LLM 通过 Structured Outputs 直接输出 **Draft IR（草稿态 JSON）**，经水合升级为 **Final IR（渲染态 JSON）**，全链路单一数据源、零解析损耗。
2. **放弃无头浏览器实时录屏，采用 Remotion 逐帧渲染**：
实时录屏（Playwright + Slidev/Reveal）在服务器高并发下易掉帧导致音画漂移。Remotion 将视频抽象为纯函数 `UI = f(frame)`，通过无头 Chromium 逐帧截图并由 FFmpeg 独立混音封装，彻底解耦时间与算力，天然支持分布式切片渲染。
3. **预览与渲染同源**：
预检台直接复用 Remotion 的 React 场景组件（`@remotion/player`），配合轻量级虚拟水合器（Mock Hydrator）实现“预览所见即成片所得”。

### 2.2 端到端业务工作流

1. **大纲输入**：用户输入主题、大纲或参考文档，指定目标风格（`theme`）、音色（`voice`）与目标时长范围。
2. **脚本生成（LLM → Draft IR）**：大模型结合结构化 Schema 约束，生成不含任何时间轴参数的 `Draft IR`。
3. **静态校验与自愈（Validator Gate）**：Zod 校验引擎检查布局枚举、字数上限、槽位完整性及锚点引用；若不通过，将结构化报错自动回传 LLM 触发局部重写（最多重试 3 次）。
4. **预检与人工微调（Preview Console，可选跳过）**：
* 前端调用 `mockHydrate()` 按语速估算时间轴与占位图。
* 审校者通过 `<Thumbnail>` 分镜墙排查排版，或通过 `<Player>` 试播，在表单中直接修改 `Draft IR`。


5. **并行水合（Hydration → Final IR）**：
* **音频分支**：按页计算内容 Hash 查缓存；未命中则调用 TTS API 获取音频与词级时间戳，将语义锚点换算为精确帧号（`cues`）与字幕（`captions`）。
* **视觉分支**：并发执行文生图/图库检索/图表静态化，产出资源 URL。
* **合并**：将音频、帧数、视觉资源回填生成最终的 `Final IR`。


6. **逐帧渲染与后处理（Render & Mux）**：
* Remotion 读取 `Final IR` 并发渲染视频流，FFmpeg 混入背景音乐（人声区间自动压低音量）、统一响度至 -14 LUFS，输出 MP4 与 SRT。



### 2.3 系统技术架构分层

| 架构层级 | 核心模块 | 推荐技术栈 | 职责说明 |
| --- | --- | --- | --- |
| **接入与审校层** | 预检控制台 | React + `@remotion/player` + Mock Hydrator | 提供表单编辑、分镜墙（`<Thumbnail>`）与动态预览（`<Player>`），零 API 成本审校。 |
| **编排与校验层** | 脚本生成与门禁 | LLM (Structured Outputs) + Zod + BullMQ | 驱动大模型生成 Draft IR，执行编译期静态校验、自动重试与批量任务队列调度。 |
| **水合与缓存层** | 音频与资产水合 | Azure TTS / ElevenLabs / CosyVoice + WhisperX + S3/OSS + Redis | 并发合成语音与时间戳对齐、拉取/生成配图，基于单页 Content Hash 实现增量缓存。 |
| **渲染与后处理层** | 视觉引擎与封装 | Remotion (`@remotion/transitions`, `@remotion/paths`) + FFmpeg | 基于 `useCurrentFrame()` 逐帧渲染 React 组件，完成转场、手绘高亮、BGM 混音与封装。 |

---

## 第三部分：IR（中间表示）详细设计

### 3.1 设计原则

* **双阶段分离**：`Draft IR` 只描述**内容、语义与意图**（不含毫秒、帧数、URL）；`Final IR` 在其基础上注入**时间轴、精确帧号与静态资源地址**。
* **声明式布局**：IR 不包含任何 CSS 样式、像素坐标或动画贝塞尔曲线，所有视觉规范由前端 Theme 和场景组件接管。
* **事件队列扁平化**：`Final IR` 将旁白中的同步锚点抽离为独立的 `cues` 数组，前端组件只需判断 `frame >= cueFrame` 即可驱动所有动效。

### 3.2 收敛词表约束（Enums）

```typescript
// 1. 场景布局词表（收敛至 7 种高容错核心模板）
export type SceneType =
  | 'cover'      // 封面/章节页
  | 'statement'  // 核心金句/单观点居中放大
  | 'steps'      // 流程/分步列表
  | 'compare'    // 左右双栏对比
  | 'code'       // 代码块与逐行聚焦
  | 'metrics'    // 核心数据指标卡片
  | 'media';     // 左文右图/大图解说

// 2. 重点突出原语
export type MarkType =
  | 'highlight'  // 荧光笔涂抹 (scaleX)
  | 'underline'  // 手绘下划线 (@remotion/paths)
  | 'circle'     // 手绘圈出 (@remotion/paths)
  | 'zoom';      // 局部放大聚焦

// 3. 场景切换转场
export type TransitionType = 'none' | 'fade' | 'slide-left' | 'wipe';

```

### 3.3 Draft IR 详细结构（AI 输出与审校契约）

#### TypeScript Schema

```typescript
export interface DraftIR {
  schemaVersion: '1.0';
  meta: {
    title: string;
    theme: 'tech-dark' | 'clean-light' | 'editorial';
    fps: 30 | 60;
    width: number;  // 默认 1920
    height: number; // 默认 1080
    voice: string;  // TTS 音色标识
    bgmTrack?: string;
  };
  scenes: DraftScene[];
}

export interface DraftScene {
  id: string;                // 唯一场景 ID，如 "s1"
  type: SceneType;
  transition: TransitionType;
  content: SceneContent;     // 随 type 变化的结构化内容（见下方示例）
  assets?: AssetRequest[];   // 待水合的配图或图表需求
  /**
   * 旁白文本，支持三种内联控制标签：
   * - [show:targetId] 触发区块/条目显现
   * - [mark:targetId] 触发重点突出动效
   * - [pause:300ms]   显式停顿
   */
  narration: string;
}

export interface AssetRequest {
  id: string;                // 对应 content 中引用的资产 ID
  kind: 'ai-image' | 'stock-image' | 'mermaid';
  prompt: string;            // 生图提示词 / 检索词 / Mermaid 源码
}

export interface EmphasisMark {
  id: string;                // 供 narration 中的 [mark:id] 引用
  mark: MarkType;
}

```

#### Draft IR 单页示例（`compare` 场景）

```json
{
  "id": "s2",
  "type": "compare",
  "transition": "slide-left",
  "content": {
    "title": "单体架构 vs 微服务架构",
    "slots": {
      "left": {
        "id": "box_mono",
        "title": "单体架构",
        "items": [
          { "text": "开发与本地调试简单" },
          {
            "text": "模块强耦合，扩展困难",
            "emphasis": { "id": "k1", "mark": "underline" }
          }
        ]
      },
      "right": {
        "id": "box_micro",
        "title": "微服务架构",
        "items": [
          { "text": "服务边界清晰，独立部署" },
          {
            "text": "按需弹性伸缩",
            "emphasis": { "id": "k2", "mark": "highlight" }
          }
        ]
      }
    }
  },
  "narration": "[show:box_mono] 早期的单体架构虽然开发简单，但随着业务膨胀，[mark:k1] 模块强耦合会导致系统极难扩展。[pause:300ms] [show:box_micro] 而微服务架构通过拆分边界，让核心链路能够 [mark:k2] 按需弹性伸缩。"
}

```

### 3.4 Final IR 详细结构（Remotion 渲染契约）

`Final IR` 继承 `Draft IR` 的全部内容字段，并在根级别与场景级别注入水合结果：

#### 增量 TypeScript Schema

```typescript
export interface FinalIR extends Omit<DraftIR, 'scenes'> {
  meta: DraftIR['meta'] & {
    totalDurationInFrames: number;
    isMock?: boolean; // 标识是否为预览模式下的虚拟水合数据
  };
  scenes: FinalScene[];
}

export interface FinalScene extends DraftScene {
  contentHash: string;         // 用于增量缓存校验
  startFrame: number;          // 在整条视频中的全局起始帧
  durationInFrames: number;    // 音频帧数 + 尾部缓冲帧
  transitionDurationFrames: number; // 默认 15 帧 (0.5s)
  resolvedAssets?: Record<string, {
    url: string;               // 静态资源 URL（Mock 模式下为空，前端渲染 prompt 占位）
    width?: number;
    height?: number;
  }>;
  audio: {
    url: string | null;        // Mock 模式下为 null
    durationMs: number;
    tailPaddingFrames: number; // 默认 9~15 帧，避免切页仓促
    captions: CaptionSegment[];
  };
  cues: VisualCue[];           // 按 frame 升序排列的动效触发队列
}

export interface CaptionSegment {
  text: string;
  startFrame: number;          // 相对于当前场景的局部帧号
  endFrame: number;
}

export interface VisualCue {
  frame: number;               // 相对于当前场景的局部帧号
  action: 'show' | 'mark';
  targetId: string;
  style?: MarkType;            // action 为 mark 时必填
}

```

#### Final IR 水合增量示例（对应上述 `s2` 场景，30fps）

```json
{
  "id": "s2",
  "contentHash": "sha256:9f86d081...",
  "startFrame": 120,
  "durationInFrames": 240,
  "transitionDurationFrames": 15,
  "audio": {
    "url": "https://cdn.example.com/tts/s2_9f86d081.mp3",
    "durationMs": 7700,
    "tailPaddingFrames": 9,
    "captions": [
      { "text": "早期的单体架构虽然开发简单，但随着业务膨胀，模块强耦合会导致系统极难扩展。", "startFrame": 0, "endFrame": 126 },
      { "text": "而微服务架构通过拆分边界，让核心链路能够按需弹性伸缩。", "startFrame": 135, "endFrame": 231 }
    ]
  },
  "cues": [
    { "frame": 0,   "action": "show", "targetId": "box_mono" },
    { "frame": 75,  "action": "mark", "targetId": "k1", "style": "underline" },
    { "frame": 135, "action": "show", "targetId": "box_micro" },
    { "frame": 186, "action": "mark", "targetId": "k2", "style": "highlight" }
  ]
}

```

### 3.5 编译期静态校验规范（Validator Gate）

| 校验规则 | 具体约束 | 失败处理动作 |
| --- | --- | --- |
| **引用完整性** | `narration` 中所有 `[show:X]` 与 `[mark:Y]` 必须在当前场景的 `content` 中存在对应 `id`，且动作类型匹配 | 拦截并回传缺失的 ID 列表，令 LLM 补全或修正 |
| **防爆版字数锁** | 主标题小于 20 字；`compare` 单侧条目不超过 4 条且每条小于 25 字；`steps` 不超过 5 步 | 拦截并提示超长字段路径，令 LLM 精简文案或自动拆分为两页 |
| **旁白节奏锁** | 每页纯旁白字数需在 15~160 字之间（对应约 4~38 秒），防止无声黑屏或单页停留过久 | 拦截并要求补充说明或拆分场景 |
| **资产引用校验** | `media` 类场景必须在 `assets` 数组中声明对应的 `AssetRequest` 且 `prompt` 非空 | 拦截并要求补全配图描述 |

### 3.6 水合映射机制（真实水合 vs. 预览 Mock 水合）

* **真实水合（生产出片）**：
1. 正则剥离 `narration` 中的 `[show:...]`、`[mark:...]`，记录每个标签在**纯文本中的字符偏移量（charOffset）**，并将 `[pause:Xms]` 转为 TTS 的 SSML `<break time="Xms"/>` 标签。
2. 调用支持词级时间戳的 TTS API（或通过 WhisperX 强制对齐），获取每个字符/词语的精确 `startMs`。
3. 根据 `charOffset` 查表获取精确毫秒数，按 `Math.round((startMs / 1000) * fps)` 换算为 `cues[].frame`。
4. 场景总帧数 `durationInFrames = Math.ceil((audio.durationMs / 1000) * fps) + tailPaddingFrames`。


* **Mock 水合（预检控制台）**：
1. 剥离标签得到纯文本总字数 `N` 与显式停顿总时长 `P_ms`。
2. 按中文平均语速 `4.2 字/秒` 估算音频时长：`estMs = (N / 4.2) * 1000 + P_ms`。
3. 按标签的字符位置占比推算触发帧：`frame = Math.round((charOffset / N) * (estMs / 1000) * fps)`。
4. 设置 `meta.isMock = true`、`audio.url = null`，直接传入 `@remotion/player` 进行分镜墙与动态预览。