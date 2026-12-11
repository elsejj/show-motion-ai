import { Square, Volume2 } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import {
  DOUBAO_VOICE_GROUPS,
  findDoubaoVoice,
  formatDoubaoVoiceOptionLabel,
} from "../../shared/voice";
import { Button } from "../../components/ui/button";

export interface VoiceSelectProps {
  id?: string;
  name?: string;
  value: string;
  onChange: (voiceId: string) => void;
  ariaLabel?: string;
  className?: string;
  wrapperClassName?: string;
  showPreviewButton?: boolean;
}

export const VoiceSelect: React.FC<VoiceSelectProps> = ({
  id,
  name,
  value,
  onChange,
  ariaLabel = "TTS 音色",
  className,
  wrapperClassName,
  showPreviewButton = false,
}) => {
  const selectedVoice = useMemo(() => findDoubaoVoice(value), [value]);
  const isCustomValue = Boolean(value) && !selectedVoice;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);

  const stopPreview = () => {
    const cur = audioRef.current;
    if (cur) {
      cur.pause();
      cur.src = "";
      audioRef.current = null;
    }
    setPlaying(false);
  };

  useEffect(() => {
    stopPreview();
    return () => {
      stopPreview();
    };
  }, [value]);

  const handleTogglePreview = () => {
    if (playing) {
      stopPreview();
      return;
    }
    const url = selectedVoice?.sampleAudioUrl;
    if (!url) return;

    stopPreview();
    const audio = new Audio(url);
    audioRef.current = audio;
    setPlaying(true);

    audio.addEventListener("ended", () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setPlaying(false);
      }
    });
    audio.addEventListener("error", () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setPlaying(false);
      }
    });

    void audio.play().catch(() => {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setPlaying(false);
      }
    });
  };

  const titleText = selectedVoice
    ? `${selectedVoice.name} (${selectedVoice.id}) · 场景: ${selectedVoice.scenes.join(" / ")}${
        selectedVoice.tags.length > 0 ? ` · ${selectedVoice.tags.join(", ")}` : ""
      }`
    : value;

  return (
    <div className={cn("inline-flex items-center gap-1", wrapperClassName)}>
      <select
        id={id}
        name={name}
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        title={titleText}
        className={cn(
          "h-8 rounded-md border border-input bg-background px-2 text-xs",
          className,
        )}
      >
        {isCustomValue && (
          <optgroup label="当前/自定义音色">
            <option value={value}>自定义: {value}</option>
          </optgroup>
        )}
        {DOUBAO_VOICE_GROUPS.map((group) => (
          <optgroup key={group.category} label={group.category}>
            {group.voices.map((voice) => (
              <option key={voice.id} value={voice.id}>
                {formatDoubaoVoiceOptionLabel(voice)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      {showPreviewButton && selectedVoice?.sampleAudioUrl && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleTogglePreview}
          title={
            playing
              ? `停止试听 ${selectedVoice.name}`
              : `试听官方音色示例: ${selectedVoice.name}`
          }
          aria-label={
            playing
              ? `停止试听 ${selectedVoice.name}`
              : `试听 ${selectedVoice.name}`
          }
          className="h-8 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground"
        >
          {playing ? (
            <Square className="h-3.5 w-3.5 fill-current text-sky-400" />
          ) : (
            <Volume2 className="h-3.5 w-3.5" />
          )}
        </Button>
      )}
    </div>
  );
};
