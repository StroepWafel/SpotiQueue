/** Fake Google, GitHub and Discord token and profile endpoints for fakeSpotify routes. */
function installFakeOAuth(spotify) {
  const profiles = {
    google: { id: 'g-1', email: 'Guest@Example.org', verified_email: true, name: 'Guest', picture: 'https://example.org/g.png' },
    github: { id: 501, login: 'octo', avatar_url: 'https://example.org/gh.png' },
    githubEmails: [{ email: 'octo@example.org', primary: true, verified: true }],
    discord: { id: '80351110224678912', username: 'disco', global_name: 'Disco', avatar: 'abc' }
  };
  const exchanges = [];
  spotify.routes.push(({ url, body }) => {
    const key = `${url.host}${url.pathname}`;
    const token = () => {
      exchanges.push({ key, ...body });
      return body.code === 'bad' ? { data: {} } : { data: { access_token: 'tok', refresh_token: 'refresh-2' } };
    };
    switch (key) {
      case 'oauth2.googleapis.com/token':
      case 'github.com/login/oauth/access_token':
      case 'discord.com/api/oauth2/token': return token();
      case 'www.googleapis.com/oauth2/v2/userinfo': return { data: profiles.google };
      case 'api.github.com/user': return { data: profiles.github };
      case 'api.github.com/user/emails': return { data: profiles.githubEmails };
      case 'discord.com/api/users/@me': return { data: profiles.discord };
      default: return null;
    }
  });
  return { profiles, exchanges };
}

async function signIn(guest, provider, code = 'ok') {
  const start = await guest(`/${provider}/login`);
  if (start.status !== 200) throw new Error(start.text);
  const state = new URL(start.body.authUrl).searchParams.get('state');
  return guest.raw(`/api/oauth/${provider}/callback?code=${code}&state=${state}`);
}

module.exports = { installFakeOAuth, signIn };
