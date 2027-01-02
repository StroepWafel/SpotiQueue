import { useCallback, useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { trackSectionChoice } from '@shared/urlSection.js'
import { findSettingsTab } from './settingsTabs'

/**
 * Keep the chosen section of a System settings page in `?s=`.
 * Section elements use the id `{tab}-{section}`.
 */
export default function useSettingsSection(tabId, { active = true, ready = true, onSection, track = true } = {}) {
  const [params, setParams] = useSearchParams()
  const { sections } = findSettingsTab(tabId)
  const prefix = `${tabId}-`
  const raw = active ? params.get('s') : null
  const section = sections.includes(raw) ? raw : ''
  const handled = useRef('')
  const onSectionRef = useRef(onSection)
  onSectionRef.current = onSection

  useEffect(() => {
    if (!section) {
      handled.current = ''
      return undefined
    }
    if (!ready || handled.current === section) return undefined
    onSectionRef.current?.(section)
    const frame = requestAnimationFrame(() => {
      handled.current = section
      document.getElementById(`${prefix}${section}`)?.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(frame)
  }, [ready, prefix, section])

  const setSection = useCallback((next) => {
    const current = new URLSearchParams(window.location.search)
    if (current.get('p') !== tabId || (current.get('s') || '') === next) return
    if (next && !sections.includes(next)) return
    handled.current = next
    if (next) current.set('s', next)
    else current.delete('s')
    setParams(current, { replace: true })
  }, [sections, setParams, tabId])

  useEffect(() => {
    if (!active || !track) return undefined
    return trackSectionChoice(sections, prefix, setSection)
  }, [active, track, sections, prefix, setSection])

  return [section, setSection]
}

/** Run `callback` each time a kept-alive page is shown again. */
export function useOnReactivate(active, callback) {
  const wasActive = useRef(active)
  useEffect(() => {
    if (active && !wasActive.current) callback()
    wasActive.current = active
  }, [active, callback])
}
