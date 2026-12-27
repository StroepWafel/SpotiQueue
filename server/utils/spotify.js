const axios = require('axios');
const crypto = require('crypto');
const { decrypt, encrypt } = require('./encryption');
const logger = require('./logger');
const {
  isAppBudgetExhausted,
  recordAppApiCall,
  noteAppRateLimited,
  appBudgetSnapshot
} = require('./spotifyAppRateLimit');

const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';
const tokenCache = new Map();

/** Throttle noisy player/queue debug lines (playback loop is frequent). */
const playerDebugLastAt = new Map();
const PLAYER_DEBUG_TTL_MS = 5000;

/** Short TTL cache so playback loop + guest/admin polls share one Spotify read. */
const nowPlayingCache = new Map(); // instanceId -> { at, value }
const queueCache = new Map(); // instanceId -> { at, value }

const NOW_PLAYING_CACHE_TTL_MS = 7000;
const QUEUE_CACHE_TTL_MS = 15000;
/** When rate-limited, serve last good read for up to this long instead of empty UI. */
const STALE_CACHE_MAX_MS = 5 * 60 * 1000;

function spotifyPlayerDebugEnabled() {
  const flag = String(process.env.SPOTIFY_PLAYER_DEBUG || '').toLowerCase();
  return flag === '1' || flag === 'true' || flag === 'yes';
}

function shouldLogPlayerDebug(instanceId, key) {
  if (!spotifyPlayerDebugEnabled() && process.env.LOG_LEVEL !== 'debug') return false;
  return takePlayerLogSlot(instanceId, key, PLAYER_DEBUG_TTL_MS);
}

function takePlayerLogSlot(instanceId, key, ttlMs) {
  const stampKey = `${instanceId}:${key}`;
  const now = Date.now();
  const last = playerDebugLastAt.get(stampKey) || 0;
  if (now - last < ttlMs) return false;
  playerDebugLastAt.set(stampKey, now);
  return true;
}

function logPlayerDebug(instanceId, event, fields) {
  if (!shouldLogPlayerDebug(instanceId, event)) return;
  const log = spotifyPlayerDebugEnabled() ? logger.info : logger.debug;
  log(event, { instanceId, ...fields });
}

function logPlayerWarn(instanceId, event, fields) {
  if (!takePlayerLogSlot(instanceId, `warn:${event}`, 10_000)) return;
  logger.warn(event, { instanceId, ...fields });
}

function summarizeSpotifyError(error) {
  return {
    httpStatus: error.response?.status || null,
    spotifyStatus: error.response?.data?.error?.status || null,
    spotifyMessage: error.response?.data?.error?.message || null,
    spotifyReason: error.response?.data?.error?.reason || null,
    message: error.message || String(error)
  };
}

function readCache(map, instanceId, ttlMs, { allowStale = false } = {}) {
  const hit = map.get(instanceId);
  if (!hit) return undefined;
  const age = Date.now() - hit.at;
  if (age <= ttlMs) return hit.value;
  if (allowStale && age <= STALE_CACHE_MAX_MS) return hit.value;
  return undefined;
}

function writeCache(map, instanceId, value) {
  map.set(instanceId, { at: Date.now(), value });
}

async function getClientId(instance) {
  const instanceId = instance.id;
  const cached = tokenCache.get(instanceId);
  if (cached?.clientId) return cached.clientId;
  const { clientId } = await getInstanceCredentials(instance);
  return clientId || null;
}

function notePlayerRateLimit(clientId, error, instanceId) {
  const info = noteAppRateLimited(clientId, error);
  logPlayerWarn(instanceId || 'unknown', 'spotify_player_rate_limited', {
    ...summarizeSpotifyError(error),
    clientId: clientId || null,
    backoffMs: info?.backoffMs || null,
    untilIso: info?.until ? new Date(info.until).toISOString() : null,
    budget: clientId ? appBudgetSnapshot(clientId) : null
  });
}

function clearPlayerCaches(instanceId) {
  if (instanceId) {
    nowPlayingCache.delete(instanceId);
    queueCache.delete(instanceId);
    return;
  }
  nowPlayingCache.clear();
  queueCache.clear();
}

