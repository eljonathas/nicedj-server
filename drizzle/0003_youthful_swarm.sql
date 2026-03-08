CREATE TABLE "progression_cooldowns" (
	"id" varchar(512) PRIMARY KEY NOT NULL,
	"user_id" varchar(36) NOT NULL,
	"unique_key" varchar(255) NOT NULL,
	"expires_at" timestamp NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "progression_cooldowns" ADD CONSTRAINT "progression_cooldowns_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "progression_cooldowns_user_idx" ON "progression_cooldowns" USING btree ("user_id","expires_at");--> statement-breakpoint
