import { propagateIdentityContext } from "../identity/resolve.ts";
import type { ResolvedIdentityContext } from "../identity/contracts.ts";
import type { SqlExecutor } from "./database.ts";
import { PersistenceError } from "./errors.ts";

const identifierPattern = /^[a-z_][a-z0-9_]*$/;

export type TenantRepositoryDefinition = Readonly<{
  table: string;
  idColumn: string;
  columns: readonly string[];
}>;

function quoteIdentifier(value: string): string {
  if (!identifierPattern.test(value)) {
    throw new PersistenceError("REPOSITORY_IDENTIFIER_INVALID", "Repository SQL identifier is invalid.");
  }
  return '"' + value + '"';
}

function quoteJarvisTable(value: string): string {
  const parts = value.split(".");
  if (parts.length === 1) return '"jarvis".' + quoteIdentifier(parts[0]);
  if (parts.length === 2 && parts[0] === "jarvis") {
    return '"jarvis".' + quoteIdentifier(parts[1]);
  }
  throw new PersistenceError("REPOSITORY_IDENTIFIER_INVALID", "Repositories may query only the JARVIS schema.");
}

export class TenantScopedRepository<TEntity extends Record<string, unknown>, TId extends string | number> {
  readonly #executor: SqlExecutor;
  readonly #definition: TenantRepositoryDefinition;

  constructor(executor: SqlExecutor, definition: TenantRepositoryDefinition) {
    this.#executor = executor;
    this.#definition = Object.freeze({
      ...definition,
      columns: Object.freeze([...definition.columns]),
    });
    quoteJarvisTable(definition.table);
    quoteIdentifier(definition.idColumn);
    if (definition.columns.length === 0) {
      throw new PersistenceError("REPOSITORY_IDENTIFIER_INVALID", "A repository must select explicit columns.");
    }
    for (const column of definition.columns) quoteIdentifier(column);
  }

  async findById(
    context: ResolvedIdentityContext,
    id: TId,
  ): Promise<TEntity | null> {
    let tenantId: string;
    try {
      tenantId = propagateIdentityContext(context, (trusted) => trusted.tenant.tenantId);
    } catch {
      throw new PersistenceError("CONTEXT_INVALID", "A trusted tenant context is required for repository access.");
    }

    const columns = this.#definition.columns.map(quoteIdentifier).join(", ");
    const table = quoteJarvisTable(this.#definition.table);
    const idColumn = quoteIdentifier(this.#definition.idColumn);
    const statement =
      "SELECT " + columns + " FROM " + table +
      ' WHERE "tenant_id" = $1 AND ' + idColumn + " = $2 LIMIT 1";
    try {
      const result = await this.#executor.query<TEntity>(statement, [tenantId, id]);
      return result.rows[0] ?? null;
    } catch {
      throw new PersistenceError("QUERY_FAILED", "Tenant-scoped repository query failed.");
    }
  }
}