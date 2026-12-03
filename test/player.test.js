import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MUSIC_PLAYBACK_STATE } from '@gladysassistant/integration-sdk';
import { QUEUE_FINISHED_TRIGGER, TRACK_STARTED_TRIGGER } from '../src/player.js';
import { playerDevice } from '../src/devices/player.js';
import { buildDiscoveredDevices } from '../src/devices/index.js';
import { setup } from './helpers.js';

const playlist = { id: 'p-1', type: 'playlist' };

test('Gladys accepts the discovery payload and every feature carries its columns', async () => {
  const { gladys } = await setup();
  await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys));
  for (const feature of buildDiscoveredDevices(gladys)[0].features) {
    assert.ok(feature.name && Number.isFinite(feature.min) && Number.isFinite(feature.max));
    assert.equal(typeof feature.read_only, 'boolean');
    assert.equal(typeof feature.has_feedback, 'boolean');
  }
});

test('playing a playlist queues its tracks, publishes the track and fires track_started', async () => {
  const { gladys, player } = await setup();
  await player.play(playlist);
  assert.equal(player.queue.length, 2);
  assert.equal(player.state, MUSIC_PLAYBACK_STATE.PLAYING);
  const published = gladys.fake.states.map((s) => s.text ?? s.state);
  assert.ok(published.includes('One'));
  const [event] = gladys.fake.sceneEvents;
  assert.equal(event.key, TRACK_STARTED_TRIGGER);
  assert.deepEqual(event.data, {
    device: player.deviceId,
    title: 'One',
    artist: 'A',
    album: 'Alb',
  });
});

test('the end of a track starts the next one, the end of the queue fires queue_finished', async () => {
  const { gladys, player, timers } = await setup();
  await player.play(playlist);
  assert.equal(timers[0].ms, 100_000);
  await timers[0].fn();
  assert.equal(player.current.item.title, 'Two');
  await player.next();
  assert.equal(player.state, MUSIC_PLAYBACK_STATE.IDLE);
  assert.equal(gladys.fake.sceneEvents.at(-1).key, QUEUE_FINISHED_TRIGGER);
});

test('pause, resume and stop follow the playback state commands', async () => {
  const { player } = await setup();
  await player.play({ id: '1', type: 'track' });
  const feature = { type: 'playback_state', external_id: 'x' };
  await playerDevice.onSetValue(player, { feature, value: MUSIC_PLAYBACK_STATE.PAUSED });
  assert.equal(player.state, MUSIC_PLAYBACK_STATE.PAUSED);
  await playerDevice.onSetValue(player, { feature, value: MUSIC_PLAYBACK_STATE.PLAYING });
  assert.equal(player.state, MUSIC_PLAYBACK_STATE.PLAYING);
  await playerDevice.onSetValue(player, { feature, value: MUSIC_PLAYBACK_STATE.IDLE });
  assert.equal(player.queue.length, 0);
  await assert.rejects(playerDevice.onSetValue(player, { feature, value: 3 }), /Unsupported/);
});

test('next mode inserts after the current track, append mode at the end', async () => {
  const { player } = await setup();
  await player.play({ id: '1', type: 'track' });
  await player.play(playlist, 'next');
  assert.deepEqual(
    player.queue.map((e) => e.item.title),
    ['One', 'One', 'Two'],
  );
  await player.play({ id: '1', type: 'track' }, 'append');
  assert.equal(player.queue.length, 4);
});

test('the queue page reports the current index and the full size', async () => {
  const { player } = await setup();
  await player.play(playlist);
  await player.playQueueItem(1);
  const page = player.queuePage({ offset: 0, limit: 1 });
  assert.equal(page.items.length, 1);
  assert.equal(page.currentIndex, 1);
  assert.equal(page.total, 2);
  await assert.rejects(player.playQueueItem(9), /No queue item/);
});

test('previous restarts the track after 3 s and goes back before', async () => {
  const { player } = await setup();
  await player.play(playlist);
  await player.next();
  await player.previous();
  assert.equal(player.index, 0);
});

test('playing an unknown media type fails', async () => {
  const { player } = await setup();
  await assert.rejects(player.play({ id: 'x', type: 'radio' }), /Cannot play/);
});
