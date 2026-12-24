// -----------------------------------------------------------------------------
// TIDAL cloud client for third-party applications (TIDAL developer portal):
//
// - account link: OAuth2 authorization code with PKCE, the only user sign-in
//   TIDAL opens to third-party applications (its device login is reserved to
//   TIDAL's own apps). Authorize on login.tidal.com, tokens on auth.tidal.com.
// - catalog: the TIDAL API v2 (openapi.tidal.com/v2, JSON:API documents,
//   cursor pagination). The legacy api.tidal.com/v1 is not open to them.
//
// Every catalog call returns the same flat "raw" objects the rest of the code
// reads (`toMediaItem`, the player), so the v2 shapes stay in this file:
//   track    { id, title, duration (s), artist: { name }, album: { id, title, cover } }
//   album    { id, title, artist: { name }, cover }
//   playlist { uuid, title, description, image }
// where `cover` / `image` are artwork URLs (or null).
//
// The user's tokens live in /data/tidal-tokens.json (the only writable volume),
// never in the logs. `fetch` is injectable so the tests never touch the network.
// -----------------------------------------------------------------------------

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MUSIC_MEDIA_TYPES } from '@gladysassistant/integration-sdk';

export const LOGIN_URL = 'https://login.tidal.com/authorize';
export const TOKEN_URL = 'https://auth.tidal.com/v1/oauth2/token';
export const API_URL = 'https://openapi.tidal.com/v2';
const LEGACY_IMAGE_URL = 'https://resources.tidal.com/images';
// Read-only scopes of the TIDAL API v2 for what this integration shows.
export const SCOPES = ['user.read', 'collection.read', 'playlists.read', 'search.read'];
// Refresh a little before the real expiry, so a call never races it.
const EXPIRY_MARGIN_MS = 60_000;
// `fetch` alone waits up to 5 minutes for a silent server: every request gives
// up after this deadline instead.
export const REQUEST_TIMEOUT_MS = 15_000;
// A sign-in the user never finishes is forgotten after this delay.
const PENDING_LINK_TTL_MS = 15 * 60_000;
// `filter[id]` takes at most 20 ids per request.
const FILTER_MAX = 20;
// Cursor pages walked at most for one browse request (TIDAL serves ~20 items
// per page): a guard against a cursor that never ends.
const MAX_PAGES = 25;
// Preferred artwork width, in pixels (the Gladys music panel shows ~300 px).
const ARTWORK_WIDTH = 640;

export const TOKEN_FILE = process.env.TIDAL_TOKEN_FILE ?? '/data/tidal-tokens.json';

export class TidalAuthError extends Error {}

const base64Url = (buffer) => buffer.toString('base64url');

/**
 * Artwork URL: a v2 artwork href is used as is; an old TIDAL image uuid
 * (still found in queues built by earlier versions) becomes its resource URL.
 */
