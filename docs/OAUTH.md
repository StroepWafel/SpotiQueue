# OAuth

Each provider has one redirect URI on `{origin}`, your `PUBLIC_ORIGIN`. Register it exactly, including scheme, host and path.

## Redirect URIs and scopes

| Provider | Redirect URI | Scopes |
|----------|--------------|--------|
| Spotify | `{origin}/api/platform/account/spotify/callback` | `user-read-playback-state user-modify-playback-state user-read-currently-playing` |
| Google | `{origin}/api/oauth/google/callback` | `openid email profile` |
| GitHub | `{origin}/api/oauth/github/callback` | `read:user user:email` |
| Discord | `{origin}/api/oauth/discord/callback` | `identify` |

## Flows

| Flow | Start | Returns to |
|------|-------|------------|
| Connect Spotify to a queue | `GET /{slug}/api/auth/authorize` or `GET /api/platform/instances/{slug}/spotify/authorize` | `/{slug}/admin?p=spotify&connected=1`, or `error=` |
| Guest sign-in | `GET /{slug}/api/{google,github,discord}/login?return_to=` | The queue page with `{provider}_auth=success`, or `error={provider}_auth_failed` or `error={provider}_token_failed` |
| Account sign-in | `GET /api/platform/{google,github}/login?remember=&next=` | The dashboard or the return target, after any 2FA or security key step. Failures go to `/account/login?error=` |
| Link Google | `GET /api/platform/google/login?link=1` | `/account/settings?p=linked-services&s=google&linked=google`, or `error=` |
| Link GitHub | `GET /api/platform/account/github/link` | `/account/settings?p=linked-services&s=github&linked=github`, or `error=` |

Google, GitHub and Discord share their callback across flows. A single-use row in `oauth_states` records the flow, queue and return target. It expires after 15 minutes and only works in the browser that started the flow. An invalid or expired state returns 403.

## Credentials

- Spotify app credentials are saved in **System settings > Spotify**. Each queue then connects its own Spotify account.
- Google, GitHub and Discord apps are saved in **System settings > OAuth apps**. `GOOGLE_CLIENT_ID`, `GITHUB_CLIENT_ID`, `DISCORD_CLIENT_ID` and the matching `_CLIENT_SECRET` variables are fallbacks.
- `SPOTIFY_ACCOUNT_REDIRECT_URI`, `GOOGLE_REDIRECT_URI`, `GITHUB_REDIRECT_URI` and `DISCORD_REDIRECT_URI` override a redirect URI. Leave them unset unless a proxy rewrites the path.

## Checklist

- [ ] `PUBLIC_ORIGIN` is the exact address visitors use.
- [ ] Each provider console lists the redirect URI shown in System settings.
- [ ] Spotify uses HTTPS. On a plain HTTP origin the callback host becomes `127.0.0.1`.
- [ ] Every Spotify account you connect is added to the app's users while the Spotify app is in development mode.
- [ ] Google and GitHub account sign-in is linked in **System settings > Linked services**.
