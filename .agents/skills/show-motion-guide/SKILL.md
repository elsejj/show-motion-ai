---
name: show-motion-guide
description: >-
  Author, validate, and import show motion script (演动脚本) v1.0 JSON files for show-motion-ai (演动AI)
  so any AI assistant or external app can compile outlines, docs, or code directly into
  importable show motion script files covering all 11 scene templates, narration sync tags,
  length budgets, Doubao 3.0 voices, local service discovery (ports 23230-23240), schema
  validation API, and direct project creation API.
---

# show motion script (演动脚本) v1.0 Authoring Guide

Use this skill whenever generating, converting, validating, or directly creating projects from a **show motion script (演动脚本)** JSON file (`*.show-motion.json` / `*.script.json`) for **show-motion-ai (演动AI)** — including from external AI apps, CLI pipelines, or agent workflows via HTTP API or the "新建演示视频项目" import flow.

> **Important Notes**
> - **Target Is a PPT-Style Video, Not a PPT Deck**: The goal of this tool is to generate a narrated, motion-driven **PPT-style video** (`MP4` + `SRT`), not a static PPT presentation itself. Author for spoken narrative flow, progressive `[show:...]` / `[mark:...]` timing, transitions, and visual pacing rather than cramming static slide content.
> - **Hydration Is Expensive — No Agent Sync Verification Needed**: Hydration (`hydrate` / `hydrate_scene`) is costly (TTS audio synthesis, word-level alignment, and AI image generation). The system deterministically guarantees audio-visual cue and action synchronization once hydrated—**agents do not need to verify audio-visual sync**. Complete script validation and visual/motion previews in mock mode first, hydrate only when ready to render (use `onlyFailed: true` if retrying), and skip redundant post-hydration sync checks.
> - **Generating an MP4 can be time-consuming**. Do not generate one unless the user explicitly requests direct MP4 generation; after creating the project, simply inform the user that it is ready for review.

## 1. Top-Level Structure (Strict Schema)

Every **show motion script (演动脚本)** document is a strict JSON object with **no extra/unknown properties** (`additionalProperties: false` on every object):

```json
{
  "schemaVersion": "1.0",
  "meta": { ... },
  "scenes": [ ... ]
}
```

- `schemaVersion`: must be `"1.0"`.
- `scenes`: array of **1 to 40** scene objects. Every `scene.id` must be globally unique.
- **Identifier rule (`ID_PATTERN`)**: all IDs (`scene.id`, `badgeId`, `statement.id`, `step.id`, `compare` column/item `id`, `highlight.id`, `card.id`, `milestone.id`, `point.id`, `chart` series/data/insight `id`, `table` column/row/highlight `id`, `emphasis.id`, `asset.id`) MUST match:
  `/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/`
- **Per-scene ID uniqueness**: every declared element ID and `emphasis.id` inside a single scene must be unique within that scene.

## 2. `meta` Configuration (`ProjectMeta`)

| Field | Type / Values | Required | Notes |
|---|---|---|---|
| `title` | `string` (min 1) | Yes | Project title |
| `theme` | `"tech-dark"` \| `"clean-light"` \| `"editorial"` | Yes | Visual design tokens |
| `fps` | `30` \| `60` | Yes | Frame rate (`30` recommended) |
| `width` | integer `320..3840` | Yes | `1920` (16:9) or `1080` (9:16) |
| `height` | integer `320..3840` | Yes | `1080` (16:9) or `1920` (9:16) |
| `language` | `"zh"` \| `"en"` \| `"mixed"` | Yes | TTS language code (`"zh"` for Chinese, `"en"` for English, `"mixed"` for auto) |
| `voice` | `string` (min 1) | Yes | Default: `"multi_male_taocheng_v3_uranus_bigtts"` (see `references/examples.md`) |
| `voices` | `Record<speakerId, SpeakerVoiceConfig>` | No | Multi-speaker podcast voice map (`{ voice, name?, speechRate?, voiceInstructions?, accentColor? }`) referenced via `[say:<speakerId>]` |
| `speechRate` | number `0.8..1.3` | No | Default `1.0` |
| `voiceInstructions` | `string[]` | No | Style instructions passed to TTS 3.0 (e.g. `["专业沉稳"]`) |
| `pronunciationDict` | `string[]` | No | Entries formatted `"词组/注音"` (e.g. `["重新/(chong2)新", "调参/(tiao2)参"]`; avoid single-char global overrides which trigger `W_PRONUNCIATION_SINGLE_CHAR` and may mispronounce homographs; applies to Doubao 3.0 TTS) |
| `bgmTrack` | `string` | No | `"ambient-tech.mp3"`, `"tense-pulse.mp3"`, `"epic-rise.mp3"`, `"Ravel-Bolero.mp3"`, or omit for no BGM |
| `bgmVolumeDb` | number `-36..-6` | No | Default `-18` |
| `sfxEnabled` | `boolean` | No | Enable/disable UI reveal & transition SFX (default `true`) |
| `sfxVolumeDb` | number `-36..-6` | No | SFX gain in dB (default `-20`) |
| `burnCaptions` | `boolean` | Yes | `false` for soft `.srt` only, `true` to burn hard subtitles |
| `showChapterBar` | `boolean` | No | Global top chapter progress bar (`undefined` = auto when `>= 2` chapters exist) |
| `targetTotalDurationSec` | number `5..3600` | No | Optional total duration budget in seconds for pre-hydration pacing warnings |
| `brandKit` | `BrandKitConfig` | No | Custom palette (`primaryColor`, `secondaryColor`, `canvasColor`), `financeColorScheme` (`"intl"` \| `"cn"` for A-share red-up/green-down), `logoUrl`/`logoPath`/`logoUploadId`, `logoPosition`, `logoOpacity`, `hideLogoOnCover`, `imageStylePrefix`, `fontPreset` |

