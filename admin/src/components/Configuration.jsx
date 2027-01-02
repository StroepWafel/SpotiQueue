import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import axios from '@/lib/api'
import { cn } from '@/lib/utils'
import { useDialog } from './DialogProvider'
import PageHeader from './PageHeader'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Switch } from './ui/switch'
import { NumberInput } from './ui/number-input'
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

const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'

const toggle = (key, label, help, defaultOn = false) => ({ key, label, help, type: 'toggle', fallback: defaultOn ? 'true' : 'false' })
const number = (key, label, help, fallback, min) => ({ key, label, help, type: 'number', fallback, min })
const mode = (key, label) => ({ key, label, type: 'mode', fallback: 'off' })
const text = (key, label, help, placeholder) => ({ key, label, help, type: 'text', fallback: '', placeholder })

const SECTIONS = [
  {
    id: 'config-queue',
    title: 'Queue',
    description: 'Whether guests can request songs, and how they submit them.',
    items: [
      toggle('queueing_enabled', 'Enable queueing', 'When disabled, all queue requests and search are blocked.', true),
      toggle('prequeue_enabled', 'Require approval (prequeue)', 'Queue requests must be approved in the Prequeue tab before they reach Spotify.'),
      toggle('search_ui_enabled', 'Enable search', 'Guests can search Spotify for a song.'),
      toggle('url_input_enabled', 'Enable Spotify URL paste', 'Guests can paste a Spotify track link.')
    ]
  },
  {
    id: 'config-guests',
    title: 'Guests',
    description: 'Display name, OAuth sign-in, and invite-only access. For each provider, Off skips it, Required means every guest must link it, and One of adds it to a group where the guest links at least one member after all Required providers are done.',
    items: [
      toggle('require_username', 'Require display name', 'Ask for a name after sign-in rules are satisfied.'),
      mode('require_google_auth', 'Google'),
      mode('require_github_auth', 'GitHub'),
      mode('require_discord_auth', 'Discord'),
      toggle('guest_whitelist_enabled', 'Invite-only allowlist', 'Only guests on the Whitelist tab can queue or vote.')
    ]
  },
  {
    id: 'config-limits',
    title: 'Limits',
    description: 'Cooldowns, undo and rate-limit messages.',
    items: [
      toggle('fingerprinting_enabled', 'Enable fingerprinting and cooldown', 'Track each device so cooldowns apply.'),
      number('cooldown_duration', 'Cooldown duration (seconds)', 'Time between queue attempts.', '300', 0),
      number('songs_before_cooldown', 'Songs before cooldown', 'Songs a guest can queue before cooldown starts.', '1', 1),
      toggle('queue_undo_enabled', 'Undo requests', 'Guests can undo their own recent queue requests.'),
      number('queue_undo_max_songs', 'Max songs back', 'How many of a guest\'s own recent requests can be undone.', '1', 1),
      toggle('rate_limit_redirect_to_admin', 'Show "Go to Admin" when rate limited', 'Rate-limited guests see a button linking to the admin panel URL.'),
      toggle('rate_limit_custom_message_enabled', 'Show custom rate-limit message', 'Use your own text instead of the default rate-limit error.'),
      text('rate_limit_custom_message', 'Custom rate-limit message', 'Shown to rate-limited guests when the custom message is on.', 'Too many requests. Please ask an admin for help.')
    ]
  },
  {
    id: 'config-voting',
    title: 'Voting',
    description: 'Let guests vote on tracks in the queue.',
    items: [
      toggle('voting_enabled', 'Enable song voting', 'Guests can upvote or downvote songs in the SpotiQueue list.'),
      { ...toggle('voting_downvote_enabled', 'Allow downvotes', 'When off, only upvotes are shown.', true), needs: 'voting_enabled' },
      { ...toggle('vote_bump_enabled', 'Enable vote bump', 'Songs with enough net upvotes move up the SpotiQueue automatically. Reorder waits until net votes reach the first threshold, so two guests voting once may not move a row yet.'), needs: 'voting_enabled' },
      { ...number('vote_bump_first_threshold', 'First threshold', 'Net votes needed for the first bump.', '3', VOTE_BUMP_FIRST_THRESHOLD_MIN), max: VOTE_BUMP_FIRST_THRESHOLD_MAX, needs: 'voting_enabled', group: 'bump' },
      { ...number('vote_bump_growth', 'Growth', 'Multiplier for each further bump step.', '3.3', VOTE_BUMP_GROWTH_MIN), max: VOTE_BUMP_GROWTH_MAX, step: '0.1', needs: 'voting_enabled', group: 'bump' },
      { ...number('vote_bump_max_steps', 'Max steps', 'Cap on how many places votes can move a song.', '3', VOTE_BUMP_MAX_STEPS_MIN), max: VOTE_BUMP_MAX_STEPS_MAX, needs: 'voting_enabled', group: 'bump' }
    ]
  },
  {
    id: 'config-songs',
    title: 'Songs',
    description: 'Content filtering and song lists.',
    items: [
      toggle('ban_explicit', 'Ban explicit songs', 'Block songs marked explicit by Spotify.'),
      toggle('song_whitelist_enabled', 'Enforce song whitelist'),
      toggle('song_blacklist_enabled', 'Enforce song blacklist', undefined, true),
      toggle('song_lists_visible', 'Show song lists on the guest queue'),
      toggle('song_requests_enabled', 'Allow guests to request allow-list songs')
    ]
  },
  {
    id: 'config-display',
    title: 'Display and URLs',
    description: 'Display mode and the public addresses for this queue.',
    items: [
      toggle('aura_enabled', 'Enable album aura', 'Show a glow from the album art on display mode.'),
      toggle('guest_show_queue_length_estimate', 'Guest queue length estimate', 'Show total SpotiQueue wait time on the guest page.'),
      toggle('guest_show_song_time_until', 'Guest time until each song', 'Count down until each SpotiQueue row is up on the guest page.'),
      toggle('bigscreen_show_queue_length_estimate', 'Bigscreen queue length estimate', 'Show total SpotiQueue wait time on the big screen.'),
      toggle('bigscreen_show_song_time_until', 'Bigscreen time until each song', 'Count down until each SpotiQueue row is up on the big screen.'),
      text('queue_url', 'Queue URL', "Used in QR codes. Leave empty to use this queue's address on your public origin.", 'https://queue.example.com'),
      text('admin_panel_url', 'Admin panel redirect URL', "Full URL for 'Go to Admin Panel' after Spotify sign-in.", 'https://admin.url.com')
    ]
  },
  { id: 'config-security', title: 'Security', description: 'How you sign in to this queue.', items: [] },
  { id: 'config-danger', title: 'Danger zone', description: 'Permanent actions for this queue.', items: [], danger: true }
]

