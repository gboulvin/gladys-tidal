// Shared fixtures: a fake TIDAL catalog served through an injected `fetch`.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { TidalClient } from '../src/tidal.js';
import { Player } from '../src/player.js';
import { normalizeConfig } from '../src/config.js';

export const config = normalizeConfig({ client_id: 'cid', client_secret: 'secret' });

export const TRACKS = [
  {
    id: 1,
    title: 'One',
    duration: 100,
    artist: { name: 'A' },
    album: { title: 'Alb', cover: 'aa-bb' },
  },
  {
    id: 2,
    title: 'Two',
    duration: 200,
    artist: { name: 'B' },
    album: { title: 'Alb', cover: 'aa-bb' },
  },
];

const json = (body, status = 200) => ({ status, ok: status < 400, json: async () => body });

/** A fetch that answers the TIDAL endpoints; `calls` records every request. */
export function fakeFetch(overrides = {}) {
  const calls = [];
  const impl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const u = new URL(url);
    if (overrides[u.pathname]) return overrides[u.pathname](u, init);
    if (u.pathname.endsWith('/device_authorization')) {
      return json({
        deviceCode: 'dc',
        userCode: 'ABCDE',
        verificationUriComplete: 'link.tidal.com/ABCDE',
        interval: 1,
        expiresIn: 60,
      });
    }
    if (u.pathname.endsWith('/token')) {
      return json({
        access_token: 'at',
        refresh_token: 'rt',
        expires_in: 3600,
        user: { userId: 7 },
      });
    }
    if (u.pathname.endsWith('/playlists')) {
      return json({
        items: [{ uuid: 'p-1', title: 'Mix', description: 'd' }],
        totalNumberOfItems: 1,
      });
    }
    if (u.pathname.endsWith('/favorites/albums')) {
      return json({
        items: [{ item: { id: 9, title: 'Alb', artist: { name: 'A' } } }],
        totalNumberOfItems: 1,
      });
    }
    if (u.pathname.endsWith('/favorites/tracks')) {
      return json({ items: TRACKS.map((item) => ({ item })), totalNumberOfItems: 2 });
    }
    if (u.pathname.endsWith('/tracks') && /\/(playlists|albums)\//.test(u.pathname)) {
      return json({ items: TRACKS, totalNumberOfItems: 2 });
    }
    if (u.pathname.startsWith('/v1/tracks/')) return json(TRACKS[0]);
    if (u.pathname.endsWith('/search')) {
      return json({
        tracks: { items: TRACKS },
        albums: { items: [] },
        playlists: { items: [{ uuid: 'p-1', title: 'Mix' }] },
      });
    }
    return json({}, 404);
  };
  impl.calls = calls;
  return impl;
}

/** A linked client (tokens already stored) and its player on a fake Gladys. */
export async function setup(overrides) {
  const dir = await mkdtemp(join(tmpdir(), 'tidal-'));
  const fetchImpl = fakeFetch(overrides);
  const client = new TidalClient({ fetchImpl, tokenFile: join(dir, 'tokens.json') });
  const link = await client.startLink(config);
  await client.waitForLink(config, link, { sleep: async () => {} });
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
