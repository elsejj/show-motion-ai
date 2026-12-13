import path from "node:path";
import { z } from "zod";
import { createSampleDeckDraftIR } from "../src/shared/ir/defaults";
import { draftIRSchema } from "../src/shared/ir/schemas";

const REFERENCES_DIR = path.resolve(
  import.meta.dir,
  "../.agents/skills/draft-ir-guide/references",
);
const SCHEMA_OUTPUT_PATH = path.join(REFERENCES_DIR, "draft-ir.schema.json");
const EXAMPLE_OUTPUT_PATH = path.join(REFERENCES_DIR, "example.json");

const compiled = z.toJSONSchema(draftIRSchema) as Record<string, unknown>;

const outputSchema = {
  $schema:
    typeof compiled.$schema === "string"
      ? compiled.$schema
      : "https://json-schema.org/draft/2020-12/schema",
  $id: "draft-ir.schema.json",
  title: "DraftIR",
  description:
    "Compiled from src/shared/ir/schemas.ts (draftIRSchema) via `bun run schema:build`.",
  ...Object.fromEntries(
    Object.entries(compiled).filter(([key]) => key !== "$schema"),
  ),
};

const exampleDraftIR = createSampleDeckDraftIR();

await Promise.all([
  Bun.write(SCHEMA_OUTPUT_PATH, `${JSON.stringify(outputSchema, null, 2)}\n`),
  Bun.write(EXAMPLE_OUTPUT_PATH, `${JSON.stringify(exampleDraftIR, null, 2)}\n`),
]);

console.log(
  `Compiled DraftIR JSON Schema -> ${path.relative(process.cwd(), SCHEMA_OUTPUT_PATH)}`,
);
console.log(
  `Generated DraftIR example -> ${path.relative(process.cwd(), EXAMPLE_OUTPUT_PATH)}`,
);
