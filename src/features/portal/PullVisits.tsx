import { useCallback, useEffect, useState } from 'react'
import { CloudDownload, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/misc'
import { dayLabel } from '../planner/editPlan'
import { pullMyVisits, pullStatus, type PullStatus } from './plannerApi'

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const cairoTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })

/** "Pull my visits": the rep's own visits and leaves from the CRM, from the last SFE Team upload up to today. */
export default function PullVisits({ busy, onBusy, onDone }: { busy: boolean; onBusy: (b: boolean) => void; onDone: () => Promise<void> }) {
  const [st, setSt] = useState<PullStatus | null>(null)
  const [pulling, setPulling] = useState(false)
  const load = useCallback(() => pullStatus().then(setSt).catch(() => setSt(null)), [])
  useEffect(() => { void load() }, [load])

  const pull = async () => {
    setPulling(true); onBusy(true)
    try {
      const r = await pullMyVisits()
      await onDone()
      toast.success(`${plural(r.visits, 'visit')} pulled up to ${dayLabel(r.to)}.`, {
        description: r.leaves === null ? 'Your leaves could not be read. The ones on the system stay.' : `${plural(r.leaves, 'leave')} on the system.`,
      })
    } catch (e) { toast.error(`Your visits were not pulled. ${errText(e)}`) } finally { setPulling(false); onBusy(false); void load() }
  }

  if (!st) return null
  return (
    <Card className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
      <div className="mr-auto min-w-0" aria-live="polite">
        <p className="font-semibold">{pulling ? 'Pulling your visits from the CRM' : 'Visits and leaves from the CRM'}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {pulling ? 'This takes about half a minute. Keep this page open.' : (
            <>From {dayLabel(st.from)} up to today. {st.left > 0 ? `${plural(st.left, 'pull')} left today.` : 'No pulls left today. Try again tomorrow.'}{st.last_at && ` Last pull: ${cairoTime(st.last_at)}.`}</>
          )}
        </p>
      </div>
      <Button className="h-11 px-5" disabled={busy || pulling || st.left === 0} onClick={() => void pull()}>
        {pulling ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CloudDownload className="h-4 w-4" aria-hidden />} Pull my visits
      </Button>
    </Card>
  )
}
