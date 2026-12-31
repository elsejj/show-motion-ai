import type { TransitionType } from "../../../shared/ir/types";
import { createZipArchive, parseZipEntries } from "../../utils/zip";

export interface SlidePostProcessSpec {
  slideNumber: number; // 1-based (ppt/slides/slide{N}.xml)
  transition: TransitionType;
  chapter?: string;
  clickSteps: Array<{
    targetPrefixes: string[];
  }>;
}

export interface PptxPostProcessInput {
  pptxBytes: Uint8Array;
  slides: SlidePostProcessSpec[];
  defaultSectionName?: string;
}

const SECTION_LIST_EXT_URI = "{521415D9-36F7-43E2-AB2F-B90AF26B5E84}";

export function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function unescapeXmlAttr(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

function readXmlAttr(tag: string, attrName: string): string | undefined {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*"([^"]*)"`);
  const m = re.exec(tag);
  return m ? unescapeXmlAttr(m[1]!) : undefined;
}

export function buildTransitionXml(transition: TransitionType): string {
  switch (transition) {
    case "none":
      return "";
    case "fade":
      return `<p:transition spd="fast"><p:fade/></p:transition>`;
    case "slide-left":
      return `<p:transition spd="fast"><p:push dir="l"/></p:transition>`;
    case "slide-up":
      return `<p:transition spd="fast"><p:push dir="u"/></p:transition>`;
    case "wipe":
      return `<p:transition spd="fast"><p:wipe dir="l"/></p:transition>`;
    case "iris":
      return `<p:transition spd="fast"><p:circle/></p:transition>`;
    case "clock-wipe":
      return `<p:transition spd="fast"><p:wheel spokes="1"/></p:transition>`;
    default:
      return `<p:transition spd="fast"><p:fade/></p:transition>`;
  }
}

export function extractMatchingShapeIds(
  slideXml: string,
  prefixes: string[],
): string[] {
  if (prefixes.length === 0) return [];
  const matches: string[] = [];
  const seen = new Set<string>();
  const tagRe = /<p:cNvPr\b[^>]*>/g;
  let m: RegExpExecArray | null;

  while ((m = tagRe.exec(slideXml)) !== null) {
    const tag = m[0];
    const id = readXmlAttr(tag, "id");
    if (!id || seen.has(id)) continue;
    const name = readXmlAttr(tag, "name") ?? "";
    const descr = readXmlAttr(tag, "descr") ?? "";

    const matched = prefixes.some(
      (prefix) =>
        prefix.length > 0 &&
        (name === prefix ||
          name.startsWith(prefix) ||
          descr === prefix ||
          descr.startsWith(prefix)),
    );
    if (matched) {
      seen.add(id);
      matches.push(id);
    }
  }

  return matches;
}

