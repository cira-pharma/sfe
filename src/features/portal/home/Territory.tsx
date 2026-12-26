import { useState } from 'react'
import { cn } from '../../../lib/utils'
import type { HomeBox } from '../api'
import { Empty } from '../ui'
import { Head } from './Hero'

const Pick = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) => (
  <button type="button" aria-pressed={on} onClick={onClick} className={cn('min-h-11 rounded-full border px-[18px] transition-colors', on ? 'border-brand bg-brand font-semibold text-white' : 'bg-card hover:border-primary')}>{children}</button>
)
const City = () => (
  <svg viewBox="0 0 1180 130" preserveAspectRatio="xMidYMax slice" aria-hidden className="absolute inset-x-0 bottom-0 h-[100px] w-full md:h-[130px]">
    <path d="M0 130V74h60V48h54v40h40V30h16V16h10v14h16v58h50V60h70v28h34V40h66v48h40V66h58v22h44V52l18-20 18 20v36h40V62h72v26h40V44h60v44h36V24h12V8h8v16h12v64h48V58h70v30h40V46h64v42h42V68h60v20h34V38h60v92z" className="fill-primary/20" />
    <path d="M0 130v-20c120-16 220 10 360 0s240-16 400 0 280-10 420 0v20z" className="fill-primary/35" />
    <path d="M0 119H1180" stroke="#fff" strokeWidth="3" strokeDasharray="26 34" className="ph-road" />
  </svg>
)

/** The areas of a territory as street signs, in the names people use, with the CRM bricks under them. */
export default function Territory({ boxes, manager }: { boxes: HomeBox[]; manager?: boolean }) {
  const [boxId, setBoxId] = useState<number | null>(null)
  const [name, setName] = useState('')
  const box = boxes.find((b) => b.id === boxId) ?? boxes[0]
  const t = box?.territories.find((x) => x.name === name) ?? box?.territories[0]
  const signs = t ? (t.areas.length ? t.areas : t.bricks) : []
  return (
    <section id="ph-territory" className="scroll-mt-20 pt-16 md:pt-20">
      <Head title={manager ? 'My team’s territories' : 'My territory'} text={manager ? 'Choose a rep, then a territory, to see its areas.' : 'Choose a territory to see its areas by the names you use on the street.'} />
      {!box || !t ? <Empty title="No territory yet" text="Contact the SFE Team to add the territories." /> : (
        <>
          {manager && <div role="group" aria-label="Medical reps" className="mb-3 flex flex-wrap gap-2">{boxes.map((b) => <Pick key={b.id} on={b === box} onClick={() => { setBoxId(b.id); setName('') }}>{b.rep ?? `Vacant: ${b.box}`}</Pick>)}</div>}
          <div role="group" aria-label="Territories" className="flex flex-wrap gap-2">{box.territories.map((x) => <Pick key={x.name} on={x === t} onClick={() => setName(x.name)}>{x.name}</Pick>)}</div>
          <div className="ph-in relative mt-4 overflow-clip rounded-3xl bg-group px-3 pb-[130px] md:px-8 md:pb-[168px]">
            <div aria-hidden className="-mx-8 h-8 border-b-[3px] border-[#6E8878]" />
            <ul key={`${box.id}${t.name}`} aria-label={`Areas of ${t.name}`} dir={t.areas.length ? 'rtl' : 'ltr'} lang={t.areas.length ? 'ar' : 'en'} className="relative z-[1] flex flex-wrap justify-center gap-x-2.5 md:gap-x-5">
              {signs.map((a, i) => (
                <li key={a} className="ph-sign" style={{ animationDelay: `${Math.min(i, 14) * .07}s` }}>
                  <span className="block rounded-[10px] bg-[#0F4F2D] p-[5px] text-white shadow-pop"><span className="block rounded-[7px] border-2 border-[#CFE5D7] px-3.5 py-1.5 text-[17px] font-semibold leading-normal md:px-5 md:py-2.5 md:text-xl">{a}</span></span>
                </li>
              ))}
            </ul>
            <City />
          </div>
          <dl className="mt-3.5 grid gap-4 rounded-[18px] bg-card px-5 py-5 md:grid-cols-2 md:gap-x-10 md:px-7">
            <div><dt className="font-semibold">Bricks in the CRM</dt><dd className="text-muted-foreground">{t.bricks.join(', ') || 'None yet'}</dd></div>
            <div><dt className="font-semibold">Box</dt><dd className="text-muted-foreground">{box.box}, {box.line}</dd></div>
            {t.borders.length > 0 && <div className="md:col-span-2"><dt className="font-semibold">Border streets</dt><dd dir="rtl" lang="ar" className="text-left text-muted-foreground">{t.borders.join('، ')}</dd></div>}
          </dl>
        </>
      )}
    </section>
  )
}
