ALTER TABLE "users"
ADD COLUMN IF NOT EXISTS "platform_role" varchar(30);

ALTER TABLE "rooms"
ADD COLUMN IF NOT EXISTS "queue_locked" boolean DEFAULT false NOT NULL;

UPDATE "room_roles"
SET "role" = 'coordinator'
WHERE "role" IN ('moderator', 'bouncer');
