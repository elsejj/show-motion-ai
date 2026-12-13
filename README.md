# show-motion-ai (演动AI)

基于 **Bun + React 19 + Remotion 4 + FFmpeg + `bun:sqlite`** 构建的声明式自动化演示视频生成系统与三栏预检工作台。

## 环境要求

- [Bun](https://bun.com) `>= 1.2`（开发与验证使用 `1.4.5`）
- `ffmpeg` 与 `ffprobe`（需支持 `libx264`、`aac`、`sidechaincompress`、`loudnorm`）
- Chromium / Chrome（Remotion 会在首次渲染时自动就绪 `chrome-headless-shell`）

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
