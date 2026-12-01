-- RLS and grants for curriculum and syllabus tracking (conventions in 0001_rls.sql).
ALTER TABLE syllabus_units ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON syllabus_units
  USING (institute_id = app_institute_id()) WITH CHECK (institute_id = app_institute_id());
--> statement-breakpoint
ALTER TABLE syllabus_progress ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON syllabus_progress
  USING (institute_id = app_institute_id()) WITH CHECK (institute_id = app_institute_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON syllabus_units, syllabus_progress TO erp_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON syllabus_units, syllabus_progress TO erp_system;
