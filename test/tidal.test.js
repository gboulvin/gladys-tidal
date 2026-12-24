import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { validateMediaItems } from '@gladysassistant/integration-sdk';
import {
  SCOPES,
  TidalAuthError,
  TidalClient,
  imageUrl,
  parseDuration,
  pickArtwork,
  toMediaItem,
} from '../src/tidal.js';
import { browse, search } from '../src/catalog.js';
import { REDIRECT_URI, config, fakeFetch, link, setup } from './helpers.js';

const json200 = (body) => ({ status: 200, ok: true, json: async () => body });
const bodyOf = (call) => Object.fromEntries(new URLSearchParams(call.init.body));

test('Connect opens the TIDAL sign-in with PKCE, the scopes and the Gladys redirect URI', async () => {
  const client = new TidalClient({ fetchImpl: fakeFetch(), tokenFile: '/tmp/none.json' });
  const url = new URL(client.authorizeUrl(config, REDIRECT_URI));
  assert.equal(url.origin + url.pathname, 'https://login.tidal.com/authorize');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('client_id'), 'cid');
  assert.equal(url.searchParams.get('redirect_uri'), REDIRECT_URI);
  assert.equal(url.searchParams.get('scope'), SCOPES.join(' '));
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(url.searchParams.get('state'));
  // The device login (reserved to TIDAL's own apps) is gone.
  assert.equal('startLink' in client, false);
});

test('the callback exchanges the code with the PKCE verifier and stores the tokens in /data', async () => {
  const { client, dir, fetchImpl } = await setup();
  assert.equal(await client.isLinked(), true);
  const stored = JSON.parse(await readFile(join(dir, 'tokens.json'), 'utf8'));
  assert.equal(stored.refresh_token, 'rt');
  const exchange = bodyOf(fetchImpl.calls.find((c) => c.url.endsWith('/v1/oauth2/token')));
  assert.equal(exchange.grant_type, 'authorization_code');
  assert.equal(exchange.code, 'the-code');
  assert.equal(exchange.redirect_uri, REDIRECT_URI);
  assert.equal(exchange.client_id, 'cid');
  assert.equal(exchange.client_secret, 'secret');
  assert.ok(exchange.code_verifier.length >= 43);
});

test('the verifier sent at the callback matches the challenge of the sign-in URL', async () => {
  const fetchImpl = fakeFetch();
  const client = new TidalClient({ fetchImpl, tokenFile: '/tmp/tidal-pkce.json' });
  const url = await link(client);
  const { code_verifier: verifier } = bodyOf(fetchImpl.calls.at(-1));
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  assert.equal(url.searchParams.get('code_challenge'), challenge);
});

test('a callback with an unknown state is refused and stores nothing', async () => {
  const fetchImpl = fakeFetch();
  const client = new TidalClient({ fetchImpl, tokenFile: '/tmp/tidal-state.json' });
  client.authorizeUrl(config, REDIRECT_URI);
  await assert.rejects(
    client.completeLink(config, { code: 'c', state: 'forged', redirectUri: REDIRECT_URI }),
    TidalAuthError,
  );
  assert.equal(fetchImpl.calls.length, 0);
});

test('a state is used once', async () => {
  const client = new TidalClient({ fetchImpl: fakeFetch(), tokenFile: '/tmp/tidal-once.json' });
  const state = new URL(client.authorizeUrl(config, REDIRECT_URI)).searchParams.get('state');
  await client.completeLink(config, { code: 'c', state, redirectUri: REDIRECT_URI });
  await assert.rejects(
    client.completeLink(config, { code: 'c', state, redirectUri: REDIRECT_URI }),
    TidalAuthError,
  );
});

test('a sign-in TIDAL refuses reports its reason', async () => {
  const client = new TidalClient({
    fetchImpl: fakeFetch({
      '/v1/oauth2/token': async () => ({
        status: 400,
        json: async () => ({ error: 'invalid_grant', error_description: 'bad redirect' }),
      }),
    }),
    tokenFile: '/tmp/tidal-refused.json',
  });
  await assert.rejects(link(client), /HTTP 400: bad redirect/);
  assert.equal(await client.isLinked(), false);
});

