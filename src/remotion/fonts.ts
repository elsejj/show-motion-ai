import { useEffect, useState } from "react";
import { cancelRender, continueRender, delayRender } from "remotion";
import jetBrainsMonoBoldUrl from "../../assets/fonts/JetBrainsMono-Bold.woff2";
import jetBrainsMonoRegularUrl from "../../assets/fonts/JetBrainsMono-Regular.woff2";
import notoSansSCBoldUrl from "../../assets/fonts/NotoSansSC-Bold.woff2";
import notoSansSCRegularUrl from "../../assets/fonts/NotoSansSC-Regular.woff2";
import notoSerifBoldUrl from "../../assets/fonts/NotoSerif-Bold.ttf";
import notoSerifRegularUrl from "../../assets/fonts/NotoSerif-Regular.ttf";
import spaceGroteskBoldUrl from "../../assets/fonts/SpaceGrotesk-Bold.ttf";
import spaceGroteskRegularUrl from "../../assets/fonts/SpaceGrotesk-Regular.ttf";

export { FONT_PRESETS, getFontPresetStacks } from "../shared/theme/tokens";

interface FontSpec {
  family: string;
  url: string;
  weight: string;
  format: "woff2" | "truetype";
}

const LOCAL_FONT_SPECS: FontSpec[] = [
  { family: "Noto Sans SC", url: notoSansSCRegularUrl, weight: "400", format: "woff2" },
  { family: "Noto Sans SC", url: notoSansSCBoldUrl, weight: "700", format: "woff2" },
  { family: "JetBrains Mono", url: jetBrainsMonoRegularUrl, weight: "400", format: "woff2" },
  { family: "JetBrains Mono", url: jetBrainsMonoBoldUrl, weight: "700", format: "woff2" },
  { family: "Space Grotesk", url: spaceGroteskRegularUrl, weight: "400", format: "truetype" },
  { family: "Space Grotesk", url: spaceGroteskBoldUrl, weight: "700", format: "truetype" },
  { family: "Noto Serif", url: notoSerifRegularUrl, weight: "400", format: "truetype" },
  { family: "Noto Serif", url: notoSerifBoldUrl, weight: "700", format: "truetype" },
];

let fontsLoaded = false;
let loadPromise: Promise<void> | null = null;

export function loadRemotionFonts(): Promise<void> {
  if (fontsLoaded) return Promise.resolve();
  if (loadPromise) return loadPromise;

  if (typeof document === "undefined" || typeof FontFace === "undefined") {
    fontsLoaded = true;
    return Promise.resolve();
  }

  loadPromise = Promise.all(
    LOCAL_FONT_SPECS.map(async (spec) => {
      const face = new FontFace(
        spec.family,
        `url(${spec.url}) format("${spec.format}")`,
        {
          weight: spec.weight,
          style: "normal",
          display: "swap",
        },
      );
      const loaded = await face.load();
      document.fonts.add(loaded);
    }),
  )
    .then(async () => {
      await document.fonts.ready;
      fontsLoaded = true;
    })
    .catch((err) => {
      loadPromise = null;
      throw err;
    });

  return loadPromise;
}

export function useRemotionFonts(): boolean {
  const [ready, setReady] = useState<boolean>(() => fontsLoaded);
  const [handle] = useState<number | null>(() => {
    if (fontsLoaded || typeof document === "undefined") return null;
    return delayRender("load-fonts");
  });

  useEffect(() => {
    if (ready) {
      if (handle !== null) continueRender(handle);
      return;
    }

    let cancelled = false;
    loadRemotionFonts()
      .then(() => {
        if (!cancelled) {
          setReady(true);
        }
        if (handle !== null) {
          continueRender(handle);
        }
      })
      .catch((err) => {
        if (handle !== null) {
          cancelRender(err);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [handle, ready]);

  return ready;
}
