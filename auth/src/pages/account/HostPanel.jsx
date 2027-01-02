import usePlatformSettings from '@/lib/usePlatformSettings'
import { SettingsRow, SettingsSection } from '@/lib/settingsPanel'
import Panel from '@/components/Panel'
import useSettingsSection from '@/lib/useSettingsSection'
import Field from '@/components/Field'
import SettingsForm from '@/components/SettingsForm'

const KEYS = ['log_level', 'session_remember_days', 'spotify_account_redirect_uri']

export default function HostPanel({ readOnly, active = true }) {
  const form = usePlatformSettings(KEYS)
  useSettingsSection('host', { active, ready: form.ready })
  const rt = form.runtime
  const log = form.field('log_level')
  const rows = rt
    ? [
        ['PUBLIC_ORIGIN', rt.publicOrigin],
        ['PORT', rt.port],
        ['NODE_ENV', rt.nodeEnv],
        ['DATABASE_URL', rt.databaseConfigured ? 'Set' : 'Missing'],
        ['SESSION_SECRET', rt.sessionSecretConfigured ? 'Set' : 'Missing'],
        ['ENCRYPTION_KEY', rt.encryptionKeyConfigured ? 'Set' : 'Missing']
      ]
    : []
  return (
    <Panel title="Host" description="Environment settings for this SpotiQueue install. Values saved here override the matching .env variables.">
      <SettingsForm form={form} readOnly={readOnly}>
        <SettingsSection id="host-server" title="Server" description="Overrides LOG_LEVEL, SESSION_REMEMBER_DAYS and SPOTIFY_ACCOUNT_REDIRECT_URI.">
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <div>
              <label htmlFor="log-level" className="mb-1.5 block text-sm font-medium text-foreground">Log level</label>
              <select id="log-level" className="field-input" value={log.value} onChange={log.onChange}>
                <option value="">Default ({form.saved.log_level_default || 'info'})</option>
                {['debug', 'info', 'warn', 'error'].map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              <p className="mt-1.5 text-xs text-muted-foreground">Password reset codes are always printed.</p>
            </div>
            <Field label="Remembered device lifetime in days" inputMode="numeric" hint="Leave empty to use the default." {...form.field('session_remember_days')} />
            <Field
              className="lg:col-span-2"
              label="Spotify redirect URI override"
              type="url"
              placeholder={rt?.spotifyRedirectUri}
              hint="Leave empty to build it from the public origin. Use an HTTPS address, or HTTP on 127.0.0.1."
              {...form.field('spotify_account_redirect_uri')}
            />
          </div>
        </SettingsSection>
        <SettingsSection id="host-startup" title="Startup environment" description="Set in .env or your container. Restart SpotiQueue after changing these.">
          {rows.map(([label, value]) => (
            <SettingsRow key={label} label={<code className="break-all font-mono text-sm text-foreground">{label}</code>}>
              <span className="max-w-[45vw] break-all text-right text-sm text-muted-foreground">{value}</span>
            </SettingsRow>
          ))}
        </SettingsSection>
      </SettingsForm>
    </Panel>
  )
}
