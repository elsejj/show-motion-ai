# show-motion-ai (演动AI)

这是一个让AI将素材编译成PPT风格视频的工具, 你提供AI能阅读的素材, 它来归纳总结, 编写叙事逻辑, 撰写旁白, 编排动作(划重点, 突出, 切换等) 然后产出一份包含动作的分镜脚本, `show motion` 将这个脚本编译成视频, 其中的旁白通过TTS转成音频, 而动作触发时则进行动画, 音画同步的就如同一个真人在讲解.

看看效果, [由本工具制作的本项目讲解视频](https://www.bilibili.com/video/BV12QC2zKEPS/?share_source=copy_web&vd_source=09c1091f954651a0e1bfeb0427ff4659)


基于"单一语义源，多态交付" 的架构, 亦可生成

- 原生PPTX: 可编辑, 非高保真效果
- 图片PPTX: 不可编辑, 高保真效果, 可选择嵌入文本素材以便AI分析
- digest.md : 可供AI阅读, 存档的的素材
- handoff-bundle.zip: 更多的素材, 包括内容, 风格, 效果图等, 供其他工作流处理



## 注意事项

本项目依赖 [Remotion](https://www.remotion.dev/) 来进行视频渲染, 请阅读其[商用协议](https://www.remotion.dev/pricing) 来了解其你是否能使用.

本项目本身是  Apache License 2.0

## 环境要求

### 基础运行环境

- [Bun](https://bun.com) `>= 1.2`（开发与验证使用 `1.4.5`）
- `ffmpeg` 与 `ffprobe`（需支持 `libx264`、`aac`、`sidechaincompress`、`loudnorm`）
- Chromium / Chrome（Remotion 会在首次渲染时自动就绪 `chrome-headless-shell`）



### 全包模式

全包模式使用在本项目中配置的LLM, 生图, 语音合成来完成整个流水线, 好处是一次配置, 永久生效, 缺点是可能不能使用你的AI订阅.

全包模式的, 外部服务依赖（参考 [`.env.example`](./.env.example)）

除本地零密钥验证模式（将以下 `*_PROVIDER` 设为 `mock`）或仅导入现成 Draft IR 场景外，完整流程依赖以下外部服务：

- **LLM 服务**（大纲编排与脚本自愈；直接导入完整 Draft IR 可跳过）：
  - 默认 `LLM_PROVIDER=openai-compatible`（默认 `LLM_BASE_URL=https://api.openai.com/v1`、`LLM_MODEL=gpt-4.1-mini`），需配置 `LLM_API_KEY`（兼容任意 OpenAI 协议接口）；本地测试可设为 `mock`。
- **TTS 语音合成服务**（旁白配音与词级时间轴驱动）：
  - 默认 `TTS_PROVIDER=volcengine`（火山引擎豆包语音合成 3.0，默认 `TTS_BASE_URL=https://voice.cn-beijing.volces.com`、`TTS_MODEL_ID=doubao-seed-tts-3.0`），需配置 `TTS_API_KEY`（`TTS_USE_SESSION_ID=true`）。
  - 另支持 `gemini`（可复用 `GEMINI_API_KEY` 或 `TTS_API_KEY`）、`cosyvoice`（DashScope CosyVoice）以及 `mock`。
- **AI 生图服务**（仅当分镜包含 `ai-image` 素材时使用，可选）：
  - 默认 `IMAGE_PROVIDER=gemini-interactions`（Gemini Interactions API，默认 `IMAGE_MODEL=gemini-nano-banana-2.1`、`IMAGE_SIZE=2K`），需配置 `GEMINI_API_KEY`。
  - 另支持 `openai-compatible`（`IMAGE_BASE_URL` / `IMAGE_API_KEY`，未配置 Key 时回退 `LLM_API_KEY`）、`dashscope-wanx`（`IMAGE_BASE_URL` / `IMAGE_API_KEY`）以及 `mock`。
- **强制对齐服务（Forced Aligner，可选）**（仅当 TTS 未提供原生词级时间戳时作为兜底）：
  - 默认 `ALIGNER_PROVIDER=none`（关闭）。
  - 可选 `gemini-transcribe`（复用 `GEMINI_API_KEY`）或 `whisperx`（需配置自建 `ALIGNER_ENDPOINT`）。

### 服务模式

你在你的AI订阅的Agent中(如 Antigravity, WorkBuddy, 千问办公等), 应用[本项目技能](.agents/skills/show-motion-guide/SKILL.md), 你的订阅可能已经有了生图功能, 你可以同时使用它们.

技能的安装可参考命令
```
npx skills add elsejj/show-motion-ai
```

安装了 Skill 后, 告诉你的AI, 你的需要, 素材, 它会调用本项目的相关服务来直接生成视频.

服务模式仅需要依赖 TTS 服务

- **TTS 语音合成服务**（旁白配音与词级时间轴驱动）：
  - 默认 `TTS_PROVIDER=volcengine`（火山引擎豆包语音合成 3.0，默认 `TTS_BASE_URL=https://voice.cn-beijing.volces.com`、`TTS_MODEL_ID=doubao-seed-tts-3.0`），需配置 `TTS_API_KEY`（`TTS_USE_SESSION_ID=true`）。
  - 另支持 `gemini`（可复用 `GEMINI_API_KEY` 或 `TTS_API_KEY`）、`cosyvoice`（DashScope CosyVoice）以及 `mock`。

## 快速启动

1. 安装依赖：

```bash
bun install
```

2. 复制环境变量模板并配置所需的 LLM / TTS / 生图密钥（本地零密钥验证可直接将 `LLM_PROVIDER=mock`、`TTS_PROVIDER=mock`、`IMAGE_PROVIDER=mock`）：

```bash
cp .env.example .env
```

3. 启动 Web 三栏预检控制台与后台双池队列（默认监听 `http://localhost:23230`，若端口被占用则依次尝试至 `23240`）：

```bash
bun dev
# 或指定主工作目录与端口
bun run src/index.ts --workspace ./workspace --port 23230
```

## CLI 批量命令行

```bash
# 1. 从大纲生成并局部自愈 Draft IR
bun run src/cli/index.ts generate --input ./outline.md --theme tech-dark --out ./draft.json

# 2. 静态校验 Draft IR（退出码 0/1）
bun run src/cli/index.ts validate --input ./draft.json

# 3. 从 Draft IR 直接水合并渲染导出 1080p MP4 + SRT
bun run src/cli/index.ts render --input ./draft.json --out ./output/demo.mp4 --srt ./output/demo.srt --burn-captions

# 4. 批量处理大纲目录
bun run src/cli/index.ts batch --workspace ./workspace --dir ./tasks/ --concurrency-io 3

# 5. 重扫主工作目录重建 SQLite 索引 / 清理过期缓存
bun run src/cli/index.ts workspace reindex --workspace ./workspace
bun run src/cli/index.ts cache prune --days 30
```

## 类型检查、测试与构建

```bash
bun check        # TypeScript 静态检查
bun test         # 全部单元测试、API/集成测试与 42 帧视觉防爆版回归测试
bun run build    # 构建生产前端产物至 dist/
```


## 链接

- [Antigravity](https://antigravity.google/)
- [Remotion](https://remotion.dev)
- [Bun](https://bun.com/)
- [React](https://react.dev)
- [Tailwind CSS](https://tailwindcss.com)
- [LinuxDo](https://linux.do/)