## 3. Weighted Length Formula & Budgets

All text budgets use **weighted length** (NOT character count):
- ASCII character (`codePoint <= 0x7F`): **0.5**
- Non-ASCII / CJK character (`codePoint > 0x7F`): **1.0**
- Total = `Math.ceil(sum)`

Example: `"AI 架构"` = `0.5 + 0.5 + 0.5 + 1 + 1` = `3.5` -> **`4`**.

## 4. Narration & Timing Tag Rules

`scene.narration` drives TTS synthesis, subtitle segmentation, and visual cue timing:

1. **Allowed inline tags ONLY** (any other `[...]` triggers `E_NARRATION_SYNTAX`):
   - `[show:<id>]` — reveals an element when the speaker reaches that word.
   - `[mark:<id>]` — triggers an emphasis animation (`highlight`, `underline`, `circle`, `zoom`).
   - `[pause:<ms>ms]` — inserts silence; `<ms>` MUST be an integer in **`100..3000`**.
   - `[say:<speakerId>]` — switches podcast speaker mid-scene (references keys declared in `meta.voices`; automatically inserts a natural `180ms` turn pause when switching speakers).
2. **Spoken text pace (`E_NARRATION_PACE`)**:
   - Default rule: after stripping all tags, clean spoken text weighted length MUST be in **`[15, 160]`** (deep-dive `media`, `chart`, and `table` scenes allow up to **`240`**; multi-speaker dialogue scenes with `>= 2` speakers allow up to **`300`**).
   - **Keynote short-phrase / silent-hold bypass**: if the scene specifies explicit timing (`minDurationMs >= 500`, `holdAfterMs > 0`, or `[pause:>=500ms]`), short spoken lines (`< 15`, or even `0` spoken chars with cue/pause tags) are valid (max `160` / `240` / `300` still applies).
3. **Strict show vs. mark separation (`E_REF_INTEGRITY`)**:
   - `[show:<id>]` may ONLY reference **showable IDs**: `cover.content.badgeId`, `statement.content.statement.id`, `steps[].id`, `compare.slots.left.id`, `compare.slots.right.id`, `compare item.id`, `code.highlights[].id`, `code.points[].id`, `metrics.cards[].id`, `media.content.points[].id`, `chart.series[].id`, `chart.data[].id`, `chart.insights[].id`, `table.columns[].id`, `table.rows[].id`, `cards.cards[].id`, `timeline.milestones[].id`.
   - For `steps`, `cards`, `timeline`, and `metrics` scenes with `>= 3` items, omitting all `[show:...]` cues triggers `W_MISSING_REVEAL_CUES` (all cards appear on frame 0).
   - `[mark:<id>]` may ONLY reference **`emphasis.id`**, **`code.highlights[].id`**, or **`table.highlights[].id`** (`code.highlights[].id` is valid for both `[show:id]` and `[mark:id]`; `table.highlights[].id` is for `[mark:id]` only).
   - Never pass an `emphasis.id` to `[show:...]` and never pass a non-highlight element ID to `[mark:...]`.
4. **Emphasis substring rule (`E_EMPHASIS_TARGET`)**: if `emphasis.targetText` is set, that exact substring MUST exist inside the host text (`statement.text`, `step.title + " " + step.description`, `compare item.text + value + valueNote`, `code.highlights[].label + description`, `code.points[].title + text`, `metrics card.label + value + delta + caption`, `media.points[].title + text`, `chart.data[].label + annotation`, `chart.insights[].label + value`, `cards[].title + description + metric`, or `timeline.milestones[].timeLabel + title + description`).

## 5. Scene Templates & Field Budgets

