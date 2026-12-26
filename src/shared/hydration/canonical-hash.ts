import type { AssetRequest, DraftScene, ProjectMeta } from "../ir/types";
import { parseNarration } from "../narration/parser";

export interface AudioHashConfig {
  ttsProvider?: string;
  ttsModelId?: string;
}

export interface SceneVoiceOverrides {
  voice?: string;
  speechRate?: number;
  voiceInstructions?: string[];
}

export function resolveEffectiveSceneVoice(
  meta: ProjectMeta,
  scene?: SceneVoiceOverrides,
): {
  voice: string;
  speechRate: number;
  voiceInstructions: string[];
} {
  return {
    voice: scene?.voice ?? meta.voice,
    speechRate: scene?.speechRate ?? meta.speechRate ?? 1.0,
    voiceInstructions:
      scene?.voiceInstructions !== undefined
        ? scene.voiceInstructions
        : (meta.voiceInstructions ?? []),
  };
}

export function resolveEffectiveSegmentVoice(
  meta: ProjectMeta,
  scene?: SceneVoiceOverrides,
  speakerId?: string,
): {
  voice: string;
  speechRate: number;
  voiceInstructions: string[];
} {
  const sp =
    speakerId && meta.voices && Object.prototype.hasOwnProperty.call(meta.voices, speakerId)
      ? meta.voices[speakerId]
      : undefined;
  if (!sp) {
    return resolveEffectiveSceneVoice(meta, scene);
  }
  return {
    voice: sp.voice,
    speechRate: sp.speechRate ?? scene?.speechRate ?? meta.speechRate ?? 1.0,
    voiceInstructions:
      sp.voiceInstructions !== undefined
        ? sp.voiceInstructions
        : scene?.voiceInstructions !== undefined
          ? scene.voiceInstructions
          : (meta.voiceInstructions ?? []),
  };
}

function collectUsedSpeakersAudioPayload(
  meta: ProjectMeta,
  narration: string,
): Record<string, { voice: string; speechRate: number; voiceInstructions: string[] }> | undefined {
  const speakersUsed = parseNarration(narration).speakersUsed;
  if (speakersUsed.length === 0) return undefined;
  const out: Record<string, { voice: string; speechRate: number; voiceInstructions: string[] }> = {};
  for (const id of [...speakersUsed].sort()) {
    const resolved = resolveEffectiveSegmentVoice(meta, undefined, id);
    out[id] = resolved;
  }
  return out;
}