export function imageUrl(value) {
  if (!value) return null;
  const text = String(value);
  if (/^https?:\/\//.test(text)) return text;
  return `${LEGACY_IMAGE_URL}/${text.replaceAll('-', '/')}/640x640.jpg`;
}

/** Seconds of an ISO 8601 duration (`PT3M25S`, `PT1H2M3.5S`), null if unreadable. */
export function parseDuration(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?)?$/.exec(
    String(value ?? ''),
  );
  if (!match) return null;
  const [, d = 0, h = 0, m = 0, s = 0] = match;
  return Number(d) * 86400 + Number(h) * 3600 + Number(m) * 60 + Number(s);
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

// --- JSON:API helpers --------------------------------------------------------

/** Index the `included` resources of a document by `type:id`. */
function indexIncluded(document, into = new Map()) {
  for (const resource of document?.included ?? [])
    into.set(`${resource.type}:${resource.id}`, resource);
  return into;
}

/** Resources a relationship points to, looked up in the included index. */
function related(resource, name, index) {
  const data = resource?.relationships?.[name]?.data;
  const refs = Array.isArray(data) ? data : data ? [data] : [];
  return refs.map((ref) => index.get(`${ref.type}:${ref.id}`)).filter(Boolean);
}

/** Pick the artwork file closest above the preferred width (else the largest). */
export function pickArtwork(artwork) {
  const files = (artwork?.attributes?.files ?? []).filter((f) => f?.href);
  if (files.length === 0) return null;
  const width = (f) => Number(f.meta?.width) || 0;
  const above = files.filter((f) => width(f) >= ARTWORK_WIDTH).sort((a, b) => width(a) - width(b));
  if (above.length) return above[0].href;
  return files.sort((a, b) => width(b) - width(a))[0].href;
}

const coverOf = (resource, index) => pickArtwork(related(resource, 'coverArt', index)[0]);

const trackTitle = (attributes = {}) =>
  attributes.version
    ? `${attributes.title} (${attributes.version})`
    : String(attributes.title ?? '');

// --- Client ------------------------------------------------------------------

export class TidalClient {
  constructor({ fetchImpl = globalThis.fetch, tokenFile = TOKEN_FILE } = {}) {
    this.fetch = fetchImpl;
    this.tokenFile = tokenFile;
    this.tokens = null;
    this.loaded = false;
    // state -> { verifier, redirectUri, expiresAt }: sign-ins in progress.
    this.pending = new Map();
    // Cursor of each item offset already reached, per list: browsing page N
    // does not walk pages 1..N-1 again.
    this.cursors = new Map();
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
    this.cursors.clear();
    await this.#save(null);
  }

  // --- Account link (authorization code + PKCE) ------------------------------

  /**
   * Build the TIDAL sign-in URL for the Gladys "Connect" button and remember
   * the PKCE verifier of this attempt, keyed by its anti-CSRF `state`.
   */
  authorizeUrl(config, redirectUri) {
    if (!config.client_id) throw new TidalAuthError('client_id is required');
    if (!redirectUri) throw new TidalAuthError('Gladys gave no redirect URI');
    const now = Date.now();
    for (const [key, entry] of this.pending) if (entry.expiresAt < now) this.pending.delete(key);
    const state = randomUUID();
    const verifier = base64Url(randomBytes(32));
    const challenge = base64Url(createHash('sha256').update(verifier).digest());
    this.pending.set(state, { verifier, redirectUri, expiresAt: now + PENDING_LINK_TTL_MS });
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: config.client_id,
      redirect_uri: redirectUri,
      scope: SCOPES.join(' '),
      code_challenge_method: 'S256',
      code_challenge: challenge,
      state,
    });
    return `${LOGIN_URL}?${query}`;
  }

  /** Exchange the code TIDAL sent back for tokens, and store them. */
  async completeLink(config, { code, state, redirectUri }) {
    const entry = this.pending.get(state);
    this.pending.delete(state);
    if (!entry || entry.expiresAt < Date.now()) {
      throw new TidalAuthError('Unknown or expired sign-in, click Connect again');
    }
    if (!code) throw new TidalAuthError('TIDAL sent back no authorization code');
    const { status, body } = await this.#token(config, {
      grant_type: 'authorization_code',
      code,
      code_verifier: entry.verifier,
      redirect_uri: redirectUri ?? entry.redirectUri,
      scope: SCOPES.join(' '),
    });
    if (status !== 200 || !body.access_token || !body.refresh_token) {
      throw new TidalAuthError(`TIDAL refused the sign-in (HTTP ${status}${detail(body)})`);
    }
    this.cursors.clear();
    await this.#save(this.#fromTokenResponse(body, {}));
  }

  async #token(config, params) {
    const response = await this.fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: new URLSearchParams({
        client_id: config.client_id,
        ...(config.client_secret ? { client_secret: config.client_secret } : {}),
        ...params,
      }).toString(),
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

  #fromTokenResponse(body, previous) {
    return {
      access_token: body.access_token,
      refresh_token: body.refresh_token ?? previous.refresh_token,
      user_id: body.user_id ?? previous.user_id ?? null,
      expires_at: Date.now() + Number(body.expires_in ?? 3600) * 1000,
    };
  }

  async #accessToken(config) {
    await this.#load();
    if (!this.tokens?.refresh_token) throw new TidalAuthError('TIDAL account not linked');
    if (this.tokens.expires_at - EXPIRY_MARGIN_MS > Date.now()) return this.tokens.access_token;
    const { status, body } = await this.#token(config, {
      grant_type: 'refresh_token',
      refresh_token: this.tokens.refresh_token,
      scope: SCOPES.join(' '),
    });
    if (status !== 200 || !body.access_token) {
      throw new TidalAuthError(`TIDAL token refresh failed (HTTP ${status}${detail(body)})`);
    }
    await this.#save(this.#fromTokenResponse(body, this.tokens));
    return this.tokens.access_token;
  }

  // --- TIDAL API v2 ----------------------------------------------------------

  async #get(path, config, query = {}) {
    const token = await this.#accessToken(config);
    const params = new URLSearchParams();
    // Array parameters (`include`, `filter[id]`) are repeated, the default
    // OpenAPI serialization of the TIDAL API v2 (`include=a&include=b`).
    for (const [key, value] of Object.entries(query)) {
      for (const item of [value].flat()) {
        if (item !== undefined && item !== null && item !== '') params.append(key, String(item));
      }
    }
    const qs = params.toString();
    const response = await this.fetch(`${API_URL}${path}${qs ? `?${qs}` : ''}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.api+json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 401) throw new TidalAuthError('TIDAL rejected the token');
    if (!response.ok) {
      const body = await response.json().catch((err) => {
        if (err?.name === 'TimeoutError') throw err;
        return {};
      });
      throw new Error(`TIDAL API error (HTTP ${response.status}${detail(body)}) on ${path}`);
    }
    return response.json();
  }

  /**
   * Items `offset`..`offset + limit` of a cursor-paginated relationship.
   * Returns the resource identifiers, the included resources of the pages
   * read, and the total when the end of the list was reached.
   */
  async #slice(path, config, query, { offset = 0, limit = 50 }) {
    const listKey = `${path}?${new URLSearchParams(query)}`;
    const known = this.cursors.get(listKey) ?? new Map([[0, null]]);
    this.cursors.set(listKey, known);
    // Start from the furthest known cursor at or before the offset.
    let position = 0;
    for (const key of known.keys()) if (key <= offset && key > position) position = key;
    let cursor = known.get(position);
    const refs = [];
    const index = new Map();
    let total = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const document = await this.#get(path, config, { ...query, 'page[cursor]': cursor });
      const data = Array.isArray(document.data) ? document.data : [];
      indexIncluded(document, index);
      data.forEach((ref, i) => {
        if (position + i >= offset && refs.length < limit) refs.push(ref);
      });
      position += data.length;
      cursor = document.links?.meta?.nextCursor ?? null;
      if (!cursor || data.length === 0) {
        total = position;
        break;
      }
      known.set(position, cursor);
      if (position >= offset + limit) break;
    }
    return { refs, index, total };
  }

  /** Fetch resources by id (20 per request) with their related resources. */
  async #byIds(path, config, ids, include, extra = {}) {
    const index = new Map();
    const unique = [...new Set(ids.map(String))];
    for (let i = 0; i < unique.length; i += FILTER_MAX) {
      const document = await this.#get(path, config, {
        countryCode: config.country_code,
        'filter[id]': unique.slice(i, i + FILTER_MAX),
        include: include.split(','),
        ...extra,
      });
      for (const resource of document.data ?? [])
        index.set(`${resource.type}:${resource.id}`, resource);
      indexIncluded(document, index);
    }
    return index;
  }

  /** Flat raw tracks, in the order of `ids` (unavailable ones dropped). */
  async #tracks(config, ids) {
    if (ids.length === 0) return [];
    const index = await this.#byIds('/tracks', config, ids, 'albums,artists');
    const albumIds = [];
    for (const id of ids) {
      const album = related(index.get(`tracks:${id}`), 'albums', index)[0];
      if (album) albumIds.push(album.id);
    }
    // Album covers: a second request, the cover art hangs off the album.
    const covers = albumIds.length
      ? await this.#byIds('/albums', config, albumIds, 'coverArt')
      : new Map();
    return ids
      .map((id) => index.get(`tracks:${id}`))
      .filter(Boolean)
      .map((track) => {
        const album = related(track, 'albums', index)[0];
        const artists = related(track, 'artists', index).map((a) => ({
          name: a.attributes?.name ?? '',
        }));
        const fullAlbum = album ? covers.get(`albums:${album.id}`) : null;
        return {
          id: track.id,
          title: trackTitle(track.attributes),
          duration: parseDuration(track.attributes?.duration),
          artist: artists[0] ?? null,
          artists,
          album: album
            ? {
                id: album.id,
                title: album.attributes?.title ?? '',
                cover: fullAlbum ? coverOf(fullAlbum, covers) : null,
              }
            : null,
        };
      });
  }

  async #albums(config, ids) {
    if (ids.length === 0) return [];
    const index = await this.#byIds('/albums', config, ids, 'artists,coverArt');
    return ids
      .map((id) => index.get(`albums:${id}`))
      .filter(Boolean)
      .map((album) => ({
        id: album.id,
        title: album.attributes?.title ?? '',
        artist:
          related(album, 'artists', index).map((a) => ({ name: a.attributes?.name ?? '' }))[0] ??
          null,
        cover: coverOf(album, index),
      }));
  }

  async #playlists(config, ids) {
    if (ids.length === 0) return [];
    const index = await this.#byIds('/playlists', config, ids, 'coverArt');
    return ids
      .map((id) => index.get(`playlists:${id}`))
      .filter(Boolean)
      .map((playlist) => ({
        uuid: playlist.id,
        title: playlist.attributes?.name ?? '',
        description: playlist.attributes?.description || null,
        image: coverOf(playlist, index),
      }));
  }

  #idsOf(refs, type) {
    return refs.filter((ref) => ref.type === type).map((ref) => ref.id);
  }

  /** The playlists of the user's collection. */
  async userPlaylists(config, page) {
    const { refs, total } = await this.#slice(
      '/userCollectionPlaylists/me/relationships/items',
      config,
      { collectionView: 'FLAT' },
      page,
    );
    return { items: await this.#playlists(config, this.#idsOf(refs, 'playlists')), total };
  }

  async favoriteAlbums(config, page) {
    const { refs, total } = await this.#slice(
      '/userCollectionAlbums/me/relationships/items',
      config,
      {},
      page,
    );
    return { items: await this.#albums(config, this.#idsOf(refs, 'albums')), total };
  }

  async favoriteTracks(config, page) {
    const { refs, total } = await this.#slice(
      '/userCollectionTracks/me/relationships/items',
      config,
      {},
      page,
    );
    return { items: await this.#tracks(config, this.#idsOf(refs, 'tracks')), total };
  }

  /** The tracks of an album or a playlist (videos are left out). */
  async tracksOf(config, type, id, { offset = 0, limit = 100 } = {}) {
    const path = type === MUSIC_MEDIA_TYPES.ALBUM ? 'albums' : 'playlists';
    const { refs, total } = await this.#slice(
      `/${path}/${encodeURIComponent(id)}/relationships/items`,
      config,
      { countryCode: config.country_code },
      { offset, limit },
    );
    return { items: await this.#tracks(config, this.#idsOf(refs, 'tracks')), total };
  }

  async track(config, id) {
    const [track] = await this.#tracks(config, [String(id)]);
    if (!track) throw new Error(`TIDAL track ${id} is not available`);
    return track;
  }

  // --- Playback feasibility probe --------------------------------------------
  //
  // Whether a speaker could play TIDAL streams depends on what TIDAL answers a
  // third-party application: a refusal, an encrypted stream, or a playable
  // HLS playlist. The probe asks for one track's manifest with the user token
  // and with an application (client credentials) token, then reads the HLS
  // playlist. It reports codes and formats only: never a URL (they are
  // signed) nor a token.

  async probeStream(config, trackId) {
    // Each probe reports its own failure (network, timeout) instead of
    // failing the whole diagnostic.
    const attempt = async (auth, getToken) => {
      try {
        return { auth, ...(await this.#probeManifest(await getToken(), trackId, config)) };
      } catch (err) {
        return { auth, error: err.message };
      }
    };
    return [
      await attempt('user', () => this.#accessToken(config)),
      await attempt('client', async () => {
        const { status, body } = await this.#token(config, { grant_type: 'client_credentials' });
        if (status !== 200 || !body.access_token) {
          throw new Error(`token refused (HTTP ${status}${detail(body)})`);
        }
        return body.access_token;
      }),
    ];
  }

  async #probeManifest(token, trackId, config) {
    const params = new URLSearchParams({
      manifestType: 'HLS',
      uriScheme: 'HTTPS',
      usage: 'PLAYBACK',
      adaptive: 'false',
      countryCode: config.country_code,
    });
    for (const format of ['AACLC', 'HEAACV1']) params.append('formats', format);
    const response = await this.fetch(
      `${API_URL}/trackManifests/${encodeURIComponent(trackId)}?${params}`,
      {
        headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.api+json' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = body.errors?.[0] ?? {};
      return { status: response.status, code: error.code ?? null, detail: error.detail ?? null };
    }
    const attributes = body.data?.attributes ?? {};
    const result = {
      status: response.status,
      presentation: attributes.trackPresentation ?? null,
      previewReason: attributes.previewReason ?? null,
      formats: attributes.formats ?? [],
      drm: Boolean(attributes.drmData),
      uriScheme: attributes.uri?.split(':')[0] ?? null,
    };
    if (result.uriScheme !== 'https') return result;
    // The playlist tells whether the segments are encrypted (EXT-X-KEY).
    try {
      const playlist = await this.fetch(attributes.uri, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const text = await playlist.text();
      result.playlist = {
        status: playlist.status,
        hls: text.startsWith('#EXTM3U'),
        keys: [...new Set([...text.matchAll(/#EXT-X-KEY:METHOD=([A-Z0-9-]+)/g)].map((m) => m[1]))],
        variants: (text.match(/#EXT-X-STREAM-INF/g) ?? []).length,
        segments: (text.match(/#EXTINF/g) ?? []).length,
      };
    } catch (err) {
      result.playlist = { error: err.message };
    }
    return result;
  }

  async search(config, query, type, limit) {
    const relationships = { track: 'tracks', album: 'albums', playlist: 'playlists' };
    const wanted =
      type && relationships[type] ? [relationships[type]] : Object.values(relationships);
    const document = await this.#get('/searchResults', config, {
      'filter[query]': query,
      countryCode: config.country_code,
      include: wanted,
    });
    const result = Array.isArray(document.data) ? document.data[0] : document.data;
    const ids = (name) =>
      (result?.relationships?.[name]?.data ?? []).slice(0, limit).map((ref) => ref.id);
    return {
      track: wanted.includes('tracks') ? await this.#tracks(config, ids('tracks')) : [],
      album: wanted.includes('albums') ? await this.#albums(config, ids('albums')) : [],
      playlist: wanted.includes('playlists') ? await this.#playlists(config, ids('playlists')) : [],
    };
  }
}

/** The short reason TIDAL gives in an error body, for the logs. */
function detail(body) {
  const reason =
    body?.errors?.[0]?.detail ?? body?.error_description ?? body?.error ?? body?.userMessage;
  return reason ? `: ${String(reason).slice(0, 160)}` : '';
}
