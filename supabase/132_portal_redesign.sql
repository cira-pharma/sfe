-- 132: Rep Portal redesign. Send single items, decide many at once, undo a manager decision, duplicate hints for the manager.
-- Nothing existing is changed; four new functions. Safe to run again.

-- Rep: send only these items (the old portal_submit_batch sends everything that is ready).
create or replace function portal_submit_items(p_ids bigint[]) returns int
language plpgsql security definer set search_path = public as $$
declare v_rep int := my_rep_id(); v_box int; v_mgr int; v_b bigint; r record; n int := 0; v_to text;
begin
  if v_rep is null then raise exception 'reps only'; end if;
  v_box := portal_rep_box(v_rep);
  v_mgr := portal_box_manager(v_box);
  v_to := case when v_mgr is null then 'under_sfe' else 'under_manager' end;
  insert into portal_batches(rep_id, month) values (v_rep, date_trunc('month', now())::date) returning id into v_b;
  for r in select id, status from portal_requests where id = any(p_ids) and rep_id = v_rep
             and (status = 'draft' or (status = 'edit_requested' and updated_at > coalesce(decided_at, '-infinity'))) for update loop
    update portal_requests set status = v_to, batch_id = v_b, updated_at = now(), decided_at = null where id = r.id;
    perform portal_log(r.id, r.status, v_to, case when v_mgr is null then 'No manager on this box: sent straight to SFE' end);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Nothing to send'; end if;
  perform portal_notify(portal_user_of(null, v_mgr), null, format('%s sent %s item(s) for your review', portal_actor_name(), n));
  return n;
end $$;

-- Manager: one decision for many items, all or nothing. Items that are no longer waiting are skipped; returns the ids decided.
create or replace function portal_manager_decide_many(p_ids bigint[], p_action text, p_reason text default null) returns bigint[]
language plpgsql security definer set search_path = public as $$
declare r record; v_out bigint[] := '{}';
begin
  if my_manager_id() is null then raise exception 'managers only'; end if;
  for r in select id from portal_requests where id = any(p_ids) and status = 'under_manager' and box_id in (select my_box_ids()) for update loop
    perform portal_manager_decide(r.id, p_action, p_reason);
    v_out := v_out || r.id;
  end loop;
  if cardinality(v_out) = 0 then raise exception 'These items are already decided'; end if;
  return v_out;
end $$;

-- Manager: take back his own decision within 10 minutes, only while nobody touched the item since
-- (the rep's edit and every SFE action move updated_at past decided_at).
create or replace function portal_manager_undo(p_ids bigint[]) returns int
language plpgsql security definer set search_path = public as $$
declare q record; n int := 0;
begin
  if my_manager_id() is null then raise exception 'managers only'; end if;
  for q in select * from portal_requests where id = any(p_ids) and manager_id = my_manager_id() and box_id in (select my_box_ids())
             and status in ('under_sfe','rejected','edit_requested') and updated_at = decided_at and decided_at > now() - interval '10 minutes' for update loop
    delete from portal_notifications where request_id = q.id and created_at = q.decided_at;
    update portal_requests set status = 'under_manager', decided_at = null, decision_note = null, manager_id = null, updated_at = now() where id = q.id;
    perform portal_log(q.id, q.status, 'under_manager', 'Decision taken back');
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Too late to undo: the request has already moved on'; end if;
  return n;
end $$;

-- Manager: waiting additions whose doctor name already exists in the same brick (latest list, or another open request).
create or replace function portal_manager_dups() returns table(request_id bigint, match_name text, match_account text, source text)
language sql stable security definer set search_path = public as $$
  with w as (select q.id, q.line_id, q.brick, portal_norm(q.doctor_name) n from portal_requests q
             where q.kind = 'add' and q.status = 'under_manager' and coalesce(q.doctor_name,'') <> '' and q.box_id in (select my_box_ids())),
  l as (select distinct d.id, d.doctor_name, d.account_name, b.name brick, s.line_id
        from list_snapshot s join doctors d on d.id = s.doctor_id join bricks b on b.id = s.brick_id
        where s.month = (select max(month) from list_snapshot) and b.name in (select brick from w))
  select distinct on (w.id) w.id, x.name, x.acc, x.src from w join lateral (
    select l.doctor_name name, l.account_name acc, 'list' src from l where l.brick = w.brick and l.line_id = w.line_id and portal_norm(l.doctor_name) = w.n
    union all
    select o.doctor_name, o.account_name, 'request' from portal_requests o
      where o.kind = 'add' and o.id <> w.id and o.line_id = w.line_id and o.brick = w.brick and o.status in ('under_manager','under_sfe','in_progress') and portal_norm(o.doctor_name) = w.n
  ) x on true order by w.id, x.src
$$;

revoke all on function portal_submit_items(bigint[]), portal_manager_decide_many(bigint[],text,text), portal_manager_undo(bigint[]), portal_manager_dups() from public, anon;
grant execute on function portal_submit_items(bigint[]), portal_manager_decide_many(bigint[],text,text), portal_manager_undo(bigint[]), portal_manager_dups() to authenticated;
select 'portal redesign ok' as result;
