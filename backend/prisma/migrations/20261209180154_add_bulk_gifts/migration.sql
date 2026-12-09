-- AlterTable
ALTER TABLE "Gift" ADD COLUMN     "batchId" TEXT;

-- CreateTable
CREATE TABLE "GiftBatch" (
    "id" TEXT NOT NULL,
    "koraReference" TEXT NOT NULL,
    "totalKobo" INTEGER NOT NULL,
    "status" "GiftStatus" NOT NULL DEFAULT 'PENDING',
    "senderEmail" TEXT NOT NULL,
    "paymentCurrency" TEXT NOT NULL,
    "paymentAmount" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fundedAt" TIMESTAMP(3),
    "senderId" TEXT NOT NULL,

    CONSTRAINT "GiftBatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GiftBatch_koraReference_key" ON "GiftBatch"("koraReference");

-- CreateIndex
CREATE INDEX "GiftBatch_senderId_idx" ON "GiftBatch"("senderId");

-- CreateIndex
CREATE INDEX "Gift_batchId_idx" ON "Gift"("batchId");

-- AddForeignKey
ALTER TABLE "Gift" ADD CONSTRAINT "Gift_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "GiftBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GiftBatch" ADD CONSTRAINT "GiftBatch_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
