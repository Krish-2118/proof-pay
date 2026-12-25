-- Moves ProofPay from PayPal authorizations (USD) to held Razorpay payments (INR).
-- Old jobs can't be converted (different currency, payment provider and rules), so
-- demo jobs are cleared here and `npm run db:seed` creates the new ones. Users are kept.
DELETE FROM "Job";

-- CreateEnum
CREATE TYPE "ResultStatus" AS ENUM ('PASS', 'FAIL', 'UNSURE');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('CREATED', 'CAPTURED');

-- CreateEnum
CREATE TYPE "LedgerType" AS ENUM ('HELD', 'RELEASED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "DecisionAction" AS ENUM ('RELEASE', 'PARTIAL', 'REFUND', 'FIX_NEEDED', 'HUMAN_REVIEW');

-- AlterEnum
BEGIN;
CREATE TYPE "MilestoneStatus_new" AS ENUM ('DRAFT', 'AGREED', 'FUNDED', 'CHECKING', 'FIX_NEEDED', 'CLIENT_REVIEW', 'HUMAN_REVIEW', 'SETTLED');
ALTER TABLE "public"."Milestone" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Milestone" ALTER COLUMN "status" TYPE "MilestoneStatus_new" USING ("status"::text::"MilestoneStatus_new");
ALTER TYPE "MilestoneStatus" RENAME TO "MilestoneStatus_old";
ALTER TYPE "MilestoneStatus_new" RENAME TO "MilestoneStatus";
DROP TYPE "public"."MilestoneStatus_old";
ALTER TABLE "Milestone" ALTER COLUMN "status" SET DEFAULT 'DRAFT';
COMMIT;

-- DropForeignKey
ALTER TABLE "CheckResult" DROP CONSTRAINT "CheckResult_criterionId_fkey";

-- DropForeignKey
ALTER TABLE "Criterion" DROP CONSTRAINT "Criterion_milestoneId_fkey";

-- DropForeignKey
ALTER TABLE "Deduction" DROP CONSTRAINT "Deduction_checkResultId_fkey";

-- DropForeignKey
ALTER TABLE "Deduction" DROP CONSTRAINT "Deduction_criterionId_fkey";

-- DropForeignKey
ALTER TABLE "Deduction" DROP CONSTRAINT "Deduction_decisionId_fkey";

-- DropForeignKey
ALTER TABLE "Deduction" DROP CONSTRAINT "Deduction_evidenceId_fkey";

-- DropForeignKey
ALTER TABLE "PaymentAuthorization" DROP CONSTRAINT "PaymentAuthorization_milestoneId_fkey";

-- DropForeignKey
ALTER TABLE "PaypalCall" DROP CONSTRAINT "PaypalCall_authorizationId_fkey";

-- DropForeignKey
ALTER TABLE "PaypalCall" DROP CONSTRAINT "PaypalCall_milestoneId_fkey";

-- DropIndex
DROP INDEX "CheckResult_submissionId_criterionId_key";

-- AlterTable
ALTER TABLE "ChangeOrder" DROP COLUMN "amountCents",
ADD COLUMN     "amountPaise" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "CheckResult" DROP COLUMN "confidence",
DROP COLUMN "criterionId",
DROP COLUMN "overturnedBy",
DROP COLUMN "passed",
ADD COLUMN     "itemId" TEXT NOT NULL,
ADD COLUMN     "status" "ResultStatus" NOT NULL,
ADD COLUMN     "suggestion" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Decision" DROP COLUMN "captureCents",
DROP COLUMN "final",
DROP COLUMN "outcome",
DROP COLUMN "reasons",
DROP COLUMN "releaseCents",
ADD COLUMN     "action" "DecisionAction" NOT NULL,
ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "itemIds" JSONB NOT NULL,
ADD COLUMN     "reason" TEXT NOT NULL,
ADD COLUMN     "refundPaise" INTEGER NOT NULL,
ADD COLUMN     "releasePaise" INTEGER NOT NULL;

-- AlterTable
ALTER TABLE "Evidence" DROP COLUMN "detached";

-- AlterTable
ALTER TABLE "Job" DROP COLUMN "currency";

-- AlterTable
ALTER TABLE "Milestone" DROP COLUMN "amountCents",
ADD COLUMN     "amountPaise" INTEGER NOT NULL,
ADD COLUMN     "deadlineAt" TIMESTAMP(3),
ADD COLUMN     "deadlineDays" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "reviewEndsAt" TIMESTAMP(3),
ADD COLUMN     "settleStartedAt" TIMESTAMP(3),
ADD COLUMN     "settlingUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Submission" DROP COLUMN "durationMs",
DROP COLUMN "files",
DROP COLUMN "isPrecheck",
DROP COLUMN "runtime",
ADD COLUMN     "checksDoneAt" TIMESTAMP(3),
ADD COLUMN     "commitSha" TEXT NOT NULL,
ADD COLUMN     "leaseUntil" TIMESTAMP(3),
ADD COLUMN     "repoUrl" TEXT NOT NULL,
ADD COLUMN     "round" INTEGER NOT NULL,
ADD COLUMN     "runId" TEXT,
ADD COLUMN     "runUrl" TEXT,
ADD COLUMN     "source" TEXT NOT NULL,
ADD COLUMN     "testRun" JSONB,
ADD COLUMN     "waitingFor" TEXT NOT NULL DEFAULT '';

-- DropTable
DROP TABLE "Criterion";

-- DropTable
DROP TABLE "Deduction";

-- DropTable
DROP TABLE "PaymentAuthorization";

-- DropTable
DROP TABLE "PaypalCall";

-- DropEnum
DROP TYPE "AuthorizationStatus";

-- DropEnum
DROP TYPE "CriterionKind";

-- DropEnum
DROP TYPE "DecisionOutcome";

-- CreateTable
CREATE TABLE "ChecklistItem" (
    "id" TEXT NOT NULL,
    "milestoneId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL,
    "check" "CheckType" NOT NULL,
    "target" TEXT NOT NULL,
    "question" TEXT NOT NULL DEFAULT '',
    "amountPaise" INTEGER NOT NULL,

    CONSTRAINT "ChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "milestoneId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'CREATED',
    "amountPaise" INTEGER NOT NULL,
    "razorpayOrderId" TEXT NOT NULL,
    "razorpayPaymentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" TEXT NOT NULL,
    "milestoneId" TEXT NOT NULL,
    "type" "LedgerType" NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "razorpayId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "providerStatus" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentCall" (
    "id" TEXT NOT NULL,
    "milestoneId" TEXT,
    "action" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "idempotencyKey" TEXT,
    "httpStatus" INTEGER NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "mode" TEXT NOT NULL,
    "status" TEXT,
    "ids" JSONB NOT NULL,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewerAnswer" (
    "id" TEXT NOT NULL,
    "commitSha" TEXT NOT NULL,
    "questionHash" TEXT NOT NULL,
    "status" "ResultStatus" NOT NULL,
    "file" TEXT NOT NULL DEFAULT '',
    "line" INTEGER NOT NULL DEFAULT 0,
    "quote" TEXT NOT NULL DEFAULT '',
    "explanation" TEXT NOT NULL DEFAULT '',
    "suggestion" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewerAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Payment_milestoneId_key" ON "Payment"("milestoneId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_razorpayOrderId_key" ON "Payment"("razorpayOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_razorpayPaymentId_key" ON "Payment"("razorpayPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEntry_razorpayId_key" ON "LedgerEntry"("razorpayId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEntry_milestoneId_type_key" ON "LedgerEntry"("milestoneId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewerAnswer_commitSha_questionHash_key" ON "ReviewerAnswer"("commitSha", "questionHash");

-- CreateIndex
CREATE UNIQUE INDEX "CheckResult_submissionId_itemId_key" ON "CheckResult"("submissionId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "Decision_idempotencyKey_key" ON "Decision"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "Evidence_checkResultId_key" ON "Evidence"("checkResultId");

-- CreateIndex
CREATE INDEX "Milestone_status_idx" ON "Milestone"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Submission_milestoneId_round_key" ON "Submission"("milestoneId", "round");

-- AddForeignKey
ALTER TABLE "ChecklistItem" ADD CONSTRAINT "ChecklistItem_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "Milestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "Milestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "Milestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentCall" ADD CONSTRAINT "PaymentCall_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "Milestone"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckResult" ADD CONSTRAINT "CheckResult_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ChecklistItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

