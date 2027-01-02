import { useCallback, useEffect, useState } from 'react'
import { readUrlParam, resolveUrlSection, writeUrlParams } from '@shared/urlSection'

/** Keep the selected section or subpage in `?s=`. */
export default function useUrlSection(allowed, fallback = '') {
  const [section, setSectionState] = useState(() => resolveUrlSection(readUrlParam('s'), allowed, fallback))
  useEffect(() => {
    const current = readUrlParam('s')
    if (current && current !== section) writeUrlParams({ s: section })
  }, [section])
  const setSection = useCallback((next) => {
    const value = resolveUrlSection(next, allowed, fallback)
    setSectionState(value)
    writeUrlParams({ s: value })
  }, [allowed, fallback])
  return [section, setSection]
}
