CREATE TABLE "pending_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"sms_id" text NOT NULL,
	"payment" jsonb NOT NULL,
	CONSTRAINT "pending_alerts_member_id_sms_id_unique" UNIQUE("member_id","sms_id")
);
--> statement-breakpoint
ALTER TABLE "pending_alerts" ADD CONSTRAINT "pending_alerts_member_id_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."members"("id") ON DELETE cascade ON UPDATE no action;