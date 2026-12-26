import type { HomeProduct } from '../api'
import { Head } from './Hero'
import { packKind, price, splitSize, type PackKind } from './homeLogic'

const INKS = ['#0B813C', '#C8323F', '#3E8E9B', '#6B5AA6', '#4C7FB0', '#A86A1D']
const PACK: Record<PackKind, (c: string) => React.ReactNode> = {
  tube: (c) => <><path d="M34 10h52l10 118H24z" fill="#fff" /><path d="M34 10h52l1 9H33z" fill="#C9DCCF" /><path d="M27 88h66l3 40H24z" fill={c} /><rect x="38" y="128" width="44" height="30" rx="5" fill="#2F6B48" /><rect x="42" y="38" width="36" height="7" rx="3.500" fill={c} /><rect x="42" y="52" width="26" height="5" rx="2.500" fill="#B5CDBE" /></>,
  spray: (c) => <><path d="M46 26h30v-14h12v8h8v8h-8v14H46z" fill="#2F6B48" /><rect x="34" y="44" width="54" height="114" rx="12" fill="#fff" /><path d="M34 104h54v42a12 12 0 01-12 12H46a12 12 0 01-12-12z" fill={c} /><rect x="44" y="64" width="34" height="7" rx="3.500" fill={c} /><rect x="44" y="78" width="24" height="5" rx="2.500" fill="#B5CDBE" /></>,
  bottle: (c) => <><rect x="44" y="8" width="32" height="26" rx="5" fill="#2F6B48" /><path d="M46 34h28c0 12 18 14 18 32v80a12 12 0 01-12 12H40a12 12 0 01-12-12V66c0-18 18-20 18-32z" fill="#fff" /><path d="M28 78h64v50H28z" fill={c} /><rect x="40" y="92" width="40" height="7" rx="3.500" fill="#fff" /><rect x="40" y="106" width="26" height="5" rx="2.500" fill="#fff" opacity=".7" /></>,
  box: (c) => <><path d="M12 62l16-14h88l-14 14z" fill="#E6F0E9" /><path d="M102 62l14-14v96l-14 14z" fill="#C9DCCF" /><rect x="12" y="62" width="90" height="96" fill="#fff" /><rect x="12" y="116" width="90" height="42" fill={c} /><rect x="24" y="78" width="50" height="8" rx="4" fill={c} /><rect x="24" y="94" width="34" height="5" rx="2.500" fill="#B5CDBE" /><rect x="24" y="130" width="32" height="14" rx="7" fill="#fff" /></>,
}

/** The line's products on a shelf, each with its public price and its X-Factory price. */
export default function Products({ products, manager }: { products: HomeProduct[]; manager?: boolean }) {
  const lines = [...new Set(products.map((p) => p.line))]
  if (!products.length) return null
  return (
    <section id="ph-products" className="scroll-mt-20 pt-16 md:pt-20">
      <Head title={manager ? 'My team’s products' : 'My products'} text={lines.length === 1 ? `The products of ${lines[0]} and their prices.` : 'The products of each line and their prices.'} />
      {lines.map((line) => {
        const list = products.filter((p) => p.line === line)
        const brands = [...new Set(list.map((p) => p.name.split(' ')[0]))]
        return (
          <div key={line} className="mb-10 last:mb-0">
            {lines.length > 1 && <h3 className="mb-2 text-xl font-semibold">{line}</h3>}
            <ul className="grid grid-cols-2 gap-y-9 md:grid-cols-3 lg:grid-cols-5">
              {list.map((p) => {
                const { base, size } = splitSize(p.name)
                return (
                  <li key={p.name} className="ph-prod flex flex-col items-center px-1.5 text-center md:px-3">
                    <div aria-hidden className="grid h-40 w-full place-items-end justify-center border-b-[10px] border-primary/20 md:h-[186px]"><svg viewBox="0 0 122 158" className="ph-pack h-[142px] md:h-[168px]">{PACK[packKind(p.name)](INKS[brands.indexOf(p.name.split(' ')[0]) % INKS.length])}</svg></div>
                    <h4 className="mt-4 text-balance text-lg font-semibold leading-snug">{base}</h4>
                    <p className="text-muted-foreground">{size || <span dir="rtl" lang="ar">{p.name_ar}</span>}</p>
                    <div className="mt-auto pt-2.5"><p className="ph-tag"><b className="tnum text-[22px] font-semibold">{price(p.public_price)}</b> EGP<span className="block text-13">Public price</span></p></div>
                    <p className="mt-2 text-sm text-muted-foreground"><b className="tnum font-semibold text-foreground">{price(p.ex_factory)} EGP</b> X-Factory</p>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </section>
  )
}
