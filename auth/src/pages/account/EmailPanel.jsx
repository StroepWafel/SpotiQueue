import usePlatformSettings from '@/lib/usePlatformSettings'
import { SettingsSection } from '@/lib/settingsPanel'
import Panel from '@/components/Panel'
import useSettingsSection from '@/lib/useSettingsSection'
import Field from '@/components/Field'
import SettingsForm from '@/components/SettingsForm'

const KEYS = ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from']

export default function EmailPanel({ readOnly, active = true }) {
  const form = usePlatformSettings(KEYS)
  useSettingsSection('email', { active, ready: form.ready })
  return (
    <Panel
      title="Email"
      description="Optional SMTP server for password reset links. Without it, reset codes are printed to the server logs."
    >
      <SettingsForm form={form} readOnly={readOnly}>
        <SettingsSection id="email-smtp" title="SMTP server">
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <Field label="Host" {...form.field('smtp_host')} />
            <Field label="Port" inputMode="numeric" {...form.field('smtp_port')} />
            <Field label="Username" {...form.field('smtp_user')} />
            <div>
              <Field label="Password" {...form.field('smtp_pass')} />
              {form.saved.smtp_pass_configured ? (
                <button type="button" disabled={form.saving} onClick={() => form.save({ smtp_pass: '' })} className="mt-2 text-sm text-red-600 hover:underline dark:text-red-400">
                  Remove saved password
                </button>
              ) : null}
            </div>
            <Field className="lg:col-span-2" label="From address" {...form.field('smtp_from')} />
          </div>
        </SettingsSection>
      </SettingsForm>
    </Panel>
  )
}
