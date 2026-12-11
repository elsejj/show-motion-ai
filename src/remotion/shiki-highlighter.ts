import { createHighlighterCoreSync, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import bash from "shiki/langs/bash.mjs";
import go from "shiki/langs/go.mjs";
import javascript from "shiki/langs/javascript.mjs";
import json from "shiki/langs/json.mjs";
import python from "shiki/langs/python.mjs";
import rust from "shiki/langs/rust.mjs";
import sql from "shiki/langs/sql.mjs";
import typescript from "shiki/langs/typescript.mjs";
import yaml from "shiki/langs/yaml.mjs";
import githubDark from "shiki/themes/github-dark.mjs";
import githubLight from "shiki/themes/github-light.mjs";
import vitesseLight from "shiki/themes/vitesse-light.mjs";
import type { CodeLanguage } from "../shared/ir/types";
import type { ShikiThemeName } from "../shared/theme/tokens";

export interface HighlightToken {
  content: string;
  color?: string;
}

let highlighterInstance: HighlighterCore | null = null;

function getHighlighter(): HighlighterCore {
  if (!highlighterInstance) {
    highlighterInstance = createHighlighterCoreSync({
      themes: [githubDark, githubLight, vitesseLight],
      langs: [
        typescript,
        javascript,
        python,
        go,
        rust,
        sql,
        bash,
        json,
        yaml,
      ],
      engine: createJavaScriptRegexEngine(),
    });
  }
  return highlighterInstance;
}

export function highlightCodeLines(
  code: string,
  language: CodeLanguage,
  theme: ShikiThemeName,
): { bg: string; fg: string; lines: HighlightToken[][] } {
  const hl = getHighlighter();
  const result = hl.codeToTokens(code, {
    lang: language,
    theme,
  });

  return {
    bg: result.bg ?? "#0d1117",
    fg: result.fg ?? "#e6edf3",
    lines: result.tokens.map((line) =>
      line.map((tok) => ({
        content: tok.content,
        color: tok.color,
      })),
    ),
  };
}