Every scene shares common top-level fields:
- `id`: unique scene ID (`ID_PATTERN`)
- `chapter?`: optional chapter label (`<= 14` weighted) grouped into the global top chapter progress bar
- `type`: `"cover" | "statement" | "steps" | "compare" | "code" | "metrics" | "media" | "chart" | "table" | "cards" | "timeline"`
- `transition`: `"none" | "fade" | "slide-left" | "slide-up" | "wipe" | "iris" | "clock-wipe"`
- `narration`: string obeying section 4
- `voice?`: optional per-scene TTS voice override
- `speechRate?`: number `0.8..1.3` (optional per-scene speech rate override)
- `voiceInstructions?`: `string[]` (optional per-scene TTS style instructions override)
- `bgmTrack?`: `string` (optional per-scene/per-act BGM switch; inherits previous scene when omitted; `"none"` explicitly mutes; consecutive acts crossfade automatically in FFmpeg)
- `bgmVolumeDb?`: number `-36..-6` (optional per-scene BGM volume override)
- `holdAfterMs?`: integer `0..15000` (extra silent visual hold after speech ends)
- `minDurationMs?`: integer `500..30000` (minimum total scene duration in milliseconds)
- `targetDurationMs?`: integer `500..60000` (soft target scene duration budget in ms)
- `maxDurationMs?`: integer `500..60000` (max scene duration budget in ms)
- `assets?`: array of `AssetRequest` (required when `type === "media"`)
- `notes?`: optional speaker/author note

### Scene `content` Specs

1. **`cover`**
   - `title` (<= 20), `titleAccent?` (<= 18, gradient second line), `subtitle?` (<= 40), `eyebrow?` (<= 16), `badge?` (<= 20, top pill), `author?`, `event?` (<= 24), `date?` (<= 16), `highlights?` (`0..2` items: `{ label (<= 14), value (<= 14) }`), `badgeId?` (showable ID), `assetId?` (optional visual asset ID in `scene.assets[]`), `heroLayout?` (`"rings" | "split-media" | "bg-scrim"`)
2. **`statement`**
   - `sectionLabel?` (<= 20, top chrome label), `eyebrow?` (<= 18), `variant?`: `"default" | "section-divider"` (lightweight chapter divider card), `statement`: `{ id, text (<= 45), accentText? (<= 24, gradient substring), emphasis? }`, `detail?` (<= 55), `attribution?` (<= 30)
3. **`steps`**
   - `badge?` (<= 16), `title` (<= 20), `subtitle?` (<= 42), `summary?`: `{ label (<= 14), value (<= 18) }`, `layout?`: `"vertical" | "horizontal"` (up to 5 horizontal cards when `"horizontal"` is set; default auto-switches to vertical at 5)
   - `steps` (**1..5** items): `{ id, label?, tag? (<= 12), title (<= 16), description? (<= 32), metricLabel? (<= 14), metricValue? (<= 14), highlighted?, emphasis? }`
4. **`compare`**
   - `badge?` (<= 16), `title` (<= 20), `subtitle?` (<= 42), `slots`: `{ left: Column, right: Column }`
   - `Column`: `{ id, eyebrow? (<= 20), title (<= 14), badge? (<= 14), tone?: "neutral" | "positive" | "negative", items (0..4): [{ id?, text (<= 25), value? (<= 18), valueNote? (<= 14), emphasis? }], summary? (<= 36) }`
5. **`code`**
   - `badge?` (<= 16), `title` (<= 20), `subtitle?` (<= 42), `language`: `"typescript" | "javascript" | "python" | "go" | "rust" | "sql" | "bash" | "json" | "yaml"`, `filename?`
   - `code`: max **16 lines**, max **72 chars per line**
   - `highlights`: `[{ id, lines: [startLine, endLine], tag? (<= 16), metric? (<= 14), label? (<= 24), description? (<= 52), emphasis? }]` (`1 <= startLine <= endLine <= lineCount`)
   - `points?` (**0..5** side/bottom callout points without requiring line ranges): `[{ id, badge? (<= 4), title? (<= 18), text (<= 36), emphasis? }]`
   - `footerNote?`: `{ label (<= 20), value (<= 16) }`
6. **`metrics`**
   - `badge?` (<= 16), `title` (<= 20), `subtitle?` (<= 42)
   - `cards` (**2..4** items): `[{ id, eyebrow? (<= 18), label (<= 14), value (<= 12), unit? (<= 8), delta?, trend?: "up" | "down" | "flat", accent?: "primary" | "secondary" | "positive" | "negative", highlighted?, animateValue?: boolean (default true count-up), caption? (<= 24), emphasis? }]`
   - `contextItems?` (**0..4** items): `[{ label (<= 14), value (<= 24) }]`
