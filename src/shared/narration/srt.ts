import type { FinalIR } from "../ir/types";

export function formatSrtTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1_000);
  const millis = clamped % 1_000;

  return (
    String(hours).padStart(2, "0") +
    ":" +
    String(minutes).padStart(2, "0") +
    ":" +
    String(seconds).padStart(2, "0") +
    "," +
    String(millis).padStart(3, "0")
  );
}

export function generateSRT(finalIR: FinalIR): string {
  const fps = finalIR.meta.fps;
  const blocks: string[] = [];
  let cueIndex = 1;
  let prevEndMs = 0;

  for (const scene of finalIR.scenes) {
    for (const cap of scene.audio.captions) {
      const text = cap.text.trim();
      if (!text) continue;

      let startMs = Math.round(((scene.startFrame + cap.startFrame) / fps) * 1000);
      let endMs = Math.round(((scene.startFrame + cap.endFrame) / fps) * 1000);

      if (startMs < prevEndMs) {
        startMs = prevEndMs;
      }
      if (endMs <= startMs) {
        endMs = startMs + 1;
      }

      const line = cap.speakerName ? `${cap.speakerName}：${text}` : text;
      blocks.push(
        `${cueIndex}\n${formatSrtTimestamp(startMs)} --> ${formatSrtTimestamp(endMs)}\n${line}`,
      );
      cueIndex += 1;
      prevEndMs = endMs;
    }
  }

  return blocks.length > 0 ? `${blocks.join("\n\n")}\n` : "";
}