/** Spotify setup problems the host has to fix before a queue can play. */
function spotifyAuthError(code, message) {
  const err = new Error(message);
  err.code = code;
  err.spotifyUnavailable = true;
  return err;
}

const tokenFailures = new Map(); // instanceId -> { key, at, code, message }
const TOKEN_FAILURE_TTL_MS = 30_000;

async function getInstanceCredentials(instance) {
  const { resolveSpotifyAppCredentials } = require('./spotifyAppCredentials');
  const app = await resolveSpotifyAppCredentials(instance);
  let refreshToken;
  try {
    refreshToken = decrypt(instance.spotify_refresh_token_enc);
  } catch {
    throw spotifyAuthError('spotify_reconnect_required', 'Stored Spotify connection could not be read. Reconnect Spotify.');
  }
  return {
    clientId: app.clientId,
    clientSecret: app.clientSecret,
    refreshToken,
    userId: instance.spotify_user_id
  };
}

function clearTokenCache(instanceId) {
  tokenCache.delete(instanceId);
  tokenFailures.delete(instanceId);
}

function credentialKey({ clientId, clientSecret, refreshToken }) {
  return crypto.createHash('sha256').update(`${clientId}\0${clientSecret}\0${refreshToken || ''}`).digest('hex');
}

/**
 * Report whether this queue has the Spotify setup it needs, without calling Spotify.
 * @returns {Promise<'ready'|'not_configured'|'not_connected'>}
 */
async function getSpotifySetupState(instance) {
  const { clientId, clientSecret, refreshToken } = await getInstanceCredentials(instance);
  if (!clientId || !clientSecret) return 'not_configured';
  if (!refreshToken) return 'not_connected';
  return 'ready';
}

/** Spotify can answer invalid_grant when the app credentials themselves are wrong. */
async function clientCredentialsRejected(clientId, clientSecret) {
  try {
    await axios.post(
      'https://accounts.spotify.com/api/token',
      new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 10000 }
    );
    return false;
  } catch (error) {
    return error.response?.data?.error === 'invalid_client';
  }
}

async function getAccessToken(instance) {
  const instanceId = instance.id;
  const now = Math.floor(Date.now() / 1000);
  const { clientId, clientSecret, refreshToken } = await getInstanceCredentials(instance);
  if (!clientId || !clientSecret) {
    throw spotifyAuthError('spotify_not_configured', 'Spotify credentials not configured for this instance');
  }

  const key = credentialKey({ clientId, clientSecret, refreshToken });
  const cached = tokenCache.get(instanceId);
  if (cached && cached.tokenExpiresAt > now + 60) {
    // Drop a token minted for credentials or a connection that has since changed.
    if (cached.key !== key) {
      tokenCache.delete(instanceId);
    } else {
      return cached.accessToken;
    }
  }

  const failure = tokenFailures.get(instanceId);
  if (failure && failure.key === key && Date.now() - failure.at < TOKEN_FAILURE_TTL_MS) {
    throw spotifyAuthError(failure.code, failure.message);
  }

  try {
    let accessToken;
    let tokenExpiresAt;

    if (refreshToken) {
      const authHeader = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
      const response = await axios.post(
        'https://accounts.spotify.com/api/token',
        new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken
        }),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: `Basic ${authHeader}`
          },
          timeout: 10000
        }
      );
      accessToken = response.data.access_token;
      tokenExpiresAt = now + response.data.expires_in;
    } else {
      const response = await axios.post(
        'https://accounts.spotify.com/api/token',
        new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: clientId,
          client_secret: clientSecret
        }),
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          timeout: 10000
        }
      );
      accessToken = response.data.access_token;
      tokenExpiresAt = now + response.data.expires_in;
    }

    tokenFailures.delete(instanceId);
    tokenCache.set(instanceId, {
      accessToken,
      tokenExpiresAt,
      clientId,
      key,
      userToken: !!refreshToken
    });
    return accessToken;
  } catch (error) {
    logger.error('spotify_token_error', {
      instanceId: instance.id,
      ...logger.errorFields(error),
      spotifyError: error.response?.data?.error || null
    });
    const errorData = error.response?.data;
    const status = error.response?.status;
    let failureError = null;
    if (errorData?.error === 'invalid_grant' && !(await clientCredentialsRejected(clientId, clientSecret))) {
      failureError = spotifyAuthError('spotify_reconnect_required', 'Invalid Spotify refresh token for this instance');
    } else if (errorData?.error === 'invalid_client' || status === 400 || status === 401 || status === 403) {
      failureError = spotifyAuthError('spotify_invalid_credentials', 'Invalid Spotify credentials for this instance');
    }
    if (failureError) {
      tokenFailures.set(instanceId, { key, at: Date.now(), code: failureError.code, message: failureError.message });
      throw failureError;
    }
    throw spotifyAuthError('spotify_unreachable', `Failed to authenticate with Spotify: ${errorData?.error_description || error.message}`);
  }
}

