import { PersistenceError } from "./errors.ts";

export type PersistenceEnvironment = "development" | "test" | "production";
export type PersistenceConfig = Readonly<{
  environment: PersistenceEnvironment;
  connectionString: string;
  maxPoolSize: number;
  connectionTimeoutMillis: number;
  idleTimeoutMillis: number;
}>;

const urlKeys: Record<PersistenceEnvironment, string> = {
  development: "JARVIS_DATABASE_URL_DEVELOPMENT",
  test: "JARVIS_DATABASE_URL_TEST",
  production: "JARVIS_DATABASE_URL_PRODUCTION",
};

function decodedDatabaseName(url: URL): string {
  try {
    return decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new PersistenceError("CONFIGURATION_INVALID", "Database name encoding is invalid.");
  }
}
function parseTarget(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PersistenceError("CONFIGURATION_INVALID", "Database connection URL is invalid.");
  }
  if ((url.protocol !== "postgres:" && url.protocol !== "postgresql:") ||
      !url.hostname || !url.pathname || url.pathname === "/" || !url.username) {
    throw new PersistenceError("CONFIGURATION_INVALID", "Database connection URL must identify a PostgreSQL database and user.");
  }
  return [
    url.hostname.toLowerCase(),
    url.port || "5432",
    decodedDatabaseName(url).toLowerCase(),
  ].join("|");
}

function readBoundedInteger(
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  key: string,
): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new PersistenceError("CONFIGURATION_INVALID", key + " must be an integer within the allowed range.");
  }
  return parsed;
}

export function loadPersistenceConfig(
  environment: PersistenceEnvironment,
  source: NodeJS.ProcessEnv,
): PersistenceConfig {
  const selectedKey = urlKeys[environment];
  const connectionString = source[selectedKey]?.trim();
  if (!connectionString) {
    throw new PersistenceError(
      "CONFIGURATION_MISSING",
      "A database URL for the selected JARVIS environment is required.",
    );
  }

  const selectedTarget = parseTarget(connectionString);
  for (const [otherEnvironment, key] of Object.entries(urlKeys)) {
    if (otherEnvironment === environment) continue;
    const otherValue = source[key]?.trim();
    if (!otherValue) continue;
    if (parseTarget(otherValue) === selectedTarget) {
      throw new PersistenceError(
        "DATABASE_ENVIRONMENTS_NOT_SEPARATED",
        "Development, test, and production must use distinct PostgreSQL databases.",
      );
    }
  }

  return Object.freeze({
    environment,
    connectionString,
    maxPoolSize: readBoundedInteger(source.JARVIS_DATABASE_POOL_MAX, 5, 1, 20, "JARVIS_DATABASE_POOL_MAX"),
    connectionTimeoutMillis: readBoundedInteger(
      source.JARVIS_DATABASE_CONNECTION_TIMEOUT_MS,
      5000,
      100,
      30_000,
      "JARVIS_DATABASE_CONNECTION_TIMEOUT_MS",
    ),
    idleTimeoutMillis: 30_000,
  });
}

export function connectionVariableFor(environment: PersistenceEnvironment): string {
  return urlKeys[environment];
}