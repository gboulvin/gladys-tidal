import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { TRACK_STARTED_TRIGGER } from '../src/player.js';
import { setup } from './helpers.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const declared = (list, key) => manifest[list].find((entry) => entry.key === key);

test('play_search plays the first match and returns the declared outputs', async () => {
  const { player } = await setup();
  const outputs = await SCENE_ACTIONS.play_search(player, {
    fields: { query: 'mix', type: 'playlist' },
  });
  assert.deepEqual(outputs, { found: true, title: 'Mix' });
  assert.equal(player.queue.length, 2);
  const keys = declared('scene_actions', 'play_search').outputs.map((o) => o.key);
  assert.deepEqual(Object.keys(outputs).sort(), keys.sort());
});

test('play_search reports "not found" through its output, not an error', async () => {
  const { player } = await setup({
    '/v2/searchResults': async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) }),
  });
  assert.deepEqual(await SCENE_ACTIONS.play_search(player, { fields: { query: 'zzz' } }), {
    found: false,
    title: '',
  });
});

test('pause, resume, next and stop actions drive the player', async () => {
  const { player } = await setup();
  await SCENE_ACTIONS.play_search(player, { fields: { query: 'mix', type: 'playlist' } });
  await SCENE_ACTIONS.pause_playback(player);
  assert.equal(player.state, 0);
  await SCENE_ACTIONS.resume_playback(player);
  assert.equal(player.state, 1);
  await SCENE_ACTIONS.next_track(player);
  assert.equal(player.current.item.title, 'Two');
  await SCENE_ACTIONS.stop_playback(player);
  assert.equal(player.queue.length, 0);
});

test('track_started data only carries the declared keys', async () => {
  const { player, gladys } = await setup();
  await player.play({ id: '1', type: 'track' });
  const trigger = declared('scene_triggers', TRACK_STARTED_TRIGGER);
  const keys = [...trigger.fields, ...trigger.variables].map((f) => f.key);
  const [{ data }] = gladys.fake.sceneEvents;
  for (const key of Object.keys(data)) assert.ok(keys.includes(key), key);
});
