-- =====================================================================
-- SFE Hub | 131_planner_inputs_speed.sql   (Mahmoud, 2026-12-26: Monthly Plan takes long to load)
-- planner_inputs_core() joined v_doctor_last_geo as a whole, so it read every visit in the company to find the GPS of
-- one rep's doctors. It now looks up the last GPS doctor by doctor (visits_doc_ix); "limit 1" keeps Postgres from
-- turning the lookup back into the full join. Same result, nothing else changed. The Rep Portal planner uses it too.
-- If 117 / 118 are ever run again, run this file again after them.
-- =====================================================================
create or replace function planner_inputs_core(p_rep int, p_month date, p_from date default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_end   date := (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date;
  v_hist  date := (date_trunc('month', p_month) - interval '6 months')::date;
  v_list  date;
  v_box   int;
  v_out   jsonb;
begin
  select max(month) into v_list from list_snapshot where rep_id = p_rep and month <= v_month;
  select box_id into v_box from org_month where rep_id = p_rep and month <= v_month order by month desc limit 1;

  with list as (
    select s.doctor_id, s.freq, s.brick_id, d.doctor_name, d.account_name, at.name as account_type
      from list_snapshot s
      join doctors d on d.id = s.doctor_id
      join account_types at on at.id = d.account_type_id and at.name in ('Clinics','Poly Clinics')
     where s.month = v_list and s.rep_id = p_rep and s.freq > 0
  ),
  -- brick of every doctor the rep had on his lists in the history window (latest list wins)
  rep_bricks as (
    select distinct on (s.doctor_id) s.doctor_id, s.brick_id
      from list_snapshot s
     where s.rep_id = p_rep and s.month between v_hist and v_month
     order by s.doctor_id, s.month desc
  ),
  own as (
    select v.doctor_id, v.visit_date as day,
           min(extract(hour from v.visit_time)::int * 60 + extract(minute from v.visit_time)::int) as t
      from visits v
     where v.rep_id = p_rep and v.doctor_id is not null and v.acc_type_code in ('C','PC')
       and v.visit_date >= v_hist and v.visit_date < v_month
     group by 1, 2
  ),
  other as (
    select v.doctor_id, v.visit_date as day,
           min(extract(hour from v.visit_time)::int * 60 + extract(minute from v.visit_time)::int) as t
      from visits v
      join list l on l.doctor_id = v.doctor_id
     where v.acc_type_code in ('C','PC') and v.rep_id is distinct from p_rep
       and v.visit_date >= v_hist and v.visit_date < v_month
       and not exists (select 1 from own o where o.doctor_id = v.doctor_id)
     group by 1, 2
  ),
  done as (
    select v.doctor_id, v.visit_date as day
      from visits v
     where p_from is not null and v.rep_id = p_rep and v.doctor_id is not null and v.acc_type_code in ('C','PC')
       and v.visit_date >= v_month and v.visit_date < least(p_from, v_end + 1)
     group by 1, 2
  )
  select jsonb_build_object(
    'rep',          (select jsonb_build_object('id', r.id, 'name', r.name, 'code', r.code) from reps r where r.id = p_rep),
    'month',        v_month,
    'list_month',   v_list,
    'box_id',       v_box,
    'daily_target', get_target(v_box, 'PM', v_month),
    'days', (select coalesce(jsonb_agg(jsonb_build_object(
                'day', w.day, 'isodow', extract(isodow from w.day)::int,
                'closed', x.reason is not null, 'reason', x.reason) order by w.day), '[]'::jsonb)
               from working_days('PM', v_month, v_end) w
               left join lateral (
                 select coalesce(
                   (select 'leave' from leaves l where l.rep_id = p_rep and l.status = 'Approved'
                       and w.day between l.start_date and l.end_date and l.shift in ('PM','FULL') limit 1),
                   (select 'office work' from office_work o where o.rep_id = p_rep and o.day = w.day and o.shift in ('PM','FULL') limit 1),
                   (select 'activity' from activities a where a.rep_id = p_rep and a.day = w.day and a.shift in ('PM','FULL') limit 1),
                   (select string_agg(distinct q.kind, ',') from plan_requests q where q.rep_id = p_rep and q.day = w.day and q.shift in ('PM','FULL'))
                 ) as reason) x on true),
    'doctors', (select coalesce(jsonb_agg(jsonb_build_object(
                  'doctor_id', l.doctor_id, 'name', l.doctor_name, 'account', l.account_name, 'account_type', l.account_type,
                  'freq', l.freq, 'brick_id', l.brick_id, 'brick', b.name, 'lat', g.lat, 'lng', g.lng) order by l.doctor_name), '[]'::jsonb)
                from list l
                left join bricks b on b.id = l.brick_id
                left join lateral (select lg.lat, lg.lng from v_doctor_last_geo lg where lg.doctor_id = l.doctor_id limit 1) g on true),
    -- compact rows: [doctor_id, day, minutes, brick_id]
    'own',   (select coalesce(jsonb_agg(jsonb_build_array(o.doctor_id, o.day, o.t, coalesce(lb.brick_id, rb.brick_id)) order by o.day), '[]'::jsonb)
                from own o
                left join list lb on lb.doctor_id = o.doctor_id
                left join rep_bricks rb on rb.doctor_id = o.doctor_id),
    'other', (select coalesce(jsonb_agg(jsonb_build_array(o.doctor_id, o.day, o.t) order by o.day), '[]'::jsonb) from other o),
    'done',  (select coalesce(jsonb_agg(jsonb_build_array(d.doctor_id, d.day) order by d.day), '[]'::jsonb) from done d),
    'bricks', (select coalesce(jsonb_object_agg(b.id, b.name), '{}'::jsonb) from bricks b)
  ) into v_out;
  return v_out;
end $$;
revoke all on function planner_inputs_core(int, date, date) from public, anon, authenticated;
