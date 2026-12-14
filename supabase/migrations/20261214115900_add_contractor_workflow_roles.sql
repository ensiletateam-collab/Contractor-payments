-- Enum values must be committed before they are referenced by functions,
-- policies, or casts in a later migration.
alter type public.app_role add value if not exists 'super_admin';
alter type public.app_role add value if not exists 'head_operations';
alter type public.app_role add value if not exists 'purchaser';
alter type public.app_role add value if not exists 'accountant';
alter type public.app_role add value if not exists 'design';
alter type public.app_role add value if not exists 'site_supervisor';
