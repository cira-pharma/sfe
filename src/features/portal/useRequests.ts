import { useCallback, useEffect, useState } from 'react'
import { listRequests, type PortalRequest } from './api'

export function useRequests() {
  const [rows, setRows] = useState<PortalRequest[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const reload = useCallback(async () => {
    try { setRows(await listRequests()); setErr(null) } catch (x) { setErr((x as Error).message) }
  }, [])
  useEffect(() => { void reload() }, [reload])
  return { rows, err, reload }
}
