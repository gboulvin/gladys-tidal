import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { validateMediaItems } from '@gladysassistant/integration-sdk';
import { TidalAuthError, TidalClient, imageUrl, toMediaItem } from '../src/tidal.js';
import { browse, search } from '../src/catalog.js';
import { config, fakeFetch, setup } from './helpers.js';

const json200 = (body) => ({ status: 200, ok: true, json: async () => body });

test('the device authorization returns an https URL and stores the tokens in the data volume', async () => {
  const { client, dir } = await setup();
  assert.equal(await client.isLinked(), true);
  const stored = JSON.parse(await readFile(join(dir, 'tokens.json'), 'utf8'));
  assert.equal(stored.refresh_token, 'rt');
  const link = await client.startLink(config);
  assert.equal(link.url, 'https://link.tidal.com/ABCDE');
});

test('startLink refuses to run without client credentials', async () => {
  const client = new TidalClient({ fetchImpl: fakeFetch(), tokenFile: '/tmp/none.json' });
  await assert.rejects(client.startLink({ client_id: '', client_secret: '' }), TidalAuthError);
});

test('waitForLink gives up when the user denies the access', async () => {
  const { client } = await setup({
    '/v1/oauth2/token': async () => ({
      status: 400,
      json: async () => ({ error: 'expired_token' }),
    }),
  });
  await client.unlink();
  const link = await client.startLink(config);
  assert.equal(await client.waitForLink(config, link, { sleep: async () => {} }), false);
  assert.equal(await client.isLinked(), false);
});

test('an expired token is refreshed before the call', async () => {
  const { client, fetchImpl } = await setup();
  client.tokens.expires_at = 0;
  await client.userPlaylists(config, { offset: 0, limit: 5 });
  const refresh = fetchImpl.calls.filter((c) => c.init.body?.includes('grant_type=refresh_token'));
  assert.equal(refresh.length, 1);
  const last = fetchImpl.calls.at(-1);
  assert.match(last.url, /countryCode=US/);
  assert.equal(last.init.headers.authorization, 'Bearer at');
});

test('every TIDAL request carries a deadline', async () => {
  const { client, fetchImpl } = await setup();
  client.tokens.expires_at = 0;
  await client.userPlaylists(config, { offset: 0, limit: 5 });
  assert.ok(fetchImpl.calls.length >= 2);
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

test('imageUrl builds the TIDAL resource URL', () => {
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
