CREATE TABLE "InotiUssdWebhookReplay" (
    "key" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "InotiUssdWebhookReplay_pkey" PRIMARY KEY ("key")
);
CREATE INDEX "InotiUssdWebhookReplay_expiresAt_idx" ON "InotiUssdWebhookReplay"("expiresAt");
