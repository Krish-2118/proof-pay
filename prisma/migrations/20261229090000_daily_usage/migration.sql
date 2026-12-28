-- CreateTable
CREATE TABLE "DailyUsage" (
    "day" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "DailyUsage_pkey" PRIMARY KEY ("day","kind")
);
