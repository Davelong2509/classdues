create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table public.administrators (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table public.settings (
  id boolean primary key default true check (id),
  class_name text not null default 'ClassDues', institution text not null default '',
  contact text not null default '', logo text not null default '',
  partial boolean not null default false, fund_tracking boolean not null default false
);
insert into public.settings default values;
create table public.sessions (
  id uuid primary key default gen_random_uuid(), name text not null unique,
  starts date not null, ends date not null, rate bigint not null default 50000 check (rate > 0),
  check (ends >= starts and ends <= (starts + interval '5 years')::date)
);
create table public.dues_rates (
  session_id uuid references public.sessions not null, effective date not null,
  rate bigint not null check (rate > 0), primary key(session_id,effective)
);
create table public.students (
  id uuid primary key default gen_random_uuid(), session_id uuid not null references public.sessions,
  name text not null, matric text not null, reference text not null unique,
  email text, phone text, active boolean not null default true, code_hash text not null,
  created_at timestamptz not null default now(), unique (session_id, matric)
);
create index students_matric on public.students(matric);
create table public.assessments (
  student_id uuid references public.students not null, month date not null,
  expected bigint not null check (expected > 0), primary key(student_id,month)
);
create table public.campaigns (
  id uuid primary key default gen_random_uuid(), session_id uuid not null references public.sessions,
  title text not null, description text not null, target bigint not null check (target > 0),
  expected bigint check (expected > 0), starts date not null, deadline date not null,
  status text not null default 'Active' check (status in ('Active','Completed','Cancelled')),
  check (deadline >= starts)
);
create table public.payments (
  id uuid primary key, student_id uuid not null references public.students,
  campaign_id uuid references public.campaigns, amount bigint not null check (amount > 0),
  reference text not null unique, paid_on date not null, fund text not null,
  status text not null check (status in ('pending','verified','void')),
  created_by uuid not null, created_at timestamptz not null default now()
);
create table public.allocations (
  payment_id uuid references public.payments not null, student_id uuid not null, month date not null,
  amount bigint not null check (amount > 0), primary key(payment_id,month),
  foreign key(student_id,month) references public.assessments(student_id,month)
);
create table public.ledger (
  sequence bigint generated always as identity primary key,
  id uuid not null unique, session_id uuid not null references public.sessions,
  payment_id uuid unique references public.payments,
  reverses uuid unique references public.ledger(id),
  amount bigint not null check (amount <> 0), category text not null,
  title text not null, detail text, fund text not null default 'General',
  payee text, method text, reference text, receipt text,
  occurred date not null, actor uuid not null, recorded_at timestamptz not null default now()
);
create unique index ledger_external_reference on public.ledger(lower(reference))
where reference is not null and reverses is null and payment_id is null;
create index ledger_session_fund on public.ledger(session_id,fund);
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor uuid not null, action text not null, detail jsonb not null,
  created_at timestamptz not null default now()
);
create table public.lookup_limits (
  bucket text primary key, attempts int not null, until_at timestamptz not null
);

do $$
declare t text;
begin
  foreach t in array array['administrators','settings','sessions','dues_rates','students','assessments',
    'campaigns','payments','allocations','ledger','audit_log','lookup_limits'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
create policy administrator_own_membership on public.administrators for select to authenticated
using (user_id = (select auth.uid()));
grant select on public.administrators to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('classdues-receipts','classdues-receipts',false,3145728,array['application/pdf','image/jpeg','image/png']);
create policy classdues_receipt_access on storage.objects for select to authenticated
using (bucket_id = 'classdues-receipts' and exists
  (select 1 from public.administrators where user_id = (select auth.uid())));
create policy classdues_receipt_upload on storage.objects for insert to authenticated
with check (bucket_id = 'classdues-receipts' and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.administrators where user_id = (select auth.uid())));

create function public.classdues_today() returns date language sql stable set search_path = ''
as $$ select (now() at time zone 'Africa/Lagos')::date $$;

