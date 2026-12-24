// Shared fixtures: a fake TIDAL (sign-in + API v2 JSON:API documents) served
// through an injected `fetch`.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { TidalClient } from '../src/tidal.js';
import { Player } from '../src/player.js';
import { normalizeConfig } from '../src/config.js';

export const config = normalizeConfig({ client_id: 'cid', client_secret: 'secret' });
export const REDIRECT_URI = 'https://my.gladysassistant.com/redirect/oauth';

const artwork = (id) => ({
  id,
  type: 'artworks',
  attributes: {
    mediaType: 'IMAGE',
    files: [
      { href: `https://img/${id}/160.jpg`, meta: { width: 160, height: 160 } },
      { href: `https://img/${id}/640.jpg`, meta: { width: 640, height: 640 } },
      { href: `https://img/${id}/1280.jpg`, meta: { width: 1280, height: 1280 } },
    ],
  },
});
const artists = {
  a: { id: 'a', type: 'artists', attributes: { name: 'A' } },
  b: { id: 'b', type: 'artists', attributes: { name: 'B' } },
};
const rel = (type, ...ids) => ({ data: ids.map((id) => ({ id, type })), links: { self: 'x' } });

export const RESOURCES = {
  tracks: {
    1: {
      id: '1',
      type: 'tracks',
      attributes: { title: 'One', duration: 'PT1M40S' },
      relationships: { albums: rel('albums', '9'), artists: rel('artists', 'a') },
    },
    2: {
      id: '2',
      type: 'tracks',
      attributes: { title: 'Two', duration: 'PT3M20S' },
      relationships: { albums: rel('albums', '9'), artists: rel('artists', 'b') },
    },
  },
  albums: {
    9: {
      id: '9',
      type: 'albums',
      attributes: { title: 'Alb' },
      relationships: { artists: rel('artists', 'a'), coverArt: rel('artworks', 'art-9') },
    },
  },
  playlists: {
    'p-1': {
      id: 'p-1',
      type: 'playlists',
      attributes: { name: 'Mix', description: 'd' },
      relationships: { coverArt: rel('artworks', 'art-p') },
    },
  },
};

const json = (body, status = 200) => ({ status, ok: status < 400, json: async () => body });
const document = (data, included = [], nextCursor) => ({
  data,
  included,
  links: { self: 'x', ...(nextCursor ? { next: 'n', meta: { nextCursor } } : {}) },
});

/** Included resources a `filter[id]` request asks for. */
function includedFor(resources, include) {
  const wanted = new Set(include);
  const out = new Map();
  for (const resource of resources) {
    for (const [name, value] of Object.entries(resource.relationships ?? {})) {
      if (!wanted.has(name)) continue;
      for (const ref of value.data) {
        const found =
          ref.type === 'artworks'
            ? artwork(ref.id)
            : ref.type === 'artists'
              ? artists[ref.id]
              : // A related resource comes without its own relationships,
                // like TIDAL's `include` does.
                { ...RESOURCES[ref.type][ref.id], relationships: undefined };
        out.set(`${ref.type}:${ref.id}`, found);
      }
    }
  }
  return [...out.values()];
}

/** Pages of a relationship, `pageSize` items each, linked by cursors. */
function paged(refs, u, pageSize) {
  const start = Number(u.searchParams.get('page[cursor]') ?? 0);
  const next = start + pageSize < refs.length ? String(start + pageSize) : undefined;
  return json(document(refs.slice(start, start + pageSize), [], next));
}

/** A fetch that answers the TIDAL endpoints; `calls` records every request. */
export function fakeFetch(overrides = {}, { pageSize = 20 } = {}) {
  const calls = [];
  const impl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const u = new URL(url);
    if (overrides[u.pathname]) return overrides[u.pathname](u, init);
    const path = u.pathname.replace(/^\/v2/, '');
    if (u.hostname === 'auth.tidal.com' && u.pathname === '/v1/oauth2/token') {
      return json({ access_token: 'at', refresh_token: 'rt', expires_in: 3600, user_id: 7 });
    }
    const byIds = /^\/(tracks|albums|playlists)$/.exec(path);
    if (byIds) {
      const ids = u.searchParams.getAll('filter[id]');
      const found = ids.map((id) => RESOURCES[byIds[1]][id]).filter(Boolean);
      return json(document(found, includedFor(found, u.searchParams.getAll('include'))));
    }
    if (path === '/userCollectionPlaylists/me/relationships/items') {
      return paged([{ id: 'p-1', type: 'playlists' }], u, pageSize);
    }
    if (path === '/userCollectionAlbums/me/relationships/items') {
      return paged([{ id: '9', type: 'albums' }], u, pageSize);
    }
    if (path === '/userCollectionTracks/me/relationships/items') {
      return paged(
        [
          { id: '1', type: 'tracks' },
          { id: '2', type: 'tracks' },
        ],
        u,
        pageSize,
      );
    }
    if (/^\/(albums|playlists)\/[^/]+\/relationships\/items$/.test(path)) {
      return paged(
        [
          { id: '1', type: 'tracks' },
          { id: 'v-1', type: 'videos' },
          { id: '2', type: 'tracks' },
        ],
        u,
        pageSize,
      );
    }
    if (path === '/searchResults') {
      return json(
        document([
          {
            id: u.searchParams.get('filter[query]'),
            type: 'searchResults',
            relationships: {
              tracks: rel('tracks', '1', '2'),
              albums: rel('albums'),
              playlists: rel('playlists', 'p-1'),
            },
          },
        ]),
      );
    }
    return json({ errors: [{ detail: 'not found' }] }, 404);
  };
  impl.calls = calls;
  return impl;
}

/** Link a client the way Gladys does: authorize URL, then callback. */
export async function link(client) {
  const url = new URL(client.authorizeUrl(config, REDIRECT_URI));
  await client.completeLink(config, {
    code: 'the-code',
    state: url.searchParams.get('state'),
    redirectUri: REDIRECT_URI,
  });
  return url;
}

/** A linked client (tokens already stored) and its player on a fake Gladys. */
export async function setup(overrides, options) {
  const dir = await mkdtemp(join(tmpdir(), 'tidal-'));
  const fetchImpl = fakeFetch(overrides, options);
  const client = new TidalClient({ fetchImpl, tokenFile: join(dir, 'tokens.json') });
  await link(client);
  const gladys = createFakeGladys();
  const timers = [];
  const player = new Player({
    gladys,
    client,
    getConfig: () => config,
    setTimer: (fn, ms) => timers.push({ fn, ms }) && timers.at(-1),
    clearTimer: (t) => timers.splice(timers.indexOf(t), 1),
  });
  return { dir, fetchImpl, client, gladys, player, timers };
}
