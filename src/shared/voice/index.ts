import doubaoVoicesData from "./doubao-voices.json";

export type DoubaoVoiceGender = "female" | "male";

export interface DoubaoVoicePreset {
  id: string;
  name: string;
  category: string;
  scenes: string[];
  gender: DoubaoVoiceGender;
  languageLabel: string;
  languageCode: "zh" | "en";
  capabilities: string[];
  sampleAudioUrl: string;
  tags: string[];
}

export interface DoubaoVoiceConfig {
  source: string;
  model: string;
  defaultVoice: string;
  voices: DoubaoVoicePreset[];
}

export interface DoubaoVoiceGroup {
  category: string;
  voices: DoubaoVoicePreset[];
}

export const DOUBAO_VOICE_CONFIG: DoubaoVoiceConfig =
  doubaoVoicesData as DoubaoVoiceConfig;

export const DOUBAO_VOICE_PRESETS: readonly DoubaoVoicePreset[] =
  DOUBAO_VOICE_CONFIG.voices;

export const DEFAULT_DOUBAO_VOICE_ID: string =
  DOUBAO_VOICE_CONFIG.defaultVoice;

const voiceById = new Map<string, DoubaoVoicePreset>(
  DOUBAO_VOICE_PRESETS.map((v) => [v.id, v]),
);

function buildVoiceGroups(
  voices: readonly DoubaoVoicePreset[],
): DoubaoVoiceGroup[] {
  const groups = new Map<string, DoubaoVoicePreset[]>();
  for (const voice of voices) {
    const existing = groups.get(voice.category);
    if (existing) {
      existing.push(voice);
    } else {
      groups.set(voice.category, [voice]);
    }
  }
  return Array.from(groups.entries()).map(([category, list]) => ({
    category,
    voices: list,
  }));
}

export const DOUBAO_VOICE_GROUPS: readonly DoubaoVoiceGroup[] =
  buildVoiceGroups(DOUBAO_VOICE_PRESETS);

export function findDoubaoVoice(
  voiceId: string,
): DoubaoVoicePreset | undefined {
  return voiceById.get(voiceId);
}

export function formatDoubaoVoiceOptionLabel(voice: DoubaoVoicePreset): string {
  return `${voice.name} · ${voice.languageLabel}`;
}
