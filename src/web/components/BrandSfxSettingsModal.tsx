import { ImagePlus, RotateCcw, Trash2, Volume2 } from "lucide-react";
import React, { useId, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Textarea } from "../../components/ui/textarea";
import type {
  BrandKitConfig,
  BrandLogoPosition,
  ProjectMeta,
} from "../../shared/ir/types";
import { getThemeTokens, parseHexColor } from "../../shared/theme/tokens";
import { api } from "../lib/api";
import { NativeModal } from "./NativeModal";

export interface BrandSfxSettingsModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  meta: ProjectMeta;
  onUpdateMeta: (patch: Partial<ProjectMeta>) => void;
}

const MAX_LOGO_BYTES = 10 * 1024 * 1024;

function normalizeBrandKitPatch(
  current: BrandKitConfig | undefined,
  patch: Partial<BrandKitConfig>,
): BrandKitConfig | undefined {
  const next: BrandKitConfig = {
    ...current,
    ...patch,
  };
  for (const key of Object.keys(next) as Array<keyof BrandKitConfig>) {
    if (next[key] === undefined || next[key] === "") {
      delete next[key];
    }
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

export const BrandSfxSettingsModal: React.FC<BrandSfxSettingsModalProps> = ({
  open,
  onClose,
  projectId,
  meta,
  onUpdateMeta,
}) => {
  const sfxSliderId = useId();
  const logoOpacityId = useId();
  const primaryHexId = useId();
  const secondaryHexId = useId();
  const canvasHexId = useId();
  const stylePrefixId = useId();
  const logoInputRef = useRef<HTMLInputElement>(null);

  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);

  const sfxEnabled = meta.sfxEnabled ?? true;
  const sfxVolumeDb = meta.sfxVolumeDb ?? -20;
  const brandKit = meta.brandKit;
  const derivedTokens = getThemeTokens(meta.theme, brandKit);

  const parsedCanvasOverride = parseHexColor(brandKit?.canvasColor);
  const canvasOverrideRejected =
    Boolean(parsedCanvasOverride) &&
    derivedTokens.bgCanvas.toUpperCase() !== parsedCanvasOverride?.hex;

  const updateBrandKit = (patch: Partial<BrandKitConfig>) => {
    onUpdateMeta({
      brandKit: normalizeBrandKitPatch(brandKit, patch),
    });
  };

  const handleHexInput = (
    field: "primaryColor" | "secondaryColor" | "canvasColor",
    raw: string,
  ) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      updateBrandKit({ [field]: undefined });
      return;
    }
    const normalized = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
    if (parseHexColor(normalized)) {
      updateBrandKit({ [field]: normalized.toUpperCase() });
    }
  };

  const handleUploadLogo = async (file: File | undefined) => {
    if (!file) return;
    setLogoError(null);
    if (file.size === 0 || file.size > MAX_LOGO_BYTES) {
      setLogoError("Logo 文件大小必须在 1B ~ 10MB 之间");
      return;
    }
    setUploadingLogo(true);
    try {
      const res = await api.uploadAsset(projectId, file);
      updateBrandKit({
        logoUploadId: res.uploadId,
        logoUrl: res.url,
        logoPath: undefined,
        logoPosition: brandKit?.logoPosition ?? "top-right",
        logoOpacity: brandKit?.logoOpacity ?? 0.85,
      });
    } catch (err) {
      setLogoError(
        `Logo 上传失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const primaryColorPickerVal =
    parseHexColor(brandKit?.primaryColor)?.hex ??
    parseHexColor(derivedTokens.accentPrimary)?.hex ??
    "#38BDF8";
  const secondaryColorPickerVal =
    parseHexColor(brandKit?.secondaryColor)?.hex ??
    parseHexColor(derivedTokens.accentSecondary)?.hex ??
    "#818CF8";
  const canvasColorPickerVal =
    parseHexColor(brandKit?.canvasColor)?.hex ??
    parseHexColor(derivedTokens.bgCanvas)?.hex ??
    "#031427";

  const stylePrefix = brandKit?.imageStylePrefix ?? "";
  const logoOpacity = brandKit?.logoOpacity ?? 0.85;

  return (
    <NativeModal
      open={open}
      onClose={onClose}
      title="SFX 动效音效与 Brand Kit 品牌设置"
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-5 text-xs">
        {/* Section 1: SFX */}
        <section className="space-y-3 rounded-lg border border-border bg-background/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-foreground">
              <Volume2 className="h-3.5 w-3.5 text-sky-400" />
              <span>SFX 动效微音效</span>
            </div>
            <label className="flex cursor-pointer items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={sfxEnabled}
                onChange={(e) => onUpdateMeta({ sfxEnabled: e.target.checked })}
                style={{ accentColor: "#38BDF8" }}
              />
              <span>启用提示音</span>
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor={sfxSliderId} className="text-xs text-muted-foreground">
                SFX 相对音量（推荐 -20 dB，低于人声与 BGM 闪避阈值）
              </Label>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-foreground">
                  {sfxVolumeDb} dB
                </span>
                {sfxVolumeDb !== -20 && (
                  <button
                    type="button"
                    onClick={() => onUpdateMeta({ sfxVolumeDb: -20 })}
                    className="text-[11px] text-sky-400 hover:underline"
                  >
                    重置
                  </button>
                )}
              </div>
            </div>
            <input
              id={sfxSliderId}
              type="range"
              min={-36}
              max={-6}
              step={1}
              disabled={!sfxEnabled}
              value={sfxVolumeDb}
              aria-valuetext={`${sfxVolumeDb} 分贝`}
              onChange={(e) =>
                onUpdateMeta({ sfxVolumeDb: Number(e.target.value) })
              }
              style={{ accentColor: "#38BDF8" }}
              className="w-full cursor-pointer disabled:opacity-40"
            />
          </div>
        </section>

        {/* Section 2: Brand Colors */}
        <section className="space-y-3 rounded-lg border border-border bg-background/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground">
              Brand Kit 品牌色彩派生（基座：{meta.theme}）
            </span>
            <div className="flex items-center gap-1.5">
              <span
                title={`bgCanvas: ${derivedTokens.bgCanvas}`}
                className="h-4 w-4 rounded border border-border"
                style={{ backgroundColor: derivedTokens.bgCanvas }}
              />
              <span
                title={`accentPrimary: ${derivedTokens.accentPrimary}`}
                className="h-4 w-4 rounded border border-border"
                style={{ backgroundColor: derivedTokens.accentPrimary }}
              />
              <span
                title={`accentPrimaryLight: ${derivedTokens.accentPrimaryLight}`}
                className="h-4 w-4 rounded border border-border"
                style={{ backgroundColor: derivedTokens.accentPrimaryLight }}
              />
              <span
                title={`accentSecondary: ${derivedTokens.accentSecondary}`}
                className="h-4 w-4 rounded border border-border"
                style={{ backgroundColor: derivedTokens.accentSecondary }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor={primaryHexId} className="text-[11px]">
                主品牌色
              </Label>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  aria-label="主品牌色选择器"
                  value={primaryColorPickerVal}
                  onChange={(e) =>
                    updateBrandKit({ primaryColor: e.target.value.toUpperCase() })
                  }
                  className="h-8 w-9 shrink-0 cursor-pointer rounded border border-input bg-transparent p-0.5"
                />
                <Input
                  id={primaryHexId}
                  value={brandKit?.primaryColor ?? ""}
                  placeholder={derivedTokens.accentPrimary}
                  onChange={(e) => handleHexInput("primaryColor", e.target.value)}
                  className="h-8 font-mono text-[11px]"
                />
                {brandKit?.primaryColor && (
                  <button
                    type="button"
                    aria-label="清除主品牌色"
                    onClick={() => updateBrandKit({ primaryColor: undefined })}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor={secondaryHexId} className="text-[11px]">
                副品牌色
              </Label>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  aria-label="副品牌色选择器"
                  value={secondaryColorPickerVal}
                  onChange={(e) =>
                    updateBrandKit({
                      secondaryColor: e.target.value.toUpperCase(),
                    })
                  }
                  className="h-8 w-9 shrink-0 cursor-pointer rounded border border-input bg-transparent p-0.5"
                />
                <Input
                  id={secondaryHexId}
                  value={brandKit?.secondaryColor ?? ""}
                  placeholder={derivedTokens.accentSecondary}
                  onChange={(e) =>
                    handleHexInput("secondaryColor", e.target.value)
                  }
                  className="h-8 font-mono text-[11px]"
                />
                {brandKit?.secondaryColor && (
                  <button
                    type="button"
                    aria-label="清除副品牌色"
                    onClick={() => updateBrandKit({ secondaryColor: undefined })}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor={canvasHexId} className="text-[11px]">
                画布背景色（可选）
              </Label>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  aria-label="画布背景色选择器"
                  value={canvasColorPickerVal}
                  onChange={(e) =>
                    updateBrandKit({ canvasColor: e.target.value.toUpperCase() })
                  }
                  className="h-8 w-9 shrink-0 cursor-pointer rounded border border-input bg-transparent p-0.5"
                />
                <Input
                  id={canvasHexId}
                  value={brandKit?.canvasColor ?? ""}
                  placeholder={derivedTokens.bgCanvas}
                  onChange={(e) => handleHexInput("canvasColor", e.target.value)}
                  className="h-8 font-mono text-[11px]"
                />
                {brandKit?.canvasColor && (
                  <button
                    type="button"
                    aria-label="清除画布背景色"
                    onClick={() => updateBrandKit({ canvasColor: undefined })}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {canvasOverrideRejected && (
            <p className="text-[11px] text-amber-400">
              当前画布背景色与主题 {meta.theme} 的明暗度或文字对比度不兼容，已自动回退至基座背景色{" "}
              {derivedTokens.bgCanvas}。
            </p>
          )}
        </section>

        {/* Section 3: Brand Logo */}
        <section className="space-y-3 rounded-lg border border-border bg-background/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground">品牌 Logo 角标</span>
            <div className="flex items-center gap-2">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  void handleUploadLogo(e.target.files?.[0]);
                  e.currentTarget.value = "";
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={uploadingLogo}
                onClick={() => logoInputRef.current?.click()}
                className="h-7 gap-1.5 text-xs"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span>{uploadingLogo ? "上传中..." : "上传 Logo"}</span>
              </Button>
              {brandKit?.logoUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    updateBrandKit({
                      logoUploadId: undefined,
                      logoPath: undefined,
                      logoUrl: undefined,
                    })
                  }
                  className="h-7 gap-1 px-2 text-xs text-rose-400 hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>移除</span>
                </Button>
              )}
            </div>
          </div>

          {logoError && (
            <div className="text-[11px] text-rose-400">{logoError}</div>
          )}

          {brandKit?.logoUrl && (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-card/70 p-2.5">
              <div className="flex h-10 w-24 items-center justify-center rounded border border-border bg-slate-900/60 p-1">
                <img
                  src={brandKit.logoUrl}
                  alt="Brand Logo Preview"
                  className="max-h-full max-w-full object-contain"
                />
              </div>

              <div className="flex flex-1 flex-wrap items-center gap-3">
                <div className="space-y-1">
                  <span className="block text-[11px] text-muted-foreground">
                    角标位置
                  </span>
                  <select
                    aria-label="Logo 角标位置"
                    value={brandKit.logoPosition ?? "top-right"}
                    onChange={(e) =>
                      updateBrandKit({
                        logoPosition: e.target.value as BrandLogoPosition,
                      })
                    }
                    className="h-7 rounded border border-input bg-background px-2 text-xs"
                  >
                    <option value="top-right">右上角</option>
                    <option value="top-left">左上角</option>
                    <option value="bottom-right">右下角（自动避让字幕）</option>
                  </select>
                </div>

                <div className="min-w-[120px] flex-1 space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <Label htmlFor={logoOpacityId} className="text-[11px]">
                      透明度
                    </Label>
                    <span className="font-mono">
                      {Math.round(logoOpacity * 100)}%
                    </span>
                  </div>
                  <input
                    id={logoOpacityId}
                    type="range"
                    min={0.2}
                    max={1}
                    step={0.05}
                    value={logoOpacity}
                    aria-valuetext={`${Math.round(logoOpacity * 100)}%`}
                    onChange={(e) =>
                      updateBrandKit({ logoOpacity: Number(e.target.value) })
                    }
                    style={{ accentColor: "#38BDF8" }}
                    className="w-full cursor-pointer"
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-1.5 text-[11px]">
                  <input
                    type="checkbox"
                    checked={brandKit.hideLogoOnCover ?? false}
                    onChange={(e) =>
                      updateBrandKit({ hideLogoOnCover: e.target.checked })
                    }
                    style={{ accentColor: "#38BDF8" }}
                  />
                  <span>封面页隐藏</span>
                </label>
              </div>
            </div>
          )}
        </section>

        {/* Section 4: AI Image Style Prefix */}
        <section className="space-y-2 rounded-lg border border-border bg-background/40 p-3.5">
          <div className="flex items-center justify-between">
            <Label htmlFor={stylePrefixId} className="font-semibold text-foreground">
              全局 AI 生图风格前缀（`imageStylePrefix`）
            </Label>
            <span className="font-mono text-[11px] text-muted-foreground">
              {stylePrefix.length}/300
            </span>
          </div>
          <Textarea
            id={stylePrefixId}
            rows={2}
            maxLength={300}
            value={stylePrefix}
            onChange={(e) =>
              updateBrandKit({
                imageStylePrefix: e.target.value || undefined,
              })
            }
            placeholder="例如：isometric 3D glassmorphism, subtle cyan rim light, ultra clean dark background, no text"
            className="font-mono text-xs"
          />
          <p className="text-[11px] text-muted-foreground">
            修改风格前缀仅影响 `ai-image` 资产哈希并在下次水合时自动重绘；未改动时 100% 命中缓存。
          </p>
        </section>

        <div className="flex items-center justify-between pt-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!brandKit}
            onClick={() => onUpdateMeta({ brandKit: undefined })}
            className="text-xs text-muted-foreground"
          >
            恢复默认 Brand Kit
          </Button>
          <Button type="button" size="sm" onClick={onClose} className="text-xs">
            完成
          </Button>
        </div>
      </div>
    </NativeModal>
  );
};
