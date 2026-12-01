import assert from "node:assert/strict";
import test from "node:test";
import {
  loadPersistenceConfig,
  PersistenceError,
  PostgresDatabase,
  TenantScopedRepository,
  runMigrations,
  type Migration,
  type PgClientLike,
  type PgPoolLike,
  type PersistenceConfig,
  type SqlExecutor,
  type SqlQueryResult,
} from "../../src/persistence/index.ts";
import { resolveIdentityContext } from "../../src/identity/resolve.ts";

const identity = resolveIdentityContext({
  principal: { principalId: "persist-user", kind: "human", issuer: "unit-test" },
  tenant: { tenantId: "tenant-alpha" },
  agent: { agentId: "alunatek-jarvis", version: "0.1.0" },
  session: { sessionId: "persist-session", tenantId: "tenant-alpha", agentId: "alunatek-jarvis" },
});

function config(): PersistenceConfig {
  return loadPersistenceConfig("test", {
    JARVIS_DATABASE_URL_TEST: "postgresql://test-user:fake-only@127.0.0.1:55432/jarvis_test",
  });
}

class FakeClient implements PgClientLike {
  readonly statements: Array<{ text: string; values: readonly unknown[] }> = [];
  released = false;
  async query<T = Record<string, unknown>>(
    text: string,
    values: readonly unknown[] = [],
  ): Promise<SqlQueryResult<T>> {
    this.statements.push({ text, values });
    return { rows: [] as T[], rowCount: 0 };
  }
  release(): void { this.released = true; }
}

class FakePool implements PgPoolLike {
  readonly statements: Array<{ text: string; values: readonly unknown[] }> = [];
  readonly client = new FakeClient();
  ended = false;
  failConnect = false;
  failureMessage = "";
  async query<T = Record<string, unknown>>(
    text: string,
    values: readonly unknown[] = [],
  ): Promise<SqlQueryResult<T>> {
    this.statements.push({ text, values });
    if (this.failureMessage) throw new Error(this.failureMessage);
    return { rows: [] as T[], rowCount: 0 };
  }
  async connect(): Promise<PgClientLike> {
    if (this.failConnect) throw new Error("connect failed");
    return this.client;
  }
  async end(): Promise<void> { this.ended = true; }
}

function makeDatabase(pool: FakePool): PostgresDatabase {
  return new PostgresDatabase(config(), () => pool);
}

test("validates a configured environment and pool options", () => {
  const parsed = loadPersistenceConfig("development", {
    JARVIS_DATABASE_URL_DEVELOPMENT: "postgres://dev:fake@localhost:5432/jarvis_dev",
    JARVIS_DATABASE_URL_TEST: "postgres://test:fake@localhost:5433/jarvis_test",
    JARVIS_DATABASE_POOL_MAX: "8",
    JARVIS_DATABASE_CONNECTION_TIMEOUT_MS: "3000",
  });
  assert.deepEqual(
    [parsed.environment, parsed.maxPoolSize, parsed.connectionTimeoutMillis],
    ["development", 8, 3000],
  );
});

test("rejects missing environment configuration without falling back to another URL", () => {
  assert.throws(
    () => loadPersistenceConfig("test", {
      JARVIS_DATABASE_URL_DEVELOPMENT: "postgres://dev:fake@localhost:5432/jarvis_dev",
    }),
    (error: unknown) => error instanceof PersistenceError && error.code === "CONFIGURATION_MISSING",
  );
});

test("rejects invalid URLs, pool limits, and shared environment databases", () => {
  assert.throws(
    () => loadPersistenceConfig("test", { JARVIS_DATABASE_URL_TEST: "mysql://host/db" }),
    (error: unknown) => error instanceof PersistenceError && error.code === "CONFIGURATION_INVALID",
  );
  assert.throws(
    () => loadPersistenceConfig("test", {
      JARVIS_DATABASE_URL_TEST: "postgres://u:p@localhost:5432/db",
      JARVIS_DATABASE_POOL_MAX: "99",
    }),
    (error: unknown) => error instanceof PersistenceError && error.code === "CONFIGURATION_INVALID",
  );
  assert.throws(
    () => loadPersistenceConfig("test", {
      JARVIS_DATABASE_URL_TEST: "postgres://u:p@localhost:5432/shared",
      JARVIS_DATABASE_URL_DEVELOPMENT: "postgres://other:other@localhost:5432/shared",
    }),
    (error: unknown) => error instanceof PersistenceError &&
      error.code === "DATABASE_ENVIRONMENTS_NOT_SEPARATED",
  );
});

