// -----------------------------------------------------------------------------
// TIDAL cloud client: OAuth2 device authorization + the catalog calls the
// music player needs (library, search, playlist/album tracks).
//
// The user's tokens live in /data/tidal-tokens.json (the only writable volume),
// never in the logs. `fetch` is injectable so the tests never touch the network.
// -----------------------------------------------------------------------------

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MUSIC_MEDIA_TYPES } from '@gladysassistant/integration-sdk';

export const AUTH_URL = 'https://auth.tidal.com/v1/oauth2';
export const API_URL = 'https://api.tidal.com/v1';
const IMAGE_URL = 'https://resources.tidal.com/images';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const SCOPE = 'r_usr w_usr';
// Refresh a little before the real expiry, so a call never races it.
const EXPIRY_MARGIN_MS = 60_000;
// `fetch` alone waits up to 5 minutes for a silent server: every request gives
// up after this deadline instead.
export const REQUEST_TIMEOUT_MS = 15_000;

export const TOKEN_FILE = process.env.TIDAL_TOKEN_FILE ?? '/data/tidal-tokens.json';

export class TidalAuthError extends Error {}

const basicAuth = (config) =>
  `Basic ${Buffer.from(`${config.client_id}:${config.client_secret}`).toString('base64')}`;

/** Artwork URL (640 px) from a TIDAL image uuid, `null` without cover. */
export function imageUrl(uuid) {
  return uuid ? `${IMAGE_URL}/${String(uuid).replaceAll('-', '/')}/640x640.jpg` : null;
}

/** Convert a TIDAL track, album or playlist into a Gladys MediaItem. */
export function toMediaItem(gladys, type, raw) {
  const cover = imageUrl(raw.album?.cover ?? raw.cover ?? raw.squareImage ?? raw.image);
  const common = {
    id: String(raw.uuid ?? raw.id),
    type,
    title: String(raw.title ?? raw.name ?? ''),
    artwork_key: cover ? gladys.artworkKey(cover) : null,
  };
  if (type === MUSIC_MEDIA_TYPES.TRACK) {
    return {
      ...common,
      subtitle: raw.artist?.name ?? raw.artists?.[0]?.name ?? null,
      duration: Number.isFinite(raw.duration) ? Math.round(raw.duration) : null,
      browsable: false,
      playable: true,
    };
  }
  const isPlaylist = type === MUSIC_MEDIA_TYPES.PLAYLIST;
  return {
    ...common,
    subtitle: isPlaylist ? (raw.description ?? null) : (raw.artist?.name ?? null),
    duration: null,
    browsable: true,
    playable: true,
  };
}

export class TidalClient {
  constructor({ fetchImpl = globalThis.fetch, tokenFile = TOKEN_FILE } = {}) {
    this.fetch = fetchImpl;
    this.tokenFile = tokenFile;
    this.tokens = null;
    this.loaded = false;
  }