7. **`media`**
   - `badge?` (<= 16), `title` (<= 20), `titleAccent?` (<= 16), `subtitle?` (<= 48), `layout`: `"split-left-text" | "split-right-text" | "hero-media" | "dual-media"`, `assetId` (must match an entry in `scene.assets[]`), `caption?` (<= 28), `captionTag?` (<= 24), `secondaryAssetId?` (required for `"dual-media"`), `secondaryCaption?` (<= 28), `secondaryCaptionTag?` (<= 24)
   - `points` (**0..6** items): `[{ id, badge? (<= 4), title? (<= 18), text (<= 26), emphasis?, regionZoom? }]`
   - `scene.assets[]`: `[{ id, kind: "ai-image" | "mermaid" | "local-upload", prompt, aspectRatio?: "16:9" | "4:3" | "1:1" | "9:16", fit?: "cover" | "contain", uploadId?, path?, fallbackText? }]`
     - For `"ai-image"` or `"mermaid"`, `prompt` MUST be non-empty (`mermaid` uses valid Mermaid syntax such as `flowchart LR\n A --> B`). For 16:9 `media` panels, prefer `flowchart LR` over tall `flowchart TD` and keep Chinese node labels concise (`<= 6–8` chars) to avoid awkward line-wrapping.
     - For `"local-upload"`, provide either `uploadId` (from `/api/projects/:id/uploads`) OR `path` (a project-relative path inside `assets/`, e.g. `"assets/diagram.png"` or `"./assets/diagram.png"`, with no `..` traversal). Set `fit: "contain"` for diagrams/screenshots so edges are never cropped.
8. **`chart`**
   - `badge?` (<= 16), `title` (<= 20), `subtitle?` (<= 42), `chartType`: `"bar" | "line" | "pie" | "funnel" | "diverging-bar" | "combo"`, `scaleType?`: `"linear" | "log"` (`bar`/`line`/`combo` left axis; requires `> 0`), `secondaryScaleType?`: `"linear" | "log"` (`combo` right axis), `valueFormat?`: `"auto" | "raw" | "compact" | "percent" | "wan" | "yi"`, `secondaryValueFormat?` (`combo` right axis), `referenceLine?`: `{ value: number, label? (<= 18), tone?: "primary" | "secondary" | "positive" | "negative", yAxis?: "left" | "right" }`, `colorBySign?: boolean` (single-series `bar` and `diverging-bar`), `drawDurationMs?`: integer `300..30000` (controls progressive line drawing speed), `unit?` (<= 8), `secondaryUnit?` (<= 8, `combo`), `sourceNote?` (<= 24)
   - `series` (**1..3** for `bar`/`line`, **1..2** for `diverging-bar`, **2..3** for `combo`, **1** for `pie`/`funnel`): `[{ id, name (<= 14), tone?: "primary" | "secondary" | "positive" | "negative", renderAs?: "bar" | "line" (combo), yAxis?: "left" | "right" (combo) }]`
   - `data` (**2..15** for `bar`/`diverging-bar`, **2..24** for `combo`, **2..250** for `line`, **2..6** for `pie`, **3..6** for `funnel`): `[{ id, label (<= 12), values: number[] (length === series.length), annotation? (<= 14), highlighted?, emphasis? }]`
   - `events?` (**0..8**, for `bar`/`line`/`combo`): `[{ id, index (0..data.length-1), label (<= 16), tone?: "primary" | "secondary" | "positive" | "negative", sfx? }]` (mark-only IDs triggerable via `[mark:eventId]`)
   - `insights?` (**0..2**): `[{ id, label (<= 14), value (<= 16), emphasis? }]`
9. **`table`**
   - `badge?` (<= 16), `title` (<= 20), `subtitle?` (<= 42), `highlightFirstColumn?` (`boolean`, default `true`), `sourceNote?` (<= 24)
   - `columns` (**2..6** items): `[{ id, label (<= 14), align?: "left" | "center" | "right" }]`
   - `rows` (**2..8** items): `[{ id, cells: string[] (length === columns.length, each cell <= 18) }]`
   - `highlights`: `[{ id, scope: "cell" | "row" | "column", rowId? (required for cell/row, omitted for column), colId? (required for cell/column, omitted for row), tone?: "primary" | "secondary" | "positive" | "negative", tag? (<= 14), label? (<= 20), note? (<= 28), sfx?: "pop" | "tick" | "zoom" | "impact" | "none" }]`
   - Narration triggers `[show:colId]` / `[show:rowId]` to reveal columns/rows and `[mark:highlightId]` to spotlight the targeted cell, row, or column.
10. **`cards`**
   - `badge?` (<= 16), `title` (<= 20), `subtitle?` (<= 42), `columns?`: `2 | 3`, `footerNote?`: `{ label (<= 20), value (<= 24) }`
   - `cards` (**2..6** items): `[{ id, badge? (<= 6), tag? (<= 14), title (<= 18), description (<= 42), metric? (<= 16), tone?: "primary" | "secondary" | "positive" | "negative", highlighted?, emphasis? }]`
11. **`timeline`**
   - `badge?` (<= 16), `title` (<= 20), `subtitle?` (<= 42), `orientation?`: `"horizontal" | "vertical"`, `summary?`: `{ label (<= 16), value (<= 18) }`
   - `milestones` (**2..6** items): `[{ id, timeLabel (<= 14), tag? (<= 14), title (<= 16), description? (<= 36), status?: "done" | "active" | "upcoming", highlighted?, emphasis? }]`

## 6. Authoring Workflow for External AI Apps

