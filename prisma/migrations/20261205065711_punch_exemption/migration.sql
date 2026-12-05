-- CreateTable
CREATE TABLE "PunchExemption" (
    "id" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "PunchExemption_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PunchExemption_memberId_date_key" ON "PunchExemption"("memberId", "date");

-- AddForeignKey
ALTER TABLE "PunchExemption" ADD CONSTRAINT "PunchExemption_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "PunchMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PunchExemption" ADD CONSTRAINT "PunchExemption_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

