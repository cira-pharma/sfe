-- =====================================================================
-- SFE Hub | 136_planner_rest_of_month.sql   (Mahmoud, 2026-12-27: plan the rest of a month in progress). Run after 121 and 131.
--   * planner_from(rep, month): the day after the last uploaded PM visits of the rep's line; the visits before it are done and locked
--   * portal_planner_open / _save / _day_off work from that day on; the KPIs count the done visits
--   * the mid-month coverage is no longer a goal: Coverage and PCF 90% (the SFE Team may approve a month in progress below it)
-- If 119 or 121 is ever run again, run this file again after it.
-- =====================================================================

/** First day of the month the rep can still plan; null when the month has no visits on the system yet. */
create or replace function planner_from(p_rep int, p_month date) returns date
language sql stable security definer set search_path = public as $$
  select max(v.day) + 1
    from (select line_id from org_month where rep_id = p_rep and month <= p_month order by month desc limit 1) me
    join (select distinct line_id, rep_id from org_month where month = (select max(month) from org_month where month <= p_month)) o on o.line_id = me.line_id
    cross join lateral (select max(visit_date) as day from visits
                         where rep_id = o.rep_id and acc_type_code in ('C','PC') and visit_date >= p_month
                           and visit_date < least(p_month + interval '1 month', (now() at time zone 'Africa/Cairo')::date + 1)) v
$$;
revoke all on function planner_from(int, date) from public, anon, authenticated;

/** Everything the calendar needs: the planner input, what the rep taught us before, and the saved plan. */
create or replace function portal_planner_open(p_month date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_rep int := planner_test_rep(); v_from date;
  v_plan monthly_plans; v_state plan_rep_state;
begin
  if not planner_month_ok(p_month) then raise exception 'Only this month and next month can be opened'; end if;
  v_from := planner_from(v_rep, p_month);
  select * into v_plan from monthly_plans where rep_id = v_rep and month = p_month;
  -- a plan the SFE Team saved over the rep's one has no 'rep' source: its days are used, not the old calendar
  if v_plan.params->>'source' = 'rep' then select * into v_state from plan_rep_state where plan_id = v_plan.id; end if;
  return jsonb_build_object(
    'from', v_from,
    'inputs', planner_inputs_core(v_rep, p_month, v_from),
    'days_off', (select coalesce(jsonb_agg(day order by day), '[]') from plan_requests
                  where rep_id = v_rep and month = p_month and created_by = auth.uid()),
    -- weekdays the rep taught us in earlier months: confirmed = he then visited the doctor on that weekday
    'hints', (select coalesce(jsonb_agg(jsonb_build_array(h.doctor_id, h.dow, h.confirmed)), '[]') from (
        select e.doctor_id, extract(isodow from e.to_day)::int as dow,
               bool_or(exists (select 1 from visits v where v.rep_id = v_rep and v.doctor_id = e.doctor_id and v.acc_type_code in ('C','PC')
                                  and v.visit_date >= e.month and extract(isodow from v.visit_date) = extract(isodow from e.to_day))) as confirmed
          from plan_edits e
         where e.rep_id = v_rep and e.new_weekday and e.to_day is not null
           and e.month < p_month and e.month >= p_month - interval '6 months'
         group by 1, 2) h),
    -- doctors he said have moved or closed, with no visit since
    'closed_doctors', (select coalesce(jsonb_agg(distinct e.doctor_id), '[]') from plan_edits e
         where e.rep_id = v_rep and e.action = 'remove' and e.reason = 'Clinic moved or closed'
           and e.month < p_month and e.month >= p_month - interval '6 months'
           and not exists (select 1 from visits v where v.rep_id = v_rep and v.doctor_id = e.doctor_id and v.visit_date >= e.month)),
    'plan', case when v_plan.id is null then null else jsonb_build_object(
        'status', v_plan.status, 'saved_at', v_plan.generated_at, 'items', (select jsonb_agg(i order by n) from jsonb_array_elements(v_state.items) with ordinality t(i, n) where not coalesce((i->>'past')::boolean, false)), 'system_kpi', v_state.system_kpi,
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('doctor_id', d.doctor_id, 'day', d.day) order by d.day, d.seq), '[]')
                   from monthly_plan_days d where d.plan_id = v_plan.id)) end);
end $$;

