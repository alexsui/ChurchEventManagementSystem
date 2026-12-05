-- AlterTable
ALTER TABLE "PunchActivity" ADD COLUMN     "shareToken" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "PunchActivity_shareToken_key" ON "PunchActivity"("shareToken");

