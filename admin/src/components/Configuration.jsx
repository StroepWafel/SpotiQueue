import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useCallback,
  useImperativeHandle,
  forwardRef,
  createContext,
  useContext,
  cloneElement,
  isValidElement
} from 'react'
import { createPortal } from 'react-dom'
import axios, { getInstanceSlug } from '@/lib/api'
import useUrlSection, { useSectionChoice } from '@/lib/useUrlSection'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Switch } from './ui/switch'
import { NumberInput } from './ui/number-input'
import { cn } from '@/lib/utils'
import { ChevronDown } from 'lucide-react'
import ConfirmDialog from './ConfirmDialog'
import GuestAuthModeSelect from './GuestAuthModeSelect'
import { canonicalGuestAuthMode } from '@/lib/guestAuthModes'
import {
  VOTE_BUMP_FIRST_THRESHOLD_MIN,
  VOTE_BUMP_FIRST_THRESHOLD_MAX,
  VOTE_BUMP_GROWTH_MIN,
  VOTE_BUMP_GROWTH_MAX,
  VOTE_BUMP_MAX_STEPS_MIN,
  VOTE_BUMP_MAX_STEPS_MAX,
  VoteBumpPreview,
  buildVoteBumpPreviewFromDraft,
  formatGrowthValue,
  normalizeGrowthInput,
  normalizeVoteBumpDraft
} from './VoteBumpPreview'

const ConfigCollapseContext = createContext({
  isSectionOpen: () => true,
  toggleSection: () => {},
  expandSection: () => {},
  isInstantSectionOpen: () => false
})

/** Integer ticks avoid HTML range float bugs (min=-2.5 + step=0.2 never lands on 0). */
const LYRICS_DELAY_STEP = 0.2
const LYRICS_DELAY_MAX_TICKS = 12 // ±2.4s

const CONFIG_LABELS = {
  queueing_enabled: 'Enable queueing',
  prequeue_enabled: 'Require approval (prequeue)',
  search_ui_enabled: 'Enable search',
  url_input_enabled: 'Enable Spotify URL paste',
  queue_undo_enabled: 'Undo requests',
  queue_undo_max_songs: 'Max songs back',
  require_username: 'Require display name',
  require_google_auth: 'Google',
  require_github_auth: 'GitHub',
  require_discord_auth: 'Discord',
  guest_whitelist_enabled: 'Invite-only allowlist',
  fingerprinting_enabled: 'Track devices & enforce cooldown',
  cooldown_duration: 'Cooldown (seconds)',
  songs_before_cooldown: 'Songs before cooldown',
  rate_limit_redirect_to_admin: 'Show “Go to admin” when rate limited',
  rate_limit_custom_message_enabled: 'Custom rate-limit message',
  rate_limit_custom_message: 'Custom message',
  voting_enabled: 'Enable song voting',
  voting_downvote_enabled: 'Allow downvotes',
  vote_bump_enabled: 'Enable vote bump',
  vote_bump_first_threshold: 'First threshold',
  vote_bump_growth: 'Growth',
  vote_bump_max_steps: 'Max steps',
  ban_explicit: 'Ban explicit songs',
  aura_enabled: 'Immersive mode',
  lyrics_delay_seconds: 'Lyrics delay',
  guest_show_queue_length_estimate: 'Guest queue length estimate',
  guest_show_song_time_until: 'Guest time until each song',
  bigscreen_show_queue_length_estimate: 'Bigscreen queue length estimate',
  bigscreen_show_song_time_until: 'Bigscreen time until each song'
}

function lyricsDelaySecondsToTicks(seconds) {
  const raw = parseFloat(seconds)
  if (!Number.isFinite(raw)) return 0
  return Math.max(
    -LYRICS_DELAY_MAX_TICKS,
    Math.min(LYRICS_DELAY_MAX_TICKS, Math.round(raw / LYRICS_DELAY_STEP))
  )
}

function lyricsDelayTicksToSeconds(ticks) {
  const n = Number(ticks)
  if (!Number.isFinite(n)) return 0
  return Number((n * LYRICS_DELAY_STEP).toFixed(1))
}

function formatLyricsDelayLabel(seconds) {
  const v = lyricsDelayTicksToSeconds(lyricsDelaySecondsToTicks(seconds))
  if (v === 0) return '0.0s'
  return v > 0 ? `${v.toFixed(1)}s faster` : `${Math.abs(v).toFixed(1)}s slower`
}

const CONFIG_SECTIONS = [
  { id: 'config-identity', label: 'Identity' },
  { id: 'config-queue', label: 'Queue' },
  { id: 'config-guests', label: 'Guests' },
  { id: 'config-limits', label: 'Limits' },
  { id: 'config-voting', label: 'Voting' },
  { id: 'config-content', label: 'Content' },
  { id: 'config-display', label: 'Display' }
]
const SECTION_KEYS = CONFIG_SECTIONS.map((section) => section.id.replace('config-', ''))

