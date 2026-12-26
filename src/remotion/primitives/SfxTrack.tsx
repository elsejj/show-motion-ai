import React from "react";
import { Audio, Sequence } from "remotion";
import impactSfx from "../../../assets/sfx/impact.wav";
import popSfx from "../../../assets/sfx/pop.wav";
import tickSfx from "../../../assets/sfx/tick.wav";
import whooshSfx from "../../../assets/sfx/whoosh.wav";
import zoomSfx from "../../../assets/sfx/zoom.wav";
import type { FinalScene } from "../../shared/ir/types";

export type SfxKind = "pop" | "tick" | "zoom" | "whoosh" | "impact";

export interface SfxEvent {
  frame: number;
  kind: SfxKind;
  targetId?: string;
  gainDbOffset?: number;
}

export interface PlanSceneSfxOptions {
  sceneIndex?: number;
  hasIncomingTransition?: boolean;
  enableTransitionWhoosh?: boolean;
  cooldownFrames?: number;
}

const SFX_ASSETS: Record<SfxKind, string> = {
  pop: popSfx,
  tick: tickSfx,
  zoom: zoomSfx,
  whoosh: whooshSfx,
  impact: impactSfx,
};

// Measured WAV durations: pop=0.10s, tick=0.085s, zoom=0.18s, whoosh=0.22s, impact=0.30s.
// Add a small decode/tail buffer while staying under the 0.4s cue cooldown
// so finished SFX <Audio> tags unmount and release shared audio slots promptly.
const SFX_DURATION_SEC: Record<SfxKind, number> = {
  pop: 0.16,
  tick: 0.145,
  zoom: 0.24,
  whoosh: 0.28,
  impact: 0.36,
};

export function getSfxDurationInFrames(
  kind: SfxKind,
  fps: number,
  maxFrames?: number,
): number {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const frames = Math.max(1, Math.ceil(SFX_DURATION_SEC[kind] * safeFps));
  if (maxFrames !== undefined && Number.isFinite(maxFrames)) {
    return Math.max(1, Math.min(frames, Math.floor(maxFrames)));
  }
  return frames;
}

export const DEFAULT_SFX_VOLUME_DB = -20;

export function dbToLinear(db: number): number {
  if (!Number.isFinite(db)) return Math.pow(10, DEFAULT_SFX_VOLUME_DB / 20);
  if (db <= -60) return 0;
  return Math.min(1, Math.max(0, Math.pow(10, db / 20)));
}

export function resolveSfxVolumeLinear(sfxVolumeDb?: number): number {
  const raw = sfxVolumeDb ?? DEFAULT_SFX_VOLUME_DB;
  const clamped = Number.isFinite(raw)
    ? Math.max(-36, Math.min(-6, raw))
    : DEFAULT_SFX_VOLUME_DB;
  return dbToLinear(clamped);
}

export function resolveSfxEventVolumeLinear(
  sfxVolumeDb?: number,
  gainDbOffset = 0,
): number {
  const raw = sfxVolumeDb ?? DEFAULT_SFX_VOLUME_DB;
  const baseDb = Number.isFinite(raw)
    ? Math.max(-36, Math.min(-6, raw))
    : DEFAULT_SFX_VOLUME_DB;
  const offset = Number.isFinite(gainDbOffset) ? gainDbOffset : 0;
  return dbToLinear(Math.min(0, baseDb + offset));
}

export function planSceneSfxEvents(
  scene: Pick<FinalScene, "cues" | "transition" | "durationInFrames">,
  fps: number,
  options?: PlanSceneSfxOptions,
): SfxEvent[] {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 30;
  const cooldownFrames = Math.max(
    1,
    options?.cooldownFrames ?? Math.round(0.4 * safeFps),
  );
  const sceneIndex = options?.sceneIndex ?? 0;
  const enableWhoosh = options?.enableTransitionWhoosh ?? true;
  const hasIncomingTransition =
    options?.hasIncomingTransition ??
    (sceneIndex > 0 && scene.transition !== "none");

  const events: SfxEvent[] = [];
  if (enableWhoosh && sceneIndex > 0 && hasIncomingTransition) {
    events.push({ frame: 0, kind: "whoosh" });
  }

  const sortedCues = [...scene.cues].sort((a, b) => {
    if (a.frame !== b.frame) return a.frame - b.frame;
    if (a.action === b.action) return 0;
    return a.action === "show" ? -1 : 1;
  });

  const maxFrame = Math.max(0, scene.durationInFrames - 1);
  let lastCueFrame = Number.NEGATIVE_INFINITY;

  for (const cue of sortedCues) {
    if (cue.sfx === "none") {
      continue;
    }
    const frame = Math.round(cue.frame);
    if (!Number.isFinite(frame) || frame < 0 || frame > maxFrame) {
      continue;
    }

    const kind: SfxKind =
      cue.sfx === "pop" ||
      cue.sfx === "tick" ||
      cue.sfx === "zoom" ||
      cue.sfx === "impact"
        ? cue.sfx
        : cue.action === "show"
          ? "pop"
          : cue.style === "zoom"
            ? "zoom"
            : "tick";

    if (kind === "impact") {
      if (frame === lastCueFrame) {
        continue;
      }
    } else if (frame - lastCueFrame < cooldownFrames) {
      continue;
    }

    events.push({
      frame,
      kind,
      targetId: cue.targetId,
      ...(kind === "impact" ? { gainDbOffset: 4 } : {}),
    });
    lastCueFrame = frame;
  }

  events.sort((a, b) => a.frame - b.frame);
  return events;
}

export interface SfxTrackProps {
  scene: FinalScene;
  fps: number;
  sceneIndex: number;
  hasIncomingTransition: boolean;
  enabled?: boolean;
  volumeDb?: number;
}

export const SfxTrack: React.FC<SfxTrackProps> = ({
  scene,
  fps,
  sceneIndex,
  hasIncomingTransition,
  enabled = true,
  volumeDb = DEFAULT_SFX_VOLUME_DB,
}) => {
  if (!enabled) return null;

  const events = planSceneSfxEvents(scene, fps, {
    sceneIndex,
    hasIncomingTransition,
  });
  if (events.length === 0) return null;

  const baseVolume = resolveSfxVolumeLinear(volumeDb);

  return (
    <>
      {events.map((ev, idx) => {
        const volume = ev.gainDbOffset
          ? resolveSfxEventVolumeLinear(volumeDb, ev.gainDbOffset)
          : baseVolume;
        return (
          <Sequence
            key={`${scene.id}-sfx-${ev.kind}-${ev.frame}-${idx}`}
            from={ev.frame}
            durationInFrames={getSfxDurationInFrames(
              ev.kind,
              fps,
              scene.durationInFrames - ev.frame,
            )}
          >
            <Audio src={SFX_ASSETS[ev.kind]} volume={volume} />
          </Sequence>
        );
      })}
    </>
  );
};