const ITEMS = SECTIONS.flatMap((section) => section.items)

function valueOf(source, item) {
  const value = source[item.key]
  if (item.type === 'mode') return canonicalGuestAuthMode(value)
  if (item.type === 'toggle') {
    if (item.fallback === 'true') return value === 'false' ? 'false' : 'true'
    return value === 'true' ? 'true' : 'false'
  }
  return value == null || value === '' ? item.fallback : String(value)
}

function ConfigItem({ item, value, dirty, onChange, onBlur, onSave, saving, disabled }) {
  const id = `setting-${item.key}`
  const saveButton = dirty ? (
    <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onSave} aria-label={`Save ${item.label}`}>
      Save
    </Button>
  ) : null

  return (
    <div className={cn('border-b border-border py-3 last:border-0', dirty && '-mx-2 rounded-md border-transparent bg-primary/5 px-2 ring-1 ring-primary/20')}>
      <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap sm:gap-4">
        <div className="min-w-0 flex-1 basis-40">
          <label htmlFor={id} className="block font-medium leading-snug text-foreground">{item.label}</label>
          {item.help && <p id={`${id}-help`} className="mt-1 text-xs text-muted-foreground">{item.help}</p>}
        </div>
        <div className="ml-auto flex shrink-0 items-center justify-end gap-2">
          {saveButton}
          {item.type === 'toggle' && (
            <Switch id={id} disabled={disabled} aria-describedby={item.help ? `${id}-help` : undefined} checked={value === 'true'} onCheckedChange={(on) => onChange(on ? 'true' : 'false')} />
          )}
          {item.type === 'mode' && <GuestAuthModeSelect id={id} label={item.label} value={value} onChange={onChange} />}
          {item.type === 'number' && (
            <NumberInput id={id} aria-describedby={item.help ? `${id}-help` : undefined} value={value} min={item.min} max={item.max} step={item.step} disabled={disabled} onBlur={onBlur} onChange={(e) => onChange(e.target.value)} className={item.step ? 'w-28' : 'w-24'} />
          )}
        </div>
      </div>
      {item.type === 'text' && (
        <Input id={id} type="text" aria-describedby={item.help ? `${id}-help` : undefined} value={value} placeholder={item.placeholder} onChange={(e) => onChange(e.target.value)} className="mt-2" />
      )}
    </div>
  )
}

