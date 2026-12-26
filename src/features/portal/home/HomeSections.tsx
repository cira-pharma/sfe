import { useCallback, useEffect, useState } from 'react'
import { portalHome, type PortalHome } from '../api'
import { ErrorBox, PButton } from '../ui'
import Products from './Products'
import Team from './Team'
import Territory from './Territory'
import './home.css'

/** Territory, products and team: the same sections for the rep and the manager. */
export default function HomeSections({ manager }: { manager?: boolean }) {
  const [data, setData] = useState<PortalHome | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(() => { setErr(null); portalHome().then(setData).catch((x) => setErr((x as Error).message)) }, [])
  useEffect(load, [load])
  return (
    <>
      <div className="mx-auto max-w-[1120px] px-4 md:px-6">
        {err ? <div className="mt-14"><ErrorBox text={`Territories and products could not load: ${err}`} /><PButton className="mt-3" onClick={load}>Try again</PButton></div>
          : !data ? <div className="skeleton mt-16 h-80 !rounded-3xl" aria-label="Loading" />
            : <><Territory boxes={data.boxes} manager={manager} /><Products products={data.products} manager={manager} /></>}
      </div>
      <Team />
    </>
  )
}
