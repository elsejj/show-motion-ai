import { BookmarkPlus, Check, ImagePlus, Plus, RotateCcw, Trash2, Users, Volume2 } from "lucide-react";
import React, { useId, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Textarea } from "../../components/ui/textarea";
import type {
  BrandFontPreset,
  BrandKitConfig,
  BrandLogoPosition,
  FinanceColorScheme,
  ProjectMeta,
  SpeakerVoiceConfig,
} from "../../shared/ir/types";
import { getThemeTokens, parseHexColor } from "../../shared/theme/tokens";
import { api } from "../lib/api";
import { useWorkbenchStore } from "../store/workbench-store";
import { NativeModal } from "./NativeModal";
import { VoiceSelect } from "./VoiceSelect";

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
  const fontPresetId = useId();
  const financeColorSchemeId = useId();
  const stylePrefixId = useId();
  const presetSelectId = useId();
  const presetNameId = useId();
  const logoInputRef = useRef<HTMLInputElement>(null);

  const { brandKits, saveBrandKit, deleteBrandKit } = useWorkbenchStore();

  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string>("");
  const [presetNameInput, setPresetNameInput] = useState<string>(
    meta.brandKit?.name ?? "",
  );
  const [presetBusy, setPresetBusy] = useState(false);
  const [presetMessage, setPresetMessage] = useState<string | null>(null);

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
  const activePreset = brandKits.find((b) => b.id === selectedPresetId) ?? null;

  const toPresetId = (name: string): string => {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32);
    return slug ? `bk_${slug}` : `bk_${Date.now().toString(36)}`;
  };

  const handleSavePreset = async () => {
    const trimmedName = (presetNameInput || brandKit?.name || "").trim();
    if (!trimmedName) {
      setPresetMessage("请先输入团队模板名称");
      return;
    }
    setPresetBusy(true);
    setPresetMessage(null);
    try {
      const targetId = activePreset?.id ?? toPresetId(trimmedName);
      const saved = await saveBrandKit(targetId, {
        name: trimmedName,
        theme: meta.theme,
        brandKit: {
          ...(brandKit ? structuredClone(brandKit) : {}),
          name: trimmedName,
        },
      });
      setSelectedPresetId(saved.id);
      setPresetNameInput(saved.name);
      setPresetMessage(`已保存团队模板「${saved.name}」到工作区`);
    } catch (err) {
      setPresetMessage(
        `保存模板失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setPresetBusy(false);
    }
  };

  const handleApplyPreset = async () => {
    if (!activePreset) return;
    setPresetBusy(true);
    setPresetMessage(null);
    try {
      const cloned = structuredClone(activePreset.brandKit);
      if (cloned.logoUrl && cloned.logoUrl.startsWith("/api/media/")) {
        try {
          const resp = await fetch(cloned.logoUrl);
          if (resp.ok) {
            const blob = await resp.blob();
            const ext = cloned.logoUrl.split(".").pop()?.split("?")[0] || "png";
            const file = new File([blob], `brand-logo.${ext}`, {
              type: blob.type || "image/png",
            });
            const uploaded = await api.uploadAsset(projectId, file);
            cloned.logoUploadId = uploaded.uploadId;
            cloned.logoUrl = uploaded.url;
            cloned.logoPath = undefined;
          }
        } catch {
          // Keep existing logoUrl fallback if snapshot fetch fails
        }
      }
      onUpdateMeta({
        ...(activePreset.theme ? { theme: activePreset.theme } : {}),
        brandKit: cloned,
      });
      setPresetMessage(`已将团队模板「${activePreset.name}」快照应用到当前项目`);
    } finally {
      setPresetBusy(false);
    }
  };

  const handleDeletePreset = async () => {
    if (!activePreset) return;
    setPresetBusy(true);
    setPresetMessage(null);
    try {
      await deleteBrandKit(activePreset.id);
      setSelectedPresetId("");
      setPresetMessage(`已删除团队模板「${activePreset.name}」（不影响历史项目快照）`);
    } catch (err) {
      setPresetMessage(
        `删除模板失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setPresetBusy(false);
    }
  };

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

          <div className="space-y-1 pt-1">
            <Label htmlFor={fontPresetId} className="text-[11px]">
              内置字体预设（fontPreset）
            </Label>
            <select
              id={fontPresetId}
              value={brandKit?.fontPreset ?? "modern-sans"}
              onChange={(e) => {
                const val = e.target.value as BrandFontPreset;
                updateBrandKit({
                  fontPreset: val === "modern-sans" ? undefined : val,
                });
              }}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="modern-sans">
                现代无衬线 (modern-sans · Noto Sans SC)
              </option>
              <option value="tech-mono">
                科技几何等宽 (tech-mono · Space Grotesk + JetBrains Mono)
              </option>
              <option value="editorial-serif">
                社论衬线 (editorial-serif · Noto Serif)
              </option>
            </select>
          </div>

          <div className="space-y-1 pt-1">
            <Label htmlFor={financeColorSchemeId} className="text-[11px]">
              涨跌语义色（financeColorScheme）
            </Label>
            <select
              id={financeColorSchemeId}
              value={brandKit?.financeColorScheme ?? "intl"}
              onChange={(e) => {
                const val = e.target.value as FinanceColorScheme;
                updateBrandKit({
                  financeColorScheme: val === "intl" ? undefined : val,
                });
              }}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="intl">默认国际 (绿涨红跌 · intl)</option>
              <option value="cn">A股模式 (红涨绿跌 · cn)</option>
            </select>
          </div>

          <div className="space-y-1 pt-1">
            <Label htmlFor="deck-chapter-bar" className="text-[11px]">
              顶部章节进度条（showChapterBar）
            </Label>
            <select
              id="deck-chapter-bar"
              value={
                meta.showChapterBar === true
                  ? "on"
                  : meta.showChapterBar === false
                    ? "off"
                    : "auto"
              }
              onChange={(e) => {
                const v = e.target.value;
                onUpdateMeta({
                  showChapterBar:
                    v === "on" ? true : v === "off" ? false : undefined,
                });
              }}
              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="auto">自动（连续章节 ≥ 2 时显示）</option>
              <option value="on">始终显示</option>
              <option value="off">隐藏</option>
            </select>
          </div>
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

        {/* Section 5: Workspace Brand Kit Templates */}
        <section className="space-y-2.5 rounded-lg border border-border bg-background/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground">
              Workspace 团队 Brand Kit 模板（快照复用）
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {brandKits.length} 个模板
            </span>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[180px] flex-1 space-y-1">
              <Label htmlFor={presetSelectId} className="text-[11px]">
                选择已有团队模板
              </Label>
              <select
                id={presetSelectId}
                value={selectedPresetId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedPresetId(id);
                  const found = brandKits.find((b) => b.id === id);
                  if (found) setPresetNameInput(found.name);
                }}
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="">-- 选择团队模板 --</option>
                {brandKits.map((bk) => (
                  <option key={bk.id} value={bk.id}>
                    {bk.name}
                    {bk.theme ? ` (${bk.theme})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!activePreset || presetBusy}
              onClick={() => void handleApplyPreset()}
              className="h-8 gap-1 text-xs"
            >
              <Check className="h-3.5 w-3.5" />
              <span>应用模板</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!activePreset || presetBusy}
              onClick={() => void handleDeletePreset()}
              className="h-8 gap-1 px-2 text-xs text-rose-400 hover:bg-rose-500/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>删除</span>
            </Button>
          </div>

          <div className="flex flex-wrap items-end gap-2 border-t border-border/60 pt-2">
            <div className="min-w-[180px] flex-1 space-y-1">
              <Label htmlFor={presetNameId} className="text-[11px]">
                将当前项目配置保存为团队模板
              </Label>
              <Input
                id={presetNameId}
                value={presetNameInput}
                maxLength={60}
                onChange={(e) => setPresetNameInput(e.target.value)}
                placeholder="例如：Acme Tech Dark 品牌规范"
                className="h-8 text-xs"
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={presetBusy}
              onClick={() => void handleSavePreset()}
              className="h-8 gap-1 text-xs"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-sky-400" />
              <span>{activePreset ? "更新模板" : "存为新模板"}</span>
            </Button>
          </div>

          {presetMessage && (
            <p role="status" className="text-[11px] text-sky-300">
              {presetMessage}
            </p>
          )}
          <p className="text-[11px] text-muted-foreground">
            应用模板或新建项目时会将配色、Logo、字体预设与风格前缀深拷贝固化至项目快照；后续修改团队模板不会影响历史项目导出结果。
          </p>
        </section>

        {/* Section: Multi-Speaker Podcast Voices */}
        <section className="space-y-2.5 rounded-lg border border-border bg-background/40 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-foreground">
              <Users className="h-3.5 w-3.5 text-sky-400" />
              <span>多角色播客音色池 (meta.voices)</span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const existing = meta.voices ?? {};
                const nextIdx = Object.keys(existing).length + 1;
                const candidate =
                  !existing.host
                    ? "host"
                    : !existing.guest
                      ? "guest"
                      : `speaker_${nextIdx}`;
                const nextVoices: Record<string, SpeakerVoiceConfig> = {
                  ...existing,
                  [candidate]: {
                    voice: meta.voice,
                    name: candidate === "host" ? "主理人" : candidate === "guest" ? "嘉宾" : `角色${nextIdx}`,
                    accentColor: candidate === "host" ? "#38BDF8" : "#F59E0B",
                  },
                };
                onUpdateMeta({ voices: nextVoices });
              }}
              className="h-7 gap-1 px-2 text-[11px]"
            >
              <Plus className="h-3 w-3" />
              <span>添加角色</span>
            </Button>
          </div>

          {!meta.voices || Object.keys(meta.voices).length === 0 ? (
            <p className="text-[11px] text-muted-foreground">
              未配置多角色音色池；添加后即可在旁白中使用{" "}
              <code className="font-mono text-sky-300">[say:host]</code> /{" "}
              <code className="font-mono text-amber-300">[say:guest]</code> 实现双人播客对话。
            </p>
          ) : (
            <div className="space-y-2">
              {Object.entries(meta.voices).map(([speakerId, cfg]) => (
                <div
                  key={speakerId}
                  className="space-y-1.5 rounded border border-border/70 bg-background/60 p-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-sky-300">
                      [say:{speakerId}]
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        aria-label={`角色 ${speakerId} 字幕角标颜色`}
                        value={parseHexColor(cfg.accentColor)?.hex ?? "#38BDF8"}
                        onChange={(e) =>
                          onUpdateMeta({
                            voices: {
                              ...meta.voices,
                              [speakerId]: {
                                ...cfg,
                                accentColor: e.target.value.toUpperCase(),
                              },
                            },
                          })
                        }
                        className="h-6 w-7 cursor-pointer rounded border border-input bg-transparent p-0.5"
                      />
                      <button
                        type="button"
                        aria-label={`删除角色 ${speakerId}`}
                        onClick={() => {
                          const next = { ...meta.voices };
                          delete next[speakerId];
                          onUpdateMeta({
                            voices: Object.keys(next).length > 0 ? next : undefined,
                          });
                        }}
                        className="text-rose-400 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Input
                      aria-label={`角色 ${speakerId} 显示名`}
                      value={cfg.name ?? ""}
                      onChange={(e) =>
                        onUpdateMeta({
                          voices: {
                            ...meta.voices,
                            [speakerId]: {
                              ...cfg,
                              name: e.target.value || undefined,
                            },
                          },
                        })
                      }
                      placeholder="显示名称（如 主理人）"
                      className="h-7 text-[11px]"
                    />
                    <VoiceSelect
                      value={cfg.voice}
                      onChange={(voice) =>
                        onUpdateMeta({
                          voices: {
                            ...meta.voices,
                            [speakerId]: { ...cfg, voice },
                          },
                        })
                      }
                      ariaLabel={`角色 ${speakerId} TTS 音色`}
                      className="h-7 text-[11px]"
                    />
                  </div>
                  <Input
                    aria-label={`角色 ${speakerId} 语气指令`}
                    value={(cfg.voiceInstructions ?? []).join(", ")}
                    onChange={(e) => {
                      const list = e.target.value
                        .split(/[,，\n]+/)
                        .map((s) => s.trim())
                        .filter((s) => s.length > 0);
                      onUpdateMeta({
                        voices: {
                          ...meta.voices,
                          [speakerId]: {
                            ...cfg,
                            voiceInstructions: list.length > 0 ? list : undefined,
                          },
                        },
                      });
                    }}
                    placeholder="专属语气指令（逗号分隔，可选）"
                    className="h-7 text-[11px]"
                  />
                </div>
              ))}
            </div>
          )}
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
