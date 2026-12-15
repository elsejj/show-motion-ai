import mermaid from "mermaid";
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

const useIsomorphicLayoutEffect =
  typeof document !== "undefined" ? useLayoutEffect : useEffect;
import { useDelayRender, useRemotionEnvironment } from "remotion";
import type { ThemeTokens } from "../../shared/theme/tokens";
import { loadRemotionFonts } from "../fonts";

interface CachedMermaidEntry {
  baseId: string;
  svg: string;
}

const MAX_CACHE_ENTRIES = 64;
const svgCache = new Map<string, CachedMermaidEntry>();
const inFlightRenders = new Map<string, Promise<CachedMermaidEntry>>();

let renderCounter = 0;
let renderQueue: Promise<unknown> = Promise.resolve();

function buildCacheKey(source: string, theme: ThemeTokens): string {
  return `${theme.id}\0${theme.mermaidTheme}\0${theme.fontBody}\0${source}`;
}

function setCachedEntry(key: string, entry: CachedMermaidEntry): void {
  if (svgCache.has(key)) {
    svgCache.delete(key);
  } else if (svgCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = svgCache.keys().next().value;
    if (oldestKey !== undefined) {
      svgCache.delete(oldestKey);
    }
  }
  svgCache.set(key, entry);
}

/**
 * Normalize Mermaid's generated SVG so it scales proportionally inside any
 * container (`object-fit: contain` behavior) without max-width clamping.
 */
function normalizeMermaidSvg(rawSvg: string): string {
  if (typeof DOMParser === "undefined") {
    return rawSvg;
  }

  const doc = new DOMParser().parseFromString(rawSvg, "image/svg+xml");
  const svgEl = doc.querySelector("svg");
  if (!svgEl) {
    return rawSvg;
  }

  if (!svgEl.getAttribute("viewBox")) {
    const wAttr = parseFloat(svgEl.getAttribute("width") ?? "");
    const hAttr = parseFloat(svgEl.getAttribute("height") ?? "");
    if (Number.isFinite(wAttr) && Number.isFinite(hAttr) && wAttr > 0 && hAttr > 0) {
      svgEl.setAttribute("viewBox", `0 0 ${wAttr} ${hAttr}`);
    }
  }

  svgEl.setAttribute("width", "100%");
  svgEl.setAttribute("height", "100%");
  svgEl.setAttribute("preserveAspectRatio", "xMidYMid meet");
  svgEl.style.maxWidth = "100%";
  svgEl.style.maxHeight = "100%";
  svgEl.style.width = "100%";
  svgEl.style.height = "100%";
  svgEl.style.display = "block";

  return new XMLSerializer().serializeToString(svgEl);
}

/**
 * Serialize `mermaid.initialize` + `mermaid.render` calls so concurrent
 * mounts (e.g. StoryboardWall thumbnails or TransitionSeries) never race on
 * Mermaid's global config or temporary DOM state.
 */
function renderMermaidCached(
  source: string,
  theme: ThemeTokens,
): Promise<CachedMermaidEntry> {
  const key = buildCacheKey(source, theme);
  const existing = svgCache.get(key);
  if (existing) {
    return Promise.resolve(existing);
  }

  const pending = inFlightRenders.get(key);
  if (pending) {
    return pending;
  }

  const job = renderQueue.then(async () => {
    const cachedAfterWait = svgCache.get(key);
    if (cachedAfterWait) {
      return cachedAfterWait;
    }

    await loadRemotionFonts().catch(() => undefined);

    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "loose",
      theme: theme.mermaidTheme,
      fontFamily: theme.fontBody,
      flowchart: {
        htmlLabels: true,
        wrappingWidth: 320,
        nodeSpacing: 44,
        rankSpacing: 52,
      },
      themeCSS: ".nodeLabel { text-wrap: balance; }",
      themeVariables: {
        fontSize: "20px",
        primaryColor: theme.bgElevated,
        primaryTextColor: theme.textPrimary,
        primaryBorderColor: theme.accentPrimary,
        lineColor: theme.textSecondary,
        secondaryColor: theme.bgSurface,
        tertiaryColor: theme.bgCanvas,
        textColor: theme.textPrimary,
      },
    });

    const baseId = `mmd_tpl_${++renderCounter}`;
    try {
      const rendered = await mermaid.render(baseId, source);
      const entry: CachedMermaidEntry = {
        baseId,
        svg: normalizeMermaidSvg(rendered.svg),
      };
      setCachedEntry(key, entry);
      return entry;
    } finally {
      // Mermaid leaves an off-screen container on parse failures in some versions.
      if (typeof document !== "undefined") {
        document.getElementById(`d${baseId}`)?.remove();
        document.getElementById(baseId)?.remove();
      }
    }
  });

  renderQueue = job.catch(() => undefined);
  inFlightRenders.set(key, job);
  job.finally(() => {
    inFlightRenders.delete(key);
  });

  return job;
}

