export type PackKind = 'tube' | 'spray' | 'bottle' | 'box'

/** "Repaion-N Gel 100gm" -> name "Repaion-N Gel", size "100 gm". */
export function splitSize(name: string): { base: string; size: string } {
  const m = /^(.*?)\s*(\d+)\s*(ml|gm|T)$/.exec(name.trim())
  return m ? { base: m[1], size: `${m[2]} ${m[3]}` } : { base: name.trim(), size: '' }
}

/** Which drawing stands for the product until there are pack photos. */
export function packKind(name: string): PackKind {
  if (/spray/i.test(name)) return 'spray'
  if (/\d\s*ml$/i.test(name.trim())) return 'bottle'
  if (/\d\s*gm$/i.test(name.trim())) return 'tube'
  return 'box'
}

/** Prices as people write them: 170, 93.57 */
export const price = (n: number) => (Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(2))

export function greeting(name: string, hour: number): string {
  const first = name.trim().split(/\s+/)[0] ?? ''
  const nice = first === first.toUpperCase() ? first.charAt(0) + first.slice(1).toLowerCase() : first
  return `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${nice}`
}
