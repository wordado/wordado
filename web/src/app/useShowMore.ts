import { useCallback, useEffect, useRef, useState } from 'react'

type Locator = (from: number) => HTMLElement | null | undefined

// A list that shows `step` rows and `step` more on request. "Show more" puts focus on the first of the rows it added
// (spec §11.1): `focusFirstNew` finds that row's element, given how many rows were shown before.
export function useShowMore(step: number): { shown: number; reset(): void; more(focusFirstNew: Locator): void } {
  const [shown, setShown] = useState(step)
  const pending = useRef<{ from: number; locate: Locator } | null>(null)
  const reset = useCallback(() => setShown(step), [step])
  const more = useCallback(
    (focusFirstNew: Locator) => {
      pending.current = { from: shown, locate: focusFirstNew }
      setShown(shown + step)
    },
    [shown, step],
  )
  useEffect(() => {
    if (pending.current === null) return
    const { from, locate } = pending.current
    pending.current = null
    locate(from)?.focus()
  }, [shown])
  return { shown, reset, more }
}
