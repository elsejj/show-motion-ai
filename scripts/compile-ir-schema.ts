import path from "node:path";
import { z } from "zod";
import { createSampleDeckDraftIR } from "../src/shared/ir/defaults";
import { draftIRSchema } from "../src/shared/ir/schemas";

const REFERENCES_DIR = path.resolve(
  import.meta.dir,
  "../.agents/skills/show-motion-guide/references",
);
const SCHEMA_OUTPUT_PATH = path.join(
  REFERENCES_DIR,
  "show-motion-script.schema.json",
);
const EXAMPLE_OUTPUT_PATH = path.join(REFERENCES_DIR, "example.json");

const compiled = z.toJSONSchema(draftIRSchema) as Record<string, unknown>;

const outputSchema = {
  $schema:
    typeof compiled.$schema === "string"
      ? compiled.$schema
      : "https://json-schema.org/draft/2020-12/schema",
  $id: "show-motion-script.schema.json",
  title: "show motion script (演动脚本)",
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
  `Compiled show motion script JSON Schema -> ${path.relative(process.cwd(), SCHEMA_OUTPUT_PATH)}`,
);
console.log(
  `Generated show motion script example -> ${path.relative(process.cwd(), EXAMPLE_OUTPUT_PATH)}`,
);
