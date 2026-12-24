import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { NOW_PLAYING_WIDGET, WIDGETS, refreshWidgets } from '../src/widgets.js';
import { ACTIONS } from '../src/account.js';
import { config, setup } from './helpers.js';

const widget = WIDGETS[NOW_PLAYING_WIDGET];
const get = (ctx) => widget.get(ctx.gladys, { settings: {}, language: 'en', ...ctx });

test('the content is valid idle and while playing', async () => {
  const ctx = await setup();
  assert.deepEqual(validateWidgetContent(await get(ctx)), []);
  await ctx.player.play({ id: 'p-1', type: 'playlist' });
  const content = await get(ctx);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(content.components[0].text, 'One');
});

test('buttons carry actions the widget handles', async () => {
  const ctx = await setup();
  await ctx.player.play({ id: 'p-1', type: 'playlist' });
  const buttons = (await get(ctx)).components.filter((c) => c.type === 'button');
  for (const { action } of buttons) {
    const toast = await widget.action(ctx.gladys, { actionKey: action.key, ...ctx });
    assert.ok(toast.en.length <= 200);
  }
  await assert.rejects(widget.action(ctx.gladys, { actionKey: 'nope', ...ctx }), /Unknown/);
});

test('an unlinked account shows in red', async () => {
  const ctx = await setup();
  await ctx.client.unlink();
  const status = (await get(ctx)).components.find((c) => c.type === 'status');
  assert.equal(status.items[1].color, 'danger');
});

test('refreshWidgets nudges every widget', async () => {
  const { gladys } = await setup();
  refreshWidgets(gladys);
  assert.deepEqual(gladys.fake.widgetRefreshes, Object.keys(WIDGETS));
});

test('manifest actions: connection test and unlink', async () => {
  const ctx = await setup();
  const ok = await ACTIONS.test_connection({ ...ctx, config });
  assert.match(ok.en, /works/);
  const done = await ACTIONS.unlink_account({ ...ctx, config });
  assert.match(done.en, /unlinked/);
  assert.match((await ACTIONS.test_connection({ ...ctx, config })).en, /not linked/);
});

test('the empty widget tells where to start a track', async () => {
  const ctx = await setup();
  const content = await get(ctx);
  assert.match(content.components[0].text.en, /music panel/);
});

test('stream test: reports what TIDAL answers, codes only, never a URL', async () => {
  const manifest = (u, init) =>
    init.headers.authorization === 'Bearer at' && u.searchParams.get('manifestType') === 'HLS'
      ? new Response(
          JSON.stringify({
            data: {
              id: '1',
              type: 'trackManifests',
              attributes: {
                trackPresentation: 'FULL',
                formats: ['AACLC'],
                drmData: null,
                uri: 'https://cdn.example/secret-signed/playlist.m3u8',
              },
            },
          }),
          { status: 200 },
        )
      : new Response('{}', { status: 500 });
  const playlist = () =>
    new Response('#EXTM3U\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:4,\na.ts\n#EXTINF:4,\nb.ts\n');
  const ctx = await setup({
    '/v2/trackManifests/1': manifest,
    '/secret-signed/playlist.m3u8': playlist,
  });
  const message = await ACTIONS.test_stream({ ...ctx, config });
  assert.match(message.en, /user: FULL AACLC drm=false keys=NONE \| client: FULL AACLC/);
  for (const lang of ['fr', 'de', 'es']) assert.ok(message[lang].includes('user: FULL'));
  assert.doesNotMatch(JSON.stringify(message), /secret-signed|Bearer/);
  const results = await ctx.client.probeStream(config, '1');
  assert.deepEqual(results[0].playlist, {
    status: 200,
    hls: true,
    keys: ['NONE'],
    variants: 0,
    segments: 2,
  });
});

test('stream test: a refusal is reported with its TIDAL code', async () => {
  const refused = () =>
    new Response(
      JSON.stringify({ errors: [{ code: 'CLIENT_NOT_ENTITLED', status: '403', detail: 'no' }] }),
      { status: 403 },
    );
  const ctx = await setup({ '/v2/trackManifests/1': refused });
  const message = await ACTIONS.test_stream({ ...ctx, config });
  assert.match(
    message.en,
    /user: HTTP 403 CLIENT_NOT_ENTITLED \| client: HTTP 403 CLIENT_NOT_ENTITLED/,
  );
});
