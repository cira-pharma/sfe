import type { ReactNode } from 'react'
import { ArrowRight, type LucideIcon } from 'lucide-react'
import { cn } from '../../../lib/utils'

export interface Orb { label: string; icon: LucideIcon; onClick: () => void; red?: boolean }
const PLACES = ['left-[1%] top-[21%]', 'right-0 top-[13%]', 'bottom-[13%] left-[4%]', 'bottom-[19%] right-[3%]']
/** x, y, radius, colour, drift, head start */
const GRAINS: [number, number, number, string, number, number][] = [
  [280, 225, 9, 'fill-[#0B813C]', -50, 0], [306, 216, 7, 'fill-[#E30613]', 20, .8], [324, 232, 10, 'fill-[#6DB389]', 66, 1.6], [292, 240, 6, 'fill-[#E30613]', -84, 2.3],
  [312, 226, 8, 'fill-[#0B813C]', 40, 3.1], [298, 220, 11, 'fill-[#A9D2B8]', -20, 3.8], [318, 240, 6, 'fill-white', 90, 4.4], [286, 230, 7, 'fill-white', -70, 1.2],
]

function Capsule() {
  return (
    <svg viewBox="0 0 600 450" aria-hidden className="absolute inset-0 h-full w-full">
      <circle cx="300" cy="230" r="196" className="fill-card/50" />
      <g className="ph-ring"><circle cx="300" cy="230" r="196" fill="none" className="stroke-primary/40" strokeWidth="2" strokeDasharray="2 14" strokeLinecap="round" /><circle cx="300" cy="34" r="8" fill="#0B813C" /><circle cx="300" cy="426" r="6" fill="#E30613" /></g>
      <g className="ph-sway">
        <g transform="rotate(32 300 230)"><g className="ph-half-b">
          <path d="M238 230h124v56a62 62 0 01-124 0z" fill="#fff" /><path d="M326 230h36v56a62 62 0 01-46 60c8-14 10-36 10-60z" fill="#E1EBE4" /><ellipse cx="300" cy="230" rx="62" ry="15" fill="#C9DCCF" />
        </g></g>
        {GRAINS.map(([x, y, r, c, dx, d], i) => <circle key={i} className={cn('ph-grain', c)} cx={x} cy={y} r={r} style={{ '--x': `${dx}px`, animationDelay: `-${d}s` } as React.CSSProperties} />)}
        <g transform="rotate(32 300 230)"><g className="ph-half-a">
          <path d="M238 230v-56a62 62 0 01124 0v56z" fill="#0B813C" /><path d="M256 214v-40a44 44 0 0126-40" fill="none" stroke="#7FC498" strokeWidth="9" strokeLinecap="round" /><path d="M238 230a62 15 0 00124 0z" fill="#086730" />
        </g></g>
      </g>
    </svg>
  )
}