1. **Plan 5–10 scenes** starting with `cover`, alternating visual rhythm (`statement`, `steps`, `compare`, `code`, `metrics`, `media`, `chart`, `table`, `cards`, `timeline`).
2. **Choose `meta.voice` and `meta.language`** consistently (default `"zh"` + `"multi_male_taocheng_v3_uranus_bigtts"`, or pick an English voice from `references/examples.md` for English decks).
3. **Write concise slide copy first**, checking weighted lengths against the budgets above.
4. **Write `narration` with natural pacing** (15–160 weighted length per scene) and bind `[show:...]` / `[mark:...]` tags only to IDs declared in that scene.
5. **Verify before outputting**:
   - No extra properties outside the schema.
   - All `emphasis.targetText` values appear verbatim in their host text.
   - All `media` scenes declare matching `assets[].id === content.assetId`.
   - When a local show-motion-ai service is running, validate via `POST /api/validate` and create the project directly via `POST /api/projects` (or output raw JSON / save as `.show-motion.json` for manual import).

## 7. Local Service Discovery & HTTP API

External tools and AI assistants can discover a running **show-motion-ai (演动AI)** server, validate scripts against the authoritative schema + semantic rules, and create projects directly over HTTP.

### 7.1 Service Address & Discovery (`23230`–`23240`)

- **Default listen address**: `http://127.0.0.1:23230` (`localhost:23230`).
- **Port fallback**: If `23230` is already occupied on startup, the server automatically tries ports sequentially up to `23240` (`23230`, `23231`, …, `23240`).
- **Health check discovery**: Probe `GET http://127.0.0.1:<port>/api/health` across `23230..23240` (no authentication required):

```json
{
  "ok": true,
  "name": "show-motion, v0.1.0",
  "ffmpeg": true,
  "ffmpegVersion": "...",
  "workspaceDir": "/abs/path/to/workspace",
  "providers": {
    "llm": "...",
    "tts": "...",
    "aligner": "...",
    "image": "..."
  }
}
```

Identify the service by checking `ok === true` and `typeof name === "string" && name.startsWith("show-motion, v")`.
If the server has `API_AUTH_TOKEN` configured, include `Authorization: Bearer <token>` on API calls other than `/api/health`.

### 7.2 Validate Show Motion Schema (`POST /api/validate`)

Validates a complete show motion script (`DraftIR`) against both strict JSON Schema (`E_SCHEMA`) and all semantic, weighted-length budget, narration tag, emphasis substring, and asset reference rules (`E_OVERFLOW_*`, `E_NARRATION_*`, `E_REF_INTEGRITY`, `E_EMPHASIS_TARGET`, `E_ASSET_REF`).

- **Endpoint**: `POST /api/validate`
- **Headers**: `Content-Type: application/json`
- **Body**: Pass the raw show motion script JSON directly (`{ "schemaVersion": "1.0", "meta": { ... }, "scenes": [ ... ] }`), or wrapped as `{ "draftIR": <show-motion-script> }`.
- **Response (`200 OK`)**:

```json
{
  "valid": true,
  "issues": [],
  "warnings": [],
  "estimate": {
    "totalDurationSec": 42.5,
    "sceneCount": 7,
    "scenes": [ ... ]
  }
}
```

When `valid` is `false`, `issues` contains structured entries `{ code, sceneIndex?, sceneId?, fieldPath, message, currentValue?, limit?, actual? }`. Non-blocking pacing, cue-coverage, and pronunciation warnings (`W_*`) are returned in `warnings` (and `estimate` is included whenever the JSON passes structural schema parsing). Returns `400 Bad Request` only if the request body is not valid JSON.

### 7.3 Create Project from Schema or ZIP (`POST /api/projects`)

Creates a project directly in the workspace from a show motion script (`DraftIR`) or a self-contained ZIP bundle containing `draft.ir.json` and `assets/`, bypassing LLM script generation.

- **Endpoint**: `POST /api/projects`
- **Option A — JSON (`Content-Type: application/json`)**:
  - Wrapper object: `{ "title"?: string, "slug"?: string, "sourceInput"?: string, "draftIR": <show-motion-script> }` (`title` defaults to `draftIR.meta.title` when omitted)
  - Raw script directly: `<show-motion-script>` (`meta.title` is used as the project title)
- **Option B — ZIP Archive (`multipart/form-data` with field `file`/`zip`/`archive`, or raw `Content-Type: application/zip`)**:
  - ZIP layout matches the project directory (either at archive root or inside a single top-level folder):
    - `draft.ir.json` (required): show motion script JSON. Local images can be referenced with `"kind": "local-upload"` and relative `"path": "assets/<filename>"` (for example `"assets/diagram.png"`).
    - `assets/` (optional): image files (`.png`, `.jpg`, `.jpeg`, `.webp`, `.svg`, `<= 10 MB` each) preserved at `projects/<slug>/assets/...`.
    - `source.md` (optional): source Markdown outline.
  - Optional `title`, `slug`, `sourceInput` may be passed as `multipart/form-data` text fields (or query parameters for raw `application/zip`).
- **Response (`201 Created`)**:

