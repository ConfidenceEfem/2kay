-- AlterEnum
ALTER TYPE "Platform" ADD VALUE 'TIKTOK';

-- CreateTable
CREATE TABLE "PendingClaim" (
    "state" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "identityId" TEXT NOT NULL,
    "platform" "Platform" NOT NULL,
    "codeVerifier" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PendingClaim_pkey" PRIMARY KEY ("state")
);

-- CreateIndex
CREATE INDEX "PendingClaim_expiresAt_idx" ON "PendingClaim"("expiresAt");
