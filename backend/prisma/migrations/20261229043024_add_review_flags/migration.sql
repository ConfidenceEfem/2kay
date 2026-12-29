/*
  Warnings:

  - A unique constraint covering the columns `[bvnHash]` on the table `User` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[ninHash]` on the table `User` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "endsAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SocialIdentity" ADD COLUMN     "frozenAt" TIMESTAMP(3),
ADD COLUMN     "frozenById" TEXT,
ADD COLUMN     "frozenReason" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "bvnHash" TEXT,
ADD COLUMN     "isStaff" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "manualReviewAt" TIMESTAMP(3),
ADD COLUMN     "ninHash" TEXT,
ADD COLUMN     "ninVerifiedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ReviewFlag" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "identityId" TEXT,
    "detail" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,

    CONSTRAINT "ReviewFlag_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReviewFlag_status_createdAt_idx" ON "ReviewFlag"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewFlag_kind_subjectType_subjectId_key" ON "ReviewFlag"("kind", "subjectType", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "User_bvnHash_key" ON "User"("bvnHash");

-- CreateIndex
CREATE UNIQUE INDEX "User_ninHash_key" ON "User"("ninHash");