test("connects once and closes the pool idempotently", async () => {
  const pool = new FakePool();
  const database = makeDatabase(pool);
  await database.connect();
  await database.connect();
  assert.equal(database.connected, true);
  assert.deepEqual(pool.statements.map((entry) => entry.text), ["SELECT 1"]);
  await database.close();
  await database.close();
  assert.equal(pool.ended, true);
  assert.equal(database.connected, false);
  await assert.rejects(() => database.connect(), (error: unknown) =>
    error instanceof PersistenceError && error.code === "DATABASE_CLOSED"
  );
});

test("rejects queries before connect and after close", async () => {
  const database = makeDatabase(new FakePool());
  await assert.rejects(() => database.query("SELECT 1"), (error: unknown) =>
    error instanceof PersistenceError && error.code === "NOT_CONNECTED"
  );
  await database.close();
  await assert.rejects(() => database.query("SELECT 1"), (error: unknown) =>
    error instanceof PersistenceError && error.code === "DATABASE_CLOSED"
  );
});

test("pool factory failure becomes a sanitized connection error", async () => {
  const database = new PostgresDatabase(config(), () => {
    throw new Error("postgres://user:secret@host/database");
  });
  await assert.rejects(() => database.connect(), (error: unknown) =>
    error instanceof PersistenceError &&
      error.code === "CONNECTION_FAILED" &&
      !error.message.includes("secret")
  );
});
test("connection errors are sanitized and the failed pool is closed", async () => {
  const pool = new FakePool();
  pool.failureMessage = "password=secret-value";
  const database = makeDatabase(pool);
  await assert.rejects(() => database.connect(), (error: unknown) =>
    error instanceof PersistenceError &&
      error.code === "CONNECTION_FAILED" &&
      !error.message.includes("secret-value")
  );
  assert.equal(pool.ended, true);
});

test("query errors do not expose SQL driver details or connection secrets", async () => {
  const pool = new FakePool();
  const database = makeDatabase(pool);
  await database.connect();
  pool.failureMessage = "postgres://user:secret@host/db";
  await assert.rejects(() => database.query("SELECT $1", ["private"]), (error: unknown) =>
    error instanceof PersistenceError &&
      error.code === "QUERY_FAILED" &&
      !error.message.includes("secret")
  );
  await database.close();
});

test("transactions commit and always release their client", async () => {
  const pool = new FakePool();
  const database = makeDatabase(pool);
  await database.connect();
  const value = await database.transaction(async (transaction) => {
    await transaction.query("SELECT $1", ["bound"]);
    return "complete";
  });
  assert.equal(value, "complete");
  assert.deepEqual(pool.client.statements.map((entry) => entry.text), [
    "BEGIN", "SELECT $1", "COMMIT",
  ]);
  assert.equal(pool.client.released, true);
  await database.close();
});

test("transactions roll back failures and release the client", async () => {
  const pool = new FakePool();
  const database = makeDatabase(pool);
  await database.connect();
  await assert.rejects(
    () => database.transaction(async () => { throw new Error("sensitive failure"); }),
    (error: unknown) => error instanceof PersistenceError &&
      error.code === "TRANSACTION_FAILED" &&
      !error.message.includes("sensitive"),
  );
  assert.deepEqual(pool.client.statements.map((entry) => entry.text), ["BEGIN", "ROLLBACK"]);
  assert.equal(pool.client.released, true);
  await database.close();
});

test("tenant repository always parameterizes tenant and record ID", async () => {
  const calls: Array<{ text: string; values?: readonly unknown[] }> = [];
  const executor: SqlExecutor = {
    async query<T>(text: string, values?: readonly unknown[]): Promise<SqlQueryResult<T>> {
      calls.push({ text, values });
      return { rows: [{ id: "record-1" } as T], rowCount: 1 };
    },
  };
  const repository = new TenantScopedRepository<{ id: string }, string>(executor, {
    table: "profiles",
    idColumn: "id",
    columns: ["id", "display_name"],
  });
  await repository.findById(identity, "record-1");
  assert.match(calls[0]!.text, /"tenant_id" = \$1 AND "id" = \$2/);
  assert.deepEqual(calls[0]!.values, ["tenant-alpha", "record-1"]);
});

test("tenant repository rejects unverified context before querying", async () => {
  let queries = 0;
  const executor: SqlExecutor = {
    async query<T>(): Promise<SqlQueryResult<T>> {
      queries += 1;
      return { rows: [], rowCount: 0 };
    },
  };
  const repository = new TenantScopedRepository<{ id: string }, string>(executor, {
    table: "profiles",
    idColumn: "id",
    columns: ["id"],
  });
  await assert.rejects(
    () => repository.findById({ ...identity } as typeof identity, "id-1"),
    (error: unknown) => error instanceof PersistenceError && error.code === "CONTEXT_INVALID",
  );
  assert.equal(queries, 0);
});

