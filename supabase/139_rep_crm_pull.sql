-- =====================================================================
-- SFE Hub | 139_rep_crm_pull.sql   (Mahmoud, 2026-12-30: a rep pulls his own visits and leaves from the CRM). Run after 138.
--   * The crm-pull Edge Function reads the CRM and writes here with the service role; the browser never sends the rows.
--   * Dates: from the first day that is not complete in the SFE Team's own uploads, up to today. At most 3 pulls a day.
--   * A pull replaces the rep's own rows of those dates only. An upload by the SFE Team replaces them like any other row.
--   * A rep's pull never makes a day "uploaded" for other people: no missing days for them, no locked days in their plans.
--   * If 122, 128, 136, 08 or 02 is ever run again, run this file again after it. Safe to run again.
-- =====================================================================

alter table upload_batches add column if not exists rep_id int references reps(id);   -- set = pulled by that rep, null = SFE Team
create index if not exists upload_batches_rep_ix on upload_batches(rep_id) where rep_id is not null;

create table if not exists rep_pulls (
  id             bigserial primary key,
  rep_id         int not null references reps(id),
  user_id        uuid not null,
  status         text not null default 'running' check (status in ('running','done','failed')),
  from_day       date not null,
  to_day         date not null,
  started_at     timestamptz not null default now(),
  finished_at    timestamptz,
  visits         int,
  leaves         int,            -- null = the leaves could not be read
  batch_id       bigint references upload_batches(id),
  error          text
);
create index if not exists rep_pulls_rep_ix on rep_pulls(rep_id, started_at desc);
alter table rep_pulls enable row level security;
drop policy if exists admin_read on rep_pulls;
create policy admin_read on rep_pulls for select to authenticated using ((select is_admin()));
revoke all on rep_pulls from anon, authenticated;
grant select on rep_pulls to authenticated;

-- The Edge Function's service role already bypasses every rule of the database; this lets it use the admin loaders.
create or replace function assert_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if session_user in ('postgres','supabase_admin') then return; end if;
  if coalesce(auth.jwt()->>'role', '') = 'service_role' then return; end if;
  if not exists (select 1 from user_roles where user_id = auth.uid() and role = 'admin') then
    raise exception 'admin only';
  end if;
end $$;

-- ---------------------------------------------------------------- who is loading now
-- start_upload waits for a rep's load that is being written, and every later rep's load sees the new batch: the same visit
-- can't be loaded by both.
create or replace function start_upload(p_kind text, p_file text) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  perform assert_admin();
  if p_kind in ('visits','leaves') then perform pg_advisory_xact_lock(139139); end if;
  insert into upload_batches(kind, file_name, created_by) values (p_kind, p_file, auth.uid()) returning id into v;
  return v;
end $$;

/** True while the SFE Team is uploading visits or leaves (an upload that stopped half way blocks for 30 minutes at most). */
create or replace function sfe_upload_running() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from upload_batches b
                  where b.rep_id is null and b.kind in ('visits','leaves') and b.status = 'loaded'
                    and (b.created_at > now() - interval '10 minutes'
                         or (b.created_at > now() - interval '30 minutes' and coalesce(b.rows_total, 0) = 0)))
$$;
revoke all on function sfe_upload_running() from public, anon, authenticated;

/** First day that is not complete in the SFE Team's uploads: the day after the last one, or that day itself when it was uploaded before it ended. */
create or replace function visits_next_from(p_line smallint default null) returns date
language plpgsql stable security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Africa/Cairo')::date; l smallint; d date; v_up date; v_out date;
begin
  foreach l in array case when p_line is null then array[1, 2, 3]::smallint[] else array[p_line] end loop
    for i in 0..92 loop   -- day by day from today: the last upload is a few days back, so only a few days are read
      d := v_today - i;
      select (max(b.created_at) at time zone 'Africa/Cairo')::date into v_up
        from visits v join upload_batches b on b.id = v.batch_id
       where v.visit_date = d and b.rep_id is null and split_part(v.crm_id, '/', 2) = l::text;
      if v_up is not null then v_out := least(v_out, case when d < v_up then d + 1 else d end); exit; end if;
    end loop;
  end loop;
  return coalesce(v_out, date_trunc('month', v_today)::date);