test('Connect refuses to start without a client id or a redirect URI', () => {
  const client = new TidalClient({ fetchImpl: fakeFetch(), tokenFile: '/tmp/none.json' });
  assert.throws(() => client.authorizeUrl({ client_id: '' }, REDIRECT_URI), TidalAuthError);
  assert.throws(() => client.authorizeUrl(config, undefined), TidalAuthError);
});

test('an expired token is refreshed before the call, and calls go to the API v2', async () => {
  const { client, fetchImpl } = await setup();
  client.tokens.expires_at = 0;
  await client.userPlaylists(config, { offset: 0, limit: 5 });
  const refresh = fetchImpl.calls.filter((c) => c.init.body?.includes('grant_type=refresh_token'));
  assert.equal(refresh.length, 1);
  const last = fetchImpl.calls.at(-1);
  assert.match(last.url, /^https:\/\/openapi\.tidal\.com\/v2\/playlists\?/);
  assert.match(last.url, /countryCode=US/);
  assert.equal(last.init.headers.authorization, 'Bearer at');
  assert.equal(last.init.headers.accept, 'application/vnd.api+json');
});

test('every TIDAL request carries a deadline', async () => {
  const { client, fetchImpl } = await setup();
  client.tokens.expires_at = 0;
  await client.favoriteTracks(config, { offset: 0, limit: 5 });
  assert.ok(fetchImpl.calls.length >= 4);
  for (const { url, init } of fetchImpl.calls) assert.ok(init.signal instanceof AbortSignal, url);
});

test('a token answer cut by the deadline is a timeout, not an empty answer', async () => {
  let cut = false;
  const { client } = await setup({
    '/v1/oauth2/token': async () =>
      cut
        ? {
            status: 200,
            json: async () => {
              throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
            },
          }
        : json200({ access_token: 'at', refresh_token: 'rt', expires_in: 3600 }),
  });
  cut = true;
  client.tokens.expires_at = 0;
  await assert.rejects(client.userPlaylists(config, { offset: 0, limit: 5 }), {
    name: 'TimeoutError',
  });
});

test('a call without a linked account fails with an auth error', async () => {
  const client = new TidalClient({ fetchImpl: fakeFetch(), tokenFile: '/tmp/absent-tokens.json' });
  await assert.rejects(client.userPlaylists(config, { offset: 0, limit: 1 }), TidalAuthError);
});

test('an API error carries the reason TIDAL gives', async () => {
  const { client } = await setup({
    '/v2/userCollectionTracks/me/relationships/items': async () => ({
      status: 403,
      ok: false,
      json: async () => ({ errors: [{ detail: 'missing scope' }] }),
    }),
  });
  await assert.rejects(
    client.favoriteTracks(config, { offset: 0, limit: 5 }),
    /403: missing scope/,
  );
});

test('tracks come back flat: duration in seconds, artist, album and its cover', async () => {
  const { client } = await setup();
  const { items, total } = await client.favoriteTracks(config, { offset: 0, limit: 10 });
  assert.equal(total, 2);
  assert.deepEqual(items[0], {
    id: '1',
    title: 'One',
    duration: 100,
    artist: { name: 'A' },
    artists: [{ name: 'A' }],
    album: { id: '9', title: 'Alb', cover: 'https://img/art-9/640.jpg' },
  });
  assert.equal(items[1].title, 'Two');
});

test('albums and playlists of the collection come back with their cover', async () => {
  const { client } = await setup();
  const albums = await client.favoriteAlbums(config, { offset: 0, limit: 10 });
  assert.deepEqual(albums.items, [
    { id: '9', title: 'Alb', artist: { name: 'A' }, cover: 'https://img/art-9/640.jpg' },
  ]);
  const playlists = await client.userPlaylists(config, { offset: 0, limit: 10 });
  assert.deepEqual(playlists.items, [
    { uuid: 'p-1', title: 'Mix', description: 'd', image: 'https://img/art-p/640.jpg' },
  ]);
});

