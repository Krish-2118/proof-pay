import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Migrations need a direct connection. Neon's pooled address is the same one with "-pooler" in it.
    url: env("DATABASE_URL").replace("-pooler.", "."),
  },
});