export function buildTimingXml(clickSpIdGroups: string[][]): string {
  const validGroups = clickSpIdGroups
    .map((group) => {
      const seen = new Set<string>();
      return group.filter((id) => {
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
    })
    .filter((g) => g.length > 0);

  if (validGroups.length === 0) return "";

  let nextId = 1;
  const allocId = () => nextId++;

  const rootId = allocId();
  const mainSeqId = allocId();

  const clickGroupXmlParts: string[] = [];
  const animatedSpIds: string[] = [];
  const seenAnimated = new Set<string>();

  for (const group of validGroups) {
    const outerParId = allocId();
    const innerParId = allocId();
    const itemParts: string[] = [];

    for (let i = 0; i < group.length; i++) {
      const spId = group[i]!;
      if (!seenAnimated.has(spId)) {
        seenAnimated.add(spId);
        animatedSpIds.push(spId);
      }

      const itemParId = allocId();
      const setId = allocId();
      const animEffectId = allocId();
      const nodeType = i === 0 ? "clickEffect" : "withEffect";

      itemParts.push(
        `<p:par>` +
          `<p:cTn id="${itemParId}" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="${nodeType}">` +
          `<p:stCondLst><p:cond delay="0"/></p:stCondLst>` +
          `<p:childTnLst>` +
          `<p:set>` +
          `<p:cBhvr>` +
          `<p:cTn id="${setId}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>` +
          `<p:tgtEl><p:spTgt spid="${escapeXmlAttr(spId)}"/></p:tgtEl>` +
          `<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst>` +
          `</p:cBhvr>` +
          `<p:to><p:strVal val="visible"/></p:to>` +
          `</p:set>` +
          `<p:animEffect transition="in" filter="fade">` +
          `<p:cBhvr>` +
          `<p:cTn id="${animEffectId}" dur="280"/>` +
          `<p:tgtEl><p:spTgt spid="${escapeXmlAttr(spId)}"/></p:tgtEl>` +
          `</p:cBhvr>` +
          `</p:animEffect>` +
          `</p:childTnLst>` +
          `</p:cTn>` +
          `</p:par>`,
      );
    }

    clickGroupXmlParts.push(
      `<p:par>` +
        `<p:cTn id="${outerParId}" fill="hold">` +
        `<p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>` +
        `<p:childTnLst>` +
        `<p:par>` +
        `<p:cTn id="${innerParId}" fill="hold">` +
        `<p:stCondLst><p:cond delay="0"/></p:stCondLst>` +
        `<p:childTnLst>${itemParts.join("")}</p:childTnLst>` +
        `</p:cTn>` +
        `</p:par>` +
        `</p:childTnLst>` +
        `</p:cTn>` +
        `</p:par>`,
    );
  }

  const bldLstXml = animatedSpIds
    .map((spId) => `<p:bldP spid="${escapeXmlAttr(spId)}" grpId="0"/>`)
    .join("");

  return (
    `<p:timing>` +
    `<p:tnLst>` +
    `<p:par>` +
    `<p:cTn id="${rootId}" dur="indefinite" restart="never" nodeType="tmRoot">` +
    `<p:childTnLst>` +
    `<p:seq concurrent="1" nextAc="seek">` +
    `<p:cTn id="${mainSeqId}" dur="indefinite" nodeType="mainSeq">` +
    `<p:childTnLst>${clickGroupXmlParts.join("")}</p:childTnLst>` +
    `</p:cTn>` +
    `<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>` +
    `<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>` +
    `</p:seq>` +
    `</p:childTnLst>` +
    `</p:cTn>` +
    `</p:par>` +
    `</p:tnLst>` +
    `<p:bldLst>${bldLstXml}</p:bldLst>` +
    `</p:timing>`
  );
}

export function injectSlideTransitionAndTiming(
  slideXml: string,
  transitionXml: string,
  timingXml: string,
): string {
  // Remove existing <p:transition> and <p:timing> to keep idempotency and ECMA-376 element order
  let cleaned = slideXml
    .replace(/<p:transition\b[^>]*\/>/g, "")
    .replace(/<p:transition\b[^>]*>[\s\S]*?<\/p:transition>/g, "")
    .replace(/<p:timing\b[^>]*\/>/g, "")
    .replace(/<p:timing\b[^>]*>[\s\S]*?<\/p:timing>/g, "");

  const payload = `${transitionXml}${timingXml}`;
  if (!payload) return cleaned;

  const extIdx = cleaned.indexOf("<p:extLst");
  if (extIdx >= 0) {
    return `${cleaned.slice(0, extIdx)}${payload}${cleaned.slice(extIdx)}`;
  }

  const closeTag = "</p:sld>";
  const closeIdx = cleaned.lastIndexOf(closeTag);
  if (closeIdx >= 0) {
    return `${cleaned.slice(0, closeIdx)}${payload}${cleaned.slice(closeIdx)}`;
  }
  return cleaned;
}

function deterministicSectionGuid(index: number, name: string): string {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(`show-motion-section:${index}:${name}`);
  const hex = hasher.digest("hex").toUpperCase();
  return `{${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-A${hex.slice(17, 20)}-${hex.slice(20, 32)}}`;
}

export function injectPresentationSections(
  presentationXml: string,
  slideChapters: Array<string | undefined>,
  defaultSectionName = "开场",
): string {
  const hasAnyChapter = slideChapters.some((ch) => Boolean(ch?.trim()));
  if (!hasAnyChapter) return presentationXml;

  const sldIdLstMatch = /<p:sldIdLst\b[^>]*>([\s\S]*?)<\/p:sldIdLst>/.exec(
    presentationXml,
  );
  if (!sldIdLstMatch) return presentationXml;

  const sldIds: string[] = [];
  const sldIdRe = /<p:sldId\b[^>]*\bid="(\d+)"/g;
  let m: RegExpExecArray | null;
  while ((m = sldIdRe.exec(sldIdLstMatch[1]!)) !== null) {
    sldIds.push(m[1]!);
  }
  if (sldIds.length === 0) return presentationXml;

  const sections: Array<{ name: string; sldIds: string[] }> = [];
  let activeName = defaultSectionName.trim() || "开场";

  for (let i = 0; i < sldIds.length; i++) {
    const rawChapter = slideChapters[i]?.trim();
    if (rawChapter) {
      activeName = rawChapter;
    }
    const prev = sections.at(-1);
    if (prev && prev.name === activeName) {
      prev.sldIds.push(sldIds[i]!);
    } else {
      sections.push({ name: activeName, sldIds: [sldIds[i]!] });
    }
  }

  const sectionXml = sections
    .map((sec, idx) => {
      const guid = deterministicSectionGuid(idx, sec.name);
      const idNodes = sec.sldIds
        .map((id) => `<p14:sldId id="${escapeXmlAttr(id)}"/>`)
        .join("");
      return `<p14:section name="${escapeXmlAttr(sec.name)}" id="${guid}"><p14:sldIdLst>${idNodes}</p14:sldIdLst></p14:section>`;
    })
    .join("");

  const sectionExt =
    `<p:ext uri="${SECTION_LIST_EXT_URI}">` +
    `<p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">${sectionXml}</p14:sectionLst>` +
    `</p:ext>`;

  // Remove any existing section list extension block first
  const cleaned = presentationXml.replace(
    new RegExp(
      `<p:ext\\s+uri="${SECTION_LIST_EXT_URI.replace(/[{}]/g, "\\$&")}"[\\s\\S]*?<\\/p:ext>`,
      "g",
    ),
    "",
  );

  const extLstCloseIdx = cleaned.lastIndexOf("</p:extLst>");
  if (extLstCloseIdx >= 0) {
    return `${cleaned.slice(0, extLstCloseIdx)}${sectionExt}${cleaned.slice(extLstCloseIdx)}`;
  }

  const presCloseTag = "</p:presentation>";
  const presCloseIdx = cleaned.lastIndexOf(presCloseTag);
  if (presCloseIdx >= 0) {
    return `${cleaned.slice(0, presCloseIdx)}<p:extLst>${sectionExt}</p:extLst>${cleaned.slice(presCloseIdx)}`;
  }

  return cleaned;
}

export function normalizeSlideShapeIds(slideXml: string): string {
  const spTreeStart = slideXml.indexOf("<p:spTree");
  const spTreeEnd = slideXml.lastIndexOf("</p:spTree>");
  if (spTreeStart < 0 || spTreeEnd < spTreeStart) return slideXml;

  const before = slideXml.slice(0, spTreeStart);
  const spTree = slideXml.slice(spTreeStart, spTreeEnd);
  const after = slideXml.slice(spTreeEnd);

  let nextId = 1;
  const rewritten = spTree.replace(/<p:cNvPr\b[^>]*>/g, (tag) => {
    const id = String(nextId++);
    if (/\bid\s*=\s*"[^"]*"/.test(tag)) {
      return tag.replace(/\bid\s*=\s*"[^"]*"/, `id="${id}"`);
    }
    return tag.replace(/^<p:cNvPr\b/, `<p:cNvPr id="${id}"`);
  });

  return `${before}${rewritten}${after}`;
}

export function postProcessPptxBuffer(input: PptxPostProcessInput): Uint8Array {
  const entries = parseZipEntries(input.pptxBytes);
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8");

  const slideSpecByPath = new Map<string, SlidePostProcessSpec>();
  for (const spec of input.slides) {
    slideSpecByPath.set(`ppt/slides/slide${spec.slideNumber}.xml`, spec);
  }

  const orderedChapters = [...input.slides]
    .sort((a, b) => a.slideNumber - b.slideNumber)
    .map((s) => s.chapter);

  const updatedEntries = entries.map((entry) => {
    const spec = slideSpecByPath.get(entry.path);
    if (spec) {
      const rawXml = normalizeSlideShapeIds(decoder.decode(entry.bytes));
      const transitionXml = buildTransitionXml(spec.transition);
      const clickSpIdGroups = spec.clickSteps.map((step) =>
        extractMatchingShapeIds(rawXml, step.targetPrefixes),
      );
      const timingXml = buildTimingXml(clickSpIdGroups);
      const nextXml = injectSlideTransitionAndTiming(
        rawXml,
        transitionXml,
        timingXml,
      );
      return { name: entry.path, data: encoder.encode(nextXml) };
    }

    if (entry.path === "ppt/presentation.xml") {
      const rawXml = decoder.decode(entry.bytes);
      const nextXml = injectPresentationSections(
        rawXml,
        orderedChapters,
        input.defaultSectionName ?? "开场",
      );
      return { name: entry.path, data: encoder.encode(nextXml) };
    }

    return { name: entry.path, data: entry.bytes };
  });

  return createZipArchive(updatedEntries);
}
