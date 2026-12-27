import usePlatformSettings from '@/lib/usePlatformSettings'
import { SettingsSection } from '@/lib/settingsPanel'
import Panel from '@/components/Panel'
import Field from '@/components/Field'
import SettingsForm from '@/components/SettingsForm'

const KEYS = ['google_client_id', 'google_client_secret', 'google_redirect_uri', 'github_client_id', 'github_client_secret', 'github_platform_redirect_uri']

function Provider({ form, title, idKey, secretKey, uriKey, defaultUri, uriHint }) {
  return (
    <SettingsSection title={title}>
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <Field label="Client ID" {...form.field(idKey)} />
        <div>
          <Field label="Client secret" {...form.field(secretKey)} />
          {form.saved[`${secretKey}_configured`] ? (
            <button type="button" disabled={form.saving} onClick={() => form.save({ [secretKey]: '' })} className="mt-2 text-sm text-red-600 hover:underline dark:text-red-400">
              Remove saved secret
            </button>
          ) : null}
        </div>
        <Field className="lg:col-span-2" label="Redirect URI override" type="url" placeholder={defaultUri} hint={uriHint} {...form.field(uriKey)} />
      </div>
    </SettingsSection>
  )
}

export default function OAuthPanel({ readOnly }) {
  const form = usePlatformSettings(KEYS)
  const origin = form.runtime?.publicOrigin || window.location.origin
  return (
    <Panel
      title="OAuth apps"
      description="Google and GitHub apps used for guest sign-in. They also let you sign in to this account when the provider email matches yours."
    >
      <SettingsForm form={form} readOnly={readOnly}>
        <Provider
          form={form}
          title="Google"
          idKey="google_client_id"
          secretKey="google_client_secret"
          uriKey="google_redirect_uri"
          defaultUri={`${origin}/api/platform/google/callback`}
          uriHint="Optional. An override applies to both guest and account sign-in."
        />
        <Provider
          form={form}
          title="GitHub"
          idKey="github_client_id"
          secretKey="github_client_secret"
          uriKey="github_platform_redirect_uri"
          defaultUri={`${origin}/api/platform/github/callback`}
          uriHint="Optional. Applies to account sign-in only."
        />
      </SettingsForm>
    </Panel>
  )
}
