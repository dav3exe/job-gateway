-- Agents without a gateway read the admins' notices here; this keeps which account's agent has read which.
-- CreateTable
CREATE TABLE "notice_reads" (
    "userId" UUID NOT NULL,
    "noticeId" UUID NOT NULL,
    "readAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notice_reads_pkey" PRIMARY KEY ("userId","noticeId")
);

-- CreateIndex
CREATE INDEX "notice_reads_noticeId_idx" ON "notice_reads"("noticeId");

-- AddForeignKey
ALTER TABLE "notice_reads" ADD CONSTRAINT "notice_reads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notice_reads" ADD CONSTRAINT "notice_reads_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "notices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