test("tenant repository validates identifiers and restricts ownership to jarvis schema", () => {
  const executor: SqlExecutor = {
    async query<T>(): Promise<SqlQueryResult<T>> { return { rows: [], rowCount: 0 }; },
  };
  assert.throws(
    () => new TenantScopedRepository(executor, {
      table: "eve.sessions",
      idColumn: "id",
      columns: ["id"],
    }),
    (error: unknown) => error instanceof PersistenceError &&
      error.code === "REPOSITORY_IDENTIFIER_INVALID",
  );
  assert.throws(
    () => new TenantScopedRepository(executor, {
      table: "profiles; DROP SCHEMA jarvis",
      idColumn: "id",
      columns: ["id"],
    }),
    (error: unknown) => error instanceof PersistenceError &&
      error.code === "REPOSITORY_IDENTIFIER_INVALID",
  );
});

test("migration runner applies ordered versions and parameterizes ledger writes", async () => {
  const statements: Array<{ text: string; values?: readonly unknown[] }> = [];
  const applied: string[] = [];
  const executor: SqlExecutor = {
    async query<T>(text: string, values?: readonly unknown[]): Promise<SqlQueryResult<T>> {
      statements.push({ text, values });
      if (text.startsWith("SELECT version")) {
        return { rows: applied.map((version) => ({ version }) as T), rowCount: applied.length };
      }
      if (text.startsWith("INSERT INTO jarvis.schema_migrations")) {
        applied.push(String(values?.[0]));
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const database = {
    async transaction<T>(operation: (transaction: SqlExecutor) => Promise<T>): Promise<T> {
      return operation(executor);
    },
  };
  const migrations: Migration[] = [{
    version: "2026-12-01-001",
    description: "test-only migration",
    async up(transaction) { await transaction.query("SELECT $1", ["migration-value"]); },
  }];
  const first = await runMigrations(database, migrations);
  const second = await runMigrations(database, migrations);
  assert.deepEqual(first, ["2026-12-01-001"]);
  assert.deepEqual(second, []);
  const insert = statements.find((statement) => statement.text.startsWith("INSERT INTO"));
  assert.deepEqual(insert?.values, ["2026-12-01-001", "test-only migration"]);
});

test("migration runner rejects duplicate and unordered versions", async () => {
  const database = {
    async transaction<T>(operation: (transaction: SqlExecutor) => Promise<T>): Promise<T> {
      return operation({ async query<U>(): Promise<SqlQueryResult<U>> { return { rows: [], rowCount: 0 }; } });
    },
  };
  const migration: Migration = { version: "2026-12-01-001", description: "one", async up() {} };
  await assert.rejects(
    () => runMigrations(database, [migration, migration]),
    (error: unknown) => error instanceof PersistenceError && error.code === "MIGRATION_INVALID",
  );
  await assert.rejects(
    () => runMigrations(database, [
      { ...migration, version: "2026-12-01-002" },
      { ...migration, version: "2026-12-01-001" },
    ]),
    (error: unknown) => error instanceof PersistenceError && error.code === "MIGRATION_INVALID",
  );
});

test("migration execution errors become sanitized migration failures", async () => {
  let rolledBack = false;
  const database = {
    async transaction<T>(operation: (transaction: SqlExecutor) => Promise<T>): Promise<T> {
      try {
        return await operation({
          async query<U>(): Promise<SqlQueryResult<U>> { return { rows: [], rowCount: 0 }; },
        });
      } catch {
        rolledBack = true;
        throw new Error("connection secret");
      }
    },
  };
  await assert.rejects(
    () => runMigrations(database, [{
      version: "2026-12-01-001",
      description: "failure",
      async up() { throw new Error("password=secret"); },
    }]),
    (error: unknown) => error instanceof PersistenceError &&
      error.code === "MIGRATION_FAILED" &&
      !error.message.includes("secret"),
  );
  assert.equal(rolledBack, true);
});

test("JARVIS-owned migrations are explicit and versioned", async () => {
  const { jarvisMigrations } = await import("../../src/persistence/migrations/index.ts");
  assert.deepEqual(jarvisMigrations.map(({ version }) => version), ["2026-12-01-001", "2026-12-01-002", "2026-12-01-003"]);
  assert.match(jarvisMigrations[0].description, /audit and approval/i);
  assert.match(jarvisMigrations[1].description, /Knowledge Hub/i);
  assert.match(jarvisMigrations[2].description, /Memory/i);
});
