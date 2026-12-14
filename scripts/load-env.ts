import { existsSync } from "node:fs";

/** Load .env.local then .env, without overriding already-set variables. */
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}