  async #load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      this.tokens = JSON.parse(await readFile(this.tokenFile, 'utf8'));
    } catch {
      this.tokens = null;
    }
  }

  async #save(tokens) {
    this.tokens = tokens;
    this.loaded = true;
    if (tokens === null) {
      await writeFile(this.tokenFile, '{}', { mode: 0o600 }).catch(() => {});
      return;
    }
    await mkdir(dirname(this.tokenFile), { recursive: true });
    await writeFile(this.tokenFile, JSON.stringify(tokens), { mode: 0o600 });
  }

  async isLinked() {
    await this.#load();
    return Boolean(this.tokens?.refresh_token);
  }

  async unlink() {
    await this.#load();
    await this.#save(null);
  }

  async #form(path, params, config) {
    const response = await this.fetch(`${AUTH_URL}/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: basicAuth(config),
      },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    // An unreadable body is an empty answer, but a body cut by the deadline is
    // a timeout.
    const body = await response.json().catch((err) => {
      if (err?.name === 'TimeoutError') throw err;
      return {};
    });
    return { status: response.status, body };
  }

  /** Start the device authorization: the user opens `url` and approves. */
  async startLink(config) {
    if (!config.client_id || !config.client_secret) {
      throw new TidalAuthError('client_id and client_secret are required');
    }
    const { status, body } = await this.#form(
      'device_authorization',
      { client_id: config.client_id, scope: SCOPE },
      config,
    );
    if (status !== 200 || !body.deviceCode) {
      throw new TidalAuthError(`TIDAL refused the authorization (HTTP ${status})`);
    }
    const url = String(body.verificationUriComplete ?? body.verificationUri);
    return {
      deviceCode: body.deviceCode,
      userCode: body.userCode,
      url: url.startsWith('http') ? url : `https://${url}`,
      interval: Number(body.interval ?? 2),
      expiresIn: Number(body.expiresIn ?? 300),
    };
  }

  /**
   * Wait for the user's approval (poll at the interval TIDAL asks for).
   * Resolves `true` once linked, `false` when the code expired or was denied.
   */
  async waitForLink(config, link, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    const deadline = Date.now() + link.expiresIn * 1000;
    let interval = link.interval;
    while (Date.now() < deadline) {
      await sleep(interval * 1000);
      const { status, body } = await this.#form(
        'token',
        {
          client_id: config.client_id,
          device_code: link.deviceCode,
          grant_type: DEVICE_GRANT,
          scope: SCOPE,
        },
        config,
      );
      if (status === 200 && body.access_token) {
        await this.#save(this.#fromTokenResponse(body, {}));
        return true;
      }
      if (body.error === 'slow_down') interval += 5;
      else if (body.error !== 'authorization_pending') return false;
    }
    return false;
  }

  #fromTokenResponse(body, previous) {
    return {
      access_token: body.access_token,
      refresh_token: body.refresh_token ?? previous.refresh_token,
      user_id: body.user?.userId ?? previous.user_id,
      expires_at: Date.now() + Number(body.expires_in ?? 3600) * 1000,
    };
  }

  async #accessToken(config) {
    await this.#load();
    if (!this.tokens?.refresh_token) throw new TidalAuthError('TIDAL account not linked');
    if (this.tokens.expires_at - EXPIRY_MARGIN_MS > Date.now()) return this.tokens.access_token;
    const { status, body } = await this.#form(
      'token',
      {
        client_id: config.client_id,
        refresh_token: this.tokens.refresh_token,
        grant_type: 'refresh_token',
      },
      config,
    );
    if (status !== 200 || !body.access_token) {
      throw new TidalAuthError(`TIDAL token refresh failed (HTTP ${status})`);
    }
    await this.#save(this.#fromTokenResponse(body, this.tokens));
    return this.tokens.access_token;
  }

  async #get(path, config, query = {}) {
    const token = await this.#accessToken(config);
    const params = new URLSearchParams({ countryCode: config.country_code, ...query });
    const response = await this.fetch(`${API_URL}${path}?${params}`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 401) throw new TidalAuthError('TIDAL rejected the token');
    if (!response.ok) throw new Error(`TIDAL API error (HTTP ${response.status}) on ${path}`);
    return response.json();
  }

  /** The user's playlists, favorite albums and favorite tracks as a root. */
  async userPlaylists(config, { offset, limit }) {
    await this.#accessToken(config);
    const data = await this.#get(`/users/${this.tokens.user_id}/playlists`, config, {
      offset,
      limit,
    });
    return { items: data.items ?? [], total: data.totalNumberOfItems ?? null };
  }

  async favoriteAlbums(config, { offset, limit }) {
    await this.#accessToken(config);
    const data = await this.#get(`/users/${this.tokens.user_id}/favorites/albums`, config, {
      offset,
      limit,
    });
    return { items: (data.items ?? []).map((entry) => entry.item), total: data.totalNumberOfItems };
  }

  async favoriteTracks(config, { offset, limit }) {
    await this.#accessToken(config);
    const data = await this.#get(`/users/${this.tokens.user_id}/favorites/tracks`, config, {
      offset,
      limit,
    });
    return { items: (data.items ?? []).map((entry) => entry.item), total: data.totalNumberOfItems };
  }

  async tracksOf(config, type, id, { offset = 0, limit = 100 } = {}) {
    const path = type === MUSIC_MEDIA_TYPES.ALBUM ? 'albums' : 'playlists';
    const data = await this.#get(`/${path}/${encodeURIComponent(id)}/tracks`, config, {
      offset,
      limit,
    });
    return { items: data.items ?? [], total: data.totalNumberOfItems ?? null };
  }

  async track(config, id) {
    return this.#get(`/tracks/${encodeURIComponent(id)}`, config);
  }

  async search(config, query, type, limit) {
    const types = { track: 'TRACKS', album: 'ALBUMS', playlist: 'PLAYLISTS' };
    const data = await this.#get('/search', config, {
      query,
      limit,
      types: types[type] ?? 'TRACKS,ALBUMS,PLAYLISTS',
    });
    return {
      track: data.tracks?.items ?? [],
      album: data.albums?.items ?? [],
      playlist: data.playlists?.items ?? [],
    };
  }
}
