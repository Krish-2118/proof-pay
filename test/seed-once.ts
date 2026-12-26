import { PrismaPg } from "@prisma/adapter-pg";
import type { TestProject } from "vitest/node";
import { PrismaClient } from "@/generated/prisma/client";
import { seedDemo } from "@/server/seed-data";

declare module "vitest" {
  export interface ProvidedContext {
    testDb: string;
  }
}

/** Seeds the test database once. After that every test makes its own job, so the files never get in each other's way. */
export default async function setup(project: TestProject) {
  const connectionString = project.config.provide.testDb;
  if (!connectionString) return console.warn("\nTEST_DATABASE_URL isn't set, so the loop tests are SKIPPED. See README > Tests.\n");
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    await seedDemo(db);
  } finally {
    await db.$disconnect();
  }
}