```json
{
  "project": {
    "id": "proj_...",
    "slug": "...",
    "title": "...",
    "status": "ready_for_review"
  },
  "draftIR": { ... },
  "validation": {
    "valid": true,
    "issues": []
  },
  "assets": ["assets/diagram.png"]
}
```

- `assets` is included when image files are extracted from a ZIP upload.
- `assetWarnings` is included if any `local-upload` asset points to a missing file or unknown `uploadId`.
- If an explicit `slug` already exists on disk or in SQLite, `POST /api/projects` fails fast with **`409 Conflict`** (`code: "E_SLUG_CONFLICT"`).
- `project.status` is `"ready_for_review"` when `validation.valid === true`, or `"validation_failed"` when issues exist (the project is still created so issues can be fixed).

### 7.4 Visual Still, Clip & Filmstrip Preview, Quality Headers, and Player Deep Links

External agents and tools can inspect static layout, transitions (`iris`, `clock-wipe`, `wipe`, `slide-*`), and `spring()` motion timing without waiting for TTS synthesis or full 1080p rendering:

- **Default quality & overflow headers on all preview responses (`png`, `sheet`, `mp4`, `gif`, `filmstrip`)**:
  - Layout overflow detection (`checkOverflow=true`) is **enabled by default** across all formats (pass `checkOverflow=false` to skip).
  - Inspect headers with `curl -D - -o preview.png ...` (or use `format=json` for structured `layoutWarnings` / `assetWarnings`):
    - `X-Layout-Overflow-Count`: `"0"` or total overflow findings (included on both single-scene PNGs and whole-deck Contact Sheets; overflowing Contact Sheet tiles also display `[!OVERFLOW:N]` in the tile header).
    - `X-Layout-Warnings`: present whenever overflow count `> 0`, containing an ASCII-safe truncated summary (`#idx sceneId:kind("snippet")(+Npx)`).
    - `X-Asset-Warnings-Count` / `X-Asset-Warnings`: degraded/missing asset count and summary.
    - `X-Player-Url`: relative deep link directly into the interactive `LivePlayerPane` (for project-scoped previews).
- **`frameMode` values** (for `png` / `sheet` / `json`; invalid values return `400`):
  - `"end"` (default): settled final frame before tail padding / outgoing transition
  - `"start"`: frame `0`
  - `"mid"`: ~55% through the scene
  - `"afterReveal:<k>"`: settled frame (~0.4s) after the `k`-th (0-based) `[show:...]`/`[mark:...]` cue and before the next cue
  - `"pct:<0..100>"` or `"progress:<0..1>"`: proportional frame inside the active window (including `minDurationMs`/`holdAfterMs` holds)
- **Dynamic motion & transition preview (`format`: `"mp4"` | `"gif"` | `"filmstrip"`)**:
  - Works in **mock or real** hydration state on `POST /api/preview`, `GET/POST /api/projects/:id/preview`, and `GET/POST /api/projects/:id/scenes/:sceneId/preview`:
  - **`clipScope`**:
    - `"scene"` (default): full single-scene animation window.
    - `"transition"` / `"transition:in"` / `"transition:out"`: renders the 2-scene boundary (~0.5s before + transition + ~0.5s after) to verify `iris`, `clock-wipe`, `wipe`, or `slide-*` transitions in seconds.
    - `"cue:<k>"`: renders ~0.2s before to ~0.9s after the `k`-th `[show]`/`[mark]` cue to verify `spring()` settling.
    - Optional explicit `startFrame` & `endFrame` override the clip window.
  - **Clip tuning params**: `width` / `thumbWidth` (default `640` for `mp4`/`gif`, `360` for `filmstrip`), `clipFps` / `fps` (default `~15`) or `everyNthFrame`, `crf` (default `30`, range `18..40`), `filmstripFrames` (default `9`, range `2..16`), `columns` (default `3` for filmstrip).
  - Use `format=mp4` (compact low-bitrate H.264) for video-capable agents/tools, or `format=filmstrip` (tiled PNG sequence with `#f<frame> (+<t>s)` labels) for image-only vision agents.
- **Stateless Draft Preview**: `POST /api/preview`
  - Single scene / clip: `{ "draftIR": <show-motion-script>, "sceneId"?: string, "sceneIndex"?: number, "frameMode"?: ..., "frame"?: number, "clipScope"?: ..., "showCaptions"?: boolean, "format"?: "png" | "json" | "mp4" | "gif" | "filmstrip", "projectId"?: string }`.
  - Whole-deck contact sheet (`all: true`): returns a tiled Contact Sheet PNG (`format: "sheet"`, default) or `{ scenes: [{ sceneId, sceneIndex, type, durationSec, imageBase64, layoutWarnings, ... }] }` (`format: "json"`), with optional `thumbWidth` (default `480`) and `columns` (default `min(4, sceneCount)`).
  - Unhydrated mock placeholders display `asset.fallbackText` (or a neutral placeholder), never raw `ai-image` prompts.