create function public.classdues_admin() returns uuid language plpgsql stable security definer set search_path = ''
as $$
declare actor uuid := auth.uid();
begin
  if not exists (select 1 from public.administrators where user_id = actor) then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;
  return actor;
end $$;

create function public.classdues_months() returns table(student_id uuid, month date, expected bigint, paid bigint, pending bigint)
language sql stable set search_path = '' as $$
  select s.id, m.month::date, coalesce(a.expected,r.rate),
    coalesce(sum(al.amount) filter(where p.status='verified'),0)::bigint,
    coalesce(sum(al.amount) filter(where p.status='pending'),0)::bigint
  from public.students s join public.sessions ss on ss.id=s.session_id
  cross join lateral generate_series(date_trunc('month',ss.starts::timestamp),
    date_trunc('month',ss.ends::timestamp), interval '1 month') m(month)
  cross join lateral (select rate from public.dues_rates
    where session_id=ss.id and effective <= m.month::date order by effective desc limit 1) r
  left join public.assessments a on a.student_id=s.id and a.month=m.month::date
  left join public.allocations al on al.student_id=s.id and al.month=m.month::date
  left join public.payments p on p.id=al.payment_id
  group by s.id,m.month,a.expected,r.rate
$$;

create function public.classdues_write(operation text, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := public.classdues_admin();
  key uuid := (payload->>'id')::uuid;
  sid uuid := (payload->>'session')::uuid;
  student public.students;
  campaign public.campaigns;
  payment public.payments;
  entry public.ledger;
  cfg public.settings;
  item record;
  code text;
  amount bigint;
  total bigint;
  remain bigint;
  part bigint;
  month_start date := (payload->>'month')::date;
  paid_date date := (payload->>'date')::date;
  ref text := upper(nullif(btrim(payload->>'reference'),''));
  verified boolean := coalesce((payload->>'verified')::boolean,false);
  fund_name text := coalesce(nullif(payload->>'fund',''),'General');
  category_name text := payload->>'category';
  status_name text := payload->>'status';
  receipt_path text := nullif(payload->>'receipt','');
  result jsonb := '{}'::jsonb;
begin
  -- Every mutation shares this lock, including reversals and rate/settings changes.
  perform pg_catalog.pg_advisory_xact_lock(478016251);
  select * into strict cfg from public.settings where id;
  if key is null or jsonb_typeof(payload) <> 'object' then raise exception 'Invalid record ID.'; end if;
  if length(fund_name)>160 or length(ref)>160 or length(payload->>'detail')>1500 then
    raise exception 'Input exceeds the allowed length.';
  end if;
  if operation in ('session','student','settings','campaign','income','expense') and
    (nullif(btrim(payload->>'name'),'') is null or length(payload->>'name')>160) then
    raise exception 'Enter a valid name.';
  end if;
  if operation = 'session' then
    amount := (payload->>'amount')::bigint;
    insert into public.sessions(id,name,starts,ends,rate)
      values(key,payload->>'name',(payload->>'starts')::date,(payload->>'ends')::date,amount);
    insert into public.dues_rates values(key,date_trunc('month',(payload->>'starts')::date)::date,amount);
  elsif operation = 'rate' then
    amount := (payload->>'amount')::bigint;
    select greatest(date_trunc('month',starts::timestamp)::date,
      (date_trunc('month',public.classdues_today()::timestamp)+interval '1 month')::date)
      into strict month_start from public.sessions where id=key;
    if month_start > (select ends from public.sessions where id=key) then
      raise exception 'This session has no future months.';
    end if;
    insert into public.dues_rates values(key,month_start,amount)
      on conflict(session_id,effective) do update set rate=excluded.rate;
    update public.sessions set rate=amount where id=key;
  elsif operation = 'settings' then
    update public.settings set class_name=payload->>'name', institution=payload->>'institution',
      contact=payload->>'contact', logo=payload->>'logo', partial=(payload->>'partial')::boolean,
      fund_tracking=(payload->>'fundTracking')::boolean where id;
  elsif operation in ('student','reset') then
    if operation='student' and (nullif(btrim(payload->>'matric'),'') is null or length(payload->>'matric')>160) then
      raise exception 'Enter a valid matriculation number.';
    end if;
    select * into student from public.students where id=key;
    if operation='reset' or student.id is null then
      code := upper(encode(extensions.gen_random_bytes(12),'hex'));
    end if;
    if operation='reset' then
      update public.students set code_hash=extensions.crypt(code,extensions.gen_salt('bf',10)) where id=key;
      if not found then raise exception 'Student unavailable.'; end if;
    elsif student.id is null then
      insert into public.students(id,session_id,name,matric,reference,email,phone,code_hash)
        values(key,sid,payload->>'name',upper(btrim(payload->>'matric')),
          'CD-'||upper(encode(extensions.gen_random_bytes(8),'hex')),payload->>'email',payload->>'phone',
          extensions.crypt(code,extensions.gen_salt('bf',10)));
    else
      if sid is distinct from student.session_id then raise exception 'Use a new registration for a new session.'; end if;
      update public.students set name=payload->>'name',matric=upper(btrim(payload->>'matric')),
        email=payload->>'email',phone=payload->>'phone',active=(payload->>'active')::boolean where id=key;
    end if;
    result := jsonb_build_object('code',code);
  elsif operation='campaign' then
    insert into public.campaigns(id,session_id,title,description,target,expected,starts,deadline)
      values(key,sid,payload->>'name',payload->>'detail',(payload->>'amount')::bigint,
        (payload->>'expected')::bigint,(payload->>'starts')::date,(payload->>'ends')::date);
  elsif operation='campaignStatus' then
    update public.campaigns set status=status_name where id=key;
    if not found then raise exception 'Campaign unavailable.'; end if;
  elsif operation='payment' then
    if exists(select 1 from public.payments where id=key) then return result; end if;
    select * into strict student from public.students where id=(payload->>'student')::uuid and active;
    if payload->>'campaign' is not null then
      select * into strict campaign from public.campaigns where id=(payload->>'campaign')::uuid
        and session_id=student.session_id and status='Active';
      if paid_date not between campaign.starts and campaign.deadline then
        raise exception 'Payment date must be within the campaign dates.';
      end if;
    end if;
    amount := (payload->>'amount')::bigint;
    if ref is null or paid_date is null or paid_date > public.classdues_today() then raise exception 'Enter a valid payment date and reference.'; end if;
    insert into public.payments(id,student_id,campaign_id,amount,reference,paid_on,status,created_by,fund)
      values(key,student.id,campaign.id,amount,ref,paid_date,case when verified then 'verified' else 'pending' end,actor,fund_name);
    if campaign.id is null then
      remain := amount;
      if month_start is not null and not exists (
        select 1 from public.classdues_months() where student_id=student.id and month=month_start
          and paid+pending < expected
      ) then raise exception 'Selected month is unavailable.'; end if;
      for item in select * from public.classdues_months() where student_id=student.id
        and (month_start is null or month >= month_start) and paid+pending < expected order by month
      loop
        exit when remain=0;
        part := least(remain,item.expected-item.paid-item.pending);
        if not cfg.partial and part < item.expected-item.paid-item.pending then
          raise exception 'Partial payments are disabled.';
        end if;
        insert into public.assessments values(student.id,item.month,item.expected) on conflict do nothing;
        insert into public.allocations values(key,student.id,item.month,part);
        remain := remain-part;
      end loop;
      if remain <> 0 then raise exception 'Amount exceeds available dues in this session.'; end if;
    end if;
    if verified then
      insert into public.ledger(id,session_id,payment_id,amount,category,title,fund,occurred,actor)
      values(key,student.session_id,key,amount,case when campaign.id is null then 'Monthly dues' else 'Special contributions' end,
        coalesce(campaign.title,'Monthly dues')||' · '||student.name, fund_name,paid_date,actor);
    end if;
  elsif operation in ('verify','voidPending') then
    select * into strict payment from public.payments where id=key;
    if (operation='verify' and payment.status='verified') or (operation='voidPending' and payment.status='void') then return result; end if;
    if payment.status <> 'pending' then raise exception 'This payment is no longer pending.'; end if;
    update public.payments set status=case when operation='verify' then 'verified' else 'void' end where id=key;
    if operation='verify' then
      select * into strict student from public.students where id=payment.student_id;
      select * into campaign from public.campaigns where id=payment.campaign_id;
      insert into public.ledger(id,session_id,payment_id,amount,category,title,fund,occurred,actor)
      values(key,student.session_id,key,payment.amount,case when campaign.id is null then 'Monthly dues' else 'Special contributions' end,
        coalesce(campaign.title,'Monthly dues')||' · '||student.name,payment.fund,payment.paid_on,actor);
    elsif nullif(btrim(payload->>'detail'),'') is null then raise exception 'A reason is required.'; end if;
  elsif operation in ('income','expense','reverse') then
    if exists(select 1 from public.ledger where id=key) then return result; end if;
    if operation='reverse' then
      select * into strict entry from public.ledger where id=(payload->>'transaction')::uuid and reverses is null;
      if nullif(btrim(payload->>'detail'),'') is null then raise exception 'A reversal reason is required.'; end if;
      amount := -entry.amount;
      sid := entry.session_id;
      fund_name := entry.fund;
      category_name := entry.category;
      paid_date := public.classdues_today();
    else
      amount := (payload->>'amount')::bigint;
      if amount is null or amount <= 0 or paid_date is null or paid_date > public.classdues_today() or ref is null then
        raise exception 'Enter a positive amount, valid date and transaction reference.';
      end if;
      if operation='expense' then
        if category_name is null or category_name not in ('Class events','Academic activities','Welfare','Transportation',
          'Printing and stationery','Emergency expenses','Administrative expenses','Other expenses')
          or nullif(btrim(payload->>'payee'),'') is null or nullif(btrim(payload->>'method'),'') is null
          or nullif(btrim(payload->>'detail'),'') is null then raise exception 'Enter valid expenditure details.'; end if;
        amount := -amount;
      elsif category_name is null or category_name not in ('Other income','Opening balance') then
        raise exception 'Choose a valid income category.';
      end if;
      if receipt_path is not null and not exists(select 1 from storage.objects
        where bucket_id='classdues-receipts' and name=receipt_path and split_part(name,'/',1)=actor::text) then
        raise exception 'Receipt unavailable.';
      end if;
    end if;
    if amount < 0 then
      select coalesce(sum(l.amount),0) into total from public.ledger l where l.session_id=sid;
      if total+amount < 0 then raise exception 'Insufficient available balance.'; end if;
      if cfg.fund_tracking then
        select coalesce(sum(l.amount),0) into total from public.ledger l where l.session_id=sid and fund=fund_name;
        if total+amount < 0 then raise exception 'Insufficient balance in the selected fund.'; end if;
      end if;
    end if;
    insert into public.ledger(id,session_id,reverses,amount,category,title,detail,fund,payee,method,reference,receipt,occurred,actor)
      values(key,sid,entry.id,amount,category_name,coalesce('Reversal · '||entry.title,payload->>'name'),payload->>'detail',
        fund_name,payload->>'payee',payload->>'method',ref,receipt_path,paid_date,actor);
    if entry.payment_id is not null then update public.payments set status='void' where id=entry.payment_id; end if;
  else
    raise exception 'Unknown operation.';
  end if;
  insert into public.audit_log(actor,action,detail) values(actor,operation,jsonb_build_object('id',key,'reason',payload->>'detail'));
  return result;
exception when no_data_found then
  raise exception 'The selected record is unavailable.';
end $$;

create function public.classdues_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.classdues_admin();
  return jsonb_build_object(
    'today', public.classdues_today(),
    'settings', (select to_jsonb(s)-'id' from public.settings s),
    'sessions', coalesce((select jsonb_agg(s order by starts desc) from public.sessions s),'[]'),
    'students', coalesce((select jsonb_agg(to_jsonb(s)-'code_hash' order by name) from public.students s),'[]'),
    'campaigns', coalesce((select jsonb_agg(c order by starts desc) from public.campaigns c),'[]'),
    'payments', coalesce((select jsonb_agg(p order by created_at desc) from public.payments p),'[]'),
    'allocations', coalesce((select jsonb_agg(a order by month) from public.allocations a),'[]'),
    'months', coalesce((select jsonb_agg(m order by month) from public.classdues_months() m),'[]'),
    'ledger', coalesce((select jsonb_agg(l order by sequence desc) from (
      select *,sum(amount) over(partition by session_id order by sequence) as running from public.ledger
    ) l),'[]'),
    'audit', coalesce((select jsonb_agg(a order by id desc) from public.audit_log a),'[]')
  );
end $$;

create function public.classdues_brand() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('class_name',class_name,'institution',institution,'contact',contact,'logo',logo)
  from public.settings where id
$$;

create function public.classdues_allow(bucket_key text, max_attempts int) returns boolean
language sql volatile set search_path = '' as $$
  insert into public.lookup_limits as limits values(bucket_key,1,now()+interval '15 minutes')
  on conflict(bucket) do update set
    attempts=case when limits.until_at <= now() then 1 else least(limits.attempts+1,max_attempts+1) end,
    until_at=case when limits.until_at <= now() then excluded.until_at else limits.until_at end
  returning attempts <= max_attempts
$$;

create function public.classdues_lookup(identifier text, access_code text, origin_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  student public.students;
  candidate public.students;
  test_hash text := '$2a$10$abcdefghijklmnopqrstuuY9HyeZNR7P2p7Z6FrgL3xj0Lhz5WDya';
begin
  if not public.classdues_allow('client:'||origin_key,25) then
    return jsonb_build_object('limited',true);
  end if;
  if not public.classdues_allow('reference:'||encode(extensions.digest(identifier,'sha256'),'hex'),8) then
    return jsonb_build_object('limited',true);
  end if;
  -- Opportunistic cleanup keeps the limiter table bounded over time.
  if random() < 0.02 then
    delete from public.lookup_limits where until_at < now()-interval '1 day';
  end if;
  for candidate in select s.* from public.students s
    where s.reference=identifier or s.matric=identifier order by (s.reference=identifier) desc, s.created_at desc
  loop
    if extensions.crypt(access_code,candidate.code_hash)=candidate.code_hash then
      student := candidate;
      exit;
    end if;
  end loop;
  if student.id is null then
    if candidate.id is null then perform extensions.crypt(access_code,test_hash); end if;
    return null;
  end if;
  return jsonb_build_object(
    'name',student.name,'matric',student.matric,'reference',student.reference,'today',public.classdues_today(),
    'session',(select name from public.sessions where id=student.session_id),
    'rate',(select rate from public.sessions where id=student.session_id),
    'months',coalesce((select jsonb_agg(to_jsonb(m)-'student_id' order by m.month)
      from public.classdues_months() m where m.student_id=student.id),'[]'),
    'history',coalesce((select jsonb_agg(jsonb_build_object('date',p.paid_on,'reference',p.reference,
      'amount',p.amount,'campaign',c.title,'months',coalesce((select jsonb_agg(a.month order by a.month)
        from public.allocations a where a.payment_id=p.id),'[]')) order by p.paid_on desc)
      from public.payments p left join public.campaigns c on c.id=p.campaign_id
      where p.student_id=student.id and p.status='verified'),'[]')
  );
end $$;

revoke execute on function public.classdues_today(), public.classdues_admin(), public.classdues_months(),
  public.classdues_allow(text,int), public.classdues_snapshot(), public.classdues_write(text,jsonb),
  public.classdues_lookup(text,text,text), public.classdues_brand() from public, anon, authenticated;
grant execute on function public.classdues_snapshot(),public.classdues_write(text,jsonb) to authenticated;
grant execute on function public.classdues_lookup(text,text,text) to service_role;
grant execute on function public.classdues_brand() to anon,authenticated;
