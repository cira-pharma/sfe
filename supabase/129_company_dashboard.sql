-- =====================================================================
-- 129: one call for the company Dashboard (page /).
-- dash_company(p_year): every building block of one year as ONE json, so the page can switch line and period without new calls and the
-- 1000-row cap of PostgREST does not apply. p_year null = the latest year with sales.
-- Only sums are returned; ratios are always computed in the app from the sums (features/dashboard/companyMath.ts).
--   kpi       rep x month rows of rep_month_kpi, all months of the year up to today. v_kpi_rep is NOT used: it counts AM / PM visits from the
--             whole visits table (8 s). PM visits = total_visits, AM visits = call_rate_am x days_am (exact: the rate has 2 decimals and
--             a month has < 100 days; checked equal to v_kpi_rep on all 885 rows of 2026).
--   sales     month x line x manager x rep (rep null = no rep in the territory that month), EGP
--   products  month x product x line, EGP          territories  year to date per territory + its rep in the last sales month
--   coaching  month x rep: visits and average      org          boxes of the current month (rep null = vacant)
-- Admin only (is_admin()), read only.
-- =====================================================================
create or replace function public.dash_company(p_year int default null)
returns jsonb
language sql stable security definer set search_path = public as $$
  with p as (
    select coalesce(p_year, (select extract(year from max(month))::int from sales), extract(year from current_date)::int) as y),
  b as (
    select make_date(p.y, 1, 1) as d0, make_date(p.y, 12, 31) as d1,
           (select max(s.month) from sales s where s.month between make_date(p.y, 1, 1) and make_date(p.y, 12, 31)) as last_sales,
           (select max(o.month) from org_month o where o.month <= current_date) as org_now
      from p),
  c as (
    select s.month, s.territory_id, t.name as terr, t.line_id, om.rep_id, om.manager_id, s.product_id,
           coalesce(s.s_value, 0) as s, coalesce(s.t_value, 0) as t
      from b
      join sales s on s.month between b.d0 and b.d1
      join territories t on t.id = s.territory_id
      left join org_month om on om.month = s.month and om.territory_id = s.territory_id)
  select case when is_admin() then jsonb_build_object(
    'year', (select y from p),
    'years', (select jsonb_agg(z.y order by z.y desc) from (select distinct extract(year from month)::int as y from sales) z),
    'last_sales', (select extract(month from last_sales)::int from b),
    'kpi', (select coalesce(jsonb_agg(jsonb_build_object(
        'm', extract(month from k.month)::int, 'r', k.rep_id, 'l', o.line_id, 'g', o.manager_id,
        'list', k.list_doctors, 'covered', k.covered_doctors, 'valid', k.valid_visits, 'target', k.target_visits, 'visits', k.total_visits, 'expected', coalesce(k.target_pm, 0) * coalesce(k.days_pm, 0),
        'am', coalesce(round(k.call_rate_am * k.days_am), 0)::int, 'pm', coalesce(k.total_visits, 0), 'days_am', k.days_am, 'days_pm', k.days_pm, 'miss_am', k.missing_am, 'miss_pm', k.missing_pm,
        'leave', k.leave_days, 'ow', k.ow_days, 'act', k.activity_days)), '[]')
      from b join rep_month_kpi k on k.month between b.d0 and least(b.d1, current_date)
      left join lateral (select om.line_id, om.manager_id from org_month om where om.month = k.month and om.rep_id = k.rep_id limit 1) o on true),
    'sales', (select coalesce(jsonb_agg(jsonb_build_object('m', extract(month from x.month)::int, 'l', x.line_id, 'g', x.manager_id, 'r', x.rep_id, 's', x.s, 't', x.t)), '[]')
      from (select month, line_id, manager_id, rep_id, round(sum(s)) as s, round(sum(t)) as t from c group by 1, 2, 3, 4) x),
    'products', (select coalesce(jsonb_agg(jsonb_build_object('m', extract(month from x.month)::int, 'p', x.product_id, 'l', x.line_id, 's', x.s, 't', x.t)), '[]')
      from (select month, product_id, line_id, round(sum(s)) as s, round(sum(t)) as t from c group by 1, 2, 3) x),
    'territories', (select coalesce(jsonb_agg(jsonb_build_object('n', x.terr, 'l', x.line_id, 's', x.s, 't', x.t, 'r', o.rep_id)), '[]')
      from (select territory_id, terr, line_id, round(sum(s)) as s, round(sum(t)) as t from c group by 1, 2, 3) x
      cross join b left join org_month o on o.month = b.last_sales and o.territory_id = x.territory_id),
    'coaching', (select coalesce(jsonb_agg(jsonb_build_object('m', extract(month from x.month)::int, 'r', x.rep_id, 'n', x.n, 'avg', x.a)), '[]')
      from (select cv.month, cv.rep_id, count(*) as n, round(avg(cv.avg_score), 3) as a from b join coaching_visits cv on cv.month between b.d0 and b.d1 group by 1, 2) x),
    'org', (select coalesce(jsonb_agg(jsonb_build_object('n', x.name, 'l', x.line_id, 'r', x.rep_id) order by x.line_id, x.name), '[]')
      from (select distinct o.box_id, bx.name, o.line_id, o.rep_id from b join org_month o on o.month = b.org_now join boxes bx on bx.id = o.box_id) x),
    'teams', (select coalesce(jsonb_agg(distinct jsonb_build_object('g', o.manager_id, 'l', o.line_id)), '[]')
      from b join org_month o on o.month = b.last_sales where o.manager_id is not null),
    'reps', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'n', name, 'active', status = 'Active', 'hired', hire_date)), '[]') from reps),
    'managers', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'n', name, 'active', status = 'Active')), '[]') from managers),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'n', name) order by id), '[]') from lines),
    'product_names', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'n', name)), '[]') from products)
  ) end
$$;
revoke all on function public.dash_company(int) from public, anon;
grant execute on function public.dash_company(int) to authenticated;
