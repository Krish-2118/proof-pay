import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { seedDemo } from "../src/server/seed-data";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

// --if-empty: only seed a fresh database (used on deploy so a restart doesn't wipe demo progress).
async function main() {
  if (process.argv.includes("--if-empty") && (await db.user.count()) > 0) {
    console.log("Database already has data; skipping seed.");
    return;
  }
  const { jobIds } = await seedDemo(db);
  console.log(`Seeded demo users and ${jobIds.length} shop jobs.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
