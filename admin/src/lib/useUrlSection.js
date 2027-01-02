import { useCallback, useEffect, useState } from 'react'
import { readUrlParam, resolveUrlSection, writeUrlParams } from '@shared/urlSection'

/** Keep the selected section or subpage in `?s=`. */
export default function useUrlSection(allowed, fallback = '', active = true) {
  const [section, setSectionState] = useState(() => resolveUrlSection(active ? readUrlParam('s') : '', allowed, fallback))
  useEffect(() => {
    if (!active) return
    const current = readUrlParam('s')
    if (current && current !== section) writeUrlParams({ s: section })
  }, [section, active])
  const setSection = useCallback((next) => {
    const value = resolveUrlSection(next, allowed, fallback)
    setSectionState(value)
    writeUrlParams({ s: value })
  }, [allowed, fallback])
  return [section, setSection]
}

/** Scroll to the stacked section named in `?s=` once it has rendered. */
export function useUrlSectionScroll(allowed, { prefix = '', ready = true, onSection, active = true } = {}) {
  const [section, setSection] = useUrlSection(allowed, '', active)
  const [initial] = useState(section)
  useEffect(() => {
    if (!ready || !initial) return undefined
    onSection?.(initial)
    const frame = requestAnimationFrame(() => {
      document.getElementById(`${prefix}${initial}`)?.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, initial, prefix])
  return [section, setSection]
}