export function getCachedMermaidSvg(
  source: string,
  theme: ThemeTokens,
): CachedMermaidEntry | null {
  return svgCache.get(buildCacheKey(source, theme)) ?? null;
}

export interface MermaidDiagramProps {
  source: string;
  theme: ThemeTokens;
  borderRadius?: number;
  debounceMs?: number;
  enableDelayRender?: boolean;
  onError?: (message: string) => void;
  style?: React.CSSProperties;
}

export const MermaidDiagram: React.FC<MermaidDiagramProps> = ({
  source,
  theme,
  borderRadius = 0,
  debounceMs = 0,
  enableDelayRender = true,
  onError,
  style,
}) => {
  const reactId = useId();
  const instanceId = useMemo(
    () => `mmd_${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`,
    [reactId],
  );

  const env = useRemotionEnvironment();
  const { delayRender, continueRender } = useDelayRender();
  const shouldDelay = enableDelayRender && (env.isRendering || env.isPlayer);

  const trimmedSource = source.trim();
  const cacheKey = buildCacheKey(trimmedSource, theme);
  const syncHit = trimmedSource ? svgCache.get(cacheKey) ?? null : null;

  const [state, setState] = useState<{
    key: string;
    entry: CachedMermaidEntry | null;
    error: string | null;
  }>(() => ({
    key: cacheKey,
    entry: syncHit,
    error: trimmedSource ? null : "Empty Mermaid diagram source",
  }));

  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useIsomorphicLayoutEffect(() => {
    if (!trimmedSource) {
      const msg = "Empty Mermaid diagram source";
      setState({ key: cacheKey, entry: null, error: msg });
      onErrorRef.current?.(msg);
      return;
    }

    const immediate = svgCache.get(cacheKey);
    if (immediate) {
      setState({ key: cacheKey, entry: immediate, error: null });
      return;
    }

    let cancelled = false;
    const handle =
      shouldDelay && typeof document !== "undefined"
        ? delayRender(`mermaid:${instanceId}`)
        : null;

    const releaseHandle = () => {
      if (handle !== null) {
        continueRender(handle);
      }
    };

    const runRender = () => {
      renderMermaidCached(trimmedSource, theme)
        .then((entry) => {
          if (cancelled) return;
          setState({ key: cacheKey, entry, error: null });
        })
        .catch((err) => {
          if (cancelled) return;
          const message = err instanceof Error ? err.message : String(err);
          setState({ key: cacheKey, entry: null, error: message });
          onErrorRef.current?.(message);
        })
        .finally(() => {
          releaseHandle();
        });
    };

    if (debounceMs > 0 && !env.isRendering) {
      const timer = setTimeout(runRender, debounceMs);
      return () => {
        cancelled = true;
        clearTimeout(timer);
        releaseHandle();
      };
    }

    runRender();
    return () => {
      cancelled = true;
      releaseHandle();
    };
  }, [
    cacheKey,
    continueRender,
    debounceMs,
    delayRender,
    env.isRendering,
    instanceId,
    shouldDelay,
    theme,
    trimmedSource,
  ]);

  const activeEntry = syncHit ?? (state.key === cacheKey ? state.entry : null);
  const activeError = syncHit ? null : state.key === cacheKey ? state.error : null;

  const instanceSvg = useMemo(() => {
    if (!activeEntry) return null;
    // Rewrite base template ID so simultaneous mounts (thumbnails/transitions) never collide.
    return activeEntry.svg.replaceAll(activeEntry.baseId, instanceId);
  }, [activeEntry, instanceId]);

  if (activeError) {
    return null;
  }

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius,
        overflow: "hidden",
        ...style,
      }}
      dangerouslySetInnerHTML={instanceSvg ? { __html: instanceSvg } : undefined}
    />
  );
};
