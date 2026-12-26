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

// The same, for a page of several lists: each group key has its own count (absent means `step`).
export function useShowMoreBy(step: number): {
  shown: ReadonlyMap<string, number>
  reset(): void
  more(key: string, focusFirstNew: Locator): void
} {
  const [shown, setShown] = useState<ReadonlyMap<string, number>>(() => new Map())
  const pending = useRef<{ from: number; locate: Locator } | null>(null)
  const reset = useCallback(() => setShown(new Map()), [])
  const more = useCallback(
    (key: string, focusFirstNew: Locator) => {
      const from = shown.get(key) ?? step
      pending.current = { from, locate: focusFirstNew }
      setShown(new Map(shown).set(key, from + step))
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
