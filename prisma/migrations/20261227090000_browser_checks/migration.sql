-- AlterEnum
ALTER TYPE "CheckType" ADD VALUE 'BROWSER';

-- CreateTable
CREATE TABLE "Screenshot" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "submissionId" TEXT,
    "updateId" TEXT,
    "width" INTEGER NOT NULL,
    "image" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Screenshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Screenshot_submissionId_itemId_width_key" ON "Screenshot"("submissionId", "itemId", "width");

-- CreateIndex
CREATE UNIQUE INDEX "Screenshot_updateId_width_key" ON "Screenshot"("updateId", "width");

-- AddForeignKey
ALTER TABLE "Screenshot" ADD CONSTRAINT "Screenshot_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ChecklistItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Screenshot" ADD CONSTRAINT "Screenshot_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Screenshot" ADD CONSTRAINT "Screenshot_updateId_fkey" FOREIGN KEY ("updateId") REFERENCES "ItemUpdate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

