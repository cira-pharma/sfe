-- 134: the new Rep Portal Home and the product prices.
-- product_prices: the company price list (SFE Team only; the price rows are loaded directly, never kept in this public repository).
-- territory_areas: Arabic area names per territory (135 fills it).
-- portal_home(): a rep gets his own box and line, a manager his own boxes and their lines. Nobody else.
create table if not exists product_prices (
  item_id text primary key,
  name_ar text not null,
  name_en text not null,
  line text not null,
  product_id int references products(id),
  ex_factory numeric(10,2) not null check (ex_factory > 0),
  public_price numeric(10,2) not null check (public_price > 0),
  updated_at timestamptz not null default now()
);
create table if not exists territory_areas (
  territory_name text primary key,
  areas text[] not null,
  borders text[] not null default '{}'
);
alter table product_prices enable row level security;
alter table territory_areas enable row level security;
revoke all on product_prices, territory_areas from public, anon;
grant select, insert, update, delete on product_prices, territory_areas to authenticated;
drop policy if exists admin_all on product_prices;
create policy admin_all on product_prices for all to authenticated using (is_admin()) with check (is_admin());
drop policy if exists admin_all on territory_areas;
create policy admin_all on territory_areas for all to authenticated using (is_admin()) with check (is_admin());

create or replace function portal_home() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare v_rep int := my_rep_id(); v_mgr int := my_manager_id(); v_boxes int[];
begin
  if v_mgr is not null then
    select array_agg(b) into v_boxes from my_box_ids() b;
  elsif v_rep is not null then
    v_boxes := array_remove(array[portal_rep_box(v_rep)], null);
  else
    raise exception 'Not allowed';
  end if;
  return jsonb_build_object(
    'boxes', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'box', b.name, 'line', l.name,
        'rep', (select r.name from rep_box rb join reps r on r.id = rb.rep_id
                where rb.box_id = b.id and rb.valid_from <= current_date and coalesce(rb.valid_to, 'infinity') >= current_date
                order by rb.valid_from desc limit 1),
        'territories', coalesce((
          select jsonb_agg(jsonb_build_object('name', t.name,
              'areas', coalesce(to_jsonb(ta.areas), '[]'::jsonb), 'borders', coalesce(to_jsonb(ta.borders), '[]'::jsonb),
              'bricks', (select coalesce(jsonb_agg(g.brick_name order by g.brick_name), '[]'::jsonb)
                         from portal_geo g where g.line_id = b.line_id and g.territory_name = t.name)) order by t.name)
          from box_territory bt join territories t on t.id = bt.territory_id
          left join territory_areas ta on ta.territory_name = t.name
          where bt.box_id = b.id and coalesce(bt.valid_to, 'infinity') >= current_date), '[]'::jsonb)) order by l.name, b.name)
      from boxes b join lines l on l.id = b.line_id where b.id = any(v_boxes)), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('name', x.name, 'name_ar', x.name_ar, 'line', x.line, 'ex_factory', x.ex_factory, 'public_price', x.public_price) order by x.line, x.name)
      from (select distinct on (p.id) p.name, pp.name_ar, l.name line, pp.ex_factory, pp.public_price
            from product_prices pp join products p on p.id = pp.product_id join lines l on l.id = p.line_id
            where p.line_id in (select line_id from boxes where id = any(v_boxes))
            order by p.id, pp.updated_at desc, pp.item_id desc) x), '[]'::jsonb));
end $$;
revoke all on function portal_home() from public, anon;
grant execute on function portal_home() to authenticated;