function collectUsedSpeakersContentPayload(
  meta: ProjectMeta,
  narration: string,
): Record<string, unknown> | undefined {
  const speakersUsed = parseNarration(narration).speakersUsed;
  if (speakersUsed.length === 0) return undefined;
  const out: Record<string, unknown> = {};
  for (const id of [...speakersUsed].sort()) {
    const sp = meta.voices?.[id];
    if (sp) {
      out[id] = {
        voice: sp.voice,
        name: sp.name ?? id,
        speechRate: sp.speechRate ?? null,
        voiceInstructions: sp.voiceInstructions ?? [],
        accentColor: sp.accentColor ?? null,
      };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface AssetHashConfig {
  imageProvider?: string;
  imageModel?: string;
  imageSize?: string;
  imageThinkingLevel?: string;
  imageEnableSearch?: boolean;
}

export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? JSON.stringify(value) : "null";
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => (item === undefined ? "null" : canonicalStringify(item)));
    return `[${items.join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const pairs: string[] = [];
    for (const key of keys) {
      const val = record[key];
      if (val !== undefined) {
        pairs.push(`${JSON.stringify(key)}:${canonicalStringify(val)}`);
      }
    }
    return `{${pairs.join(",")}}`;
  }
  return "null";
}

// Pure-JS FIPS 180-4 SHA-256 (sync, identical to WebCrypto SHA-256)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256HexSync(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;

  const view = new DataView(buf.buffer);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hi, false);
  view.setUint32(paddedLen - 4, lo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((x) => x.toString(16).padStart(8, "0"))
    .join("");
}

export async function sha256Hex(input: string): Promise<string> {
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    const bytes = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    const view = new Uint8Array(digest);
    return Array.from(view, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return sha256HexSync(input);
}

function buildAudioPayload(
  meta: ProjectMeta,
  narration: string,
  config?: AudioHashConfig,
  sceneOverrides?: SceneVoiceOverrides,
) {
  const effective = resolveEffectiveSceneVoice(meta, sceneOverrides);
  const speakers = collectUsedSpeakersAudioPayload(meta, narration);
  return {
    voice: effective.voice,
    speechRate: effective.speechRate,
    language: meta.language,
    ttsProvider: config?.ttsProvider ?? "volcengine",
    ttsModelId: config?.ttsModelId ?? "doubao-seed-tts-3.0",
    voiceInstructions: effective.voiceInstructions,
    pronunciationDict: meta.pronunciationDict ?? [],
    ...(speakers ? { speakers } : {}),
    narration,
  };
}

function buildSegmentPayload(
  meta: ProjectMeta,
  segmentText: string,
  config?: AudioHashConfig,
  sceneOverrides?: SceneVoiceOverrides & { speakerId?: string },
) {
  const effective = resolveEffectiveSegmentVoice(
    meta,
    sceneOverrides,
    sceneOverrides?.speakerId,
  );
  return {
    voice: effective.voice,
    speechRate: effective.speechRate,
    ttsProvider: config?.ttsProvider ?? "volcengine",
    ttsModelId: config?.ttsModelId ?? "doubao-seed-tts-3.0",
    voiceInstructions: effective.voiceInstructions,
    pronunciationDict: meta.pronunciationDict ?? [],
    text: segmentText,
  };
}

function buildAssetPayload(
  meta: ProjectMeta,
  asset: AssetRequest,
  config?: AssetHashConfig,
) {
  const imageStylePrefix =
    asset.kind === "ai-image"
      ? (meta.brandKit?.imageStylePrefix?.trim() ?? "")
      : "na";

  const themeKey =
    asset.kind === "mermaid"
      ? meta.theme
      : asset.kind === "ai-image" && asset.themeBlend === true
        ? meta.theme
        : "na";

  return {
    kind: asset.kind,
    prompt: asset.prompt,
    aspectRatio: asset.aspectRatio ?? "16:9",
    ...(asset.fit ? { fit: asset.fit } : {}),
    theme: themeKey,
    uploadId: asset.kind === "local-upload" ? (asset.uploadId ?? "na") : "na",
    ...(asset.kind === "local-upload" && asset.path ? { path: asset.path } : {}),
    ...(asset.kind === "local-upload" && asset.mediaType
      ? { mediaType: asset.mediaType }
      : {}),
    imageStylePrefix,
    provider:
      asset.kind === "ai-image"
        ? (config?.imageProvider ?? "gemini-interactions")
        : "local",
    imageModel:
      asset.kind === "ai-image"
        ? (config?.imageModel ?? "gemini-nano-banana-2.1")
        : "na",
    imageSize: asset.kind === "ai-image" ? (config?.imageSize ?? "2K") : "na",
    thinkingLevel:
      asset.kind === "ai-image"
        ? (config?.imageThinkingLevel ?? "medium")
        : "na",
    enableGoogleSearch:
      asset.kind === "ai-image" ? (config?.imageEnableSearch ?? false) : false,
  };
}

export function extractPureDraftScene(scene: DraftScene): DraftScene {
  const base = {
    id: scene.id,
    ...(scene.chapter !== undefined ? { chapter: scene.chapter } : {}),
    transition: scene.transition,
    narration: scene.narration,
    ...(scene.voice !== undefined ? { voice: scene.voice } : {}),
    ...(scene.speechRate !== undefined ? { speechRate: scene.speechRate } : {}),
    ...(scene.voiceInstructions !== undefined
      ? { voiceInstructions: scene.voiceInstructions }
      : {}),
    ...(scene.bgmTrack !== undefined ? { bgmTrack: scene.bgmTrack } : {}),
    ...(scene.bgmVolumeDb !== undefined ? { bgmVolumeDb: scene.bgmVolumeDb } : {}),
    ...(scene.holdAfterMs !== undefined ? { holdAfterMs: scene.holdAfterMs } : {}),
    ...(scene.minDurationMs !== undefined ? { minDurationMs: scene.minDurationMs } : {}),
    ...(scene.assets !== undefined ? { assets: scene.assets } : {}),
    ...(scene.notes !== undefined ? { notes: scene.notes } : {}),
  };
  return {
    ...base,
    type: scene.type,
    content: scene.content,
  } as DraftScene;
}

function buildSceneContentPayload(meta: ProjectMeta, scene: DraftScene) {
  const hasAiImage =
    scene.assets?.some((asset) => asset.kind === "ai-image") ?? false;
  const imageStylePrefix = hasAiImage
    ? (meta.brandKit?.imageStylePrefix?.trim() ?? "")
    : undefined;
  const speakers = collectUsedSpeakersContentPayload(meta, scene.narration);

  return {
    meta: {
      theme: meta.theme,
      fps: meta.fps,
      width: meta.width,
      height: meta.height,
      language: meta.language,
      voice: meta.voice,
      speechRate: meta.speechRate ?? 1.0,
      ...(imageStylePrefix !== undefined ? { imageStylePrefix } : {}),
      ...(speakers ? { speakers } : {}),
    },
    scene: extractPureDraftScene(scene),
  };
}

export function computeAudioHashSync(
  meta: ProjectMeta,
  narration: string,
  config?: AudioHashConfig,
  sceneOverrides?: SceneVoiceOverrides,
): string {
  return `sha256:${sha256HexSync(canonicalStringify(buildAudioPayload(meta, narration, config, sceneOverrides)))}`;
}

export async function computeAudioHash(
  meta: ProjectMeta,
  narration: string,
  config?: AudioHashConfig,
  sceneOverrides?: SceneVoiceOverrides,
): Promise<string> {
  const hex = await sha256Hex(canonicalStringify(buildAudioPayload(meta, narration, config, sceneOverrides)));
  return `sha256:${hex}`;
}

export async function computeSegmentHash(
  meta: ProjectMeta,
  segmentText: string,
  config?: AudioHashConfig,
  sceneOverrides?: SceneVoiceOverrides & { speakerId?: string },
): Promise<string> {
  const hex = await sha256Hex(canonicalStringify(buildSegmentPayload(meta, segmentText, config, sceneOverrides)));
  return `sha256:${hex}`;
}

export function computeAssetHashSync(
  meta: ProjectMeta,
  asset: AssetRequest,
  config?: AssetHashConfig,
): string {
  return `sha256:${sha256HexSync(canonicalStringify(buildAssetPayload(meta, asset, config)))}`;
}

export async function computeAssetHash(
  meta: ProjectMeta,
  asset: AssetRequest,
  config?: AssetHashConfig,
): Promise<string> {
  const hex = await sha256Hex(canonicalStringify(buildAssetPayload(meta, asset, config)));
  return `sha256:${hex}`;
}

export function computeSceneContentHashSync(meta: ProjectMeta, scene: DraftScene): string {
  return `sha256:${sha256HexSync(canonicalStringify(buildSceneContentPayload(meta, scene)))}`;
}

export async function computeSceneContentHash(
  meta: ProjectMeta,
  scene: DraftScene,
): Promise<string> {
  const hex = await sha256Hex(canonicalStringify(buildSceneContentPayload(meta, scene)));
  return `sha256:${hex}`;
}