function ConfigSection({ section, open, onToggle, children }) {
  const { id, title, description, danger } = section
  return (
    <Card id={id} className={cn('scroll-mt-4 overflow-hidden', open && !danger && 'border-primary/25', danger && 'border-destructive')}>
      <h3>
        <button
          type="button"
          id={`${id}-heading`}
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={onToggle}
          data-no-press
          className={cn(
            'flex w-full items-center gap-3 border-b bg-muted/40 px-4 py-3 text-left transition-colors duration-200 ease-out hover:bg-muted/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            open ? 'border-border/60' : 'border-transparent',
            danger && 'bg-destructive/5 hover:bg-destructive/10'
          )}
        >
          <span className="min-w-0 flex-1">
            <span className={cn('block font-display font-semibold text-foreground', danger && 'text-red-600 dark:text-red-400')}>{title}</span>
            <span className="mt-0.5 block font-body text-xs leading-snug text-muted-foreground">{description}</span>
          </span>
          <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-out', open && 'rotate-180')} aria-hidden />
        </button>
      </h3>
      <div className={cn('config-section-collapse grid transition-[grid-template-rows] duration-200 ease-out', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <div className={cn('min-h-0 overflow-hidden', !open && 'invisible')}>
          <CardContent id={`${id}-panel`} role="region" aria-labelledby={`${id}-heading`} className="px-4 pb-4 pt-3">
            {children}
          </CardContent>
        </div>
      </div>
    </Card>
  )
}

function JumpNav({ onJump }) {
  const sentinelRef = useRef(null)
  const [stuck, setStuck] = useState(false)

  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return undefined
    const observer = new IntersectionObserver(([entry]) => setStuck(!entry.isIntersecting), {
      root: el.closest('main'),
      rootMargin: '-12px 0px 0px 0px'
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <aside className="hidden w-44 shrink-0 lg:block">
      <div ref={sentinelRef} className="h-px w-full" aria-hidden />
      <nav
        aria-label="Jump to configuration section"
        className={cn(
          'sticky top-3 rounded-2xl border p-3 transition-[box-shadow,background-color,border-color] duration-200',
          stuck ? 'border-border/80 bg-background/95 shadow-lg backdrop-blur-md dark:shadow-none' : 'border-transparent'
        )}
      >
        <p className="mb-2 px-2.5 text-xs font-medium text-muted-foreground">Jump to</p>
        <ul className="flex flex-col gap-0.5">
          {SECTIONS.map((section) => (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => onJump(section.id)}
                className={cn(
                  'w-full rounded-md px-2.5 py-1.5 text-left text-sm',
                  section.danger ? 'text-red-600 hover:bg-destructive/10 dark:text-red-400' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                )}
              >
                {section.title}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  )
}

function Configuration() {
  const dialog = useDialog()
  const [saved, setSaved] = useState({})
  const [draft, setDraft] = useState({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)
  const [closed, setClosed] = useState({})
  const messageTimer = useRef(null)

  const loadConfig = async () => {
    setLoading(true)
    setLoadError(false)
    try {
      const res = await axios.get('/api/config')
      const next = normalizeVoteBumpDraft(res.data.config)
      setSaved(next)
      setDraft(next)
    } catch (e) {
      console.error(e)
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadConfig()
    return () => clearTimeout(messageTimer.current)
  }, [])

  const flash = (textValue, type = 'success') => {
    clearTimeout(messageTimer.current)
    setMessage({ text: textValue, type })
    messageTimer.current = setTimeout(() => setMessage(null), 4000)
  }

  const changed = ITEMS.filter((item) => valueOf(saved, item) !== valueOf(draft, item))
  const dirtyKeys = new Set(changed.map((item) => item.key))

  const saveOne = async (item) => {
    const value = valueOf(draft, item)
    setSaving(true)
    try {
      await axios.put(`/api/config/${item.key}`, { value })
      setSaved((prev) => ({ ...prev, [item.key]: value, ...(item.key === 'guest_whitelist_enabled' && value === 'true' ? { require_username: 'true' } : {}) }))
      flash('Configuration updated.')
    } catch (e) {
      dialog.alert('Could not save this setting', e.response?.data?.error || 'Try again in a moment.')
    } finally {
      setSaving(false)
    }
  }

  const saveAll = async () => {
    setSaving(true)
    try {
      const updates = Object.fromEntries(
        Object.entries(draft).filter(([k, v]) => v != null && k !== 'admin_password_configured')
      )
      for (const item of changed) updates[item.key] = valueOf(draft, item)
      const res = await axios.put('/api/config', updates)
      const next = normalizeVoteBumpDraft(res.data.config || draft)
      setSaved(next)
      setDraft(next)
      flash('Configuration updated.')
    } catch (e) {
      flash(e.response?.data?.error || 'Failed to save configuration', 'error')
    } finally {
      setSaving(false)
    }
  }

  const resetAll = async () => {
    if (!(await dialog.confirm({ title: 'Reset all data?', body: 'This permanently deletes every device, statistic and banned track for this queue.', confirmLabel: 'Reset all data', danger: true, requireText: 'reset' }))) return
    try {
      await axios.post('/api/admin/reset-all-data')
      flash('All data has been reset.')
    } catch (e) {
      dialog.alert('Could not reset data', e.response?.data?.error || e.message)
    }
  }

  const jump = (id) => {
    setClosed((prev) => ({ ...prev, [id]: false }))
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }

  if (loading) return <Card><CardContent className="py-12 text-center text-muted-foreground">Loading configuration...</CardContent></Card>
  if (loadError) {
    return (
      <Card>
        <CardContent className="space-y-4 py-12 text-center">
          <p role="alert" className="text-sm text-muted-foreground">Could not load configuration.</p>
          <Button variant="outline" onClick={loadConfig}>Try again</Button>
        </CardContent>
      </Card>
    )
  }

  const renderItem = (item) => {
    const growth = item.key === 'vote_bump_growth'
    const forcedName = item.key === 'require_username' && draft.guest_whitelist_enabled === 'true'
    let value = item.type === 'toggle' ? valueOf(draft, item) : (draft[item.key] ?? item.fallback)
    if (forcedName) value = 'true'
    return (
      <ConfigItem
        key={item.key}
        item={forcedName ? { ...item, help: 'Always on while invite-only allowlist is enabled.' } : item}
        value={value}
        dirty={dirtyKeys.has(item.key)}
        saving={saving}
        disabled={forcedName || (!!item.needs && draft[item.needs] !== 'true')}
        onChange={(next) => setDraft((prev) => ({
          ...prev,
          [item.key]: growth ? normalizeGrowthInput(next) : next,
          ...(item.key === 'guest_whitelist_enabled' && next === 'true' ? { require_username: 'true' } : {})
        }))}
        onBlur={growth ? () => setDraft((prev) => ({ ...prev, vote_bump_growth: formatGrowthValue(prev.vote_bump_growth) })) : undefined}
        onSave={() => saveOne(item)}
      />
    )
  }

  return (
    <div className="w-full space-y-6">
      <div>
        <PageHeader title="Configuration" description="Queue rules and guest experience. Changes are not saved automatically." />
        <nav aria-label="Jump to configuration section" className="mt-4 flex flex-wrap gap-2 lg:hidden">
          {SECTIONS.map((section) => (
            <button
              key={section.id}
              type="button"
              onClick={() => jump(section.id)}
              className={cn(
                'min-h-9 rounded-md border px-2.5 py-1 text-xs font-medium',
                section.danger
                  ? 'border-destructive/40 text-red-600 hover:bg-destructive/10 dark:text-red-400'
                  : 'border-border/80 text-muted-foreground hover:bg-accent hover:text-foreground'
              )}
            >
              {section.title}
            </button>
          ))}
        </nav>
      </div>

      {message && createPortal(
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={cn(
            'config-toast fixed left-4 right-4 top-4 z-[80] mx-auto max-w-md rounded-lg border bg-card px-4 py-3 text-sm shadow-lg md:left-[calc(13rem+1rem)]',
            message.type === 'success' ? 'border-primary/40 text-foreground' : 'border-destructive/40 text-red-700 dark:text-red-300'
          )}
        >
          {message.text}
        </div>,
        document.body
      )}

      <div className="flex gap-6 xl:gap-8">
        <div className="min-w-0 flex-1 space-y-6">
          {SECTIONS.map((section) => (
            <ConfigSection
              key={section.id}
              section={section}
              open={!closed[section.id]}
              onToggle={() => setClosed((prev) => ({ ...prev, [section.id]: !prev[section.id] }))}
            >
              {section.items.filter((item) => !item.group).map(renderItem)}
              {section.id === 'config-voting' && (
                <div className="border-b py-3 last:border-0">
                  <div className="overflow-hidden rounded-xl border border-border/60 bg-muted/5">
                    <div className="min-w-0 divide-y divide-border/50 px-3 sm:px-4 [&>div]:border-b-0 [&>div]:py-2.5 [&>div:first-child]:pt-3 [&>div:last-child]:pb-3">
                      {section.items.filter((item) => item.group === 'bump').map(renderItem)}
                    </div>
                    <div className="border-t border-border/60 bg-muted/10 px-3 py-3 sm:px-4">
                      <VoteBumpPreview rows={buildVoteBumpPreviewFromDraft(draft)} embedded />
                    </div>
                  </div>
                </div>
              )}
              {section.id === 'config-security' && (
                <p className="py-3 text-sm text-muted-foreground">
                  {isDemoMode ? (
                    <>Admin password is fixed to <strong>demo</strong> in this demo. Password and secret settings are not stored or exposed.</>
                  ) : (
                    <>This queue uses your account sign-in. Change your password or 2FA in{' '}<a href="/account/settings?p=security" className="admin-link">account security settings</a>.</>
                  )}
                </p>
              )}
              {section.danger && (
                <div className="flex flex-wrap items-start justify-between gap-4 py-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="mb-1 font-medium">Reset all data</p>
                    <p className="text-sm text-muted-foreground">Permanently delete all devices, statistics and banned tracks. Configuration is kept. This cannot be undone.</p>
                  </div>
                  <Button variant="destructive" onClick={resetAll}>Reset all data</Button>
                </div>
              )}
            </ConfigSection>
          ))}
        </div>
        <JumpNav onJump={jump} />
      </div>

      {changed.length > 0 && (
        <>
          <div className="h-24" aria-hidden />
          {createPortal(
            <footer className="fixed bottom-0 left-0 right-0 z-40 border-t border-border/80 bg-background pb-safe shadow-[0_-8px_24px_rgba(0,0,0,0.12)] dark:shadow-none md:left-52">
              <div className="flex items-center justify-between gap-3 px-4 pt-3 sm:px-6">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">
                    {changed.length} unsaved change{changed.length === 1 ? '' : 's'}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">{changed.map((item) => item.label).join(' · ')}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button type="button" variant="outline" onClick={() => setDraft(saved)} disabled={saving} className="min-h-[44px] px-4 sm:min-h-9">Undo</Button>
                  <Button type="button" onClick={saveAll} disabled={saving} className="min-h-[44px] px-5 sm:min-h-9 sm:px-4">{saving ? 'Saving…' : 'Save'}</Button>
                </div>
              </div>
            </footer>,
            document.body
          )}
        </>
      )}
    </div>
  )
}

export default Configuration
