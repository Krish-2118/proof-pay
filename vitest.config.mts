import { config } from "dotenv";
import { defineConfig } from "vitest/config";
import path from "node:path";

// Read .env without copying it into the tests, so they never see the app's own DATABASE_URL.
const file = config({ processEnv: {}, quiet: true }).parsed ?? {};
const testDb = process.env.TEST_DATABASE_URL ?? file.TEST_DATABASE_URL ?? "";
const appDb = process.env.DATABASE_URL ?? file.DATABASE_URL ?? "";
/** The loop tests delete every job in their database, so it must not be the app's. */
const where = (url: string) => {
  const u = new URL(url);
  return `${u.hostname.replace("127.0.0.1", "localhost")}:${u.port || 5432}${u.pathname}`;
};
if (testDb && appDb && where(testDb) === where(appDb)) throw new Error("TEST_DATABASE_URL points at the app's own database. The tests would delete its jobs, so they won't run.");

const resolve = { alias: { "@": path.resolve(import.meta.dirname, "src"), "server-only": path.resolve(import.meta.dirname, "test/server-only-stub.ts") } };
const LOOP = ["test/workflow.test.ts", "test/claims.test.ts", "test/progress.test.ts"];

export default defineConfig({
  test: {
    projects: [
      { resolve, test: { name: "unit", include: ["src/**/*.test.ts", "test/**/*.test.ts"], exclude: LOOP } },
      { resolve, test: { name: "loop", include: LOOP, fileParallelism: false /* one small local database: side by side is slower */, testTimeout: 60_000, env: { DATABASE_URL: testDb }, globalSetup: "test/seed-once.ts", provide: { testDb } } },
    ],
  },
});
