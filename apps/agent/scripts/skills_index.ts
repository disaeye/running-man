import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

export interface SkillFrontmatter {
  readonly name: string;
  readonly role: "base" | "skill";
  readonly version: number;
  readonly description: string;
  readonly triggers?: ReadonlyArray<string>;
  readonly requiredEvidence?: ReadonlyArray<string>;
  readonly allowedTools?: ReadonlyArray<string>;
  readonly sourcingRequired?: boolean;
  readonly exitPaths?: ReadonlyArray<string>;
  readonly budget?: Record<string, unknown>;
}

export function splitFrontmatter(raw: string): { frontmatter: SkillFrontmatter; body: string } {
  const normalized = raw.replaceAll("\r\n", "\n");
  if (!normalized.startsWith("---\n")) {
    throw new Error("Skill markdown must start with YAML frontmatter");
  }
  const endIdx = normalized.indexOf("\n---\n", 4);
  if (endIdx < 0) {
    throw new Error("Unterminated YAML frontmatter");
  }
  const parsed = YAML.parse(normalized.slice(4, endIdx)) as SkillFrontmatter;
  return { frontmatter: parsed, body: normalized.slice(endIdx + 5).trim() };
}

export async function generateSkillsIndex(skillsDir: string): Promise<string> {
  const entries = (await readdir(skillsDir)).filter((name) => name.endsWith(".md")).sort();
  const items: Array<Record<string, unknown>> = [];
  for (const file of entries) {
    const raw = await readFile(path.join(skillsDir, file), "utf-8");
    const { frontmatter } = splitFrontmatter(raw);
    items.push({
      file,
      name: frontmatter.name,
      role: frontmatter.role,
      version: frontmatter.version,
      description: frontmatter.description,
      triggers: frontmatter.triggers ?? [],
      requiredEvidence: frontmatter.requiredEvidence ?? [],
      allowedTools: frontmatter.allowedTools ?? [],
      sourcingRequired: frontmatter.sourcingRequired ?? true,
      exitPaths: frontmatter.exitPaths ?? [],
      budget: frontmatter.budget ?? {},
    });
  }
  const out = YAML.stringify({ schema_version: 2, skills: items });
  await writeFile(path.join(skillsDir, "index.yaml"), out, "utf-8");
  return out;
}

const isEntrypoint = process.argv[1]
  ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  : false;

if (isEntrypoint) {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../skills");
  void generateSkillsIndex(dir);
}