export function Hero({ hello, title, text, orbs }: { hello: string; title: string; text: string; orbs: Orb[] }) {
  return (
    <div className="overflow-clip bg-group">
      <div className="mx-auto grid max-w-[1120px] items-center px-4 pb-[84px] pt-9 md:px-6 lg:min-h-[500px] lg:grid-cols-[1fr_1.02fr] lg:gap-5 lg:pt-0">
        <div>
          <p className="mb-3 text-lg text-muted-foreground"><bdi>{hello}</bdi></p>
          <h1 className="text-balance text-[34px] font-semibold leading-[1.14] tracking-tight md:text-[50px]">
            {title.split(' ').map((w, i) => <span key={`${w}${i}`}><span className="ph-word" style={{ animationDelay: `${.1 + i * .09}s` }}>{w}</span> </span>)}
          </h1>
          <p className="mt-4 max-w-[44ch] text-lg text-muted-foreground">{text}</p>
        </div>
        <div className="relative -mx-2 h-[330px] md:h-[450px]">
          <Capsule />
          {orbs.map((o, i) => (
            <button key={o.label} type="button" onClick={o.onClick} style={{ animationDelay: `${.9 + i * .2}s, ${.9 + i * .2}s` }}
              className={cn('ph-orb absolute flex min-h-12 items-center gap-2.5 whitespace-nowrap rounded-2xl bg-card py-1.5 pl-1.5 pr-3 text-sm font-semibold shadow-pop hover:text-primary md:min-h-[54px] md:pl-2 md:pr-4 md:text-[15px]', PLACES[i])}>
              <span className={cn('grid h-9 w-9 place-items-center rounded-[11px]', o.red ? 'bg-danger-soft text-danger' : 'bg-accent text-primary')}><o.icon className="h-5 w-5" aria-hidden /></span>{o.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Three requests slide into a list. */
export const ListArt = () => (
  <svg viewBox="0 0 190 160" aria-hidden className="w-full"><rect width="190" height="160" rx="18" fill="#fff" opacity=".14" />
    {[14, 56, 98].map((y, i) => (
      <g key={y} className="ph-slot" style={{ animationDelay: `${i * .6}s` }}>
        <rect x="14" y={y} width="162" height="34" rx="10" fill="#fff" /><circle cx="32" cy={y + 17} r="8" fill="#0B813C" /><rect x="48" y={y + 9} width="70" height="6" rx="3" fill="#7FA68E" /><rect x="48" y={y + 20} width="46" height="5" rx="2.5" fill="#B5CDBE" />
        <path d={`M150 ${y + 17}l5 5 9-10`} fill="none" stroke="#0B813C" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    ))}
  </svg>
)
const DAYS: Record<number, string> = { 0: '#0B813C', 1: '#6DB389', 3: '#0B813C', 4: '#6DB389', 5: '#0B813C', 7: '#6DB389', 8: '#0B813C', 10: '#6DB389', 11: '#E30613', 12: '#0B813C', 14: '#6DB389' }
/** Visits drop into the days of a month. */
export const PlanArt = () => (
  <svg viewBox="0 0 190 160" aria-hidden className="w-full"><rect width="190" height="160" rx="18" className="fill-accent" /><rect x="14" y="16" width="64" height="10" rx="5" fill="#8DB19A" /><path d="M164 10l2.6 7.4L174 20l-7.4 2.600L164 30l-2.600-7.400L154 20l7.400-2.600z" fill="#E30613" />
    {Array.from({ length: 15 }, (_, i) => {
      const x = 14 + (i % 5) * 33, y = 42 + Math.floor(i / 5) * 36
      return <g key={i}><rect x={x} y={y} width="29" height="31" rx="7" className="fill-card" />{DAYS[i] && <rect className="ph-cell" x={x + 5} y={y + 5} width="19" height="21" rx="5" fill={DAYS[i]} style={{ animationDelay: `${i * .1}s` }} />}</g>
    })}
  </svg>
)
/** Street signs come down from their wires. */
export const SignsArt = () => (
  <svg viewBox="0 0 190 160" aria-hidden className="w-full"><rect width="190" height="160" rx="18" className="fill-accent" /><path d="M0 24h190M0 88h190" stroke="#6E8878" strokeWidth="2" />
    {[[16, 38, 72, '#0F4F2D'], [102, 38, 72, '#0B7437'], [34, 102, 122, '#0F4F2D']].map(([x, y, w, c], i) => {
      const [a, b, l] = [Number(x), Number(y), Number(w)]
      return <g key={i} className="ph-slot" style={{ animationDelay: `${i * .5}s` }}><path d={`M${a + 10} ${b - 14}v14M${a + l - 10} ${b - 14}v14`} stroke="#6E8878" strokeWidth="2" /><rect x={a} y={b} width={l} height="30" rx="6" fill={String(c)} /><rect x={a + 13} y={b + 12} width={l - 26} height="6" rx="3" fill="#fff" /></g>
    })}
  </svg>
)

export function ActionCard({ title, text, cta, art, strong, onClick }: { title: string; text: string; cta: string; art: ReactNode; strong?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn('ph-act group grid grid-cols-[minmax(0,1fr)_112px] items-center gap-3 rounded-[22px] p-5 text-start shadow-pop md:grid-cols-[minmax(0,1fr)_150px] md:p-6 lg:min-h-[212px] lg:grid-cols-[minmax(0,1fr)_180px]', strong ? 'bg-[#0B7437] text-white' : 'bg-card')}>
      <span>
        <b className="block text-balance text-xl font-semibold leading-tight md:text-[25px]">{title}</b>
        <span className={cn('mt-2 block', !strong && 'text-muted-foreground')}>{text}</span>
        <span className="mt-4 inline-flex items-center gap-2 font-semibold">{cta}<ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1.5" aria-hidden /></span>
      </span>
      {art}
    </button>
  )
}

export const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
export const Head = ({ title, text }: { title: string; text?: string }) => <div className="mb-6"><h2 className="text-[27px] font-semibold leading-tight tracking-tight md:text-[34px]">{title}</h2>{text && <p className="mt-1.5 max-w-[60ch] text-muted-foreground">{text}</p>}</div>
