CREATE TABLE "room_queue_restrictions" (
    "id" varchar(36) PRIMARY KEY NOT NULL,
    "room_id" varchar(36) NOT NULL,
    "user_id" varchar(36) NOT NULL,
    "actor_id" varchar(36) NOT NULL,
    "reason" varchar(500) NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "room_queue_restrictions"
    ADD CONSTRAINT "room_queue_restrictions_room_id_rooms_id_fk"
    FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "room_queue_restrictions"
    ADD CONSTRAINT "room_queue_restrictions_user_id_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "room_queue_restrictions"
    ADD CONSTRAINT "room_queue_restrictions_actor_id_users_id_fk"
    FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "room_queue_restrictions_room_user_idx"
    ON "room_queue_restrictions" USING btree ("room_id", "user_id");
--> statement-breakpoint
CREATE INDEX "room_queue_restrictions_room_idx"
    ON "room_queue_restrictions" USING btree ("room_id", "created_at");
--> statement-breakpoint
CREATE TABLE "room_custom_emojis" (
    "id" varchar(36) PRIMARY KEY NOT NULL,
    "room_id" varchar(36) NOT NULL,
    "shortcode" varchar(32) NOT NULL,
    "image_url" varchar(500) NOT NULL,
    "created_by_id" varchar(36) NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "room_custom_emojis"
    ADD CONSTRAINT "room_custom_emojis_room_id_rooms_id_fk"
    FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "room_custom_emojis"
    ADD CONSTRAINT "room_custom_emojis_created_by_id_users_id_fk"
    FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "room_custom_emojis_room_shortcode_idx"
    ON "room_custom_emojis" USING btree ("room_id", "shortcode");
--> statement-breakpoint
CREATE INDEX "room_custom_emojis_room_idx"
    ON "room_custom_emojis" USING btree ("room_id", "created_at");
