import { describe, expect, test } from "bun:test";
import {
  createDefaultScene,
  createSampleDeckDraftIR,
  getDraftIRJsonSchema,
  getSingleSceneJsonSchema,
  type SceneType,
} from "../../src/shared/ir";
import {
  validateDraftIR,
  validateScene,
  weightedLength,
} from "../../src/shared/validator";

describe("weightedLength", () => {
  test("counts CJK as 1.0 and ASCII as 0.5 rounded up", () => {
    expect(weightedLength("abcd")).toBe(2);
    expect(weightedLength("abc")).toBe(2);
    expect(weightedLength("中文ABC")).toBe(4); // 2 + 1.5 -> ceil 4
    expect(weightedLength("你好世界")).toBe(4);
  });
});

describe("default scenes & JSON schema", () => {
  test("all 7 default scenes and sample deck pass validation", () => {
    const types: SceneType[] = [
      "cover",
      "statement",
      "steps",
      "compare",
      "code",
      "metrics",
      "media",
    ];
    for (const type of types) {
      const res = validateScene(createDefaultScene(type));
      expect(res.valid).toBe(true);
      expect(res.issues).toEqual([]);
    }

    const deckRes = validateDraftIR(createSampleDeckDraftIR());
    expect(deckRes.valid).toBe(true);
    expect(deckRes.issues).toEqual([]);
  });

  test("JSON schema helpers serialize cleanly without FSA-bloating bounds", () => {
    const draftJson = JSON.stringify(getDraftIRJsonSchema());
    const sceneJson = JSON.stringify(getSingleSceneJsonSchema());
    expect(draftJson).toContain("schemaVersion");
    expect(sceneJson).toContain("oneOf");
    for (const key of ['"pattern":', '"maxItems":', '"minimum":', '"maximum":', '"prefixItems":']) {
      expect(draftJson).not.toContain(key);
      expect(sceneJson).not.toContain(key);
    }
  });
});

describe("validator gate error rules", () => {
  test("rejects duplicate scene IDs and invalid schema via E_SCHEMA", () => {
    const deck = createSampleDeckDraftIR();
    deck.scenes[1]!.id = deck.scenes[0]!.id;
    const res = validateDraftIR(deck);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === "E_SCHEMA")).toBe(true);

    const badSchema = validateScene({ id: "bad", type: "cover" });
    expect(badSchema.valid).toBe(false);
    expect(badSchema.issues[0]!.code).toBe("E_SCHEMA");
  });

  test("catches unknown tags and out-of-range pauses via E_NARRATION_SYNTAX", () => {
    const scene = createDefaultScene("cover");
    scene.narration = "欢迎[bad_tag]来到系统介绍[pause:50ms]，这里演示全流程核心能力。";
    const res = validateScene(scene);
    expect(res.valid).toBe(false);
    const syntaxIssues = res.issues.filter((i) => i.code === "E_NARRATION_SYNTAX");
    expect(syntaxIssues).toHaveLength(2);
  });

  test("catches cross-type reference misuse like [mark:box_mono] via E_REF_INTEGRITY", () => {
    const scene = createDefaultScene("compare");
    if (scene.type === "compare") {
      scene.content.slots.left.id = "box_mono";
    }
    scene.narration =
      "这是对比场景，我们用[mark:box_mono]来尝试引用只能显现的栏位元素。";
    const res = validateScene(scene);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === "E_REF_INTEGRITY")).toBe(true);
  });

  test("catches title and slot overflows across scene types", () => {
    const cover = createDefaultScene("cover");
    if (cover.type === "cover") {
      cover.content.title = "这是一个故意超过二十个中文字符长度限制的超级大标题文本";
    }
    expect(
      validateScene(cover).issues.some((i) => i.code === "E_OVERFLOW_TITLE"),
    ).toBe(true);

    const code = createDefaultScene("code");
    if (code.type === "code") {
      code.content.code = "a".repeat(80);
      code.content.highlights = [{ id: "hl_sig", lines: [1, 3] }];
    }
    const codeIssues = validateScene(code).issues;
    expect(codeIssues.some((i) => i.code === "E_OVERFLOW_SLOTS")).toBe(true);

    const steps = createDefaultScene("steps");
    if (steps.type === "steps") {
      steps.content.steps[0]!.title = "这个步骤标题也故意超过了十六个汉字的长度";
    }
    expect(
      validateScene(steps).issues.some((i) => i.code === "E_OVERFLOW_SLOTS"),
    ).toBe(true);
  });

  test("catches narration pace out of bounds via E_NARRATION_PACE", () => {
    const shortScene = createDefaultScene("cover");
    shortScene.narration = "太短了。";
    expect(
      validateScene(shortScene).issues.some((i) => i.code === "E_NARRATION_PACE"),
    ).toBe(true);
  });

  test("catches missing media asset reference via E_ASSET_REF", () => {
    const media = createDefaultScene("media");
    if (media.type === "media") {
      media.content.assetId = "missing_asset";
    }
    expect(
      validateScene(media).issues.some((i) => i.code === "E_ASSET_REF"),
    ).toBe(true);
  });

  test("catches missing targetText substring via E_EMPHASIS_TARGET", () => {
    const stmt = createDefaultScene("statement");
    if (stmt.type === "statement") {
      stmt.content.statement.emphasis = {
        id: "stmt_mark",
        mark: "highlight",
        targetText: "不存在的词组",
      };
    }
    expect(
      validateScene(stmt).issues.some((i) => i.code === "E_EMPHASIS_TARGET"),
    ).toBe(true);
  });
});
