-- CreateEnum
CREATE TYPE "FeedbackKind" AS ENUM ('LOOKS_GOOD', 'NEEDS_CHANGE', 'QUESTION', 'ANSWER');

-- CreateEnum
CREATE TYPE "SuggestionVerdict" AS ENUM ('PAY', 'SPLIT', 'REFUND', 'UNSURE');

-- AlterTable
ALTER TABLE "Dispute" ADD COLUMN     "link" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "proof" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "repliedAt" TIMESTAMP(3),
ADD COLUMN     "reply" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "serious" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Milestone" ADD COLUMN     "replyUntil" TIMESTAMP(3),
ADD COLUMN     "reviewDueAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ItemUpdate" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "demoUrl" TEXT NOT NULL DEFAULT '',
    "repoUrl" TEXT NOT NULL DEFAULT '',
    "commitSha" TEXT NOT NULL DEFAULT '',
    "runId" TEXT,
    "runUrl" TEXT,
    "checkStatus" "ResultStatus",
    "checkDetail" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ItemUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItemFeedback" (
    "id" TEXT NOT NULL,
    "updateId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "FeedbackKind" NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ItemFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClaimItem" (
    "id" TEXT NOT NULL,
    "disputeId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "proof" TEXT NOT NULL,
    "link" TEXT NOT NULL DEFAULT '',
    "reply" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "ClaimItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Suggestion" (
    "itemId" TEXT NOT NULL,
    "verdict" "SuggestionVerdict" NOT NULL,
    "explanation" TEXT NOT NULL,
    "quote" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Suggestion_pkey" PRIMARY KEY ("itemId")
);

-- CreateIndex
CREATE INDEX "ItemUpdate_itemId_createdAt_idx" ON "ItemUpdate"("itemId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClaimItem_disputeId_itemId_key" ON "ClaimItem"("disputeId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "Dispute_milestoneId_openedById_key" ON "Dispute"("milestoneId", "openedById");

-- AddForeignKey
ALTER TABLE "ItemUpdate" ADD CONSTRAINT "ItemUpdate_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ChecklistItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemFeedback" ADD CONSTRAINT "ItemFeedback_updateId_fkey" FOREIGN KEY ("updateId") REFERENCES "ItemUpdate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemFeedback" ADD CONSTRAINT "ItemFeedback_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimItem" ADD CONSTRAINT "ClaimItem_disputeId_fkey" FOREIGN KEY ("disputeId") REFERENCES "Dispute"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimItem" ADD CONSTRAINT "ClaimItem_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ChecklistItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Suggestion" ADD CONSTRAINT "Suggestion_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ChecklistItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

