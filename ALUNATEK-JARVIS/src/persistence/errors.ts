export type PersistenceErrorCode =
  | "CONFIGURATION_MISSING"
  | "CONFIGURATION_INVALID"
  | "DATABASE_ENVIRONMENTS_NOT_SEPARATED"
  | "CONNECTION_FAILED"
  | "NOT_CONNECTED"
  | "DATABASE_CLOSED"
  | "QUERY_FAILED"
  | "TRANSACTION_FAILED"
  | "MIGRATION_INVALID"
  | "MIGRATION_FAILED"
  | "UNKNOWN_APPLIED_MIGRATION"
  | "CONTEXT_INVALID"
  | "REPOSITORY_IDENTIFIER_INVALID";

export class PersistenceError extends Error {
  public readonly code: PersistenceErrorCode;

  constructor(code: PersistenceErrorCode, message: string) {
    super(message);
    this.name = "PersistenceError";
    this.code = code;
  }
}