function mapSpotifySearchItems(items) {
  return items.map((track) => ({
    id: track.id,
    name: track.name,
    artists: track.artists.map((a) => a.name).join(', '),
    album: track.album.name,
    album_art: track.album.images[0]?.url || null,
    duration_ms: track.duration_ms,
    uri: track.uri,
    explicit: track.explicit || false
  }));
}

async function spotifySearchRequest(token, queryStr, limit) {
  const response = await axios.get(`${SPOTIFY_API_BASE}/search`, {
    params: {
      q: queryStr,
      type: 'track',
      limit
    },
    headers: { Authorization: `Bearer ${token}` }
  });
  const items = (response.data?.tracks?.items || []).filter(Boolean);
  return mapSpotifySearchItems(items);
}

function throwSpotifySearchError(error, logFields) {
  const spotify = summarizeSpotifyError(error);
  logger.error('spotify_search_error', { ...logFields, ...spotify });
  if (spotify.httpStatus === 429) {
    throw new Error('Spotify is rate limiting search right now. Try again in a minute.');
  }
  if (spotify.httpStatus === 403) {
    throw new Error('Spotify blocked search. Check the app is not in restricted dev mode.');
  }
  throw new Error(spotify.spotifyMessage || error.message || 'Failed to search tracks');
}

const PLATFORM_APP_CACHE_ID = '__platform_spotify_app__';

async function resolvePlatformDemoSpotifyCredentials() {
  const { getPlatformSpotifyAppCredentials } = require('./platformSettings');
  const platform = await getPlatformSpotifyAppCredentials();
  if (platform.clientId && platform.clientSecret) {
    return { clientId: platform.clientId, clientSecret: platform.clientSecret };
  }
  const err = new Error(
    'Platform Spotify app credentials are not configured. Set them in platform admin for demo search.'
  );
  err.status = 503;
  throw err;
}

async function getPlatformAppAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  const cached = tokenCache.get(PLATFORM_APP_CACHE_ID);
  if (cached && cached.tokenExpiresAt > now + 60) {
    return { accessToken: cached.accessToken, clientId: cached.clientId };
  }

  const { clientId, clientSecret } = await resolvePlatformDemoSpotifyCredentials();
  try {
    const response = await axios.post(
      'https://accounts.spotify.com/api/token',
      new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret
      }),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      }
    );
    const accessToken = response.data.access_token;
    const tokenExpiresAt = now + response.data.expires_in;
    tokenCache.set(PLATFORM_APP_CACHE_ID, {
      accessToken,
      tokenExpiresAt,
      clientId,
      userToken: false
    });
    return { accessToken, clientId };
  } catch (error) {
    logger.error('spotify_platform_token_error', logger.errorFields(error));
    const err = new Error('Could not authenticate with Spotify for demo search.');
    err.status = 503;
    throw err;
  }
}

async function searchTracksWithPlatformApp(queryStr, limit = 10) {
  const { accessToken, clientId } = await getPlatformAppAccessToken();
  try {
    const tracks = await spotifySearchRequest(accessToken, queryStr, limit);
    if (clientId) recordAppApiCall(clientId);
    return tracks;
  } catch (error) {
    if (error.response?.status === 429 && clientId) noteAppRateLimited(clientId, error);
    throwSpotifySearchError(error, { instanceId: 'demo', query: queryStr, clientId });
  }
}

