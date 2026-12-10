import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

function defaultMigrationsDir(): string {
  const fromEnv = process.env["AGENT_MIGRATIONS_DIR"]?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const local = path.resolve(here, "../migrations");
  return existsSync(local) ? local : path.resolve(here, "../../migrations");
}

export async function runMigrations(
  pool: pg.Pool,
  migrationsDir = defaultMigrationsDir(),
): Promise<string[]> {
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();
  const applied: string[] = [];

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  for (const file of files) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query<{ version: string }>(
        "SELECT version FROM schema_migrations WHERE version = $1",
        [file],
      );
      if (existing.rowCount && existing.rowCount > 0) {
        await client.query("COMMIT");
        continue;
      }
      const sql = await readFile(path.join(migrationsDir, file), "utf-8");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [file]);
      await client.query("COMMIT");
      applied.push(file);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  return applied;
}

async function main(): Promise<void> {
  const connectionString = process.env["DATABASE_URL"];
  if (!connectionString) {
    throw new Error("DATABASE_URL is required");
  }
  const pool = new pg.Pool({ connectionString });
  try {
    const applied = await runMigrations(pool);
    console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Migrations up to date");
  } finally {
    await pool.end();
  }
}

const isEntrypoint = process.argv[1]
  ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  : false;

if (isEntrypoint) {
  void main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
