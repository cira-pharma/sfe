-- =====================================================================
-- SFE Hub | 119_portal_planner.sql   (Rep Portal monthly planner, approved mock 2026-12-22). Run after 118.
-- The test reps generate their own plan, move / remove doctors on a calendar and save it.
--   portal_planner_testers : reps who see the Planner tab (chosen by the SFE Team)
--   plan_rep_state         : the rep's calendar as saved (every visit: day now, day the system gave, reason)
--   plan_edits             : one row for each visit the rep changed; next month's plan learns from it
-- A rep reaches all of this only through the portal_planner_* functions, always for himself (my_rep_id()).
-- =====================================================================
create table if not exists portal_planner_testers (
  rep_id   int primary key references reps(id) on delete cascade,
  added_at timestamptz not null default now(),
  added_by uuid default auth.uid()
);
create table if not exists plan_rep_state (
  plan_id    bigint primary key references monthly_plans(id) on delete cascade,
  items      jsonb not null,
  system_kpi jsonb not null default '{}',
  saves      int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists plan_edits (
  id          bigint generated always as identity primary key,
  plan_id     bigint not null references monthly_plans(id) on delete cascade,
  rep_id      int not null references reps(id) on delete cascade,
  month       date not null,
  doctor_id   int not null references doctors(id) on delete cascade,
  action      text not null check (action in ('move','place','remove')),
  from_day    date,
  to_day      date,
  new_weekday boolean not null default false,  -- the system had not seen the doctor on this weekday
  reason      text,
  created_at  timestamptz not null default now()
);
create index if not exists plan_edits_rep_month on plan_edits(rep_id, month);
create index if not exists plan_edits_plan on plan_edits(plan_id);

do $$
declare t text;
begin
  foreach t in array array['portal_planner_testers','plan_rep_state','plan_edits'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists admin_all on %I', t);
    execute format('create policy admin_all on %I for all to authenticated using (is_admin()) with check (is_admin())', t);
    execute format('revoke all on %I from anon', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;

-- the signed-in rep, if he is a test rep
create or replace function planner_test_rep() returns int
language plpgsql stable security definer set search_path = public as $$
declare v_rep int := my_rep_id();
begin
  if v_rep is null or not exists (select 1 from portal_planner_testers where rep_id = v_rep) then
    raise exception 'The planner is not open for your account yet';
  end if;
  return v_rep;
end $$;

-- this month or the next one (Cairo time)
create or replace function planner_month_ok(p_month date) returns boolean
language sql stable set search_path = public as $$
  select p_month in (date_trunc('month', now() at time zone 'Africa/Cairo')::date,
                     (date_trunc('month', now() at time zone 'Africa/Cairo') + interval '1 month')::date)
$$;

create or replace function portal_planner_enabled() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from portal_planner_testers where rep_id = my_rep_id())
$$;

/** Everything the calendar needs: the planner input, what the rep taught us before, and the saved plan. */
create or replace function portal_planner_open(p_month date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_rep int := planner_test_rep();
  v_plan monthly_plans; v_state plan_rep_state;
begin
  if not planner_month_ok(p_month) then raise exception 'Only this month and next month can be opened'; end if;
  select * into v_plan from monthly_plans where rep_id = v_rep and month = p_month;
  -- a plan the SFE Team saved over the rep's one has no 'rep' source: its days are used, not the old calendar
  if v_plan.params->>'source' = 'rep' then select * into v_state from plan_rep_state where plan_id = v_plan.id; end if;
  return jsonb_build_object(
    'inputs', planner_inputs_core(v_rep, p_month, null),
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
        'status', v_plan.status, 'saved_at', v_plan.generated_at, 'items', v_state.items, 'system_kpi', v_state.system_kpi,
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('doctor_id', d.doctor_id, 'day', d.day) order by d.day, d.seq), '[]')
                   from monthly_plan_days d where d.plan_id = v_plan.id)) end);
end $$;