test('the videos of an album or playlist are left out', async () => {
  const { client } = await setup();
  const { items } = await client.tracksOf(config, 'playlist', 'p-1');
  assert.deepEqual(
    items.map((t) => t.id),
    ['1', '2'],
  );
});

test('the cursor pages are walked to reach an offset, and remembered', async () => {
  const { client, fetchImpl } = await setup({}, { pageSize: 1 });
  const listCalls = () =>
    fetchImpl.calls.filter((c) => c.url.includes('/relationships/items')).length;
  const second = await client.tracksOf(config, 'album', '9', { offset: 2, limit: 1 });
  assert.deepEqual(
    second.items.map((t) => t.id),
    ['2'],
  );
  assert.equal(second.total, 3);
  const before = listCalls();
  await client.tracksOf(config, 'album', '9', { offset: 2, limit: 1 });
  // The cursor of offset 2 is known: one page read, not three.
  assert.equal(listCalls() - before, 1);
});

test('search asks the API v2 and returns tracks and playlists', async () => {
  const { client, fetchImpl } = await setup();
  const results = await client.search(config, 'hello', null, 10);
  assert.deepEqual(
    results.track.map((t) => t.id),
    ['1', '2'],
  );
  assert.deepEqual(results.album, []);
  assert.equal(results.playlist[0].uuid, 'p-1');
  const call = fetchImpl.calls.find((c) => c.url.includes('/searchResults'));
  assert.match(call.url, /filter%5Bquery%5D=hello/);
});

test('parseDuration reads ISO 8601 durations', () => {
  assert.equal(parseDuration('PT3M25S'), 205);
  assert.equal(parseDuration('PT1H2M3S'), 3723);
  assert.equal(parseDuration('PT0.5S'), 0.5);
  assert.equal(parseDuration('nope'), null);
});

test('pickArtwork prefers the smallest file of at least 640 px, else the largest', () => {
  const files = (...widths) => ({
    attributes: { files: widths.map((w) => ({ href: `h${w}`, meta: { width: w } })) },
  });
  assert.equal(pickArtwork(files(160, 750, 1280)), 'h750');
  assert.equal(pickArtwork(files(80, 320)), 'h320');
  assert.equal(pickArtwork(undefined), null);
});

test('imageUrl keeps artwork URLs and still reads old TIDAL image uuids', () => {
  assert.equal(imageUrl('https://img/x.jpg'), 'https://img/x.jpg');
  assert.equal(imageUrl('aa-bb-cc'), 'https://resources.tidal.com/images/aa/bb/cc/640x640.jpg');
  assert.equal(imageUrl(undefined), null);
});

test('the root of the catalog lists three folders', async () => {
  const { client, gladys } = await setup();
  const root = await browse(gladys, client, config, { parentId: null, offset: 0, limit: 50 }, 'fr');
  assert.equal(root.items.length, 3);
  assert.equal(root.items[0].title, 'Mes playlists');
  assert.deepEqual(validateMediaItems(root.items), []);
});

test('playlists, favorites and a playlist content are valid MediaItems', async () => {
  const { client, gladys } = await setup();
  for (const parentId of ['folder:playlists', 'folder:albums', 'folder:tracks', 'p-1', '9']) {
    const page = await browse(gladys, client, config, { parentId, offset: 0, limit: 50 });
    assert.ok(page.items.length > 0, parentId);
    assert.deepEqual(validateMediaItems(page.items), [], parentId);
  }
});

test('search returns the matches of every type', async () => {
  const { client, gladys } = await setup();
  const { items } = await search(gladys, client, config, { query: 'x', type: null, limit: 20 });
  assert.deepEqual(
    items.map((i) => i.type),
    ['track', 'track', 'playlist'],
  );
  assert.deepEqual(validateMediaItems(items), []);
});

test('toMediaItem marks tracks as non browsable and playlists as browsable', () => {
  const gladys = createFakeGladys();
  assert.equal(toMediaItem(gladys, 'track', { id: 1, title: 't' }).browsable, false);
  assert.equal(toMediaItem(gladys, 'playlist', { uuid: 'u', title: 'p' }).browsable, true);
});
