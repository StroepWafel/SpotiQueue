import { useState, useEffect, useCallback } from 'react'
import axios from '@/lib/api'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Switch } from './ui/switch'
import ColorPicker from './ui/color-picker'
import ConfirmDialog from './ConfirmDialog'
import { Moon, Sun, Plus, Trash2, Lock } from 'lucide-react'
import { useUrlSectionScroll } from '@/lib/useUrlSection'
import {
  THEME_MODES,
  THEME_COLOR_FIELDS,
  BUILT_IN_THEMES,
  DEFAULT_COLORS,
  builtInThemeById,
  parseCustomThemes,
  newCustomThemeId,
  newCustomThemeName
} from '@shared/queueThemes.js'

function Swatches({ colors, mode = 'dark' }) {
  const palette = colors?.[mode] || colors || {}
  return (
    <span className="flex -space-x-1" aria-hidden="true">
      {[palette.primary, palette.background, palette.border].map((hex, i) => (
        <span
          key={i}
          className="h-4 w-4 rounded-full border border-black/20"
          style={{ backgroundColor: hex || 'transparent' }}
        />
      ))}
    </span>
  )
}

function ColorField({ field, value, disabled, onChange }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-border/60 px-3 py-2.5">
      <span className="text-sm font-medium">{field.label}</span>
      <ColorPicker
        value={value}
        disabled={disabled}
        onChange={(hex) => onChange(field.key, hex)}
      />
    </div>
  )
}

const SECTIONS = ['themes', 'palette']
const EMPTY_STATE = { enabled: false, active: 'spotiqueue', customs: [] }

