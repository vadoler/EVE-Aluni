import { Pool } from "pg";
import type { PersistenceConfig } from "./config.ts";
import { PersistenceError } from "./errors.ts";

export type SqlQueryResult<T> = Readonly<{ rows: T[]; rowCount: number | null }>;
export interface SqlExecutor {
  query<T = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<SqlQueryResult<T>>;
}
export interface PgClientLike extends SqlExecutor {
  release(): void;
}
export interface PgPoolLike extends SqlExecutor {
  connect(): Promise<PgClientLike>;
  end(): Promise<void>;
}
export type PoolFactory = (config: PersistenceConfig) => PgPoolLike;

function defaultPoolFactory(config: PersistenceConfig): PgPoolLike {
  return new Pool({
    connectionString: config.connectionString,
    max: config.maxPoolSize,
    connectionTimeoutMillis: config.connectionTimeoutMillis,
    idleTimeoutMillis: config.idleTimeoutMillis,
  }) as unknown as PgPoolLike;
}

export class PostgresDatabase implements SqlExecutor {
  readonly #config: PersistenceConfig;
  readonly #poolFactory: PoolFactory;
  #pool: PgPoolLike | null = null;
  #closed = false;

  constructor(config: PersistenceConfig, poolFactory: PoolFactory = defaultPoolFactory) {
    this.#config = config;
    this.#poolFactory = poolFactory;
  }

  get connected(): boolean {
    return this.#pool !== null && !this.#closed;
  }

  async connect(): Promise<void> {
    if (this.#closed) throw new PersistenceError("DATABASE_CLOSED", "Database client is closed.");
    if (this.#pool) return;
    let pool: PgPoolLike | null = null;
    try {
      pool = this.#poolFactory(this.#config);
      await pool.query("SELECT 1");
      this.#pool = pool;
    } catch {
      if (pool) {
        try { await pool.end(); } catch { /* do not expose driver errors */ }
      }
      throw new PersistenceError("CONNECTION_FAILED", "Could not connect to the configured PostgreSQL database.");
    }
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    const pool = this.#pool;
    this.#pool = null;
    if (!pool) return;
    try {
      await pool.end();
    } catch {
      throw new PersistenceError("CONNECTION_FAILED", "Could not close the PostgreSQL connection pool.");
    }
  }

  async query<T = Record<string, unknown>>(
    text: string,
    values: readonly unknown[] = [],
  ): Promise<SqlQueryResult<T>> {
    const pool = this.#requirePool();
    try {
      return await pool.query<T>(text, values);
    } catch {
      throw new PersistenceError("QUERY_FAILED", "PostgreSQL query failed.");
    }
  }

  async transaction<T>(operation: (executor: SqlExecutor) => Promise<T>): Promise<T> {
    const pool = this.#requirePool();
    let client: PgClientLike;
    try {
      client = await pool.connect();
    } catch {
      throw new PersistenceError("CONNECTION_FAILED", "Could not acquire a PostgreSQL connection.");
    }

    const executor: SqlExecutor = {
      query: async <Row = Record<string, unknown>>(
        text: string,
        values: readonly unknown[] = [],
      ): Promise<SqlQueryResult<Row>> => {
        try {
          return await client.query<Row>(text, values);
        } catch {
          throw new PersistenceError("QUERY_FAILED", "PostgreSQL transaction query failed.");
        }
      },
    };

    try {
      await executor.query("BEGIN");
      const value = await operation(executor);
      await executor.query("COMMIT");
      return value;
    } catch {
      try { await client.query("ROLLBACK"); } catch { /* rollback is best effort */ }
      throw new PersistenceError("TRANSACTION_FAILED", "PostgreSQL transaction failed and was rolled back.");
    } finally {
      try { client.release(); } catch { /* do not expose driver errors */ }
    }
  }

  #requirePool(): PgPoolLike {
    if (this.#closed) throw new PersistenceError("DATABASE_CLOSED", "Database client is closed.");
    if (!this.#pool) throw new PersistenceError("NOT_CONNECTED", "Database client is not connected.");
    return this.#pool;
  }
}