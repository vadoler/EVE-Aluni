import type { SqlExecutor } from "../database.ts";
import type { PostgresDatabase } from "../database.ts";
import { PersistenceError } from "../errors.ts";

export type Migration = Readonly<{
  version: string;
  description: string;
  up: (executor: SqlExecutor) => Promise<void>;
}>;

const versionPattern = /^\d{4}-\d{2}-\d{2}-\d{3}$/;
const bootstrapSql = [
  "CREATE SCHEMA IF NOT EXISTS jarvis",
  "CREATE TABLE IF NOT EXISTS jarvis.schema_migrations (" +
    "version TEXT PRIMARY KEY, description TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
];

function validateMigrations(migrations: readonly Migration[]): void {
  let previous = "";
  const seen = new Set<string>();
  for (const migration of migrations) {
    if (!versionPattern.test(migration.version) ||
        migration.version <= previous ||
        seen.has(migration.version) ||
        !migration.description.trim() ||
        typeof migration.up !== "function") {
      throw new PersistenceError("MIGRATION_INVALID", "Migration list must have unique, ordered version identifiers.");
    }
    previous = migration.version;
    seen.add(migration.version);
  }
}

export async function runMigrations(
  database: Pick<PostgresDatabase, "transaction">,
  migrations: readonly Migration[],
): Promise<readonly string[]> {
  validateMigrations(migrations);
  try {
    return await database.transaction(async (transaction) => {
      for (const statement of bootstrapSql) await transaction.query(statement);
      const appliedResult = await transaction.query<{ version: string }>(
        "SELECT version FROM jarvis.schema_migrations ORDER BY version",
      );
      const applied = new Set(appliedResult.rows.map((row) => row.version));
      const available = new Set(migrations.map((migration) => migration.version));
      for (const version of applied) {
        if (!available.has(version)) {
          throw new PersistenceError("UNKNOWN_APPLIED_MIGRATION", "Database contains a migration not present in this application.");
        }
      }
      const newlyApplied: string[] = [];
      for (const migration of migrations) {
        if (applied.has(migration.version)) continue;
        await migration.up(transaction);
        await transaction.query(
          "INSERT INTO jarvis.schema_migrations (version, description) VALUES ($1, $2)",
          [migration.version, migration.description],
        );
        newlyApplied.push(migration.version);
      }
      return Object.freeze(newlyApplied);
    });
  } catch (error) {
    if (error instanceof PersistenceError &&
        (error.code === "MIGRATION_INVALID" || error.code === "UNKNOWN_APPLIED_MIGRATION")) {
      throw error;
    }
    throw new PersistenceError("MIGRATION_FAILED", "JARVIS migrations failed and the transaction was rolled back.");
  }
}