async function getTrackWithPlatformApp(trackId) {
  const { accessToken, clientId } = await getPlatformAppAccessToken();
  try {
    const response = await axios.get(`${SPOTIFY_API_BASE}/tracks/${trackId}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (clientId) recordAppApiCall(clientId);
    return mapTrack(response.data);
  } catch (error) {
    if (error.response?.status === 429 && clientId) noteAppRateLimited(clientId, error);
    const spotify = summarizeSpotifyError(error);
    logger.error('spotify_demo_get_track_error', { trackId, clientId, ...spotify });
    if (spotify.httpStatus === 404) {
      const err = new Error('Track not found.');
      err.status = 404;
      throw err;
    }
    throw new Error(spotify.spotifyMessage || error.message || 'Failed to load track');
  }
}

async function searchTracks(instance, queryStr, limit = 10) {
  const { refreshToken } = await getInstanceCredentials(instance);
  if (!refreshToken) {
    throw spotifyAuthError('spotify_not_connected', 'Spotify user connection required for search. Connect Spotify in queue admin.');
  }

  const token = await getAccessToken(instance);
  try {
    return await spotifySearchRequest(token, queryStr, limit);
  } catch (error) {
    throwSpotifySearchError(error, { instanceId: instance.id, query: queryStr });
  }
}

function mapTrack(track) {
  if (!track?.id) return null;
  return {
    id: track.id,
    name: track.name,
    artists: (track.artists || []).map((a) => a.name).join(', '),
    album: track.album?.name || null,
    album_art: track.album?.images?.[0]?.url || null,
    duration_ms: track.duration_ms,
    uri: track.uri,
    explicit: track.explicit || false
  };
}

async function getTrack(instance, trackId) {
  const token = await getAccessToken(instance);
  const response = await axios.get(`${SPOTIFY_API_BASE}/tracks/${trackId}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  return mapTrack(response.data);
}

/**
 * Playlist metadata. Public-only for song-list imports.
 * @returns {Promise<{ id: string, name: string, public: boolean }>}
 */
async function getPlaylistMeta(instance, playlistId) {
  const token = await getAccessToken(instance);
  let response;
  try {
    response = await axios.get(`${SPOTIFY_API_BASE}/playlists/${playlistId}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
  } catch (error) {
    const spotify = summarizeSpotifyError(error);
    if (spotify.httpStatus === 404) {
      const err = new Error('Playlist not found. Check the ID or URL.');
      err.code = 'playlist_not_found';
      throw err;
    }
    throw error;
  }
  const data = response.data || {};
  if (data.public === false) {
    const err = new Error('Playlist must be public to import it.');
    err.code = 'playlist_not_public';
    throw err;
  }
  return { id: data.id, name: data.name || 'Untitled playlist', public: data.public };
}

/**
 * Fetch a playlist's tracks (public playlists only, via the instance user token).
 * @returns {Promise<Array<object>>} mapped track objects (same shape as searchTracks)
 */
async function getPlaylistTracks(instance, playlistId, { max = 1000 } = {}) {
  const token = await getAccessToken(instance);
  const tracks = [];
  let url = `${SPOTIFY_API_BASE}/playlists/${playlistId}/tracks?limit=100`;
  while (tracks.length < max && url) {
    let response;
    try {
      response = await axios.get(url, {
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch (error) {
      const spotify = summarizeSpotifyError(error);
      if (spotify.httpStatus === 404) {
        throw new Error('Public playlist not found. Check the ID or URL.');
      }
      throw error;
    }
    const items = response.data?.items || [];
    for (const item of items) {
      const mapped = mapTrack(item?.track);
      if (mapped) tracks.push(mapped);
      if (tracks.length >= max) break;
    }
    url = response.data?.next || null;
  }
  return tracks;
}

function parseSpotifyUrl(url) {
  if (!url || typeof url !== 'string') return null;
  if (url.startsWith('spotify:track:')) {
    return url.replace('spotify:track:', '').split('?')[0];
  }
  try {
    const urlObj = new URL(url);
    const pathParts = urlObj.pathname.split('/');
    const trackIndex = pathParts.indexOf('track');
    if (trackIndex !== -1 && pathParts[trackIndex + 1]) {
      return pathParts[trackIndex + 1].split('?')[0];
    }
    return null;
  } catch {
    const trackMatch = url.match(/track\/([a-zA-Z0-9]+)/);
    return trackMatch?.[1] || null;
  }
}

/** Album metadata for song-list imports (albums have no public/private flag). */
async function getAlbumMeta(instance, albumId) {
  const token = await getAccessToken(instance);
  let response;
  try {
    response = await axios.get(`${SPOTIFY_API_BASE}/albums/${albumId}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
  } catch (error) {
    const spotify = summarizeSpotifyError(error);
    if (spotify.httpStatus === 404) {
      const err = new Error('Album not found. Check the ID or URL.');
      err.code = 'album_not_found';
      throw err;
    }
    throw error;
  }
  const data = response.data || {};
  return { id: data.id, name: data.name || 'Untitled album' };
}

/**
 * Fetch an album's tracks.
 * @returns {Promise<Array<object>>} mapped track objects (same shape as searchTracks)
 */
async function getAlbumTracks(instance, albumId, { max = 1000 } = {}) {
  const token = await getAccessToken(instance);
  const tracks = [];
  let url = `${SPOTIFY_API_BASE}/albums/${albumId}/tracks?limit=50`;
  while (tracks.length < max && url) {
    let response;
    try {
      response = await axios.get(url, {
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch (error) {
      const spotify = summarizeSpotifyError(error);
      if (spotify.httpStatus === 404) {
        throw new Error('Album not found. Check the ID or URL.');
      }
      throw error;
    }
    const items = response.data?.items || [];
    for (const item of items) {
      const mapped = mapTrack(item);
      if (mapped) tracks.push(mapped);
      if (tracks.length >= max) break;
    }
    url = response.data?.next || null;
  }
  return tracks;
}

async function getNowPlaying(instance) {
  const instanceId = instance.id;
  if (!instance.spotify_user_id) {
    logPlayerDebug(instanceId, 'spotify_now_playing', {
      result: 'skipped',
      reason: 'no_spotify_user_id'
    });
    return null;
  }

  const fresh = readCache(nowPlayingCache, instanceId, NOW_PLAYING_CACHE_TTL_MS);
  if (fresh !== undefined) {
    logPlayerDebug(instanceId, 'spotify_now_playing', {
      result: 'cache_hit',
      trackId: fresh?.id || null,
      isPlaying: fresh?.is_playing ?? null
    });
    return fresh;
  }

  const clientId = await getClientId(instance);
  if (isAppBudgetExhausted(clientId)) {
    const cached = readCache(nowPlayingCache, instanceId, NOW_PLAYING_CACHE_TTL_MS, {
      allowStale: true
    }) ?? null;
    logPlayerDebug(instanceId, 'spotify_now_playing', {
      result: 'app_budget_cache',
      cached: cached != null,
      clientId,
      budget: appBudgetSnapshot(clientId)
    });
    return cached;
  }

  try {
    const token = await getAccessToken(instance);
    recordAppApiCall(clientId);
    const response = await axios.get(`${SPOTIFY_API_BASE}/me/player/currently-playing`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const progressReadAt = Date.now();
    const item = response.data?.item;
    if (response.status === 204 || !item) {
      writeCache(nowPlayingCache, instanceId, null);
      logPlayerDebug(instanceId, 'spotify_now_playing', {
        result: 'empty',
        httpStatus: response.status,
        hasData: !!response.data,
        dataKeys: response.data && typeof response.data === 'object'
          ? Object.keys(response.data).slice(0, 12)
          : [],
        currentlyPlayingType: response.data?.currently_playing_type || null
      });
      return null;
    }
    const mapped = {
      id: item.id,
      name: item.name,
      artists: (item.artists || []).map((a) => a.name).join(', '),
      album: item.album?.name || null,
      album_art: item.album?.images?.[0]?.url || null,
      duration_ms: item.duration_ms,
      progress_ms: response.data.progress_ms,
      progress_read_at: progressReadAt,
      is_playing: response.data.is_playing,
      uri: item.uri
    };
    writeCache(nowPlayingCache, instanceId, mapped);
    logPlayerDebug(instanceId, 'spotify_now_playing', {
      result: 'ok',
      httpStatus: response.status,
      trackId: mapped.id,
      trackName: mapped.name,
      isPlaying: mapped.is_playing,
      progressMs: mapped.progress_ms,
      durationMs: mapped.duration_ms,
      itemType: item.type || response.data?.currently_playing_type || null
    });
    return mapped;
  } catch (error) {
    if (error.response?.status === 401) clearTokenCache(instanceId);
    if (error.response?.status === 429) {
      notePlayerRateLimit(clientId, error, instanceId);
      return readCache(nowPlayingCache, instanceId, NOW_PLAYING_CACHE_TTL_MS, { allowStale: true }) ?? null;
    }
    if (error.spotifyUnavailable) return null;
    logPlayerWarn(instanceId, 'spotify_now_playing_error', summarizeSpotifyError(error));
    return readCache(nowPlayingCache, instanceId, NOW_PLAYING_CACHE_TTL_MS, { allowStale: true }) ?? null;
  }
}

/** Guest/host-facing copy when Spotify has nothing to receive queue commands. */
const NO_ACTIVE_DEVICE_MESSAGE =
  'Nothing is playing on Spotify right now. Open Spotify and start playback on a phone, computer, or speaker, then try again. Your queue slot was not used.';

class NoActiveDeviceError extends Error {
  constructor(message = NO_ACTIVE_DEVICE_MESSAGE) {
    super(message);
    this.name = 'NoActiveDeviceError';
    this.code = 'no_active_device';
  }
}

function isNoActiveDeviceError(err) {
  if (!err) return false;
  if (err instanceof NoActiveDeviceError || err.code === 'no_active_device') return true;
  const reason = err.response?.data?.error?.reason;
  if (reason === 'NO_ACTIVE_DEVICE') return true;
  const msg = String(err.message || err.response?.data?.error?.message || '').toLowerCase();
  return msg.includes('no active') && msg.includes('device');
}

async function addToQueue(instance, trackUri) {
  const clientId = await getClientId(instance);
  const token = await getAccessToken(instance);
  try {
    recordAppApiCall(clientId);
    await axios.post(`${SPOTIFY_API_BASE}/me/player/queue`, null, {
      params: { uri: trackUri },
      headers: { Authorization: `Bearer ${token}` }
    });
    clearPlayerCaches(instance.id);
    return true;
  } catch (error) {
    if (error.response?.status === 401) clearTokenCache(instance.id);
    if (error.response?.status === 429) notePlayerRateLimit(clientId, error, instance.id);
    if (isNoActiveDeviceError(error) || error.response?.status === 404) {
      throw new NoActiveDeviceError();
    }
    const spotifyMsg = error.response?.data?.error?.message;
    throw new Error(spotifyMsg || 'Failed to add track to queue');
  }
}

async function startPlayback(instance, trackUri, positionMs = null) {
  const clientId = await getClientId(instance);
  const token = await getAccessToken(instance);
  const body = { uris: [trackUri] };
  if (positionMs != null && Number.isFinite(positionMs) && positionMs >= 0) {
    body.position_ms = Math.floor(positionMs);
  }
  try {
    recordAppApiCall(clientId);
    await axios.put(
      `${SPOTIFY_API_BASE}/me/player/play`,
      body,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    clearPlayerCaches(instance.id);
    return true;
  } catch (error) {
    if (error.response?.status === 401) clearTokenCache(instance.id);
    if (error.response?.status === 429) notePlayerRateLimit(clientId, error, instance.id);
    if (isNoActiveDeviceError(error) || error.response?.status === 404) {
      throw new NoActiveDeviceError();
    }
    const spotifyMsg = error.response?.data?.error?.message;
    throw new Error(spotifyMsg || 'Failed to start playback');
  }
}

/** Re-start the current track at its position, clearing Spotify's native queue. */
async function clearSpotifyQueue(instance) {
  const nowPlaying = await getNowPlaying(instance);
  if (!nowPlaying?.uri) {
    return { cleared: false, message: 'Nothing is playing on Spotify right now.' };
  }
  const positionMs = nowPlaying.progress_ms ?? 0;
  await startPlayback(instance, nowPlaying.uri, positionMs);
  return {
    cleared: true,
    message: 'Spotify queue cleared. Current song kept playing.'
  };
}

async function seekPlayback(instance, positionMs) {
  const clientId = await getClientId(instance);
  const token = await getAccessToken(instance);
  const ms = Math.max(0, Math.floor(positionMs));
  try {
    recordAppApiCall(clientId);
    await axios.put(
      `${SPOTIFY_API_BASE}/me/player/seek?position_ms=${ms}`,
      null,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    clearPlayerCaches(instance.id);
    return true;
  } catch (error) {
    if (error.response?.status === 401) clearTokenCache(instance.id);
    if (error.response?.status === 429) notePlayerRateLimit(clientId, error, instance.id);
    if (isNoActiveDeviceError(error) || error.response?.status === 404) {
      throw new NoActiveDeviceError();
    }
    const spotifyMsg = error.response?.data?.error?.message;
    throw new Error(spotifyMsg || 'Failed to seek playback');
  }
}

async function resumePlayback(instance) {
  const clientId = await getClientId(instance);
  const token = await getAccessToken(instance);
  try {
    recordAppApiCall(clientId);
    await axios.put(
      `${SPOTIFY_API_BASE}/me/player/play`,
      {},
      { headers: { Authorization: `Bearer ${token}` } }
    );
    clearPlayerCaches(instance.id);
    return true;
  } catch (error) {
    if (error.response?.status === 401) clearTokenCache(instance.id);
    if (error.response?.status === 429) notePlayerRateLimit(clientId, error, instance.id);
    if (isNoActiveDeviceError(error) || error.response?.status === 404) {
      throw new NoActiveDeviceError();
    }
    const spotifyMsg = error.response?.data?.error?.message;
    throw new Error(spotifyMsg || 'Failed to resume playback');
  }
}

async function pausePlayback(instance) {
  const clientId = await getClientId(instance);
  const token = await getAccessToken(instance);
  try {
    recordAppApiCall(clientId);
    await axios.put(`${SPOTIFY_API_BASE}/me/player/pause`, null, {
      headers: { Authorization: `Bearer ${token}` }
    });
    clearPlayerCaches(instance.id);
    return true;
  } catch (error) {
    if (error.response?.status === 401) clearTokenCache(instance.id);
    if (error.response?.status === 429) notePlayerRateLimit(clientId, error, instance.id);
    if (isNoActiveDeviceError(error) || error.response?.status === 404) {
      throw new NoActiveDeviceError();
    }
    const spotifyMsg = error.response?.data?.error?.message;
    throw new Error(spotifyMsg || 'Failed to pause playback');
  }
}

async function skipToNext(instance) {
  const clientId = await getClientId(instance);
  const token = await getAccessToken(instance);
  try {
    recordAppApiCall(clientId);
    await axios.post(`${SPOTIFY_API_BASE}/me/player/next`, null, {
      headers: { Authorization: `Bearer ${token}` }
    });
    clearPlayerCaches(instance.id);
    return true;
  } catch (error) {
    if (error.response?.status === 401) clearTokenCache(instance.id);
    if (error.response?.status === 429) notePlayerRateLimit(clientId, error, instance.id);
    if (isNoActiveDeviceError(error) || error.response?.status === 404) {
      throw new NoActiveDeviceError();
    }
    const spotifyMsg = error.response?.data?.error?.message;
    throw new Error(spotifyMsg || 'Failed to skip track');
  }
}

async function getQueue(instance) {
  const instanceId = instance.id;

  const fresh = readCache(queueCache, instanceId, QUEUE_CACHE_TTL_MS);
  if (fresh !== undefined) {
    logPlayerDebug(instanceId, 'spotify_queue', {
      result: 'cache_hit',
      queueLength: fresh.queue?.length || 0,
      currentlyPlayingId: fresh.currently_playing?.id || null
    });
    return fresh;
  }

  const clientId = await getClientId(instance);
  if (isAppBudgetExhausted(clientId)) {
    const cached = readCache(queueCache, instanceId, QUEUE_CACHE_TTL_MS, { allowStale: true });
    logPlayerDebug(instanceId, 'spotify_queue', {
      result: 'app_budget_cache',
      cached: !!cached,
      clientId,
      budget: appBudgetSnapshot(clientId)
    });
    if (cached) return cached;
    return { currently_playing: null, queue: [] };
  }

  try {
    const token = await getAccessToken(instance);
    recordAppApiCall(clientId);
    const response = await axios.get(`${SPOTIFY_API_BASE}/me/player/queue`, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 10000
    });
    const mapTrack = (track) => {
      if (!track?.id) return null;
      return {
        id: track.id,
        name: track.name,
        artists: (track.artists || []).map((a) => a.name).join(', '),
        album: track.album?.name || null,
        album_art: track.album?.images?.[0]?.url || null,
        duration_ms: track.duration_ms,
        uri: track.uri
      };
    };
    const rawQueue = response.data?.queue || [];
    const mappedQueue = rawQueue.map(mapTrack).filter(Boolean);
    const currentlyPlaying = mapTrack(response.data?.currently_playing);
    const payload = {
      currently_playing: currentlyPlaying,
      queue: mappedQueue
    };
    writeCache(queueCache, instanceId, payload);
    logPlayerDebug(instanceId, 'spotify_queue', {
      result: 'ok',
      httpStatus: response.status,
      currentlyPlayingId: currentlyPlaying?.id || null,
      currentlyPlayingName: currentlyPlaying?.name || null,
      queueLength: mappedQueue.length,
      rawQueueLength: rawQueue.length,
      droppedNoId: rawQueue.length - mappedQueue.length,
      nextIds: mappedQueue.slice(0, 5).map((t) => t.id),
      nextNames: mappedQueue.slice(0, 5).map((t) => t.name)
    });
    return payload;
  } catch (error) {
    if (error.response?.status === 401) clearTokenCache(instanceId);
    if (error.response?.status === 429) {
      notePlayerRateLimit(clientId, error, instanceId);
      const cached = readCache(queueCache, instanceId, QUEUE_CACHE_TTL_MS, { allowStale: true });
      if (cached) return cached;
      return { currently_playing: null, queue: [] };
    }
    if (error.spotifyUnavailable) throw error;
    logPlayerWarn(instanceId, 'spotify_queue_error', summarizeSpotifyError(error));
    if (!error.isAxiosError) throw error;
    const status = error.response?.status;
    if (status === 401 || status === 403) {
      throw spotifyAuthError('spotify_reconnect_required', 'Spotify rejected this connection. Reconnect Spotify.');
    }
    throw spotifyAuthError('spotify_unreachable', error.response?.data?.error?.message || 'Could not reach Spotify');
  }
}

async function fetchCurrentUserProfile(instance) {
  const token = await getAccessToken(instance);
  const { data } = await axios.get(`${SPOTIFY_API_BASE}/me`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const displayName =
    typeof data.display_name === 'string' && data.display_name.trim()
      ? data.display_name.trim()
      : null;
  return {
    id: data.id || null,
    displayName
  };
}

module.exports = {
  searchTracks,
  searchTracksWithPlatformApp,
  getTrackWithPlatformApp,
  getTrack,
  getPlaylistMeta,
  getPlaylistTracks,
  getAlbumMeta,
  getAlbumTracks,
  parseSpotifyUrl,
  getNowPlaying,
  addToQueue,
  startPlayback,
  resumePlayback,
  pausePlayback,
  seekPlayback,
  clearSpotifyQueue,
  skipToNext,
  NoActiveDeviceError,
  isNoActiveDeviceError,
  NO_ACTIVE_DEVICE_MESSAGE,
  getQueue,
  getAccessToken,
  fetchCurrentUserProfile,
  clearTokenCache,
  clearPlayerCaches,
  getInstanceCredentials,
  getSpotifySetupState,
  encrypt
};
