import usePlatformSettings from '@/lib/usePlatformSettings'
import { SettingsSection } from '@/lib/settingsPanel'
import Panel from '@/components/Panel'
import useSettingsSection from '@/lib/useSettingsSection'
import Field from '@/components/Field'
import SettingsForm from '@/components/SettingsForm'
import RedirectUriField from '@/components/SpotifyRedirectUriField'

const KEYS = ['google', 'github', 'discord'].flatMap((p) => [`${p}_client_id`, `${p}_client_secret`, `${p}_redirect_uri`])

function Provider({ form, provider, title, hint }) {
  const secretKey = `${provider}_client_secret`
  return (
    <SettingsSection id={`oauth-${provider}`} title={title}>
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <RedirectUriField
          className="lg:col-span-2"
          redirectUri={form.runtime?.oauthRedirectUris?.[provider]}
          label={`${title} Redirect URI`}
          hint={hint}
        />
        <Field
          className="lg:col-span-2"
          label="Redirect URI override"
          hint="Leave blank to use the default callback for this install."
          placeholder="Default callback"
          {...form.field(`${provider}_redirect_uri`)}
        />
        <Field label="Client ID" {...form.field(`${provider}_client_id`)} />
        <div>
          <Field label="Client secret" {...form.field(secretKey)} />
          {form.saved[`${secretKey}_configured`] ? (
            <button type="button" disabled={form.saving} onClick={() => form.save({ [secretKey]: '' })} className="mt-2 text-sm text-red-600 hover:underline dark:text-red-400">
              Remove saved secret
            </button>
          ) : null}
        </div>
      </div>
    </SettingsSection>
  )
}

export default function OAuthPanel({ readOnly, active = true }) {
  const form = usePlatformSettings(KEYS)
  useSettingsSection('oauth', { active, ready: form.ready })
  return (
    <Panel
      title="OAuth apps"
      description="Google, GitHub and Discord apps used for guest sign-in. Google and GitHub can also sign you in once you link them under Linked services. Each provider uses one redirect URI for every queue."
    >
      <SettingsForm form={form} readOnly={readOnly}>
        <Provider
          form={form}
          provider="google"
          title="Google"
          hint="Add this exact address to the authorized redirect URIs of your Google OAuth client."
        />
        <Provider
          form={form}
          provider="github"
          title="GitHub"
          hint="Set this exact address as the authorization callback URL of your GitHub OAuth app."
        />
        <Provider
          form={form}
          provider="discord"
          title="Discord"
          hint="Add this exact address to the redirects of your Discord application. Discord is for guest sign-in only."
        />
      </SettingsForm>
    </Panel>
  )
}