end $$;
revoke all on function visits_next_from(smallint) from public, anon, authenticated;

/** For the "Pull from CRM" panel: the start date that covers everything the reps pulled since the last upload. */
create or replace function sfe_pull_from() returns date
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_admin();
  return visits_next_from(null);
end $$;
revoke all on function sfe_pull_from() from public, anon;
grant execute on function sfe_pull_from() to authenticated;

-- ---------------------------------------------------------------- one rep only: p_rep on the existing functions
do $$
declare d text; p text[]; n int;
  -- function | text to find | new text | how many times it must be there
  patches text[][] := array[
    ['link_visits(date,smallint,boolean)', 'p_apply boolean DEFAULT false)', 'p_apply boolean DEFAULT false, p_rep integer DEFAULT NULL::integer)', '1'],
    ['link_visits(date,smallint,boolean)', '= p_line::text);', '= p_line::text)
     and (p_rep is null or v.rep_id = p_rep);', '1'],
    ['refresh_rep_month_kpi(date)', '(p_month date)', '(p_month date, p_rep integer DEFAULT NULL::integer)', '1'],
    ['refresh_rep_month_kpi(date)', 'delete from rep_month_kpi where month = p_month;', 'delete from rep_month_kpi where month = p_month and (p_rep is null or rep_id = p_rep);', '1'],
    ['refresh_rep_month_kpi(date)', 'from org_month where month = p_month and rep_id is not null', 'from org_month where month = p_month and rep_id is not null and (p_rep is null or rep_id = p_rep)', '1'],
    ['refresh_rep_day_shift(date)', '(p_month date)', '(p_month date, p_rep integer DEFAULT NULL::integer)', '1'],
    ['refresh_rep_day_shift(date)', 'delete from rep_day_shift where day between p_month and v_end;', 'delete from rep_day_shift where day between p_month and v_end and (p_rep is null or rep_id = p_rep);', '1'],
    ['refresh_rep_day_shift(date)', 'rb.valid_from <= v_end and', '(p_rep is null or rb.rep_id = p_rep) and rb.valid_from <= v_end and', '2'],
    ['refresh_rep_day_shift(date)', 'from visits where rep_id is not null group by 1) fv', 'from visits where rep_id is not null and (p_rep is null or rep_id = p_rep) group by 1) fv', '1'],
    ['refresh_rep_day_shift(date)', '  with slots as (', '  with up as materialized (   -- days uploaded by the SFE Team; a rep''s own pull does not count here
    select distinct u.visit_date as day from visits u join upload_batches b on b.id = u.batch_id
     where b.rep_id is null and u.visit_date between p_month and v_end
  ),
  slots as (', '1'],
    ['refresh_rep_day_shift(date)', 'exists (select 1 from visits u where u.visit_date = s.day)', 'exists (select 1 from up where up.day = s.day)', '1'],
    -- a day only the rep pulled: his worked shifts show, a missing shift waits for the SFE Team's upload
    ['refresh_rep_day_shift(date)', '     or lv.rep_id is not null or ow.rep_id', '     or v.rep_id is not null
     or lv.rep_id is not null or ow.rep_id', '1']];
  f text; cur text := '';
begin
  foreach p slice 1 in array patches loop
    f := p[1];
    if to_regprocedure('public.' || f) is null then continue; end if;   -- already patched
    if f <> cur then
      if cur <> '' then execute d; execute format('drop function public.%s', cur); end if;
      d := replace(pg_get_functiondef(('public.' || f)::regprocedure), chr(13), ''); cur := f;
    end if;
    n := (length(d) - length(replace(d, p[2], ''))) / length(p[2]);
    if n <> p[4]::int then raise exception '%: expected text found % times, not %: %', f, n, p[4], p[2]; end if;
    d := replace(d, p[2], p[3]);
  end loop;
  if cur <> '' then execute d; execute format('drop function public.%s', cur); end if;
end $$;
revoke all on function link_visits(date, smallint, boolean, int), refresh_rep_day_shift(date, int), refresh_rep_month_kpi(date, int) from public, anon;
grant execute on function link_visits(date, smallint, boolean, int), refresh_rep_day_shift(date, int), refresh_rep_month_kpi(date, int) to authenticated;

/** First day of the month the rep can still plan: after the SFE Team's last upload of his line, or after his own last pulled visits. */
create or replace function planner_from(p_rep int, p_month date) returns date
language sql stable security definer set search_path = public as $$
  select max(v.day) + 1
    from (select line_id from org_month where rep_id = p_rep and month <= p_month order by month desc limit 1) me
    join (select distinct line_id, rep_id from org_month where month = (select max(month) from org_month where month <= p_month)) o on o.line_id = me.line_id
    cross join lateral (select max(x.visit_date) as day from visits x join upload_batches b on b.id = x.batch_id
                         where x.rep_id = o.rep_id and x.acc_type_code in ('C','PC') and x.visit_date >= p_month
                           and x.visit_date < least(p_month + interval '1 month', (now() at time zone 'Africa/Cairo')::date + 1)
                           and (b.rep_id is null or x.rep_id = p_rep)) v
$$;
revoke all on function planner_from(int, date) from public, anon, authenticated;

-- a Double pulled by the rep has no manager row until the SFE Team's upload: that is not a data problem
do $$
declare d text := pg_get_viewdef('public.v_dq_double_pairing'::regclass);
begin
  if position('b.rep_id' in d) > 0 then return; end if;
  if position('HAVING (' in d) = 0 then raise exception 'v_dq_double_pairing: expected text not found'; end if;
  d := replace(d, 'HAVING (', 'HAVING (NOT (count(*) FILTER (WHERE v.manager_id IS NOT NULL) = 0
             AND bool_or(v.batch_id IN (SELECT b.id FROM upload_batches b WHERE b.rep_id IS NOT NULL)))) AND (');
  execute 'create or replace view public.v_dq_double_pairing with (security_invoker = true) as ' || d;
end $$;

-- ---------------------------------------------------------------- the pull
/** The steps of process_visits_month for one rep's own rows (process_visits_month itself does the whole company). */
create or replace function process_rep_visits(p_rep int, p_month date) returns void
language plpgsql security definer set search_path = public as $$
declare v_end date := (p_month + interval '1 month')::date;
begin
  perform assert_admin();
  update visits v set doctor_id = (
      select d.id from doctors d
       where d.account_type_id = v.account_type_id and d.account_id = v.account_ext_id and d.doctor_ext_id = v.doctor_ext_id limit 1),
      match_status = 'not_in_list', in_list = false
   where v.rep_id = p_rep and v.visit_date >= p_month and v.visit_date < v_end;

  update visits v set match_status = 'matched'
    from list_snapshot ls
   where v.rep_id = p_rep and v.visit_date >= p_month and v.visit_date < v_end
     and v.doctor_id is not null and ls.month = p_month and ls.doctor_id = v.doctor_id and ls.rep_id = v.rep_id;

  -- the same doctor twice in the list under two IDs: use the one in the rep's list
  update visits v set doctor_id = x.alt, match_status = 'matched'
    from (select distinct on (v2.id) v2.id, d2.id as alt
            from visits v2
            join doctors d1 on d1.id = v2.doctor_id
            join doctors d2 on d2.account_type_id = d1.account_type_id and d2.name_norm = d1.name_norm
                           and d2.account_norm is not distinct from d1.account_norm and d2.id <> d1.id
            join list_snapshot ls on ls.month = p_month and ls.doctor_id = d2.id and ls.rep_id = v2.rep_id
           where v2.rep_id = p_rep and v2.visit_date >= p_month and v2.visit_date < v_end
             and v2.match_status = 'not_in_list' and v2.link_method is distinct from 'crm_id'
           order by v2.id, d2.id) x
   where v.id = x.id;

  update visits v set
      in_list = (v.match_status = 'matched'),
      territory_id = (
        select t.id from territories t
         where t.line_id = any (person_lines(v.rep_id, v.manager_id, v.visit_date))
           and (t.name_norm = norm_name(v.territory_raw)
                or exists (select 1 from territory_aliases a where a.territory_id = t.id and a.alias_norm = norm_name(v.territory_raw)))
         limit 1),
      visit_key = case
        when v.visit_type = 'D' then 'D|' || v.visit_date || '|' || v.shift || '|' || coalesce(v.acc_type_code,'') || '|' || coalesce(v.doctor_ext_id, norm_name(v.doctor_raw), '') || '|' || coalesce(v.account_ext_id, norm_name(v.account_raw), '')
        else 'S|' || v.id end
   where v.rep_id = p_rep and v.visit_date >= p_month and v.visit_date < v_end;
end $$;
revoke all on function process_rep_visits(int, date) from public, anon, authenticated;

create or replace function rep_pull_refresh(p_rep int, p_line smallint, p_from date, p_to date) returns void
language plpgsql security definer set search_path = public as $$
declare m date;
begin
  for m in select generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month')::date loop
    perform link_visits(m, p_line, true, p_rep);
    perform process_rep_visits(p_rep, m);
    perform refresh_rep_day_shift(m, p_rep);
    perform refresh_rep_month_kpi(m, p_rep);
  end loop;
end $$;
revoke all on function rep_pull_refresh(int, smallint, date, date) from public, anon, authenticated;

/** What the portal button shows. */
create or replace function portal_pull_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_rep int := planner_test_rep(); v_today date := (now() at time zone 'Africa/Cairo')::date;
begin
  return jsonb_build_object(
    'max', 3,
    'left', greatest(0, 3 - (select count(*) from rep_pulls where rep_id = v_rep and status = 'done' and (started_at at time zone 'Africa/Cairo')::date = v_today)),
    'last_at', (select max(finished_at) from rep_pulls where rep_id = v_rep and status = 'done'),
    'from', least(visits_next_from((select line_id from boxes where id = portal_rep_box(v_rep))), v_today));
end $$;
revoke all on function portal_pull_status() from public, anon;
grant execute on function portal_pull_status() to authenticated;

/** Called by the Edge Function with the REP's own login: who he is, his dates, and whether he may pull now. */
create or replace function portal_pull_begin() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_rep int := planner_test_rep(); v_today date := (now() at time zone 'Africa/Cairo')::date; v_line smallint; v_from date; v_id bigint; r reps;
begin
  perform pg_advisory_xact_lock(139140);   -- one start at a time, so the limits below are exact
  update rep_pulls set status = 'failed', finished_at = now(), error = 'stopped half way' where status = 'running' and started_at < now() - interval '5 minutes';
  if exists (select 1 from rep_pulls where rep_id = v_rep and status = 'running') then raise exception 'Your visits are being pulled now. Wait a minute.'; end if;
  if (select count(*) from rep_pulls where rep_id = v_rep and status = 'done' and (started_at at time zone 'Africa/Cairo')::date = v_today) >= 3 then
    raise exception 'You used your 3 pulls for today. Try again tomorrow.';
  end if;
  if (select count(*) from rep_pulls where rep_id = v_rep and (started_at at time zone 'Africa/Cairo')::date = v_today) >= 10 then
    raise exception 'Too many tries today. Contact SFE Team.';
  end if;
  if (select count(*) from rep_pulls where status = 'running') >= 3 then raise exception 'Other reps are pulling now. Try again in a minute.'; end if;
  if sfe_upload_running() then raise exception 'SFE Team is uploading visits now. Try again in 10 minutes.'; end if;
  select * into r from reps where id = v_rep;
  select line_id into v_line from boxes where id = portal_rep_box(v_rep);
  v_from := greatest(least(visits_next_from(v_line), v_today), (date_trunc('month', v_today) - interval '1 month')::date);
  insert into rep_pulls(rep_id, user_id, from_day, to_day) values (v_rep, auth.uid(), v_from, v_today) returning id into v_id;
  return jsonb_build_object('id', v_id, 'name', r.name, 'line', v_line, 'from', v_from, 'to', v_today,
    'leaves_from', date_trunc('month', v_from)::date, 'leaves_to', (date_trunc('month', v_today) + interval '2 months' - interval '1 day')::date);
end $$;
revoke all on function portal_pull_begin() from public, anon;
grant execute on function portal_pull_begin() to authenticated;

/** Service role only. Replaces the rep's visits (and leaves, when p_leaves is not null) of the pull's dates; returns the visits that need a CRM ID. */
create or replace function rep_pull_load(p_pull bigint, p_visits jsonb, p_gps jsonb, p_leaves jsonb) returns bigint[]
language plpgsql security definer set search_path = public set statement_timeout = '60s' as $$
declare p rep_pulls; v_name text; v_line smallint; v_batch bigint; v_lb bigint; v_months date[]; r jsonb; v_ids bigint[]; v_leaves int; v_lfrom date; v_lto date;
begin
  perform pg_advisory_xact_lock_shared(139139);
  select * into p from rep_pulls where id = p_pull and status = 'running' for update;
  if p.id is null then raise exception 'This pull is not running any more'; end if;
  if sfe_upload_running() then raise exception 'SFE Team is uploading visits now. Try again in 10 minutes.'; end if;
  select name into v_name from reps where id = p.rep_id;
  select line_id into v_line from boxes where id = portal_rep_box(p.rep_id);
  v_months := array(select generate_series(date_trunc('month', p.from_day), date_trunc('month', p.to_day), interval '1 month')::date);
  if exists (select 1 from jsonb_array_elements(p_visits) x where (x->>'visit_date')::date not between p.from_day and p.to_day) then
    raise exception 'The CRM returned visits outside the dates';
  end if;
  if jsonb_array_length(p_visits) = 0 and exists (select 1 from visits where rep_id = p.rep_id and visit_date between p.from_day and p.to_day) then
    raise exception 'The CRM returned no visits. Nothing was changed.';
  end if;

  delete from visits where rep_id = p.rep_id and visit_date between p.from_day and p.to_day and split_part(crm_id, '/', 2) = v_line::text;
  insert into upload_batches(kind, file_name, created_by, rep_id, rows_total, months)
    values ('visits', 'Pulled by ' || v_name, p.user_id, p.rep_id, jsonb_array_length(p_visits), v_months) returning id into v_batch;
  if jsonb_array_length(p_visits) > 0 then
    r := load_visits_raw_chunk(v_batch, v_line, p_visits);
    if exists (select 1 from visits where batch_id = v_batch and crm_id is not null and rep_id is not null and rep_id <> p.rep_id) then raise exception 'The CRM returned the visits of another rep'; end if;
    delete from visits where batch_id = v_batch and crm_id is not null and rep_id is null;   -- the managers' side of a Double comes with the SFE Team's upload
    update upload_batches set rows_loaded = (r->>'loaded')::int, rows_rejected = (r->>'rejected_count')::int where id = v_batch;
    if jsonb_array_length(coalesce(p_gps, '[]')) > 0 then perform load_visits_gps_chunk(p_gps); end if;
  end if;

  if p_leaves is not null then
    v_lfrom := date_trunc('month', p.from_day)::date; v_lto := (date_trunc('month', p.to_day) + interval '2 months' - interval '1 day')::date;
    delete from leaves where rep_id = p.rep_id and line_id = v_line
       and (start_date between v_lfrom and v_lto or crm_id in (select x->>'crm_id' from jsonb_array_elements(p_leaves) x));
    v_leaves := 0;
    if jsonb_array_length(p_leaves) > 0 then
      insert into upload_batches(kind, file_name, created_by, rep_id, rows_total, months)
        values ('leaves', 'Pulled by ' || v_name, p.user_id, p.rep_id, jsonb_array_length(p_leaves), v_months) returning id into v_lb;
      r := load_leaves_raw_chunk(v_lb, p_leaves);
      if exists (select 1 from leaves where batch_id = v_lb and rep_id is distinct from p.rep_id) then raise exception 'The CRM returned the leaves of another person'; end if;
      v_leaves := (r->>'loaded')::int;
      update upload_batches set rows_loaded = v_leaves, rows_rejected = (r->>'rejected_count')::int where id = v_lb;
    end if;
  end if;

  -- his earlier pulls that were replaced completely
  update upload_batches b set status = 'replaced'
   where b.rep_id = p.rep_id and b.status = 'loaded' and b.id <> v_batch and b.id is distinct from v_lb
     and not exists (select 1 from visits v where v.batch_id = b.id and v.crm_id is not null) and not exists (select 1 from leaves l where l.batch_id = b.id);

  perform rep_pull_refresh(p.rep_id, v_line, p.from_day, p.to_day);
  update rep_pulls set batch_id = v_batch, leaves = v_leaves, visits = (select count(*) from visits where batch_id = v_batch and crm_id is not null) where id = p_pull;

  select coalesce(array_agg(distinct split_part(v.crm_id, '/', 1)::bigint), '{}') into v_ids
    from visits v
   where v.batch_id = v_batch and v.crm_id ~ '^[0-9]+/' and (v.doctor_ext_id is null or v.link_method like 'pending%')
     and not exists (select 1 from crm_visit_ids c where c.visit_id = split_part(v.crm_id, '/', 1)::bigint and c.account_id is not null and c.doctor_id is not null);
  return v_ids;
end $$;

/** Service role only. Links the visits whose CRM ID was read, and closes the pull. */
create or replace function rep_pull_finish(p_pull bigint, p_ids jsonb) returns jsonb
language plpgsql security definer set search_path = public set statement_timeout = '60s' as $$
declare p rep_pulls;
begin
  select * into p from rep_pulls where id = p_pull and status = 'running' for update;
  if p.id is null then raise exception 'This pull is not running any more'; end if;
  if jsonb_array_length(coalesce(p_ids, '[]')) > 0 then
    perform load_crm_visit_ids(p_ids);
    perform rep_pull_refresh(p.rep_id, (select line_id from boxes where id = portal_rep_box(p.rep_id)), p.from_day, p.to_day);
  end if;
  update rep_pulls set status = 'done', finished_at = now() where id = p_pull;
  return jsonb_build_object('visits', p.visits, 'leaves', p.leaves, 'from', p.from_day, 'to', p.to_day);
end $$;

create or replace function rep_pull_fail(p_pull bigint, p_error text) returns void
language sql security definer set search_path = public as $$
  update rep_pulls set status = 'failed', finished_at = now(), error = left(p_error, 300) where id = p_pull and status = 'running';
$$;
revoke all on function rep_pull_load(bigint, jsonb, jsonb, jsonb), rep_pull_finish(bigint, jsonb), rep_pull_fail(bigint, text) from public, anon, authenticated;
grant execute on function rep_pull_load(bigint, jsonb, jsonb, jsonb), rep_pull_finish(bigint, jsonb), rep_pull_fail(bigint, text) to service_role;
notify pgrst, 'reload schema';
