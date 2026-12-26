import { supabase } from '../supabase'
import { fetchAll } from './core'

interface Item { item_id: string; name_ar: string; name_en: string; line: string; ex_factory: number; public_price: number }
/** One product; the price list can hold it under more than one item ID. */
export interface PriceRow extends Omit<Item, 'item_id'> { item_ids: string[] }

export async function fetchPrices(): Promise<PriceRow[]> {
  const items = await fetchAll<Item>('product_prices', 'item_id,name_ar,name_en,line,ex_factory,public_price', ['line', 'name_en', 'item_id'])
  const out = new Map<string, PriceRow>()
  for (const { item_id, ...r } of items) {
    // same product, same prices -> one row; different prices stay apart so nothing is hidden
    const key = [r.line, r.name_en, r.ex_factory, r.public_price].join('|'), same = out.get(key)
    if (same) same.item_ids.push(item_id)
    else out.set(key, { ...r, ex_factory: Number(r.ex_factory), public_price: Number(r.public_price), item_ids: [item_id] })
  }
  return [...out.values()]
}

export async function savePrice(itemIds: string[], exFactory: number, publicPrice: number): Promise<void> {
  const { data, error } = await supabase.from('product_prices').update({ ex_factory: exFactory, public_price: publicPrice, updated_at: new Date().toISOString() }).in('item_id', itemIds).select('item_id')
  if (error) throw new Error(error.message)
  if ((data ?? []).length !== itemIds.length) throw new Error('The prices were not saved. Reload the page and try again.')
}
