ALTER TABLE "wallets"
ADD COLUMN IF NOT EXISTS "diamonds" integer DEFAULT 0 NOT NULL;

UPDATE "wallets"
SET "balance" = 200
WHERE "balance" < 200;

UPDATE "users"
SET "avatar" = 'base01'
WHERE "avatar" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_user_item_idx"
ON "inventory" ("user_id", "store_item_id");
