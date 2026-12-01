-- USR-06: the office links a student to their own login; erp_app may now set students.user_id.
GRANT UPDATE (user_id) ON students TO erp_app;