- **Project Whole-Deck Preview**: `GET` or `POST /api/projects/:id/preview`
  - Query or JSON body params: `frameMode`, `frame`, `clipScope`, `sceneId`, `sceneIndex`, `showCaptions`, `hydrated` (`"auto"` | `"mock"`), `thumbWidth` / `width`, `columns`, `format` (`"sheet"` default | `"json"` | `"mp4"` | `"gif"` | `"filmstrip"`), `checkOverflow` (`true` default). `POST` also accepts `{ "draftIR": <DraftIR> }`.
- **Project Single-Scene Preview**: `GET` or `POST /api/projects/:id/scenes/:sceneId/preview`
  - Query or JSON body params: `frameMode`, `frame`, `clipScope`, `startFrame`, `endFrame`, `showCaptions` / `captions`, `hydrated` (`"auto"` default uses real hydrated assets if current + resolves local uploads, or `"mock"`), `format` (`"png"` | `"json"` | `"mp4"` | `"gif"` | `"filmstrip"`), `checkOverflow` (`true` default).
  - `POST` also accepts `{ "scene": <DraftScene> }` or `{ "draftIR": <DraftIR> }` to preview candidate edits in the project's asset/brandKit context before saving.
- **Player Deep Link URL** (for human review or browser-capable agents):
  - Open `http://127.0.0.1:<port>/?project=<idOrSlug>&scene=<sceneId>&mode=scene|deck&frame=<n>&captions=1|0&autoplay=1&bare=1` (`bare=1` opens the clean full-bleed `LivePlayerPane` stage without sidebars).

### 7.5 Project-Level Inspection, Modification & Fail-Fast Hydration/Render

Agents have full parity with the Web Workbench for inspecting and editing projects:

- **Inspect**:
  - `GET /api/projects/:id` → `{ project, sourceMarkdown, draftIR, hydratedScenes, finalIR, localPreviewMap, jobs, validationIssues }` (note: `jobs` is sorted newest-first, each entry has `{ id, project_id, batch_id, pool, type, payload_json, status, progress, stage_message, error_message, details_json?, created_at, updated_at }`)
  - `GET /api/projects/:id/scenes/:sceneId`, `GET /api/projects/:id/assets`, `GET /api/projects/:id/uploads`, `GET /api/projects/:id/files`
- **Modify**:
  - `PATCH /api/projects/:id/draft` (replace full `draftIR`) → `{ draftIR, valid, issues, sceneHashes, status, localPreviewMap, assetWarnings? }`
  - `PATCH /api/projects/:id/meta` (update `meta` fields such as `width`, `height`, `theme`, `voice`, `sfxEnabled`, `brandKit`) → `{ meta, valid, issues, sceneHashes, status, localPreviewMap, assetWarnings? }`
  - `PATCH /api/projects/:id/scenes/:sceneId` → `{ scene, sceneIndex, valid, issues, sceneHashes, status, localPreviewMap, assetWarnings? }`
  - `POST /api/projects/:id/scenes` (`201 Created`) → `{ scene, sceneIndex, totalScenes, valid, issues, sceneHashes, status, assetWarnings? }`
  - `DELETE /api/projects/:id/scenes/:sceneId` → `{ deletedSceneId, totalScenes, valid, issues, sceneHashes, status }`
  - `POST /api/projects/:id/uploads` (upload local image/video)
- **Async Job Protocol & Project State Machine**:
  - Long-running endpoints return **`202 Accepted`** with `{ "jobId": "..." }`:
    - `POST /api/projects/:id/generate`
    - `POST /api/projects/:id/hydrate` (`{ "onlyFailed"?: boolean, "sceneIds"?: string[], "forceRefresh"?: boolean, "autoRender"?: boolean, "allowDegraded"?: boolean }`)
    - `POST /api/projects/:id/scenes/:sceneId/hydrate` (async `202` by default; pass `?sync=true` or `{ "sync": true }` for synchronous `200 OK`)
    - `POST /api/projects/:id/render` (`{ "allowDegraded"?: boolean }`)
  - **Poll job status**: `GET /api/jobs/:jobId` → `{ id, project_id, batch_id, pool, type, status, progress, stage_message, error_message, details?, created_at, updated_at }` where `status` is `"queued" | "running" | "succeeded" | "failed" | "cancelled"` and `progress` is `0..100`. Cancel via `POST /api/jobs/:jobId/cancel` or stream live updates via `GET /api/events` (SSE).
  - **Project `status` state machine**: `draft` → `generating` → `validation_failed` | `ready_for_review` → `hydrating` → `hydrated` → `rendering` → `completed` (or `failed`).
  - Full hydration (`hydrate`) and rendering (`render`) **fail-fast** by default if any scene asset has `status: "degraded"` (missing `local-upload` file, failed `ai-image`, or empty `mermaid`). Pass `{ "allowDegraded": true }` only if you explicitly want to render fallback placeholder cards.
