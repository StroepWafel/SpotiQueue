const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startPgApp, skip, ADMIN } = require('./helpers/pgApp');
const { installFakeOAuth } = require('./helpers/fakeOAuth');

describe('account security and System settings', { skip }, () => {
  let app;
  let oauth;
  let userId;
  let email;
  let totp;

  before(async () => {
    app = await startPgApp();
    oauth = installFakeOAuth(app.spotify);
    email = require('../utils/email');
    totp = require('../utils/userTotp');
    userId = (await app.db.queryOne('SELECT id FROM users')).id;
    const { setResolvedPlatformSetting } = require('../utils/platformSettings');
    for (const p of ['google', 'github']) {
      await setResolvedPlatformSetting(`${p}_client_id`, `${p}-id`);
      await setResolvedPlatformSetting(`${p}_client_secret`, `${p}-secret`);
    }
  });
  after(async () => { await app?.stop(); });

  const flow = async (client, provider, path, code = 'ok') => {
    const start = await client(path);
    assert.equal(start.status, 200, start.text);
    const state = new URL(start.body.authUrl).searchParams.get('state');
    return (await client(`/api/oauth/${provider}/callback?code=${code}&state=${state}`)).location;
  };
  const login = (client, extra = {}) => client('/api/platform/login/email', { body: { ...ADMIN, ...extra } });
  const enableTotp = async () => {
    const { generateTotpSecret, generateBackupCodes } = require('../utils/totp');
    const codes = generateBackupCodes();
    await totp.enableUserTotp(userId, generateTotpSecret(), codes);
    return codes;
  };

  it('links Google and GitHub only from System settings', async () => {
    oauth.profiles.google.email = ADMIN.email;
    const anon = app.client();
    assert.equal((await anon('/api/platform/account/linked-services')).status, 401);
    assert.equal((await anon('/api/platform/google/login?link=1')).status, 401);
    assert.equal((await anon('/api/platform/account/github/link')).status, 401);
    assert.match(await flow(anon, 'google', '/api/platform/google/login'), /login\?error=no_account$/);

    const panel = 'http://localhost:3000/account/settings?p=linked-services';
    oauth.profiles.google.verified_email = false;
    assert.equal(await flow(app.owner, 'google', '/api/platform/google/login?link=1'), `${panel}&s=google&error=google_email_unverified`);
    oauth.profiles.google.verified_email = true;
    assert.equal(await flow(app.owner, 'google', '/api/platform/google/login?link=1', 'bad'), `${panel}&s=google&error=google_link_failed`);
    assert.equal(await flow(app.owner, 'google', '/api/platform/google/login?link=1'), `${panel}&s=google&linked=google`);
    assert.equal(await flow(app.owner, 'google', '/api/platform/google/login?link=1'), `${panel}&s=google&error=google_link_failed`);
    assert.equal(await flow(app.owner, 'github', '/api/platform/account/github/link'), `${panel}&s=github&linked=github`);

    const linked = (await app.owner('/api/platform/account/linked-services')).body;
    assert.equal(linked.has_password, true);
    assert.equal(linked.google_oauth_configured, true);
    assert.equal(linked.google.username, ADMIN.email);
    assert.equal(linked.github.username, 'octo');

    oauth.profiles.github.login = 'octo2';
    const c = app.client();
    assert.equal(await flow(c, 'github', '/api/platform/github/login?remember=1'), 'http://localhost:3000/account/dashboard');
    assert.equal((await c('/api/platform/session')).body.authenticated, true);
    assert.equal((await app.owner('/api/platform/account/linked-services')).body.github.username, 'octo2');

    const next = encodeURIComponent('/account/settings?p=host&s=server');
    assert.equal(await flow(app.client(), 'google', `/api/platform/google/login?next=${next}`),
      `http://localhost:3000/account/login?next=${encodeURIComponent('/settings?p=host&s=server')}`);
    const admin = encodeURIComponent('/Party/admin?p=config&s=guests');
    assert.equal(await flow(app.client(), 'google', `/api/platform/google/login?next=${admin}`),
      `http://localhost:3000/account/login?admin=${admin}`);
    assert.equal(await flow(app.client(), 'google', '/api/platform/google/login?next=https://evil.example'), 'http://localhost:3000/account/dashboard');

    oauth.profiles.githubEmails = [{ email: 'x@example.org', primary: true, verified: false }];
    assert.match(await flow(app.client(), 'github', '/api/platform/github/login'), /error=github_email_unverified$/);
    oauth.profiles.githubEmails = [{ email: 'x@example.org', primary: false, verified: true }];
    assert.match(await flow(app.client(), 'github', '/api/platform/github/login'), /\/account\/dashboard$/);

    const codes = await enableTotp();
    const loc = new URL(await flow(app.client(), 'google', `/api/platform/google/login?next=${next}`));
    assert.equal(loc.pathname, '/account/login/totp');
    assert.equal(loc.searchParams.get('next'), '/settings?p=host&s=server');
    assert.ok(loc.searchParams.get('totpChallenge'));

    const unlink = (body) => app.owner('/api/platform/account/google', { method: 'DELETE', body });
    assert.equal((await unlink({ password: 'wrong' })).body.field, 'password');
    assert.equal((await unlink({ password: ADMIN.password, code: '000000' })).body.field, 'code');
    assert.equal((await unlink({ password: ADMIN.password, code: codes[0] })).status, 200);
    assert.equal((await unlink({})).status, 200, 'unlinking twice succeeds');
    await totp.disableUserTotp(userId);
    assert.equal((await app.owner('/api/platform/account/linked-services')).body.google.linked, false);
  });

  it('refuses a link callback from another session', async () => {
    const start = await app.owner('/api/platform/google/login?link=1');
    const state = new URL(start.body.authUrl).searchParams.get('state');
    const other = app.client();
    other.jar.set('spotiqueue_google_oauth', app.owner.jar.get('spotiqueue_google_oauth'));
    const res = await other(`/api/oauth/google/callback?code=ok&state=${state}`);
    assert.match(res.location, /login\?error=google_link_failed$/);
    assert.equal((await app.owner('/api/platform/account/linked-services')).body.google.linked, false);
  });

  it('finishes TOTP with the signed token and limits failures', async () => {
    const codes = await enableTotp();
    const c = app.client();
    const { totpChallenge } = (await login(c, { remember: true })).body;
    const session = (await c('/api/platform/session')).body;
    assert.equal(session.pendingTotp, true);
    assert.equal(session.totpChallenge, totpChallenge);

    const noCookie = app.client();
    const done = await noCookie('/api/platform/login/totp', { body: { code: codes[0], totpChallenge } });
    assert.equal(done.status, 200, done.text);
    assert.equal((await noCookie('/api/platform/session')).body.authenticated, true);
    const replay = await app.client()('/api/platform/login/totp', { body: { code: codes[1], totpChallenge } });
    assert.equal(replay.body.code, 'challenge_expired');

    const d = app.client();
    const second = (await login(d)).body.totpChallenge;
    for (let i = 0; i < 7; i += 1) {
      const r = await app.client()('/api/platform/login/totp', { body: { code: 'nope', totpChallenge: second } });
      assert.equal(r.status, 401);
    }
    const last = await d('/api/platform/login/totp', { body: { code: 'nope', totpChallenge: second } });
    assert.equal(last.status, 429);
    assert.equal(last.body.code, 'challenge_expired');
    assert.equal((await app.client()('/api/platform/login/totp', { body: { code: codes[2], totpChallenge: second } })).status, 401);

    const e = app.client();
    const third = (await login(e)).body.totpChallenge;
    await e('/api/platform/login/cancel', { body: { totpChallenge: third } });
    assert.equal((await e('/api/platform/session')).body.pendingTotp, false);
    assert.equal((await app.client()('/api/platform/login/totp', { body: { code: codes[3], totpChallenge: third } })).status, 401);
    await totp.disableUserTotp(userId);
  });

  it('requires the password to disable 2FA and remove security keys', async () => {
    const codes = await enableTotp();
    const key = await app.db.queryOne(
      `INSERT INTO user_webauthn_credentials (user_id, credential_id, public_key, name) VALUES ($1, 'cred', 'x', 'Key') RETURNING id`,
      [userId]
    );
    const list = (await app.owner('/api/platform/webauthn/credentials')).body.credentials;
    assert.equal(list[0].name, 'Key');
    assert.ok(list[0].createdAt);
    assert.equal(list[0].lastUsedAt, null);

    const remove = (body) => app.owner(`/api/platform/webauthn/credentials/${key.id}`, { method: 'DELETE', body });
    assert.equal((await remove({})).status, 401);
    assert.equal((await remove({ password: ADMIN.password })).body.field, 'code');
    assert.equal((await remove({ password: ADMIN.password, code: codes[0] })).status, 200);

    const other = app.client();
    const pending = (await login(other)).body.totpChallenge;
    await other('/api/platform/login/totp', { body: { code: codes[1], totpChallenge: pending } });
    assert.equal((await other('/api/platform/session')).body.authenticated, true);

    assert.equal((await app.owner('/api/platform/totp/disable', { body: { code: codes[2] } })).body.field, 'password');
    assert.equal((await app.owner('/api/platform/totp/disable', { body: { password: ADMIN.password, code: codes[2] } })).status, 200);
    assert.equal((await app.owner('/api/platform/totp/status')).body.enabled, false);
    assert.equal((await other('/api/platform/session')).body.authenticated, false);
  });

  it('registers a security key and signs in with it', async () => {
    const { generateKeyPairSync, createHash, randomBytes, sign } = require('crypto');
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = publicKey.export({ format: 'jwk' });
    const b64 = (buf) => Buffer.from(buf).toString('base64url');
    const sha = (data) => createHash('sha256').update(data).digest();
    const credId = randomBytes(16);
    const id = b64(credId);
    const authData = (flags, count, extra = Buffer.alloc(0)) => {
      const counter = Buffer.alloc(4);
      counter.writeUInt32BE(count);
      return Buffer.concat([sha('localhost'), Buffer.from([flags]), counter, extra]);
    };
    const clientData = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin: 'http://localhost:3000' }));
    const credential = (response) => ({ id, rawId: id, type: 'public-key', clientExtensionResults: {}, response });

    const reg = (await app.owner('/api/platform/webauthn/register/options', { body: {} })).body;
    const cose = Buffer.concat([
      Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]), Buffer.from(jwk.x, 'base64url'),
      Buffer.from([0x22, 0x58, 0x20]), Buffer.from(jwk.y, 'base64url')
    ]);
    const attested = authData(0x45, 0, Buffer.concat([Buffer.alloc(16), Buffer.from([0, credId.length]), credId, cose]));
    const attestation = Buffer.concat([
      Buffer.from([0xa3, 0x63]), Buffer.from('fmt'), Buffer.from([0x64]), Buffer.from('none'),
      Buffer.from([0x67]), Buffer.from('attStmt'), Buffer.from([0xa0, 0x68]), Buffer.from('authData'),
      Buffer.from([0x58, attested.length]), attested
    ]);
    const added = await app.owner('/api/platform/webauthn/register/verify', {
      body: {
        name: 'Test key',
        credential: credential({
          clientDataJSON: b64(clientData('webauthn.create', reg.challenge)),
          attestationObject: b64(attestation),
          transports: ['usb']
        })
      }
    });
    assert.equal(added.status, 200, added.text);
    assert.equal(added.body.credential.name, 'Test key');

    const c = app.client();
    assert.equal((await login(c)).body.requiresWebAuthn, true);
    const options = (await c('/api/platform/login/webauthn/options', { body: {} })).body;
    assert.equal(options.allowCredentials[0].id, id);
    const data = authData(0x05, 1);
    const client = clientData('webauthn.get', options.challenge);
    const done = await c('/api/platform/login/webauthn/verify', {
      body: {
        credential: credential({
          clientDataJSON: b64(client),
          authenticatorData: b64(data),
          signature: b64(sign('sha256', Buffer.concat([data, sha(client)]), privateKey))
        })
      }
    });
    assert.equal(done.status, 200, done.text);
    assert.equal((await c('/api/platform/session')).body.authenticated, true);
    assert.equal(Number((await app.db.queryOne('SELECT counter FROM user_webauthn_credentials')).counter), 1);
    await app.db.query('DELETE FROM user_webauthn_credentials');
  });

  it('ends an exhausted security key challenge with 429', async () => {
    await app.db.query(`INSERT INTO user_webauthn_credentials (user_id, credential_id, public_key) VALUES ($1, 'cred2', 'x')`, [userId]);
    const c = app.client();
    assert.equal((await login(c)).body.requiresWebAuthn, true);
    for (let i = 0; i < 8; i += 1) {
      assert.equal((await c('/api/platform/login/webauthn/options', { body: {} })).status, 200);
      assert.equal((await c('/api/platform/login/webauthn/verify', { body: { credential: { id: 'missing' } } })).status, 401);
    }
    const r = await c('/api/platform/login/webauthn/options', { body: {} });
    assert.equal(r.status, 429);
    assert.equal(r.body.code, 'challenge_expired');
    assert.equal((await c('/api/platform/login/webauthn/options', { body: {} })).status, 401);
    await app.db.query('DELETE FROM user_webauthn_credentials');
  });

  it('limits guesses on a logged reset code', async () => {
    const { code } = await email.issuePasswordResetLogCode(userId);
    const wrong = code === '000000' ? '111111' : '000000';
    const c = app.client();
    const reset = (logCode) => c('/api/platform/password/reset', { body: { email: ADMIN.email, logCode, password: 'Another-pass-123' } });
    for (let i = 0; i < email.LOG_RESET_CODE_MAX_ATTEMPTS; i += 1) assert.equal((await reset(wrong)).status, 400);
    assert.equal((await reset(code)).status, 400);
  });

  it('keeps only one reset live and invalidates the rest', async () => {
    const first = await email.createEmailToken(userId, 'password_reset');
    const second = await email.createEmailToken(userId, 'password_reset');
    assert.equal(await email.findEmailToken(first.token, 'password_reset'), null);
    const { code } = await email.issuePasswordResetLogCode(userId);
    assert.equal(await email.findEmailToken(second.token, 'password_reset'), null);

    const third = await email.createEmailToken(userId, 'password_reset');
    const c = app.client();
    const r = await c('/api/platform/password/reset', { body: { email: ADMIN.email, logCode: code, password: ADMIN.password } });
    assert.equal(r.status, 200, r.text);
    assert.equal(await email.findEmailToken(third.token, 'password_reset'), null);
    await login(app.owner);
  });

  it('drops the email link when SMTP fails and enforces the daily budget', async () => {
    const { setResolvedPlatformSetting } = require('../utils/platformSettings');
    await app.db.query('DELETE FROM email_tokens');
    await setResolvedPlatformSetting('smtp_host', '127.0.0.1');
    await setResolvedPlatformSetting('smtp_port', '1');
    const c = app.client();
    const r = await c('/api/platform/password/forgot', { body: { email: ADMIN.email } });
    assert.equal(r.body.delivery, 'log');
    assert.equal((await app.db.queryOne('SELECT COUNT(*)::int AS n FROM email_tokens WHERE used_at IS NULL')).n, 0);
    const retry = await c('/api/platform/password/forgot', { body: { email: ADMIN.email } });
    assert.equal(retry.body.delivery, 'log');

    await app.db.query('DELETE FROM email_tokens');
    await app.db.query(`INSERT INTO email_sends (recipient_email, user_id) SELECT $1, $2 FROM generate_series(1, $3)`, [ADMIN.email, userId, email.EMAIL_DAILY_LIMIT]);
    const limited = await c('/api/platform/password/forgot', { body: { email: ADMIN.email } });
    assert.equal(limited.status, 429);
    assert.equal(limited.body.code, 'email_daily_limit');
    await setResolvedPlatformSetting('smtp_host', '');
  });

  it('keeps one live reset code under parallel requests and reports the hourly limit', async () => {
    await app.db.query('DELETE FROM password_reset_log_codes');
    const c = app.client();
    const forgot = () => c('/api/platform/password/forgot', { body: { email: ADMIN.email } });
    const results = await Promise.all([forgot(), forgot(), forgot()]);
    for (const r of results) assert.equal(r.body.delivery, 'log');
    assert.equal((await app.db.queryOne('SELECT COUNT(*)::int AS n FROM password_reset_log_codes WHERE used_at IS NULL')).n, 1);
    for (let i = 3; i < 10; i += 1) await email.issuePasswordResetLogCode(userId);
    const limited = await forgot();
    assert.equal(limited.status, 429);
    assert.equal(limited.body.code, 'reset_code_limit');
    await app.db.query('DELETE FROM password_reset_log_codes');
  });

  it('ends pending second-factor challenges when the password changes', async () => {
    const codes = await enableTotp();
    const pending = app.client();
    const totpChallenge = (await login(pending)).body.totpChallenge;
    const { code } = await email.issuePasswordResetLogCode(userId);
    const r = await app.client()('/api/platform/password/reset', { body: { email: ADMIN.email, logCode: code, password: ADMIN.password, totpCode: codes[1] } });
    assert.equal(r.status, 200, r.text);
    assert.equal((await pending('/api/platform/login/totp', { body: { code: codes[0], totpChallenge } })).status, 401);
    await totp.disableUserTotp(userId);

    await app.db.query(`INSERT INTO user_webauthn_credentials (user_id, credential_id, public_key) VALUES ($1, 'cred3', 'x')`, [userId]);
    const key = app.client();
    assert.equal((await login(key)).body.requiresWebAuthn, true);
    await require('../utils/sessionCookies').destroyUserSessions(userId);
    assert.equal((await key('/api/platform/login/webauthn/options', { body: {} })).status, 401);
    await app.db.query('DELETE FROM user_webauthn_credentials');
    await login(app.owner);
  });

  it('tells saved settings apart from environment fallbacks', async () => {
    const { getAccountSettingsPayload, applyAccountSettingsPatch } = require('../utils/platformSettings');
    process.env.DISCORD_CLIENT_SECRET = 'from-env';
    try {
      let s = await getAccountSettingsPayload();
      assert.equal(s.discord_client_secret_configured, true);
      assert.equal(s.discord_client_secret_stored, false);
      await applyAccountSettingsPatch({ discord_client_secret: 'saved', log_level: 'warn' });
      s = await getAccountSettingsPayload();
      assert.equal(s.discord_client_secret_stored, true);
      assert.equal(s.log_level_stored, true);
      await applyAccountSettingsPatch({ discord_client_secret: '', log_level: '' });
      s = await getAccountSettingsPayload();
      assert.equal(s.discord_client_secret_stored, false);
      assert.equal(s.log_level_stored, false);
      assert.equal(s.log_level, s.log_level_default);
    } finally {
      delete process.env.DISCORD_CLIENT_SECRET;
    }
  });

  it('restores the default remembered lifetime when cleared', async () => {
    const patch = (body) => app.owner('/api/platform/account/settings/platform', { method: 'PATCH', body });
    await patch({ session_remember_days: '7' });
    assert.equal((await app.owner('/api/platform/public-config')).body.rememberDays, 7);
    await patch({ session_remember_days: '' });
    assert.equal((await app.owner('/api/platform/public-config')).body.rememberDays, 30);
    assert.equal(process.env.SESSION_REMEMBER_DAYS, undefined);
    const payload = (await app.owner('/api/platform/account/settings/platform')).body;
    assert.equal(payload.runtime.databaseConfigured, true);
    assert.equal(payload.settings.spotify_client_id, undefined);
    assert.equal((await app.owner('/api/platform/account/env')).status, 404);
  });

  it('reports an unreadable Spotify client secret as missing', async () => {
    await app.db.query(`UPDATE users SET spotify_client_secret_enc = 'broken'`);
    const r = (await app.owner('/api/platform/account/spotify/credentials')).body;
    assert.equal(r.has_client_credentials, false);
    assert.equal(r.requireByo, undefined);
  });
});
