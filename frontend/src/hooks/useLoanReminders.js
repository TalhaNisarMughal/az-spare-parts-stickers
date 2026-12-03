import { useCallback, useEffect, useState } from 'react'
import api, { tzOffset } from '../api/client'

const EMPTY = { overdue: [], due_soon: [], count: 0, overdue_count: 0, due_soon_count: 0, remind_days: 7, today: null }
const EVENT = 'loans:changed'
const POLL_MS = 5 * 60 * 1000

/** Tell every listener (sidebar badge, dashboard panel) that loans changed. */
export const notifyLoansChanged = () => window.dispatchEvent(new Event(EVENT))

/**
 * Open personal loans that are overdue or due within the next week.
 * Re-fetched on mount, every few minutes, when the tab regains focus, and
 * whenever a loan is added, edited, repaid or deleted anywhere in the app.
 */
export function useLoanReminders(enabled = true) {
  const [data, setData] = useState(EMPTY)

  const load = useCallback(() => {
    if (!enabled) return
    api
      .get('/loans/reminders', { params: { tz_offset: tzOffset() } })
      .then(({ data }) => setData(data))
      .catch(() => {}) // a badge should never throw a toast
  }, [enabled])

  useEffect(() => {
    if (!enabled) {
      setData(EMPTY)
      return
    }
    load()
    const t = setInterval(load, POLL_MS)
    const onFocus = () => document.visibilityState === 'visible' && load()
    window.addEventListener(EVENT, load)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      clearInterval(t)
      window.removeEventListener(EVENT, load)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [enabled, load])

  return { ...data, reload: load }
}
