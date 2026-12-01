CREATE TYPE "public"."gate_entry_kind" AS ENUM('visitor', 'early_pickup', 'late_arrival');--> statement-breakpoint
CREATE TYPE "public"."ptm_booking_status" AS ENUM('booked', 'cancelled');--> statement-breakpoint
CREATE TABLE "gate_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institute_id" uuid NOT NULL,
	"kind" "gate_entry_kind" DEFAULT 'visitor' NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"purpose" text,
	"to_meet" text,
	"student_id" uuid,
	"badge_no" text,
	"in_at" timestamp with time zone DEFAULT now() NOT NULL,
	"out_at" timestamp with time zone,
	"note" text,
	"logged_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ptm_bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institute_id" uuid NOT NULL,
	"slot_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"booked_by" uuid,
	"note" text,
	"status" "ptm_booking_status" DEFAULT 'booked' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ptm_bookings_id_institute" UNIQUE("id","institute_id")
);
--> statement-breakpoint
CREATE TABLE "ptm_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institute_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"date" date NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	"capacity" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ptm_slots_id_institute" UNIQUE("id","institute_id"),
	CONSTRAINT "ptm_slots_times" CHECK ("ptm_slots"."end_time" > "ptm_slots"."start_time"),
	CONSTRAINT "ptm_slots_capacity" CHECK ("ptm_slots"."capacity" between 1 and 20)
);
--> statement-breakpoint
ALTER TABLE "notification_events" ALTER COLUMN "actor_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "gate_entries" ADD CONSTRAINT "gate_entries_institute_id_institutes_id_fk" FOREIGN KEY ("institute_id") REFERENCES "public"."institutes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_entries" ADD CONSTRAINT "gate_entries_logged_by_users_id_fk" FOREIGN KEY ("logged_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_entries" ADD CONSTRAINT "gate_entries_student_fk" FOREIGN KEY ("student_id","institute_id") REFERENCES "public"."students"("id","institute_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ptm_bookings" ADD CONSTRAINT "ptm_bookings_institute_id_institutes_id_fk" FOREIGN KEY ("institute_id") REFERENCES "public"."institutes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ptm_bookings" ADD CONSTRAINT "ptm_bookings_booked_by_users_id_fk" FOREIGN KEY ("booked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ptm_bookings" ADD CONSTRAINT "ptm_bookings_slot_fk" FOREIGN KEY ("slot_id","institute_id") REFERENCES "public"."ptm_slots"("id","institute_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ptm_bookings" ADD CONSTRAINT "ptm_bookings_student_fk" FOREIGN KEY ("student_id","institute_id") REFERENCES "public"."students"("id","institute_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ptm_slots" ADD CONSTRAINT "ptm_slots_institute_id_institutes_id_fk" FOREIGN KEY ("institute_id") REFERENCES "public"."institutes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ptm_slots" ADD CONSTRAINT "ptm_slots_event_fk" FOREIGN KEY ("event_id","institute_id") REFERENCES "public"."calendar_events"("id","institute_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ptm_slots" ADD CONSTRAINT "ptm_slots_staff_fk" FOREIGN KEY ("staff_id","institute_id") REFERENCES "public"."staff"("id","institute_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gate_entries_institute_in" ON "gate_entries" USING btree ("institute_id","in_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ptm_bookings_slot_student" ON "ptm_bookings" USING btree ("slot_id","student_id") WHERE "ptm_bookings"."status" = 'booked';--> statement-breakpoint
CREATE INDEX "ptm_bookings_student" ON "ptm_bookings" USING btree ("student_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ptm_slots_staff_start" ON "ptm_slots" USING btree ("event_id","staff_id","date","start_time");--> statement-breakpoint
CREATE INDEX "ptm_slots_event" ON "ptm_slots" USING btree ("event_id");