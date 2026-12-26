export interface ChapterSegment {
  label: string;
  startIndex: number;
  endIndex: number;
}

export interface ChapterTrackState {
  chapters: ChapterSegment[];
  activeChapterIndex: number;
  activeSceneIndex: number;
}

export function buildChapterTrackState(
  scenes: ReadonlyArray<{ chapter?: string }>,
  activeSceneIndex: number,
  showChapterBar?: boolean,
): ChapterTrackState | null {
  if (showChapterBar === false || scenes.length === 0) {
    return null;
  }

  const chapters: ChapterSegment[] = [];
  for (let i = 0; i < scenes.length; i++) {
    const raw = scenes[i]?.chapter;
    const label = typeof raw === "string" ? raw.trim() : "";
    if (!label) continue;

    const prev = chapters.at(-1);
    if (prev && prev.label === label) {
      prev.endIndex = i;
    } else {
      chapters.push({
        label,
        startIndex: i,
        endIndex: i,
      });
    }
  }

  if (chapters.length === 0) {
    return null;
  }
  if (showChapterBar !== true && chapters.length < 2) {
    return null;
  }

  const clampedActive = Math.max(0, Math.min(scenes.length - 1, activeSceneIndex));
  let activeChapterIndex = -1;
  for (let i = 0; i < chapters.length; i++) {
    if (chapters[i]!.startIndex <= clampedActive) {
      activeChapterIndex = i;
    } else {
      break;
    }
  }

  return {
    chapters,
    activeChapterIndex,
    activeSceneIndex: clampedActive,
  };
}