/** The rep closes (or opens again) a day he can't work. Only days he closed himself can be opened again. */
create or replace function portal_planner_day_off(p_day date, p_off boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_rep int := planner_test_rep(); v_month date := date_trunc('month', p_day)::date; v_from date;
begin
  if not planner_month_ok(v_month) then raise exception 'Only this month and next month can be changed'; end if;
  if exists (select 1 from monthly_plans where rep_id = v_rep and month = v_month and status = 'approved') then
    raise exception 'This plan is approved and locked';
  end if;
  v_from := planner_from(v_rep, v_month);
  if v_from is not null and p_day < v_from then raise exception 'The visits of this day are already on the system'; end if;
  if p_off then
    insert into plan_requests(rep_id, month, day, kind, shift, note) values (v_rep, v_month, p_day, 'other', 'PM', 'Closed by the rep in the portal')
    on conflict (rep_id, day, kind, shift) do nothing;
  else
    delete from plan_requests where rep_id = v_rep and day = p_day and created_by = auth.uid();
  end if;
end $$;

/**
 * Save the rep's calendar. Returns the expected KPIs, counted here from the visits (not taken from the browser).
 * p_items: every visit {id, doctor_id, day, orig, reason, guess, why, new_weekday}; p_rows: the placed ones, as in save_plan().
 * In a month in progress the visits already made count, and nothing before planner_from() can be written: what was planned
 * for those days stays as it was, to compare it with the real visits.
 */
create or replace function portal_planner_save(p_month date, p_items jsonb, p_system_kpi jsonb, p_summary jsonb, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_rep int := planner_test_rep();
  v_from date := planner_from(v_rep, p_month); v_in jsonb; v_id bigint; v_status text; v_open date[]; v_mid date; v_target numeric; v_kpi jsonb; v_bad text; v_met boolean; v_past jsonb := '[]';
begin
  if not planner_month_ok(p_month) then raise exception 'Only this month and next month can be saved'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 1000 or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 400 then
    raise exception 'The plan is not valid';
  end if;
  v_in := planner_inputs_core(v_rep, p_month, v_from);
  v_target := coalesce((v_in->>'daily_target')::numeric, 10);
  select array_agg((d->>'day')::date order by d->>'day') into v_open from jsonb_array_elements(v_in->'days') d where not (d->>'closed')::boolean;
  if v_open is null then raise exception 'This month has no open days'; end if;
  v_mid := v_open[ceil(array_length(v_open, 1) / 2.0)::int];

  if exists (select 1 from jsonb_array_elements(p_rows) x where (x->>'day')::date < v_from) then
    raise exception 'New visits are on the system';  -- the portal knows this text: it reads the visits again and keeps the rep's changes
  end if;

  -- the rules that can't be broken; dn = the visits already made this month
  with r as (select (x->>'doctor_id')::int as doc, (x->>'day')::date as day from jsonb_array_elements(p_rows) x),
       dn as (select (x->>0)::int as doc, (x->>1)::date as day from jsonb_array_elements(v_in->'done') x),
       a as (select * from r union all select * from dn),
       l as (select (x->>'doctor_id')::int as doc, (x->>'freq')::int as freq, x->>'name' as name from jsonb_array_elements(v_in->'doctors') x)
  select coalesce(
    (select 'A doctor in the plan is not on your list' from r where not exists (select 1 from l where l.doc = r.doc) limit 1),
    (select r.day || ' is not an open day' from r where not (r.day = any(v_open)) limit 1),
    (select r.day || ' has more than 13 visits' from r group by r.day having count(*) > 13 limit 1),
    (select l.name || ' has more visits than the frequency' from a join l using (doc) group by l.doc, l.name, l.freq having count(*) > l.freq and l.doc in (select doc from r) limit 1),
    (select l.name || ': visits are less than 7 days apart' from a join r on r.doc = a.doc and r.day <> a.day and abs(r.day - a.day) < 7 join l on l.doc = a.doc limit 1),
    (select 'The same doctor is on ' || r.day || ' twice' from r group by r.doc, r.day having count(*) > 1 limit 1)
  ) into v_bad;
  if v_bad is not null then raise exception '%', v_bad; end if;

  -- official formula: PCF 50% + Coverage 35% + Ach CR 15% (not capped)
  with r as (select (x->>'doctor_id')::int as doc, (x->>'day')::date as day from jsonb_array_elements(p_rows) x),
       dn as (select (x->>0)::int as doc, (x->>1)::date as day from jsonb_array_elements(v_in->'done') x),
       a as (select * from r union all select * from dn),
       l as (select (x->>'doctor_id')::int as doc, (x->>'freq')::int as freq from jsonb_array_elements(v_in->'doctors') x),
       c as (select l.doc, l.freq, count(a.day) as n, count(a.day) filter (where a.day <= v_mid) as n_mid from l left join a using (doc) group by 1, 2),
       k as (select count(*) as docs, sum(freq) as freq, count(*) filter (where n > 0)::numeric / nullif(count(*), 0) as cov,
                    count(*) filter (where n_mid > 0)::numeric / nullif(count(*), 0) as mid, sum(least(n, freq))::numeric / nullif(sum(freq), 0) as pcf,
                    (select count(*) from a) / (v_target * array_length(v_open, 1)) as cr from c)
  select jsonb_build_object('listDoctors', docs, 'freqSum', freq, 'done', (select count(*) from dn), 'planned', (select count(*) from r), 'covMid', mid, 'covEnd', cov, 'pcf', pcf, 'achCr', cr,
                            'kpi', 0.5 * pcf + 0.35 * cov + 0.15 * cr), cov >= 0.9 and pcf >= 0.9
    into v_kpi, v_met from k;

  select id, status into v_id, v_status from monthly_plans where rep_id = v_rep and month = p_month for update;
  if v_status = 'approved' then raise exception 'This plan is approved and locked'; end if;
  p_summary := coalesce(p_summary, '{}') || jsonb_build_object('kpi', v_kpi, 'targetsMet', v_met, 'fromDay', v_from, 'done', v_in->'done');
  if v_id is null then
    insert into monthly_plans(rep_id, month, params, summary) values (v_rep, p_month, '{"version":2,"source":"rep"}', p_summary) returning id into v_id;
  else
    update monthly_plans set params = '{"version":2,"source":"rep"}', summary = p_summary, generated_by = auth.uid(), generated_at = now() where id = v_id;
    delete from monthly_plan_days where plan_id = v_id and (v_from is null or day >= v_from);
    delete from plan_edits where plan_id = v_id and (v_from is null or coalesce(to_day, from_day) >= v_from);
    -- the calendar's visits of the days that have passed: kept for the comparison, not shown to the rep again
    select coalesce(jsonb_agg(i || '{"past":true}'), '[]') into v_past from plan_rep_state s, jsonb_array_elements(s.items) i
     where s.plan_id = v_id and v_from is not null and coalesce((i->>'done')::boolean, false) = false
       and coalesce(i->>'day', i->>'orig')::date < v_from;
  end if;
  insert into monthly_plan_days(plan_id, day, seq, doctor_id, planned_time, fixed, visit_no, note)
  select v_id, (r->>'day')::date, (r->>'seq')::smallint, (r->>'doctor_id')::int, nullif(r->>'planned_time','')::time,
         coalesce((r->>'fixed')::boolean, false), coalesce((r->>'visit_no')::smallint, 1), nullif(r->>'note','')
    from jsonb_array_elements(p_rows) r;
  insert into plan_rep_state(plan_id, items, system_kpi) values (v_id, v_past || p_items, coalesce(p_system_kpi, '{}'))
  on conflict (plan_id) do update set items = excluded.items, system_kpi = excluded.system_kpi, saves = plan_rep_state.saves + 1, updated_at = now();
  insert into plan_edits(plan_id, rep_id, month, doctor_id, action, from_day, to_day, new_weekday, reason)
  select v_id, v_rep, p_month, x.doctor_id, case when x.day is null then 'remove' when x.orig is null then 'place' else 'move' end,
         x.orig, x.day, coalesce(x.new_weekday, false) and x.day is not null, nullif(left(x.why, 60), '')
    from jsonb_to_recordset(p_items) as x(doctor_id int, day date, orig date, why text, new_weekday boolean, done boolean)
   where not coalesce(x.done, false) and x.day is distinct from x.orig
     and x.doctor_id in (select (d->>'doctor_id')::int from jsonb_array_elements(v_in->'doctors') d);
  return v_kpi;
end $$;

/** SFE Team: the reps' saved plans of a month against the system's plan, and against what they then did. */
create or replace function portal_planner_report(p_month date) returns table(
  rep_id int, name text, code text, status text, saves int, system_visits int, kept int, moved int, placed int, removed int,
  system_kpi numeric, plan_kpi numeric, due int, done_on_day int, actual_kpi numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  return query
  select r.id, r.name, r.code, p.status, s.saves, i.sys, i.kept, i.moved, i.placed, i.removed,
         (s.system_kpi->>'kpi')::numeric, (p.summary->'kpi'->>'kpi')::numeric, d.due, d.done, k.total_kpi
    from monthly_plans p
    join reps r on r.id = p.rep_id
    left join plan_rep_state s on s.plan_id = p.id
    left join lateral (
      select count(x.orig)::int as sys, count(*) filter (where x.orig = x.day)::int as kept,
             count(*) filter (where x.orig is not null and x.day is not null and x.orig <> x.day)::int as moved,
             count(*) filter (where x.orig is null and x.day is not null)::int as placed,
             count(*) filter (where x.orig is not null and x.day is null)::int as removed
        from jsonb_to_recordset(s.items) as x(day date, orig date, done boolean) where not coalesce(x.done, false)) i on true
    left join lateral (
      select count(*)::int as due,
             count(*) filter (where exists (select 1 from visits v where v.rep_id = r.id and v.doctor_id = pd.doctor_id and v.visit_date = pd.day))::int as done
        from monthly_plan_days pd
       where pd.plan_id = p.id and pd.day <= (select max(visit_date) from visits v where v.rep_id = r.id)) d on true
    left join rep_month_kpi k on k.rep_id = r.id and k.month = p.month
   where p.month = p_month and p.params->>'source' = 'rep'
   order by r.name;
end $$;

do $$
declare f text;
begin
  foreach f in array array['portal_planner_open(date)','portal_planner_day_off(date,boolean)','portal_planner_save(date,jsonb,jsonb,jsonb,jsonb)','portal_planner_report(date)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
