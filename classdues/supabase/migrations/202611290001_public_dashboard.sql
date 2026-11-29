create function public.classdues_public_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := public.classdues_today();
  selected public.sessions;
  session_months integer := 0;
begin
  select * into selected
  from public.sessions
  where starts <= today and ends >= today
  order by starts desc
  limit 1;

  if selected.id is null then
    select * into selected from public.sessions order by starts desc limit 1;
  end if;

  if selected.id is not null then
    select count(*)::integer into session_months
    from generate_series(
      date_trunc('month',selected.starts::timestamp),
      date_trunc('month',selected.ends::timestamp),
      interval '1 month'
    );
  end if;

  return (
    with month_totals as (
      select m.student_id,
        coalesce(sum(m.expected),0)::bigint as expected_amount,
        coalesce(sum(m.paid),0)::bigint as paid_amount,
        coalesce(sum(m.pending),0)::bigint as pending_amount,
        count(*)::integer as months_total,
        count(*) filter (where m.paid >= m.expected)::integer as months_completed
      from public.classdues_months() m
      group by m.student_id
    ),
    roster as (
      select s.id,s.name,
        coalesce(t.expected_amount,0)::bigint as expected_amount,
        coalesce(t.paid_amount,0)::bigint as paid_amount,
        coalesce(t.pending_amount,0)::bigint as pending_amount,
        coalesce(t.months_total,0)::integer as months_total,
        coalesce(t.months_completed,0)::integer as months_completed,
        greatest(coalesce(t.expected_amount,0)-coalesce(t.paid_amount,0),0)::bigint as remaining_amount,
        case
          when coalesce(t.expected_amount,0)>0 and coalesce(t.paid_amount,0)>=t.expected_amount then 'Completed'
          when coalesce(t.paid_amount,0)>0 then 'Partially paid'
          when coalesce(t.pending_amount,0)>0 then 'Pending verification'
          else 'Unpaid'
        end as status,
        case when coalesce(t.expected_amount,0)>0
          then round(least(100::numeric,coalesce(t.paid_amount,0)::numeric*100/t.expected_amount),1)
          else 0::numeric end as progress
      from public.students s
      left join month_totals t on t.student_id=s.id
      where selected.id is not null and s.session_id=selected.id and s.active
    )
    select jsonb_build_object(
      'today',today,
      'settings',(select jsonb_build_object(
        'class_name',class_name,'institution',institution,'contact',contact,'logo',logo
      ) from public.settings where id),
      'session',case when selected.id is null then null else jsonb_build_object(
        'id',selected.id,'name',selected.name,'starts',selected.starts,'ends',selected.ends,
        'monthly_rate',selected.rate,'months_total',session_months
      ) end,
      'summary',jsonb_build_object(
        'total_students',count(*),
        'completed_students',count(*) filter (where expected_amount>0 and paid_amount>=expected_amount),
        'total_expected_amount',coalesce(sum(expected_amount),0),
        'total_paid_amount',coalesce(sum(paid_amount),0),
        'total_pending_amount',coalesce(sum(pending_amount),0),
        'total_outstanding_amount',coalesce(sum(remaining_amount),0),
        'overall_progress',case when coalesce(sum(expected_amount),0)>0
          then round(least(100::numeric,sum(paid_amount)::numeric*100/sum(expected_amount)),1)
          else 0::numeric end
      ),
      'students',coalesce((
        select jsonb_agg(jsonb_build_object(
          'id',r.id,'name',r.name,'paid_amount',r.paid_amount,
          'expected_amount',r.expected_amount,'pending_amount',r.pending_amount,
          'remaining_amount',r.remaining_amount,'months_completed',r.months_completed,
          'months_total',r.months_total,'progress',r.progress,'status',r.status
        ) order by r.name)
        from roster r
      ),'[]'::jsonb)
    )
    from roster
  );
end $$;

revoke execute on function public.classdues_public_dashboard() from public, anon, authenticated;
grant execute on function public.classdues_public_dashboard() to anon, authenticated;
