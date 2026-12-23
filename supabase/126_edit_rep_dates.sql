-- =====================================================================
-- SFE Hub | 126_edit_rep_dates.sql   (Mahmoud, 2026-12-23)
-- Correct a rep's dates without hiring / resigning again: hire date, first day on the box, last day (resigned reps only).
-- A null parameter = leave that date as it is. "The box" = the rep's latest box. The org and KPIs are rebuilt from the earliest
-- date that changed. No visit is deleted here: visits dated after a resign date go at the next upload of that month (SQL 124).
-- Safe to run again. Applied 2026-12-23.
-- =====================================================================
alter table personnel_events drop constraint if exists personnel_events_event_type_check;
alter table personnel_events add constraint personnel_events_event_type_check
  check (event_type in ('hire','resign','transfer','manager_assign','manager_resign','nsm_change','rep_dates'));

create or replace function public.update_rep_dates(
  p_rep integer, p_hire date default null, p_box_from date default null, p_last_day date default null)
returns date language plpgsql security definer set search_path to 'public' as $$
declare r reps; s rep_box; v_hire date; v_from date; v_to date; v_notes text[] := '{}'; v_rebuild date; v_clash text;
begin
  perform assert_admin();
  select * into r from reps where id = p_rep;
  if not found then raise exception 'Unknown rep.'; end if;
  select * into s from rep_box where rep_id = p_rep order by valid_from desc limit 1;

  v_hire := coalesce(p_hire, r.hire_date);
  v_from := coalesce(p_box_from, s.valid_from);
  v_to   := coalesce(p_last_day, s.valid_to);

  if p_last_day is not null and r.status <> 'Resigned' then raise exception '% is active. Use Resign to set a last day.', r.name; end if;
  if p_box_from is not null and s.id is null then raise exception '% has no box to change.', r.name; end if;
  if p_last_day is not null and v_from > p_last_day then raise exception 'The last day (%) is before the first day on the box (%).', p_last_day, v_from; end if;
  if p_box_from is not null and v_to is not null and v_from > v_to then raise exception 'The first day on the box (%) is after the last day (%).', v_from, v_to; end if;
  if (p_hire is not null or p_box_from is not null) and v_hire > v_from then raise exception 'The hire date (%) is after the first day on the box (%).', v_hire, v_from; end if;
  if p_hire is not null and v_hire > coalesce(p_last_day, r.resign_date) then raise exception 'The hire date (%) is after the last day (%).', v_hire, coalesce(p_last_day, r.resign_date); end if;

  if s.id is not null and (v_from is distinct from s.valid_from or v_to is distinct from s.valid_to) then
    select string_agg(distinct x.name || ' (' || b.name || ', ' || rb.valid_from || ' to ' || coalesce(rb.valid_to::text, 'now') || ')', ', ') into v_clash
      from rep_box rb join reps x on x.id = rb.rep_id join boxes b on b.id = rb.box_id
     where rb.id <> s.id and (rb.box_id = s.box_id or rb.rep_id = p_rep)
       and daterange(rb.valid_from, rb.valid_to, '[]') && daterange(v_from, v_to, '[]');
    if v_clash is not null then raise exception 'These dates overlap with: %.', v_clash; end if;
    update rep_box set valid_from = v_from, valid_to = v_to where id = s.id;
    if v_from is distinct from s.valid_from then
      v_notes := v_notes || format('box from %s -> %s', s.valid_from, v_from);
      v_rebuild := least(s.valid_from, v_from);
    end if;
    if v_to is distinct from s.valid_to then
      v_rebuild := least(v_rebuild, s.valid_to, v_to);
    end if;
  end if;
  if p_last_day is not null and p_last_day is distinct from r.resign_date then
    v_notes := v_notes || format('last day %s -> %s', r.resign_date, p_last_day);
  end if;
  if v_hire is distinct from r.hire_date then
    v_notes := v_notes || format('hire %s -> %s', coalesce(r.hire_date::text, 'none'), v_hire);
  end if;
  update reps set hire_date = v_hire, resign_date = coalesce(p_last_day, resign_date) where id = p_rep;

  if cardinality(v_notes) > 0 then
    insert into personnel_events(event_type, rep_id, box_id, event_date, notes, created_by)
    values ('rep_dates', p_rep, s.box_id, coalesce(v_rebuild, v_hire, current_date), array_to_string(v_notes, '; '), auth.uid());
  end if;
  if v_rebuild is not null then perform rebuild_org_from(v_rebuild); end if;
  return v_rebuild;
end $$;
revoke all on function public.update_rep_dates(integer, date, date, date) from public, anon;
grant execute on function public.update_rep_dates(integer, date, date, date) to authenticated;
