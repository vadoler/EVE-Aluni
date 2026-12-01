import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const runner = process.argv[2];
process.argv.splice(2, 1);

const entries = {
  eve: new URL("../node_modules/eve/bin/eve.js", import.meta.url),
  next: new URL("../node_modules/next/dist/bin/next", import.meta.url),
};
const entry = entries[runner];
if (entry) process.argv[1] = fileURLToPath(entry);
if (!entry) throw new Error("Expected launcher target 'eve' or 'next'.");
await import(entry.href);