function jumpToSection(id) {
  const target = document.getElementById(id)
  if (!target) return
  const scrollParent = getScrollParent(target)
  if (!scrollParent) {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    return
  }
  // Align the section top (header), not the full card bottom. Tall expanded
  // sections are taller than the viewport; fitting the bottom overscrolled past the header.
  const scrollMarginTop = parseFloat(getComputedStyle(target).scrollMarginTop) || 16
  const parentTop = scrollParent.getBoundingClientRect().top
  const targetTop = target.getBoundingClientRect().top
  let nextTop = scrollParent.scrollTop + (targetTop - parentTop) - scrollMarginTop
  const maxTop = Math.max(0, scrollParent.scrollHeight - scrollParent.clientHeight)
  nextTop = Math.min(Math.max(0, nextTop), maxTop)
  scrollParent.scrollTo({ top: nextTop, behavior: 'smooth' })
}

function getScrollParent(node) {
  let el = node?.parentElement
  while (el) {
    const { overflowY } = getComputedStyle(el)
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') return el
    el = el.parentElement
  }
  return null
}

function SectionJumpNav({ className = '', orientation = 'vertical', onSectionJump }) {
  const goToSection = (sectionId) => {
    if (onSectionJump) onSectionJump(sectionId)
    else jumpToSection(sectionId)
  }
  const vertical = orientation === 'vertical'
  const sentinelRef = useRef(null)
  const [stuck, setStuck] = useState(false)

  useEffect(() => {
    if (!vertical) return undefined
    const el = sentinelRef.current
    if (!el) return undefined
    const root = getScrollParent(el)
    const observer = new IntersectionObserver(
      ([entry]) => setStuck(!entry.isIntersecting),
      { root, threshold: 0, rootMargin: '-12px 0px 0px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [vertical])

  if (!vertical) {
    return (
      <nav
        className={className}
        aria-label="Jump to configuration section"
      >
        <ul className="flex flex-wrap gap-2">
          {CONFIG_SECTIONS.map((section) => (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => goToSection(section.id)}
                className="rounded-md border border-border/80 px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                {section.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    )
  }

  return (
    <div className={cn('min-h-full', className)}>
      <div ref={sentinelRef} className="h-px w-full shrink-0" aria-hidden />
      <nav
        aria-label="Jump to configuration section"
        className={cn(
          // Keep padding/border width constant so links never shift when the pill appears
          'sticky top-3 rounded-2xl border p-3 transition-[box-shadow,background-color,border-color,backdrop-filter] duration-200',
          stuck
            ? 'border-border/80 bg-background/95 shadow-lg backdrop-blur-md'
            : 'border-transparent bg-transparent shadow-none'
        )}
      >
        <p className="mb-2 px-2.5 text-xs font-medium text-muted-foreground">
          Jump to...
        </p>
        <ul className="flex flex-col gap-0.5">
          {CONFIG_SECTIONS.map((section) => (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => goToSection(section.id)}
                className="w-full rounded-md px-2.5 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                {section.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}

function ConfigSection({ id, title, description, children }) {
  const { isSectionOpen, toggleSection, isInstantSectionOpen } = useContext(ConfigCollapseContext)
  const open = isSectionOpen(id)
  const instantOpen = isInstantSectionOpen(id)
  const panelId = `${id}-panel`
  const headerId = `${id}-heading`


  return (
      <Card id={id} className={cn('scroll-mt-4 overflow-hidden', open && 'border-primary/25')}>
        <button
          type="button"
          id={headerId}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => toggleSection(id)}
          data-no-press
          className={cn(
            'flex w-full items-center gap-3 border-b bg-muted/40 px-4 py-3 text-left transition-colors duration-200 ease-out',
            'hover:bg-muted/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            open ? 'border-border/60' : 'border-transparent'
          )}
        >
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-foreground">
              {title}
            </span>
            {description ? (
              <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{description}</span>
            ) : null}
          </span>
          <ChevronDown
            className={cn(
              'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out',
              open && 'rotate-180'
            )}
            aria-hidden
          />
        </button>
        <div
          className={cn(
            'config-section-collapse grid transition-[grid-template-rows] duration-200 ease-out',
            open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
            instantOpen && '!transition-none'
          )}
        >
          <div className={cn('min-h-0 overflow-hidden', !open && 'pointer-events-none')}>
            <CardContent className="space-y-0 px-4 pb-4 pt-3">
              <div
                id={panelId}
                role="region"
                aria-labelledby={headerId}
                aria-hidden={!open}
              >
                {children}
              </div>
            </CardContent>
          </div>
        </div>
      </Card>
  )
}

function ConfigItem({ label, children, help, dirty, below, settingKey, grouped = false }) {
  const id = settingKey ? `setting-${settingKey}` : undefined
  let control = children
  if (id && isValidElement(children)) {
    const describedBy = help ? `${id}-help` : undefined
    if (children.type === GuestAuthModeSelect) control = cloneElement(children, { id, label })
    else if (children.type === Switch || children.type === NumberInput) {
      control = cloneElement(children, { id, 'aria-describedby': describedBy })
    }
  }

  return (
    <div
      className={cn(
        grouped ? 'py-0' : 'border-b py-3 last:border-0',
        !grouped && dirty && '-mx-2 rounded-md bg-primary/5 px-2 ring-1 ring-primary/20'
      )}
    >
      <div
        className={cn(
          'flex flex-wrap items-center gap-3 sm:flex-nowrap sm:gap-4',
          grouped && 'rounded-lg px-2 py-2 ring-1 ring-inset ring-transparent',
          grouped && dirty && 'bg-primary/5 ring-primary/20'
        )}
      >
        <div className="min-w-0 flex-1 basis-40">
          <label htmlFor={id} className="block font-medium leading-snug text-foreground">{label}</label>
          {help && <p id={id ? `${id}-help` : undefined} className="mt-1 text-xs text-muted-foreground">{help}</p>}
        </div>
        {control != null && (
          <div className="ml-auto flex max-w-full shrink-0 items-center justify-end">
            {control}
          </div>
        )}
      </div>
      {below}
    </div>
  )
}

function valuesEqual(a, b) {
  return String(a ?? '') === String(b ?? '')
}

function QueueIdentitySection({ onSaved, hasUnsavedSettings }) {
  const [slug, setSlug] = useState('')
  const [slugDraft, setSlugDraft] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [savedDisplayName, setSavedDisplayName] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(null)
  const [confirmSlug, setConfirmSlug] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let cancelled = false
    axios.get('/api/admin/session')
      .then(({ data }) => {
        const inst = data.instance
        if (cancelled || !inst) return
        const current = inst.slug || getInstanceSlug() || ''
        const name = (inst.displayName || '').trim() || current
        setSlug(current)
        setSlugDraft(current)
        setDisplayName(name)
        setSavedDisplayName(name)
      })
      .catch(() => { if (!cancelled) setError('Could not load queue identity') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const displayDirty = displayName.trim() !== savedDisplayName
  const nextSlug = slugDraft.trim().toLowerCase()
  const slugDirty = nextSlug !== slug

  const saveDisplayName = async (e) => {
    e.preventDefault()
    if (!slug) return
    const trimmed = displayName.trim()
    if (!trimmed) {
      setError('Display name cannot be empty')
      return
    }
    setBusy('name')
    setError('')
    setMessage('')
    try {
      const { data } = await axios.patch(`/api/platform/instances/${slug}`, {
        displayName: trimmed
      })
      const next = (data.instance?.display_name || trimmed).trim()
      setDisplayName(next)
      setSavedDisplayName(next)
      setMessage('Display name saved')
      onSaved?.(next)
    } catch (err) {
      setError(err.response?.data?.error || 'Could not save display name')
    } finally {
      setBusy(null)
    }
  }

  const requestSlugChange = (e) => {
    e.preventDefault()
    if (!slug || !slugDirty) return
    setError('')
    setMessage('')
    if (hasUnsavedSettings) {
      setError('Save or undo your other changes before you change the queue URL.')
      return
    }
    setConfirmSlug(true)
  }

  const saveSlug = async () => {
    setBusy('slug')
    try {
      const { data } = await axios.patch(`/api/platform/instances/${slug}`, { slug: nextSlug })
      const saved = data.instance?.slug || nextSlug
      if (import.meta.env.VITE_DEMO_MODE === 'true') {
        setSlug(saved)
        setSlugDraft(saved)
        setMessage('Queue URL saved')
      } else {
        window.location.replace(`/${saved}/admin?p=config&s=identity`)
        return
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Could not save queue URL')
    }
    setConfirmSlug(false)
    setBusy(null)
  }

  if (loading) {
    return (
      <ConfigSection id="config-identity" title="Identity" description="Queue name and public URL.">
        <p className="text-sm text-muted-foreground">Loading…</p>
      </ConfigSection>
    )
  }

  return (
    <ConfigSection
      id="config-identity"
      title="Identity"
      description="Queue name and public URL. Saved separately from the settings below."
    >
      {error && (
        <p className="mb-4 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="mb-4 text-sm text-primary" role="status">
          {message}
        </p>
      )}
      <form onSubmit={saveDisplayName} className="space-y-3">
        <label htmlFor="identity-name" className="block text-sm font-medium text-foreground">Display name</label>
        <p className="text-xs text-muted-foreground">
          Shown in admin, on the guest queue, and on the big screen.
        </p>
        <Input
          id="identity-name"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          maxLength={80}
          disabled={!!busy}
          required
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!!busy || !displayDirty} size="sm">
            {busy === 'name' ? 'Saving…' : 'Save name'}
          </Button>
        </div>
      </form>

      <form onSubmit={requestSlugChange} className="mt-6 space-y-3 border-t border-border pt-6">
        <label htmlFor="identity-slug" className="block text-sm font-medium text-foreground">Queue URL</label>
        <p className="text-xs text-muted-foreground">
          3 to 32 lowercase letters, numbers or hyphens. The old URL stops working after you change it.
        </p>
        <div className="flex max-w-md items-center gap-2">
          <span className="shrink-0 font-mono text-sm text-muted-foreground">/</span>
          <Input
            id="identity-slug"
            value={slugDraft}
            onChange={(e) => setSlugDraft(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
            minLength={3}
            maxLength={32}
            disabled={!!busy}
            autoComplete="off"
            className="font-mono"
            required
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!!busy || !slugDirty || nextSlug.length < 3} size="sm">
            {busy === 'slug' ? 'Saving…' : 'Save URL'}
          </Button>
        </div>
      </form>
      <ConfirmDialog
        open={confirmSlug}
        title="Change the queue URL?"
        body={`This queue moves to /${nextSlug}. Links and QR codes for /${slug} will stop working.`}
        confirmLabel="Change URL"
        busy={busy === 'slug'}
        onConfirm={saveSlug}
        onClose={() => !busy && setConfirmSlug(false)}
      />
    </ConfigSection>
  )
}

const Configuration = forwardRef(function Configuration({ onDirtyChange, onIdentityChange, active = true }, ref) {
  const [saved, setSaved] = useState({})
  const [draft, setDraft] = useState({})
  const [loading, setLoading] = useState(true)
  const [configLoaded, setConfigLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)
  const [messageType, setMessageType] = useState('success')
  const changedKeys = useMemo(() => {
    const keys = new Set([...Object.keys(saved), ...Object.keys(draft)])
    return [...keys].filter((key) => !valuesEqual(saved[key], draft[key]))
  }, [saved, draft])

  const dirty = changedKeys.length > 0

  const voteBumpPreview = useMemo(
    () => buildVoteBumpPreviewFromDraft(draft),
    [draft.vote_bump_first_threshold, draft.vote_bump_growth, draft.vote_bump_max_steps]
  )

  const [openSections, setOpenSections] = useState(() =>
    Object.fromEntries(CONFIG_SECTIONS.map((section) => [section.id, true]))
  )
  const pendingSectionJumpRef = useRef(null)
  const instantSectionOpensRef = useRef(new Set())

  const expandSection = useCallback((sectionId) => {
    setOpenSections((prev) => {
      if (prev[sectionId] !== false) return prev
      return { ...prev, [sectionId]: true }
    })
  }, [])

  const [urlSection, setUrlSection] = useUrlSection(SECTION_KEYS, '', active)
  const initialSectionRef = useRef(urlSection)
  useSectionChoice(SECTION_KEYS, 'config-', setUrlSection, active)

  const toggleSection = useCallback((sectionId) => {
    if (openSections[sectionId] === false) setUrlSection(sectionId.replace('config-', ''))
    setOpenSections((prev) => ({ ...prev, [sectionId]: prev[sectionId] === false }))
  }, [openSections, setUrlSection])

  const isSectionOpen = useCallback(
    (sectionId) => openSections[sectionId] !== false,
    [openSections]
  )

  const isInstantSectionOpen = useCallback((sectionId) => instantSectionOpensRef.current.has(sectionId), [])

  const collapseCtx = useMemo(
    () => ({ isSectionOpen, toggleSection, expandSection, isInstantSectionOpen }),
    [isSectionOpen, toggleSection, expandSection, isInstantSectionOpen]
  )

  const jumpToConfigSection = useCallback(
    (sectionId) => {
      setUrlSection(sectionId.replace('config-', ''))
      const needsExpand = openSections[sectionId] === false
      if (needsExpand) {
        instantSectionOpensRef.current.add(sectionId)
        pendingSectionJumpRef.current = sectionId
        expandSection(sectionId)
        return
      }
      jumpToSection(sectionId)
    },
    [expandSection, openSections, setUrlSection]
  )

  useLayoutEffect(() => {
    const sectionId = pendingSectionJumpRef.current
    if (!sectionId || openSections[sectionId] === false) return
    pendingSectionJumpRef.current = null
    instantSectionOpensRef.current.delete(sectionId)
    jumpToSection(sectionId)
  }, [openSections])

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  useEffect(() => {
    if (!dirty) return undefined
    const onBeforeUnload = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  const loadConfig = useCallback(async () => {
    setLoadError('')
    try {
      const res = await axios.get('/api/config')
      const next = normalizeVoteBumpDraft(res.data.config || {})
      for (const k of ['require_google_auth', 'require_github_auth', 'require_discord_auth']) {
        if (k in next) next[k] = canonicalGuestAuthMode(next[k])
      }
      setSaved(next)
      setDraft(next)
      setConfigLoaded(true)
    } catch (e) {
      setConfigLoaded(false)
      setLoadError(e.response?.data?.error || 'Could not load configuration.')
    } finally {
      setLoading(false)
    }
  }, [])

  const retryLoadConfig = useCallback(() => {
    setLoading(true)
    loadConfig()
  }, [loadConfig])

  // Other tabs change some of the same settings, so reload on each visit.
  useEffect(() => {
    if (active) loadConfig()
  }, [active, loadConfig])

  useEffect(() => {
    const section = initialSectionRef.current
    if (!configLoaded || !section) return undefined
    // Wait for the Identity section to fill in so the offset is final.
    const timer = setTimeout(() => {
      initialSectionRef.current = ''
      jumpToSection(`config-${section}`)
    }, 150)
    return () => clearTimeout(timer)
  }, [configLoaded])

  const handleChange = (key, value) => {
    if (
      (key === 'require_google_auth' ||
        key === 'require_github_auth' ||
        key === 'require_discord_auth') &&
      typeof value === 'string'
    ) {
      value = canonicalGuestAuthMode(value)
    }
    if (key === 'require_username' && draft.guest_whitelist_enabled === 'true') return
    setDraft((prev) => {
      const next = { ...prev, [key]: value }
      if (key === 'guest_whitelist_enabled' && value === 'true') {
        next.require_username = 'true'
      }
      return next
    })
  }

  const handleGrowthBlur = () => {
    setDraft((prev) => ({
      ...prev,
      vote_bump_growth: formatGrowthValue(prev.vote_bump_growth)
    }))
  }

  const handleGrowthChange = (raw) => {
    handleChange('vote_bump_growth', normalizeGrowthInput(raw))
  }

  const discardAll = useCallback(() => {
    setDraft(saved)
  }, [saved])

  const saveAll = useCallback(async () => {
    if (!configLoaded || loadError) return false
    setSaving(true)
    try {
      const updates = Object.fromEntries(
        changedKeys
          .map((key) => [key, draft[key]])
          .filter(([, v]) => v != null)
      )
      if (Object.keys(updates).length === 0) {
        setSaving(false)
        return true
      }
      const res = await axios.put('/api/config', updates)
      const next = normalizeVoteBumpDraft(res.data.config || draft)
      setSaved(next)
      setDraft(next)
      setMessage('Configuration saved')
      setMessageType('success')
      setTimeout(() => setMessage(null), 3000)
      return true
    } catch (e) {
      const errMsg = e.response?.data?.error || 'Failed to save configuration'
      setMessage(errMsg)
      setMessageType('error')
      setTimeout(() => setMessage(null), 4000)
      return false
    } finally {
      setSaving(false)
    }
  }, [changedKeys, draft, configLoaded, loadError])

  useImperativeHandle(
    ref,
    () => ({
      isDirty: () => dirty,
      save: saveAll,
      discard: discardAll
    }),
    [dirty, saveAll, discardAll]
  )

  if (loading) {
    return (
      <p className="py-12 text-center text-muted-foreground">
        Loading configuration…
      </p>
    )
  }

  if (loadError) {
    return (
      <div className="panel-enter w-full py-12 text-center space-y-4">
        <p className="text-sm text-destructive" role="alert">
          {loadError}
        </p>
        <Button type="button" variant="outline" onClick={retryLoadConfig}>
          Retry
        </Button>
        <p className="text-xs text-muted-foreground">Load configuration before you can save changes.</p>
      </div>
    )
  }

  const isKeyDirty = (key) => !valuesEqual(saved[key], draft[key])

  return (
    <ConfigCollapseContext.Provider value={collapseCtx}>
      <div className="panel-enter w-full">
        <div className="mb-6">
          <h2 className="font-display text-2xl font-semibold tracking-tight">Configuration</h2>
          <p className="text-sm text-muted-foreground">
            Queue rules and guest experience. Changes are not saved automatically.
          </p>
          <SectionJumpNav
            className="mt-4 lg:hidden"
            orientation="horizontal"
            onSectionJump={jumpToConfigSection}
          />
        </div>

        {message && active && createPortal(
          <div
            role={messageType === 'success' ? 'status' : 'alert'}
            className={cn(
              'config-toast fixed left-4 right-4 top-4 z-[80] mx-auto max-w-md rounded-lg border bg-card px-4 py-3 text-sm shadow-lg md:left-[calc(13rem+1rem)]',
              messageType === 'success' ? 'border-primary/40 text-foreground' : 'border-destructive/40 text-red-700 dark:text-red-300'
            )}
          >
            {message}
          </div>,
          document.body
        )}

        <div className="flex gap-6 xl:gap-8">
          <div className="min-w-0 flex-1 space-y-6">
            <QueueIdentitySection onSaved={onIdentityChange} hasUnsavedSettings={dirty} />
            <ConfigSection
              id="config-queue"
              title="Queue"
              description="Whether guests can request songs, and how they submit them."
            >
              <ConfigItem
                settingKey="queueing_enabled"
                dirty={isKeyDirty('queueing_enabled')}
                label="Enable queueing"
                help="When disabled, all queue requests and search are blocked."
              >
                <Switch
                  checked={draft.queueing_enabled !== 'false'}
                  onCheckedChange={(v) => handleChange('queueing_enabled', v ? 'true' : 'false')}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="prequeue_enabled"
                dirty={isKeyDirty('prequeue_enabled')}
                label="Require approval (prequeue)"
                help="Approve requests in the Prequeue tab before they hit Spotify."
              >
                <Switch
                  checked={draft.prequeue_enabled === 'true'}
                  onCheckedChange={(v) => handleChange('prequeue_enabled', v ? 'true' : 'false')}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="search_ui_enabled"
                dirty={isKeyDirty('search_ui_enabled')}
                label="Enable search"
              >
                <Switch
                  checked={draft.search_ui_enabled === 'true'}
                  onCheckedChange={(v) => handleChange('search_ui_enabled', v ? 'true' : 'false')}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="url_input_enabled"
                dirty={isKeyDirty('url_input_enabled')}
                label="Enable Spotify URL paste"
              >
                <Switch
                  checked={draft.url_input_enabled === 'true'}
                  onCheckedChange={(v) => handleChange('url_input_enabled', v ? 'true' : 'false')}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="queue_undo_enabled"
                dirty={isKeyDirty('queue_undo_enabled')}
                label="Undo requests"
                help="Guests can undo their own recent queue requests."
              >
                <Switch
                  checked={draft.queue_undo_enabled !== 'false'}
                  onCheckedChange={(v) => handleChange('queue_undo_enabled', v ? 'true' : 'false')}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="queue_undo_max_songs"
                dirty={isKeyDirty('queue_undo_max_songs')}
                label="Max songs back"
                help="How many of a guest's own recent requests can be undone."
              >
                <NumberInput
                  value={draft.queue_undo_max_songs || '1'}
                  onChange={(e) => handleChange('queue_undo_max_songs', e.target.value)}
                  min="1"
                  className="w-24"
                />
              </ConfigItem>
            </ConfigSection>

            <ConfigSection
              id="config-guests"
              title="Guests"
              description="Display name, OAuth sign-in, and invite-only access. For each provider, Off skips it, Required means every guest must link it, and One of adds it to a group where the guest links at least one member after all Required providers are done."
            >
              <ConfigItem
                settingKey="require_username"
                dirty={isKeyDirty('require_username')}
                label="Require display name"
                help={
                  draft.guest_whitelist_enabled === 'true'
                    ? 'Always on while invite-only allowlist is enabled.'
                    : 'Ask for a name after sign-in rules are satisfied.'
                }
              >
                <Switch
                  disabled={draft.guest_whitelist_enabled === 'true'}
                  checked={draft.require_username === 'true' || draft.guest_whitelist_enabled === 'true'}
                  onCheckedChange={(v) => handleChange('require_username', v ? 'true' : 'false')}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="require_google_auth"
                dirty={isKeyDirty('require_google_auth')}
                label="Google"
              >
                <GuestAuthModeSelect
                  value={draft.require_google_auth}
                  onChange={(v) => handleChange('require_google_auth', v)}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="require_github_auth"
                dirty={isKeyDirty('require_github_auth')}
                label="GitHub"
              >
                <GuestAuthModeSelect
                  value={draft.require_github_auth}
                  onChange={(v) => handleChange('require_github_auth', v)}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="require_discord_auth"
                dirty={isKeyDirty('require_discord_auth')}
                label="Discord"
              >
                <GuestAuthModeSelect
                  value={draft.require_discord_auth}
                  onChange={(v) => handleChange('require_discord_auth', v)}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="guest_whitelist_enabled"
                dirty={isKeyDirty('guest_whitelist_enabled')}
                label="Invite-only allowlist"
                help="Only guests on the Whitelist tab can queue or vote."
              >
                <Switch
                  checked={draft.guest_whitelist_enabled === 'true'}
                  onCheckedChange={(v) => handleChange('guest_whitelist_enabled', v ? 'true' : 'false')}
                />
              </ConfigItem>
            </ConfigSection>

            <ConfigSection
              id="config-limits"
              title="Limits & cooldowns"
              description="How often guests can request, and what they see when blocked."
            >
              <ConfigItem
                settingKey="fingerprinting_enabled"
                dirty={isKeyDirty('fingerprinting_enabled')}
                label="Track devices & enforce cooldown"
              >
                <Switch
                  checked={draft.fingerprinting_enabled === 'true'}
                  onCheckedChange={(v) => handleChange('fingerprinting_enabled', v ? 'true' : 'false')}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="cooldown_duration"
                dirty={isKeyDirty('cooldown_duration')}
                label="Cooldown (seconds)"
                help="Wait between queue attempts after the free songs run out"
              >
                <NumberInput
                  value={draft.cooldown_duration || '300'}
                  onChange={(e) => handleChange('cooldown_duration', e.target.value)}
                  min="0"
                  className="w-28"
                />
              </ConfigItem>
              <ConfigItem
                settingKey="songs_before_cooldown"
                dirty={isKeyDirty('songs_before_cooldown')}
                label="Songs before cooldown"
                help="How many songs a guest can queue before cooldown starts"
              >
                <NumberInput
                  value={draft.songs_before_cooldown || '1'}
                  onChange={(e) => handleChange('songs_before_cooldown', e.target.value)}
                  min="1"
                  className="w-24"
                />
              </ConfigItem>
              <ConfigItem
                settingKey="rate_limit_redirect_to_admin"
                dirty={isKeyDirty('rate_limit_redirect_to_admin')}
                label="Show “Go to admin” when rate limited"
                help="Rate-limited guests see a button linking to the admin panel URL."
              >
                <Switch
                  checked={draft.rate_limit_redirect_to_admin === 'true'}
                  onCheckedChange={(v) => handleChange('rate_limit_redirect_to_admin', v ? 'true' : 'false')}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="rate_limit_custom_message_enabled"
                dirty={
                  isKeyDirty('rate_limit_custom_message_enabled') ||
                  isKeyDirty('rate_limit_custom_message')
                }
                label="Custom rate-limit message"
                help="Use your own text instead of the default rate-limit error."
                below={
                  draft.rate_limit_custom_message_enabled === 'true' ? (
                    <div className="mt-3 w-full min-w-0 space-y-1">
                      <Input
                        type="text"
                        value={draft.rate_limit_custom_message || ''}
                        onChange={(e) => handleChange('rate_limit_custom_message', e.target.value)}
                        placeholder="Too many requests. Please ask an admin for help."
                        aria-label="Custom message"
                        className="w-full"
                        maxLength={200}
                      />
                      <p className="text-right text-xs text-muted-foreground">
                        {(draft.rate_limit_custom_message || '').length} / 200 characters
                      </p>
                    </div>
                  ) : null
                }
              >
                <Switch
                  checked={draft.rate_limit_custom_message_enabled === 'true'}
                  onCheckedChange={(v) =>
                    handleChange('rate_limit_custom_message_enabled', v ? 'true' : 'false')
                  }
                />
              </ConfigItem>
            </ConfigSection>

            <ConfigSection
              id="config-voting"
              title="Voting"
              description="Guest feedback on tracks already in the queue."
            >
              <ConfigItem
                settingKey="voting_enabled"
                dirty={isKeyDirty('voting_enabled')}
                label="Enable song voting"
                help="Guests can upvote or downvote songs in the SpotiQueue list."
              >
                <Switch
                  checked={draft.voting_enabled === 'true'}
                  onCheckedChange={(v) => handleChange('voting_enabled', v ? 'true' : 'false')}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="voting_downvote_enabled"
                dirty={isKeyDirty('voting_downvote_enabled')}
                label="Allow downvotes"
                help="When off, only upvotes are shown."
              >
                <Switch
                  disabled={draft.voting_enabled !== 'true'}
                  checked={draft.voting_downvote_enabled !== 'false'}
                  onCheckedChange={(v) => handleChange('voting_downvote_enabled', v ? 'true' : 'false')}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="vote_bump_enabled"
                dirty={isKeyDirty('vote_bump_enabled')}
                label="Enable vote bump"
                help="Songs with enough net upvotes move up the SpotiQueue automatically. Reorder waits until net votes reach the first threshold, so two guests voting once may not move a row yet."
              >
                <Switch
                  disabled={draft.voting_enabled !== 'true'}
                  checked={draft.vote_bump_enabled === 'true'}
                  onCheckedChange={(v) => handleChange('vote_bump_enabled', v ? 'true' : 'false')}
                />
              </ConfigItem>
              <div className="border-b py-3 last:border-0">
                <div className="overflow-hidden rounded-xl border border-border/60 bg-muted/5">
                  <div className="min-w-0 divide-y divide-border/50 px-3 sm:px-4 [&>div]:border-b-0 [&>div]:py-2.5 [&>div:first-child]:pt-3 [&>div:last-child]:pb-3">
                    <ConfigItem
                      grouped
                      settingKey="vote_bump_first_threshold"
                      dirty={isKeyDirty('vote_bump_first_threshold')}
                      label="First threshold"
                      help="Net votes needed for the first bump."
                    >
                      <NumberInput
                        value={draft.vote_bump_first_threshold ?? '3'}
                        onChange={(e) => handleChange('vote_bump_first_threshold', e.target.value)}
                        min={String(VOTE_BUMP_FIRST_THRESHOLD_MIN)}
                        max={String(VOTE_BUMP_FIRST_THRESHOLD_MAX)}
                        disabled={draft.voting_enabled !== 'true'}
                        className="w-24"
                      />
                    </ConfigItem>
                    <ConfigItem
                      grouped
                      settingKey="vote_bump_growth"
                      dirty={isKeyDirty('vote_bump_growth')}
                      label="Growth"
                      help="Multiplier for each further bump step."
                    >
                      <NumberInput
                        value={draft.vote_bump_growth ?? '3.3'}
                        onChange={(e) => handleGrowthChange(e.target.value)}
                        onBlur={handleGrowthBlur}
                        min={String(VOTE_BUMP_GROWTH_MIN)}
                        max={String(VOTE_BUMP_GROWTH_MAX)}
                        step="0.1"
                        disabled={draft.voting_enabled !== 'true'}
                        className="w-28"
                      />
                    </ConfigItem>
                    <ConfigItem
                      grouped
                      settingKey="vote_bump_max_steps"
                      dirty={isKeyDirty('vote_bump_max_steps')}
                      label="Max steps"
                      help="Cap on how many places votes can move a song."
                    >
                      <NumberInput
                        value={draft.vote_bump_max_steps ?? '3'}
                        onChange={(e) => handleChange('vote_bump_max_steps', e.target.value)}
                        min={String(VOTE_BUMP_MAX_STEPS_MIN)}
                        max={String(VOTE_BUMP_MAX_STEPS_MAX)}
                        disabled={draft.voting_enabled !== 'true'}
                        className="w-24"
                      />
                    </ConfigItem>
                  </div>
                  {voteBumpPreview.length > 0 && (
                    <div className="border-t border-border/60 bg-muted/10 px-3 py-3 sm:px-4">
                      <VoteBumpPreview rows={voteBumpPreview} embedded />
                    </div>
                  )}
                </div>
              </div>
            </ConfigSection>

            <ConfigSection
              id="config-content"
              title="Content"
              description="What guests are allowed to request."
            >
              <ConfigItem
                settingKey="ban_explicit"
                dirty={isKeyDirty('ban_explicit')}
                label="Ban explicit songs"
                help="Block tracks marked explicit by Spotify."
              >
                <Switch
                  checked={draft.ban_explicit === 'true'}
                  onCheckedChange={(v) => handleChange('ban_explicit', v ? 'true' : 'false')}
                />
              </ConfigItem>
            </ConfigSection>

            <ConfigSection
              id="config-display"
              title="Display"
              description="Big screen look and lyrics timing."
            >
              <ConfigItem
                settingKey="aura_enabled"
                dirty={isKeyDirty('aura_enabled')}
                label="Immersive mode"
                help="Pull colour from album art and glow a halo on the big screen."
              >
                <Switch
                  checked={draft.aura_enabled === 'true'}
                  onCheckedChange={(v) => handleChange('aura_enabled', v ? 'true' : 'false')}
                />
              </ConfigItem>
              <ConfigItem
                settingKey="guest_show_queue_length_estimate"
                dirty={isKeyDirty('guest_show_queue_length_estimate')}
                label="Guest queue length estimate"
                help="Show total SpotiQueue wait time on the guest page."
              >
                <Switch
                  checked={draft.guest_show_queue_length_estimate === 'true'}
                  onCheckedChange={(v) =>
                    handleChange('guest_show_queue_length_estimate', v ? 'true' : 'false')
                  }
                />
              </ConfigItem>
              <ConfigItem
                settingKey="guest_show_song_time_until"
                dirty={isKeyDirty('guest_show_song_time_until')}
                label="Guest time until each song"
                help="Count down until each SpotiQueue row is up on the guest page."
              >
                <Switch
                  checked={draft.guest_show_song_time_until === 'true'}
                  onCheckedChange={(v) =>
                    handleChange('guest_show_song_time_until', v ? 'true' : 'false')
                  }
                />
              </ConfigItem>
              <ConfigItem
                settingKey="bigscreen_show_queue_length_estimate"
                dirty={isKeyDirty('bigscreen_show_queue_length_estimate')}
                label="Bigscreen queue length estimate"
                help="Show total SpotiQueue wait time on the big screen."
              >
                <Switch
                  checked={draft.bigscreen_show_queue_length_estimate === 'true'}
                  onCheckedChange={(v) =>
                    handleChange('bigscreen_show_queue_length_estimate', v ? 'true' : 'false')
                  }
                />
              </ConfigItem>
              <ConfigItem
                settingKey="bigscreen_show_song_time_until"
                dirty={isKeyDirty('bigscreen_show_song_time_until')}
                label="Bigscreen time until each song"
                help="Count down until each SpotiQueue row is up on the big screen."
              >
                <Switch
                  checked={draft.bigscreen_show_song_time_until === 'true'}
                  onCheckedChange={(v) =>
                    handleChange('bigscreen_show_song_time_until', v ? 'true' : 'false')
                  }
                />
              </ConfigItem>
              <ConfigItem
                dirty={isKeyDirty('lyrics_delay_seconds')}
                label="Lyrics delay"
                help="Metronome for big screen (±2.4s). Move right if lyrics are late; left if early."
              >
                <div className="flex w-full max-w-md flex-col gap-2 sm:w-80">
                  <input
                    type="range"
                    min={-LYRICS_DELAY_MAX_TICKS}
                    max={LYRICS_DELAY_MAX_TICKS}
                    step={1}
                    value={lyricsDelaySecondsToTicks(draft.lyrics_delay_seconds)}
                    onChange={(e) => {
                      const seconds = lyricsDelayTicksToSeconds(e.target.value)
                      handleChange('lyrics_delay_seconds', String(seconds))
                    }}
                    className="w-full accent-primary"
                    aria-label="Lyrics delay"
                    list="lyrics-delay-ticks"
                  />
                  <datalist id="lyrics-delay-ticks">
                    <option value="0" label="0" />
                  </datalist>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Slower</span>
                    <span className="font-medium tabular-nums text-foreground">
                      {formatLyricsDelayLabel(draft.lyrics_delay_seconds)}
                    </span>
                    <span>Faster</span>
                  </div>
                </div>
              </ConfigItem>
            </ConfigSection>

          </div>

          <aside className="hidden w-44 shrink-0 lg:block">
            <SectionJumpNav orientation="vertical" onSectionJump={jumpToConfigSection} />
          </aside>
        </div>
        {dirty ? (
          <div
            className="h-[calc(9rem+env(safe-area-inset-bottom,0px))] shrink-0 md:h-[7.5rem]"
            aria-hidden
          />
        ) : null}
      </div>

      {dirty && active && createPortal(
        <footer className="fixed bottom-0 left-0 right-0 z-40 border-t border-border/80 bg-background pb-safe shadow-[0_-8px_24px_rgba(0,0,0,0.12)] dark:shadow-none md:left-52">
          <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">
                {changedKeys.length} unsaved change{changedKeys.length === 1 ? '' : 's'}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {changedKeys.map((k) => CONFIG_LABELS[k] || k).join(' · ')}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={discardAll}
                disabled={saving}
                className="min-h-[44px] px-4 sm:min-h-9"
              >
                Undo
              </Button>
              <Button
                type="button"
                onClick={saveAll}
                disabled={saving}
                className="min-h-[44px] px-5 sm:min-h-9 sm:px-4"
              >
                {saving ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </div>
        </footer>,
        document.getElementById('admin-shell') || document.body
      )}
    </ConfigCollapseContext.Provider>
  )
})

export default Configuration
