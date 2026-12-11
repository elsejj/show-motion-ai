import { describe, expect, test } from "bun:test";
import { createDefaultMeta } from "../../src/shared/ir/defaults";
import {
  DEFAULT_DOUBAO_VOICE_ID,
  DOUBAO_VOICE_CONFIG,
  DOUBAO_VOICE_GROUPS,
  DOUBAO_VOICE_PRESETS,
  findDoubaoVoice,
  formatDoubaoVoiceOptionLabel,
} from "../../src/shared/voice";

describe("Doubao Seed TTS 3.0 voice configuration", () => {
  test("contains 69 deduplicated voices across 7 categories with clean IDs", () => {
    expect(DOUBAO_VOICE_CONFIG.model).toBe("doubao-seed-tts-3.0");
    expect(DOUBAO_VOICE_PRESETS).toHaveLength(69);
    expect(DOUBAO_VOICE_GROUPS).toHaveLength(7);

    const groupTotal = DOUBAO_VOICE_GROUPS.reduce(
      (sum, g) => sum + g.voices.length,
      0,
    );
    expect(groupTotal).toBe(69);

    const ids = new Set<string>();
    for (const voice of DOUBAO_VOICE_PRESETS) {
      expect(voice.id).toBeTruthy();
      expect(voice.id).not.toContain("\\-");
      expect(ids.has(voice.id)).toBe(false);
      ids.add(voice.id);
      expect(voice.sampleAudioUrl.startsWith("https://")).toBe(true);
      expect(voice.capabilities.length).toBeGreaterThan(0);
    }
  });

  test("default voice matches createDefaultMeta and unescapes hyphenated IDs + multi-scene tags", () => {
    expect(findDoubaoVoice(DEFAULT_DOUBAO_VOICE_ID)).toBeDefined();
    expect(createDefaultMeta().voice).toBe(DEFAULT_DOUBAO_VOICE_ID);

    const rory = findDoubaoVoice("multi_male_motivational-coach_v3_uranus_bigtts");
    expect(rory?.name).toBe("Rory 3.0");

    const chip = findDoubaoVoice("multi_male_michael-mouse_v3_uranus_bigtts");
    expect(chip?.name).toBe("Chip 3.0");

    const jamie = findDoubaoVoice("multi_male_jamie_v3_uranus_bigtts");
    expect(jamie?.scenes).toContain("通用场景");
    expect(jamie?.scenes).toContain("教学场景");
    expect(formatDoubaoVoiceOptionLabel(jamie!)).toBe(
      "Jamie 3.0 · 英语（美式口音）",
    );
  });
});
