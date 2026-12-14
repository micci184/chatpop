import { applyD1Migrations, type D1Migration, env } from "cloudflare:test";

/** Every Workers test file starts with the Passport backup schema applied to its local D1 (PASS-03). */
const testEnv = env as unknown as {
  PASSPORT_DB: D1Database;
  TEST_PASSPORT_MIGRATIONS: D1Migration[];
};
await applyD1Migrations(testEnv.PASSPORT_DB, testEnv.TEST_PASSPORT_MIGRATIONS);
