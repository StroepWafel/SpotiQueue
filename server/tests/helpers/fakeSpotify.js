const axios = require('axios');

const TRACKS = Array.from({ length: 12 }, (_, i) => {
  const id = `track${String(i).padStart(17, '0')}`;
  return {
    id,
    type: 'track',
    name: `Song ${i}`,
    uri: `spotify:track:${id}`,
    duration_ms: 200000,
    explicit: i === 11,
    artists: [{ id: `artist${i}`, name: `Artist ${i}` }],
    album: { id: `album${i}`, name: `Album ${i}`, images: [{ url: `https://i.scdn.co/image/ab67616d0000b273${i}` }] }
  };
});

/**
 * In-memory Spotify Web API. Installs itself as the axios adapter, so no
 * request leaves the process. Other hosts can be handled with `routes`.
 */
function installFakeSpotify() {
  const state = { current: TRACKS[0], progress: 10000, playing: true, queue: [], radio: [], calls: [] };
  const routes = [];
  const byId = (id) => TRACKS.find((t) => t.id === String(id).replace('spotify:track:', ''));
  const reply = (config, data, status = 200) => ({ data, status, statusText: 'OK', headers: {}, config, request: {} });
  const fail = (config, status, data) => {
    throw new axios.AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, {}, reply(config, data, status));
  };
  const parse = (raw) => {
    if (raw == null) return {};
    try { return JSON.parse(raw); } catch { return Object.fromEntries(new URLSearchParams(String(raw))); }
  };

  const previous = axios.defaults.adapter;
  axios.defaults.adapter = async (config) => {
    const url = new URL(axios.getUri(config));
    const method = (config.method || 'get').toLowerCase();
    const body = parse(config.data);
    for (const route of routes) {
      const out = await route({ url, method, body, config });
      if (out) return out.status >= 400 ? fail(config, out.status, out.data) : reply(config, out.data, out.status || 200);
    }
    if (url.host === 'accounts.spotify.com') {
      return reply(config, { access_token: 'fake-access', refresh_token: 'fake-refresh', expires_in: 3600 });
    }
    if (url.host !== 'api.spotify.com') return fail(config, 404, { error: `No fake for ${url.host}` });
    const path = url.pathname.replace(/^\/v1/, '');
    state.calls.push(`${method} ${path}`);
    let m;
    if (path === '/me') return reply(config, { id: 'fake-user', display_name: 'Fake Host' });
    if (path === '/search') {
      const q = String(url.searchParams.get('q') || '').toLowerCase();
      const items = TRACKS.filter((t) => `${t.name} ${t.artists[0].name}`.toLowerCase().includes(q));
      return reply(config, { tracks: { items } });
    }
    if ((m = path.match(/^\/tracks\/(.+)$/))) {
      const t = byId(m[1]);
      return t ? reply(config, t) : fail(config, 404, { error: { status: 404, message: 'not found' } });
    }
    if ((m = path.match(/^\/playlists\/([^/]+)(\/tracks)?$/))) {
      return reply(config, m[2]
        ? { items: TRACKS.slice(1, 4).map((track) => ({ track })), next: null }
        : { id: m[1], name: 'Fake playlist', public: true });
    }
    if ((m = path.match(/^\/albums\/([^/]+)(\/tracks)?$/))) {
      return reply(config, m[2] ? { items: TRACKS.slice(4, 6), next: null } : { id: m[1], name: 'Fake album' });
    }
    if (path === '/me/player/currently-playing') {
      if (!state.current) return reply(config, '', 204);
      return reply(config, { item: state.current, progress_ms: state.progress, is_playing: state.playing, currently_playing_type: 'track' });
    }
    if (path === '/me/player/queue' && method === 'get') {
      return reply(config, { currently_playing: state.current, queue: [...state.queue, ...state.radio] });
    }
    if (path === '/me/player/queue') {
      state.queue.push(byId(url.searchParams.get('uri')));
      return reply(config, '', 204);
    }
    if (path === '/me/player/play') {
      if (body.uris) {
        state.current = byId(body.uris[0]);
        state.progress = body.position_ms || 0;
        state.queue = [];
      }
      state.playing = true;
      return reply(config, '', 204);
    }
    if (path === '/me/player/pause') {
      state.playing = false;
      return reply(config, '', 204);
    }
    if (path === '/me/player/next') {
      state.current = state.queue.shift() || state.radio[0] || TRACKS[0];
      state.progress = 0;
      state.playing = true;
      return reply(config, '', 204);
    }
    if (path === '/me/player/seek') {
      state.progress = Number(url.searchParams.get('position_ms'));
      return reply(config, '', 204);
    }
    return fail(config, 404, { error: { status: 404, message: `No fake for ${path}` } });
  };

  return {
    state,
    routes,
    tracks: TRACKS,
    reset() {
      Object.assign(state, { current: TRACKS[0], progress: 10000, playing: true, queue: [], radio: [], calls: [] });
    },
    restore() { axios.defaults.adapter = previous; }
  };
}

module.exports = { installFakeSpotify, TRACKS };
