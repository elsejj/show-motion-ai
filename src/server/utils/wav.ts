export function createSilencePcm16(
  durationMs: number,
  sampleRate: number,
  channels = 1,
): Uint8Array {
  const clampedMs = Math.max(0, durationMs);
  const sampleCount = Math.round((clampedMs / 1000) * sampleRate);
  const byteLength = sampleCount * channels * 2;
  return new Uint8Array(byteLength);
}

export function computePcm16DurationMs(
  byteLength: number,
  sampleRate: number,
  channels = 1,
): number {
  const bytesPerSecond = sampleRate * channels * 2;
  if (bytesPerSecond <= 0) return 0;
  return Math.round((byteLength / bytesPerSecond) * 1000);
}

export interface PcmConcatInput {
  leadingPauseMs: number;
  segments: Array<{
    pcmBytes: Uint8Array;
    pauseAfterMs: number;
  }>;
  sampleRate: number;
  channels?: number;
}

export function concatPcmWithPauses(input: PcmConcatInput): {
  pcmBytes: Uint8Array;
  durationMs: number;
} {
  const channels = input.channels ?? 1;
  const chunks: Uint8Array[] = [];

  if (input.leadingPauseMs > 0) {
    chunks.push(
      createSilencePcm16(input.leadingPauseMs, input.sampleRate, channels),
    );
  }

  for (const seg of input.segments) {
    if (seg.pcmBytes.byteLength > 0) {
      chunks.push(seg.pcmBytes);
    }
    if (seg.pauseAfterMs > 0) {
      chunks.push(
        createSilencePcm16(seg.pauseAfterMs, input.sampleRate, channels),
      );
    }
  }

  const totalLength = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return {
    pcmBytes: merged,
    durationMs: computePcm16DurationMs(merged.byteLength, input.sampleRate, channels),
  };
}

export function encodePcm16ToWav(
  pcmBytes: Uint8Array,
  sampleRate: number,
  channels = 1,
): Uint8Array {
  const bitsPerSample = 16;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = pcmBytes.byteLength;
  const wav = new Uint8Array(44 + dataSize);
  const view = new DataView(wav.buffer);

  // RIFF chunk descriptor
  wav.set([0x52, 0x49, 0x46, 0x46], 0); // "RIFF"
  view.setUint32(4, 36 + dataSize, true);
  wav.set([0x57, 0x41, 0x56, 0x45], 8); // "WAVE"

  // fmt sub-chunk
  wav.set([0x66, 0x6d, 0x74, 0x20], 12); // "fmt "
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // data sub-chunk
  wav.set([0x64, 0x61, 0x74, 0x61], 36); // "data"
  view.setUint32(40, dataSize, true);
  wav.set(pcmBytes, 44);

  return wav;
}

export function decodeWavToPcm16(wavBytes: Uint8Array): {
  pcmBytes: Uint8Array;
  sampleRate: number;
  channels: number;
} {
  if (wavBytes.byteLength < 44) {
    throw new Error("Invalid WAV buffer: shorter than 44 bytes");
  }
  const view = new DataView(
    wavBytes.buffer,
    wavBytes.byteOffset,
    wavBytes.byteLength,
  );
  const riff = String.fromCharCode(...wavBytes.slice(0, 4));
  const wave = String.fromCharCode(...wavBytes.slice(8, 12));
  if (riff !== "RIFF" || wave !== "WAVE") {
    throw new Error("Invalid WAV header");
  }

  let offset = 12;
  let sampleRate = 48000;
  let channels = 1;
  while (offset + 8 <= wavBytes.byteLength) {
    const chunkId = String.fromCharCode(...wavBytes.slice(offset, offset + 4));
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkId === "fmt ") {
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
    } else if (chunkId === "data") {
      const start = offset + 8;
      const end = Math.min(wavBytes.byteLength, start + chunkSize);
      return {
        pcmBytes: wavBytes.slice(start, end),
        sampleRate,
        channels,
      };
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  throw new Error("WAV missing data chunk");
}

export function normalizePcm16Rms(
  pcmBytes: Uint8Array,
  targetRmsDbfs = -18,
  peakLimitDbfs = -1,
): Uint8Array {
  const sampleCount = Math.floor(pcmBytes.byteLength / 2);
  if (sampleCount === 0) return pcmBytes;

  const view = new DataView(
    pcmBytes.buffer,
    pcmBytes.byteOffset,
    pcmBytes.byteLength,
  );
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < sampleCount; i++) {
    const s = view.getInt16(i * 2, true) / 32768;
    sumSq += s * s;
    const abs = Math.abs(s);
    if (abs > peak) peak = abs;
  }

  const rms = Math.sqrt(sumSq / sampleCount);
  if (rms < 1e-4) {
    return pcmBytes;
  }

  const targetRms = Math.pow(10, targetRmsDbfs / 20);
  const peakLimit = Math.pow(10, peakLimitDbfs / 20);
  const gain = Math.min(targetRms / rms, peakLimit / Math.max(peak, 1e-6));

  if (Math.abs(gain - 1) < 0.02) {
    return pcmBytes;
  }

  const out = new Uint8Array(pcmBytes.byteLength);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < sampleCount; i++) {
    const scaled = (view.getInt16(i * 2, true) / 32768) * gain;
    const clamped = Math.max(-1, Math.min(1, scaled));
    outView.setInt16(i * 2, Math.round(clamped * 32767), true);
  }
  return out;
}

export function resamplePcm16Mono(
  pcmBytes: Uint8Array,
  fromRate: number,
  toRate: number,
): Uint8Array {
  if (
    !Number.isFinite(fromRate) ||
    !Number.isFinite(toRate) ||
    fromRate <= 0 ||
    toRate <= 0 ||
    fromRate === toRate ||
    pcmBytes.byteLength < 4
  ) {
    return pcmBytes;
  }

  const srcSamples = Math.floor(pcmBytes.byteLength / 2);
  const dstSamples = Math.max(1, Math.round((srcSamples * toRate) / fromRate));
  const srcView = new DataView(
    pcmBytes.buffer,
    pcmBytes.byteOffset,
    pcmBytes.byteLength,
  );
  const out = new Uint8Array(dstSamples * 2);
  const outView = new DataView(out.buffer);
  const ratio = fromRate / toRate;

  for (let i = 0; i < dstSamples; i++) {
    const srcPos = i * ratio;
    const idx0 = Math.min(srcSamples - 1, Math.floor(srcPos));
    const idx1 = Math.min(srcSamples - 1, idx0 + 1);
    const frac = srcPos - idx0;
    const s0 = srcView.getInt16(idx0 * 2, true);
    const s1 = srcView.getInt16(idx1 * 2, true);
    const val = Math.max(-32768, Math.min(32767, Math.round(s0 + (s1 - s0) * frac)));
    outView.setInt16(i * 2, val, true);
  }
  return out;
}
