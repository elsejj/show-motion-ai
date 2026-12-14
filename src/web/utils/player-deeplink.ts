export interface PlayerDeepLinkParams {
  project?: string;
  scene?: string;
  mode?: "scene" | "deck";
  captions?: boolean;
  frame?: number;
  autoplay?: boolean;
  bare?: boolean;
}

function parseBoolParam(raw: string | null): boolean | undefined {
  if (raw === null) return undefined;
  const val = raw.trim().toLowerCase();
  if (val === "1" || val === "true" || val === "yes") return true;
  if (val === "0" || val === "false" || val === "no") return false;
  return undefined;
}

export function parsePlayerDeepLink(search: string): PlayerDeepLinkParams {
  const normalized = search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(normalized);
  const result: PlayerDeepLinkParams = {};

  const project = params.get("project")?.trim();
  if (project) result.project = project;

  const scene = params.get("scene")?.trim();
  if (scene) result.scene = scene;

  const mode = params.get("mode")?.trim().toLowerCase();
  if (mode === "scene" || mode === "deck") {
    result.mode = mode;
  }

  const captions = parseBoolParam(params.get("captions"));
  if (captions !== undefined) result.captions = captions;

  const rawFrame = params.get("frame")?.trim();
  if (rawFrame) {
    const parsed = Number.parseInt(rawFrame, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      result.frame = parsed;
    }
  }

  const autoplay = parseBoolParam(params.get("autoplay"));
  if (autoplay !== undefined) result.autoplay = autoplay;

  const bare = parseBoolParam(params.get("bare"));
  if (bare !== undefined) result.bare = bare;

  return result;
}

export function buildPlayerDeepLinkSearch(input: PlayerDeepLinkParams): string {
  const params = new URLSearchParams();
  if (input.project) params.set("project", input.project);
  if (input.scene) params.set("scene", input.scene);
  if (input.mode) params.set("mode", input.mode);
  if (input.captions !== undefined) {
    params.set("captions", input.captions ? "1" : "0");
  }
  if (input.frame !== undefined && Number.isFinite(input.frame) && input.frame >= 0) {
    params.set("frame", String(Math.floor(input.frame)));
  }
  if (input.autoplay) params.set("autoplay", "1");
  if (input.bare) params.set("bare", "1");
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function syncPlayerDeepLinkUrl(input: PlayerDeepLinkParams): void {
  if (typeof window === "undefined" || !window.history?.replaceState) return;
  const search = buildPlayerDeepLinkSearch(input);
  const nextUrl = `${window.location.pathname}${search}${window.location.hash}`;
  window.history.replaceState(null, "", nextUrl);
}