/** The rep closes (or opens again) a day he can't work. Only days he closed himself can be opened again. */
create or replace function portal_planner_day_off(p_day date, p_off boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_rep int := planner_test_rep(); v_month date := date_trunc('month', p_day)::date;
begin
  if not planner_month_ok(v_month) then raise exception 'Only this month and next month can be changed'; end if;
  if exists (select 1 from monthly_plans where rep_id = v_rep and month = v_month and status = 'approved') then
    raise exception 'This plan is approved and locked';
  end if;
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
 */
create or replace function portal_planner_save(p_month date, p_items jsonb, p_system_kpi jsonb, p_summary jsonb, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_rep int := planner_test_rep();
  v_in jsonb; v_id bigint; v_status text; v_open date[]; v_mid date; v_target numeric; v_kpi jsonb; v_bad text; v_met boolean;
begin
  if not planner_month_ok(p_month) then raise exception 'Only this month and next month can be saved'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 1000 or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 400 then
    raise exception 'The plan is not valid';
  end if;
  v_in := planner_inputs_core(v_rep, p_month, null);
  v_target := coalesce((v_in->>'daily_target')::numeric, 10);
  select array_agg((d->>'day')::date order by d->>'day') into v_open from jsonb_array_elements(v_in->'days') d where not (d->>'closed')::boolean;
  if v_open is null then raise exception 'This month has no open days'; end if;
  v_mid := v_open[ceil(array_length(v_open, 1) / 2.0)::int];

  -- the rules that can't be broken
  with r as (select (x->>'doctor_id')::int as doc, (x->>'day')::date as day from jsonb_array_elements(p_rows) x),
       l as (select (x->>'doctor_id')::int as doc, (x->>'freq')::int as freq, x->>'name' as name from jsonb_array_elements(v_in->'doctors') x)
  select coalesce(
    (select 'A doctor in the plan is not on your list' from r where not exists (select 1 from l where l.doc = r.doc) limit 1),
    (select r.day || ' is not an open day' from r where not (r.day = any(v_open)) limit 1),
    (select r.day || ' has more than 13 visits' from r group by r.day having count(*) > 13 limit 1),
    (select l.name || ' has more visits than the frequency' from r join l using (doc) group by l.doc, l.name, l.freq having count(*) > l.freq limit 1),
    (select l.name || ': visits are less than 7 days apart' from r a join r b on b.doc = a.doc and b.day > a.day and b.day - a.day < 7 join l on l.doc = a.doc limit 1),
    (select 'The same doctor is on ' || r.day || ' twice' from r group by r.doc, r.day having count(*) > 1 limit 1)
  ) into v_bad;
  if v_bad is not null then raise exception '%', v_bad; end if;

  -- official formula: PCF 50% + Coverage 35% + Ach CR 15% (not capped)
  with r as (select (x->>'doctor_id')::int as doc, (x->>'day')::date as day from jsonb_array_elements(p_rows) x),
       l as (select (x->>'doctor_id')::int as doc, (x->>'freq')::int as freq from jsonb_array_elements(v_in->'doctors') x),
       c as (select l.doc, l.freq, count(r.day) as n, count(r.day) filter (where r.day <= v_mid) as n_mid from l left join r using (doc) group by 1, 2),
       k as (select count(*) as docs, sum(freq) as freq, sum(n) as planned, count(*) filter (where n > 0)::numeric / nullif(count(*), 0) as cov,
                    count(*) filter (where n_mid > 0)::numeric / nullif(count(*), 0) as mid, sum(least(n, freq))::numeric / nullif(sum(freq), 0) as pcf,
                    sum(n) / (v_target * array_length(v_open, 1)) as cr from c)
  select jsonb_build_object('listDoctors', docs, 'freqSum', freq, 'done', 0, 'planned', planned, 'covMid', mid, 'covEnd', cov, 'pcf', pcf, 'achCr', cr,
                            'kpi', 0.5 * pcf + 0.35 * cov + 0.15 * cr), mid >= 0.9 and cov >= 0.9 and pcf >= 0.9
    into v_kpi, v_met from k;

  select id, status into v_id, v_status from monthly_plans where rep_id = v_rep and month = p_month for update;
  if v_status = 'approved' then raise exception 'This plan is approved and locked'; end if;
  p_summary := coalesce(p_summary, '{}') || jsonb_build_object('kpi', v_kpi, 'targetsMet', v_met);
  if v_id is null then
    insert into monthly_plans(rep_id, month, params, summary) values (v_rep, p_month, '{"version":2,"source":"rep"}', p_summary) returning id into v_id;
  else
    update monthly_plans set params = '{"version":2,"source":"rep"}', summary = p_summary, generated_by = auth.uid(), generated_at = now() where id = v_id;
    delete from monthly_plan_days where plan_id = v_id;
    delete from plan_edits where plan_id = v_id;
  end if;
  insert into monthly_plan_days(plan_id, day, seq, doctor_id, planned_time, fixed, visit_no, note)
  select v_id, (r->>'day')::date, (r->>'seq')::smallint, (r->>'doctor_id')::int, nullif(r->>'planned_time','')::time,
         coalesce((r->>'fixed')::boolean, false), coalesce((r->>'visit_no')::smallint, 1), nullif(r->>'note','')
    from jsonb_array_elements(p_rows) r;
  insert into plan_rep_state(plan_id, items, system_kpi) values (v_id, p_items, coalesce(p_system_kpi, '{}'))
  on conflict (plan_id) do update set items = excluded.items, system_kpi = excluded.system_kpi, saves = plan_rep_state.saves + 1, updated_at = now();
  insert into plan_edits(plan_id, rep_id, month, doctor_id, action, from_day, to_day, new_weekday, reason)
  select v_id, v_rep, p_month, x.doctor_id, case when x.day is null then 'remove' when x.orig is null then 'place' else 'move' end,
         x.orig, x.day, coalesce(x.new_weekday, false) and x.day is not null, nullif(left(x.why, 60), '')
    from jsonb_to_recordset(p_items) as x(doctor_id int, day date, orig date, why text, new_weekday boolean)
   where x.day is distinct from x.orig
     and x.doctor_id in (select (d->>'doctor_id')::int from jsonb_array_elements(v_in->'doctors') d);
  return v_kpi;
end $$;

/** SFE Team: how far each test rep's plan was from the system's plan, and from what he then did. */
create or replace function portal_planner_report() returns table(
  rep_id int, name text, code text, month date, status text, saves int, system_visits int, kept int, moved int, placed int, removed int,
  system_kpi numeric, plan_kpi numeric, due int, done_on_day int, actual_kpi numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  return query
  select r.id, r.name, r.code, p.month, p.status, s.saves, i.sys, i.kept, i.moved, i.placed, i.removed,
         (s.system_kpi->>'kpi')::numeric, (p.summary->'kpi'->>'kpi')::numeric, d.due, d.done, k.total_kpi
    from portal_planner_testers t
    join reps r on r.id = t.rep_id
    left join monthly_plans p on p.rep_id = r.id and p.params->>'source' = 'rep'
    left join plan_rep_state s on s.plan_id = p.id
    left join lateral (
      select count(x.orig)::int as sys, count(*) filter (where x.orig = x.day)::int as kept,
             count(*) filter (where x.orig is not null and x.day is not null and x.orig <> x.day)::int as moved,
             count(*) filter (where x.orig is null and x.day is not null)::int as placed,
             count(*) filter (where x.orig is not null and x.day is null)::int as removed
        from jsonb_to_recordset(s.items) as x(day date, orig date)) i on true
    left join lateral (
      select count(*)::int as due,
             count(*) filter (where exists (select 1 from visits v where v.rep_id = r.id and v.doctor_id = pd.doctor_id and v.visit_date = pd.day))::int as done
        from monthly_plan_days pd
       where pd.plan_id = p.id and pd.day <= (select max(visit_date) from visits v where v.rep_id = r.id)) d on true
    left join rep_month_kpi k on k.rep_id = r.id and k.month = p.month
   order by r.name, p.month desc;
end $$;

do $$
declare f text;
begin
  foreach f in array array['portal_planner_enabled()','portal_planner_open(date)','portal_planner_day_off(date,boolean)',
                           'portal_planner_save(date,jsonb,jsonb,jsonb,jsonb)','portal_planner_report()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function planner_test_rep() from public, anon, authenticated;
revoke all on function planner_month_ok(date) from public, anon, authenticated;
