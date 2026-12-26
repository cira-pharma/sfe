import { useState } from 'react'
import { cn } from '../../../lib/utils'
import dalia from '../../../assets/team/dalia.webp'
import andrew from '../../../assets/team/andrew.webp'
import mahmoud from '../../../assets/team/mahmoud.webp'
import { Head } from './Hero'

/** `say` and `cv` stay hidden until there is a text. */
interface Person { name: string; title: string; photo: string; pos: string; color: string; linkedin: string; say?: string; cv?: string }
const LEAD: Person = { name: 'Dalia Samir', title: 'Commercial Director', photo: dalia, pos: '50% 18%', color: '#A80C1B', linkedin: 'https://www.linkedin.com/in/dalia-samir-8a035820/' }
const TEAM: Person[] = [
  { name: 'Andrew Alaa', title: 'SFE Manager', photo: andrew, pos: '50% 25%', color: '#14482C', linkedin: 'https://www.linkedin.com/in/andrew-alaa-641445297/' },
  { name: 'Mahmoud Mahdy', title: 'SFE Analyst', photo: mahmoud, pos: '40% 25%', color: '#0B7437', linkedin: 'https://www.linkedin.com/in/mahmoudmahdy96/' },
]

function PersonCapsule({ p, lead }: { p: Person; lead?: boolean }) {
  const [open, setOpen] = useState(false)
  const btn = 'inline-flex min-h-11 items-center rounded-full bg-white px-[17px] font-semibold text-[#14291D] hover:bg-[#FFF3C9]'
  return (
    <article className={cn('w-full', lead && 'mx-auto max-w-[940px]')}>
      <div className={cn('ph-person mx-auto flex max-w-[300px] flex-col md:max-w-none md:flex-row', lead ? 'md:min-h-[330px]' : 'md:min-h-[260px]')}>
        <div className="ph-photo relative h-[270px] shrink-0 overflow-hidden rounded-t-[150px] bg-group md:h-auto md:w-[41%] md:rounded-l-[165px] md:rounded-tr-none"><img src={p.photo} alt={p.name} loading="lazy" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: p.pos }} /></div>
        <div className={cn('ph-half relative flex min-w-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-b-[150px] px-8 pb-[72px] pt-6 text-center text-white md:items-start md:rounded-bl-none md:rounded-r-[165px] md:py-7 md:text-left', lead ? 'md:pl-11 md:pr-24' : 'md:pl-6 md:pr-12')} style={{ background: p.color }}>
          <p className="text-[17px] font-semibold">{p.title}</p>
          <h3 className={cn('font-semibold leading-tight', lead ? 'text-[26px] md:text-4xl' : 'text-2xl')}>{p.name}</h3>
          {p.say && <p className="mt-3 max-w-[30ch] md:text-lg">{p.say}</p>}
          <div className="relative mt-4 flex flex-wrap justify-center gap-2">
            {p.cv && <button type="button" className={btn} aria-expanded={open} onClick={() => setOpen(!open)}>Short CV</button>}
            <a className={btn} href={p.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn<span className="sr-only"> of {p.name}</span></a>
          </div>
        </div>
      </div>
      {open && p.cv && <p className="mx-auto mt-4 max-w-[640px] rounded-[18px] bg-card px-5 py-4 text-muted-foreground">{p.cv}</p>}
    </article>
  )
}

export default function Team() {
  return (
    <section id="ph-team" className="-mb-28 mt-20 scroll-mt-16 overflow-clip bg-group pb-36 pt-14 md:-mb-12 md:mt-24 md:pb-24 md:pt-[72px]">
      <div className="mx-auto max-w-[1120px] px-4 md:px-6">
        <Head title="The people behind you" text="Your Commercial Director and the SFE Team." />
        <PersonCapsule p={LEAD} lead />
        <svg viewBox="0 0 1000 70" preserveAspectRatio="none" aria-hidden className="hidden h-[70px] w-full md:block"><path d="M500 0v28M500 28H250v42M500 28h250v42" className="ph-line" fill="none" stroke="#7FA68E" strokeWidth="3" strokeDasharray="3 9" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>
        <div className="mt-9 grid gap-9 md:mt-0 lg:grid-cols-2 lg:gap-6">{TEAM.map((p) => <PersonCapsule key={p.name} p={p} />)}</div>
      </div>
    </section>
  )
}
