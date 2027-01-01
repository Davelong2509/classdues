-- Read-only export, run as the database owner. Treat output as confidential:
-- contains financial and personal information and password/access-code hashes.
select jsonb_build_object(
  'settings', coalesce((select jsonb_agg(to_jsonb(t)-'id') from public.settings t),'[]'),
  'sessions', coalesce((select jsonb_agg(t) from public.sessions t),'[]'),
  'dues_rates', coalesce((select jsonb_agg(t) from public.dues_rates t),'[]'),
  'students', coalesce((select jsonb_agg(t) from public.students t),'[]'),
  'assessments', coalesce((select jsonb_agg(t) from public.assessments t),'[]'),
  'campaigns', coalesce((select jsonb_agg(t) from public.campaigns t),'[]'),
  'payments', coalesce((select jsonb_agg(t) from public.payments t),'[]'),
  'allocations', coalesce((select jsonb_agg(t) from public.allocations t),'[]'),
  'ledger', coalesce((select jsonb_agg(t order by sequence) from public.ledger t),'[]'),
  'audit_log', coalesce((select jsonb_agg(t order by id) from public.audit_log t),'[]'),
  'administrators', coalesce((select jsonb_agg(jsonb_build_object('email',u.email,'hash',u.encrypted_password))
    from public.administrators a join auth.users u on u.id=a.user_id where u.email_confirmed_at is not null),'[]')
);
