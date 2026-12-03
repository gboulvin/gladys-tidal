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
