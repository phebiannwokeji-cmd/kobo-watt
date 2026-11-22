-- Payment logs are an append-only record of the whole payment journey.
-- Existing failed attempts are retained as LEGACY_FAILURE events so that this
-- forward migration does not discard audit data.
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_payment_logs" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "account_id" INTEGER,
    "payment_reference" TEXT NOT NULL,
    "amount_kobo" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "service_type" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_event_id" TEXT,
    "event_type" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "failure_reason" TEXT,
    "error_code" TEXT,
    "metadata_json" TEXT,
    "occurred_at" DATETIME NOT NULL,
    "recorded_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payment_logs_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

INSERT INTO "new_payment_logs" (
    "id", "account_id", "payment_reference", "amount_kobo", "currency",
    "service_type", "provider", "provider_event_id", "event_type", "outcome",
    "failure_reason", "error_code", "metadata_json", "occurred_at", "recorded_at"
)
SELECT
    "id", "account_id", "reference", "amount_kobo", "currency",
    "service_type", "provider", NULL, 'LEGACY_FAILURE', 'FAILED',
    "failure_reason", "error_code", NULL, "created_at", "created_at"
FROM "payment_attempts";

DROP TABLE "payment_attempts";
ALTER TABLE "new_payment_logs" RENAME TO "payment_logs";

CREATE UNIQUE INDEX "idx_payment_logs_provider_event" ON "payment_logs"("provider", "provider_event_id");
CREATE INDEX "idx_payment_logs_account_id" ON "payment_logs"("account_id");
CREATE INDEX "idx_payment_logs_reference" ON "payment_logs"("payment_reference");
CREATE INDEX "idx_payment_logs_occurred_at" ON "payment_logs"("occurred_at");

PRAGMA foreign_keys=ON;