- **Estimate, Semantic Check & Derive**:
  - `GET /api/projects/:id/estimate` → `{ valid, issues, warnings, estimate }` (pre-hydration duration, spoken chars, AI image count, cache hits, pacing/cue/pronunciation warnings)
  - `POST /api/validate/semantic` & `POST /api/projects/:id/semantic-check` (deterministic + LLM narration-visual alignment check)
  - `POST /api/projects/:id/derive` (`{ "mode": "portrait" | "teaser", "targetDurationSec"?: 15, "portrait"?: boolean }` to clone an independent 9:16 or teaser project) → `201 Created` `{ project, draftIR, validation, estimate }`
- **Publish & Export (Thumbnail, Summary & URL Manifest)**:
  - `GET /api/projects/:id/thumbnail` → `{ thumbnail: { config, width, height, mimeType, sizeBytes, imageRelPath, source, url, absoluteUrl, updatedAt } }` (pass `?format=png` or `?raw=true` for binary image; `404` if not yet generated)
  - `POST /api/projects/:id/thumbnail` (`201 Created`) → renders a high-contrast platform feed cover PNG (`16:9` / `4:3` / `3:4`) using `ThumbnailCard` composition (`{ title?, highlightText?, badge?, subtitle?, metricValue?, metricLabel?, theme?, style?: "bold-contrast" | "editorial-punch" | "split-card", aspectRatio?, accentColor?, backgroundUploadId?, backgroundPath?, useLLM? }`; pass `?format=png` for raw PNG)
  - `PATCH /api/projects/:id/thumbnail` (`200 OK`) → accepts either JSON partial config updates (setting optional fields to `null` clears them and re-renders) OR `multipart/form-data` (`file`/`image`) to upload a custom PNG/JPEG/WebP thumbnail (`<= 10 MB`)
  - `GET /api/projects/:id/summary` → `{ summary, tags, charCount, maxChars, platform?, source, relPath, url, absoluteUrl, updatedAt }` (`404` if not yet generated)
  - `POST /api/projects/:id/summary` (`201 Created`) → generates a platform summary (`{ maxChars?: 200, platform?: "bilibili" | "youtube" | "wechat" | "general", instruction?, useLLM? }`) and topic `tags[]`
  - `PATCH /api/projects/:id/summary` (`200 OK`) → manually updates `{ summary?, tags?, maxChars?, platform? }` (validates `charCount <= maxChars`, returning `400` with `{ charCount, maxChars }` if exceeded)
  - `GET /api/projects/:id/export` → returns a structured URL manifest (`{ project, artifacts: { video, srt, digest, handoffBundle, pptx[], thumbnail, summary, draftIR, finalIR, sourceMarkdown }, assets, files }`) where every generated file exposes `/api/media/...` URLs (supporting HTTP `Range` requests) without packing large binaries into ZIP archives
  - **Polymorphic Human + AI Export (skips TTS hydration — zero audio cost)**:
    - `POST /api/projects/:id/export/pptx` (`{ "mode"?: "native" | "snapshot", "stepMode"?: "progressive" | "final", "chartMode"?: "auto" | "native" | "visual", "includeNotes"?: boolean, "compatSplitSlides"?: boolean, "embedSearchableText"?: boolean, "width"?: 640..1920 }`; pass `?download=true` for binary `.pptx`) → generates an editable native PPTX (`mode="native"`, default: 11 templates, Shiki syntax-highlighted code runs, native `<a:tbl>` tables, native charts + embedded `.xlsx`, 2× Mermaid PNGs, Beat-converged 1-scene=1-slide click animations) or a pixel-exact Remotion snapshot PPTX (`mode="snapshot"`: stacked same-slide Beat overlays or optional `compatSplitSlides`, optional `embedSearchableText`) with speaker notes and PowerPoint section groups
    - `GET /api/projects/:id/digest` (`?format=md|json`) → generates and persists `output/digest.md`, a lossless Markdown document restoring all tables, code blocks, chart data tables, Mermaid sources, and clean narration (with `[MM:SS - MM:SS]` timecodes when hydrated/rendered)
    - `POST /api/projects/:id/export/handoff` (`{ "includeReferencePngs"?: boolean, "stepMode"?: "progressive" | "final" }`; pass `?download=true` for binary `.zip`) → builds `output/handoff-bundle.zip` (`deck.md`, `digest.md`, `notes/total.md`, `draft.ir.json`, `assets/`, optional `reference_slides/`) for external tools like `ppt-master` or NotebookLM
    - Rendered MP4 videos automatically embed a `mov_text` soft subtitle track (when SRT is non-empty), `FFMETADATA1` chapter markers, `title`/`comment`/`synopsis`, and a compact `show_motion_digest` metadata tag alongside `output/digest.md`

For the compiled JSON Schema, read [references/show-motion-script.schema.json](./references/show-motion-script.schema.json). For a complete validated 7-scene JSON template, read [references/example.json](./references/example.json), and for curated Doubao 3.0 voice presets, read [references/examples.md](./references/examples.md).
