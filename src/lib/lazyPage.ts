import { lazy, type ComponentType } from 'react'

const KEY = 'sfe-chunk-reload'

/**
 * Loads a page or report tab on first use. After a new deploy an open tab still asks for the old file names,
 * which are gone: reload once to pick up the new build. A second failure in the same minute is shown by the ErrorBoundary.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- same constraint as React.lazy
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().catch((e: unknown) => {
      let last = Infinity
      try {
        last = Number(sessionStorage.getItem(KEY) ?? 0)
        if (Date.now() - last > 60_000) sessionStorage.setItem(KEY, String(Date.now()))
      } catch {
        /* no storage: show the error rather than risk a reload loop */
      }
      if (Date.now() - last <= 60_000) throw e
      window.location.reload()
      return new Promise<{ default: T }>(() => undefined) // keep the skeleton until the reload happens
    }),
  )
}