export default function Theming({ active = true }) {
  const [saved, setSaved] = useState(EMPTY_STATE)
  const [draft, setDraft] = useState(EMPTY_STATE)
  const [mode, setMode] = useState('dark')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)
  const [messageType, setMessageType] = useState('success')
  const [confirmDelete, setConfirmDelete] = useState(null)

  useUrlSectionScroll(SECTIONS, { prefix: 'theme-', ready: !loading, active })

  useEffect(() => {
    let cancelled = false
    axios.get('/api/config')
      .then((res) => {
        if (cancelled) return
        const config = res.data.config || {}
        const next = {
          enabled: config.theme_enabled === 'true',
          active: config.active_theme || 'spotiqueue',
          customs: parseCustomThemes(config.custom_themes)
        }
        setSaved(next)
        setDraft(next)
      })
      .catch(() => {
        if (cancelled) return
        setMessage('Failed to load theme')
        setMessageType('error')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [])

  const dirty =
    draft.enabled !== saved.enabled ||
    draft.active !== saved.active ||
    JSON.stringify(draft.customs) !== JSON.stringify(saved.customs)

  const activeBuiltIn = builtInThemeById(draft.active)
  const activeCustom = draft.customs.find((t) => t.id === draft.active) || null
  const activeColors = activeBuiltIn ? activeBuiltIn.colors : activeCustom ? activeCustom.colors : DEFAULT_COLORS

  const selectTheme = (id) => {
    if (saving) return
    setDraft((prev) => ({ ...prev, active: id }))
  }

  const addTheme = () => {
    if (saving) return
    const id = newCustomThemeId()
    const name = newCustomThemeName(draft.customs)
    setDraft((prev) => ({
      ...prev,
      active: id,
      customs: [...prev.customs, { id, name, colors: { ...DEFAULT_COLORS } }]
    }))
  }

  const requestDelete = (id) => {
    if (saving) return
    setConfirmDelete(id)
  }

  const deleteThemeNow = (id) => {
    setDraft((prev) => ({
      ...prev,
      active: prev.active === id ? 'spotiqueue' : prev.active,
      customs: prev.customs.filter((t) => t.id !== id)
    }))
  }

  const confirmDeleteTheme = () => {
    const id = confirmDelete
    setConfirmDelete(null)
    if (!id) return
    deleteThemeNow(id)
  }

  const renameTheme = (id, name) => {
    setDraft((prev) => ({
      ...prev,
      customs: prev.customs.map((t) => (t.id === id ? { ...t, name } : t))
    }))
  }

  const setColor = useCallback((key, value) => {
    setDraft((prev) => ({
      ...prev,
      customs: prev.customs.map((t) =>
        t.id === prev.active
          ? { ...t, colors: { ...t.colors, [mode]: { ...t.colors[mode], [key]: value } } }
          : t
      )
    }))
  }, [mode])

  const save = async () => {
    if (saving) return
    setSaving(true)
    setMessage(null)
    try {
      const res = await axios.put('/api/config', {
        theme_enabled: draft.enabled ? 'true' : 'false',
        active_theme: draft.active,
        custom_themes: JSON.stringify(draft.customs)
      })
      const config = res.data.config || {}
      const next = {
        enabled: config.theme_enabled === 'true',
        active: config.active_theme || 'spotiqueue',
        customs: parseCustomThemes(config.custom_themes)
      }
      setSaved(next)
      setDraft(next)
      setMessage('Theme saved')
      setMessageType('success')
      setTimeout(() => setMessage(null), 3000)
    } catch (err) {
      setMessage(err.response?.data?.error || 'Failed to save theme')
      setMessageType('error')
      setTimeout(() => setMessage(null), 4000)
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <p className="py-12 text-center text-muted-foreground">
        Loading theme…
      </p>
    )
  }

  const themeRow = (id, name, colors, deletable) => (
    <div
      key={id}
      className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
        draft.active === id
          ? 'border-primary bg-primary/10'
          : 'border-border hover:bg-accent'
      }`}
    >
      <button
        type="button"
        onClick={() => selectTheme(id)}
        aria-pressed={draft.active === id}
        disabled={saving}
        className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-not-allowed"
      >
        <Swatches colors={colors} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{name}</span>
          {!deletable && (
            <span className="block text-xs text-muted-foreground">Built in</span>
          )}
        </span>
      </button>
      {deletable ? (
        <button
          type="button"
          onClick={(e) => (e.shiftKey ? deleteThemeNow(id) : requestDelete(id))}
          disabled={saving}
          aria-label={`Delete ${name} (hold Shift to skip confirm)`}
          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      ) : (
        <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />
      )}
    </div>
  )

  return (
    <div className="panel-enter w-full">
      <div className="mb-6">
        <h2 className="font-display text-2xl font-semibold tracking-tight">Theme</h2>
        <p className="text-sm text-muted-foreground">
          Pick a built-in theme or make your own for this queue's guest pages. Themes are exclusive per queue.
        </p>
      </div>

      <div className="space-y-6">
        {message && (
          <p
            className={`rounded-lg border px-4 py-3 text-sm ${
              messageType === 'success'
                ? 'border-primary/30 bg-primary/10 text-foreground'
                : 'border-destructive/30 bg-destructive/10 text-destructive'
            }`}
            role={messageType === 'success' ? 'status' : 'alert'}
          >
            {message}
          </p>
        )}

        <Card>
          <CardContent className="pt-6">
            <h3 className="text-lg font-semibold">Queue theme</h3>
            <p className="text-sm text-muted-foreground">
              Applies the selected theme to the guest queue, songs pages, and the TV
              display. The TV display has its own light/dark switch in the footer.
            </p>
            <div className="mt-4 flex items-center justify-between gap-4 rounded-lg border border-border/60 px-3 py-2.5">
              <div>
                <span className="block text-sm font-medium">Enable queue theme</span>
                <span className="text-xs text-muted-foreground">
                  Turn off to show the default look without losing your themes.
                </span>
              </div>
              <Switch
                disabled={saving}
                checked={draft.enabled}
                onCheckedChange={(v) => setDraft((prev) => ({ ...prev, enabled: v }))}
                aria-label="Enable queue theme"
              />
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-6 xl:grid-cols-[22rem_minmax(0,1fr)]">
          <Card id="theme-themes" className="scroll-mt-4">
            <CardContent className="pt-6">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-semibold">Themes</h3>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={saving || draft.customs.length >= 20}
                  onClick={addTheme}
                  className="gap-1.5"
                >
                  <Plus className="h-4 w-4" />
                  Add theme
                </Button>
              </div>
              <div className="mt-4 max-h-[60vh] space-y-2 overflow-y-auto pr-1">
                {BUILT_IN_THEMES.map((theme) => themeRow(theme.id, theme.name, theme.colors, false))}
                {draft.customs.map((theme) => themeRow(theme.id, theme.name, theme.colors, true))}
              </div>
            </CardContent>
          </Card>

          <Card id="theme-palette" className="scroll-mt-4">
            <CardContent className="pt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-lg font-semibold">
                    {activeCustom ? activeCustom.name : activeBuiltIn ? activeBuiltIn.name : 'Theme'}
                  </h3>
{activeBuiltIn ? (
                      <p className="text-sm text-muted-foreground">
                        Built-in theme. Add a theme to make your own colours.
                      </p>
                    ) : (
                    <p className="text-sm text-muted-foreground">
                      Your theme. Name it and set colours for light and dark mode.
                    </p>
                  )}
                </div>
                <div className="inline-flex rounded-lg border border-border p-0.5" role="group" aria-label="Palette mode">
                  {THEME_MODES.map((m) => {
                    const active = mode === m
                    const Icon = m === 'dark' ? Moon : Sun
                    return (
                      <button
                        type="button"
                        key={m}
                        onClick={() => setMode(m)}
                        aria-pressed={active}
                        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium capitalize transition-colors ${
                          active
                            ? 'bg-accent text-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        {m}
                      </button>
                    )
                  })}
                </div>
              </div>

              {activeCustom && (
                <div className="mt-5 max-w-md">
                  <label htmlFor="theme-name" className="block text-sm font-medium">Theme name</label>
                  <Input
                    id="theme-name"
                    value={activeCustom.name}
                    maxLength={40}
                    disabled={saving}
                    onChange={(e) => renameTheme(activeCustom.id, e.target.value)}
                    className="mt-1.5"
                  />
                  {!activeCustom.name.trim() && (
                    <p className="mt-1 text-xs text-destructive">Theme name cannot be empty.</p>
                  )}
                </div>
              )}

              <div className="mt-5 space-y-2">
                {THEME_COLOR_FIELDS.map((field) => (
                  <ColorField
                    key={field.key}
                    field={field}
                    value={activeColors[mode][field.key] || DEFAULT_COLORS[mode][field.key]}
                    disabled={saving || !activeCustom}
                    onChange={setColor}
                  />
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Button
            type="button"
            disabled={saving || !dirty || (activeCustom != null && !activeCustom.name.trim())}
            onClick={save}
          >
            {saving ? 'Saving…' : 'Save theme'}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Delete theme?"
        body={
          draft.customs.find((t) => t.id === confirmDelete)?.name
            ? `Delete "${draft.customs.find((t) => t.id === confirmDelete).name}"?`
            : 'Delete this theme?'
        }
        confirmLabel="Delete theme"
        danger
        shiftHint
        onConfirm={confirmDeleteTheme}
        onClose={() => setConfirmDelete(null)}
      />
    </div>
  )
}
