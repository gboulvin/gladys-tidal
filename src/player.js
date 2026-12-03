// -----------------------------------------------------------------------------
// The Tidal player: a queue of TIDAL tracks and the now-playing state Gladys
// shows and controls (play, pause, stop, previous, next, volume).
//
// TIDAL has no public API to push audio to a speaker, and a container has no
// audio output: this player keeps the queue and the playback clock, and
// publishes them as a regular Gladys music player (dashboard panel, scenes,
// voice). The timer moves to the next track when the current one ends.
// -----------------------------------------------------------------------------

import { MUSIC_MEDIA_TYPES, MUSIC_PLAYBACK_STATE } from '@gladysassistant/integration-sdk';
import { toMediaItem, imageUrl } from './tidal.js';

export const PLAYER_ID = 'player';
export const TRACK_STARTED_TRIGGER = 'track_started';
export const QUEUE_FINISHED_TRIGGER = 'queue_finished';

export class Player {
  constructor({
    gladys,
    client,
    getConfig,
    onChange = () => {},
    setTimer = setTimeout,
    clearTimer = clearTimeout,
  }) {
    this.gladys = gladys;
    this.client = client;
    this.getConfig = getConfig;
    this.onChange = onChange; // e.g. nudge the dashboard widget
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.queue = []; // [{ item (MediaItem), cover (url|null), album, artist }]
    this.index = null;
    this.state = MUSIC_PLAYBACK_STATE.IDLE;
    this.timer = null;
    this.startedAt = 0;
    this.elapsed = 0; // seconds already played when paused
  }

  get deviceId() {
    return this.gladys.externalIds(PLAYER_ID, 'account').device;
  }

  get current() {
    return this.index === null ? null : (this.queue[this.index] ?? null);
  }

  position() {
    if (this.state !== MUSIC_PLAYBACK_STATE.PLAYING) return this.elapsed;
    return this.elapsed + (Date.now() - this.startedAt) / 1000;
  }

  #entry(raw) {
    return {
      item: toMediaItem(this.gladys, MUSIC_MEDIA_TYPES.TRACK, raw),
      cover: imageUrl(raw.album?.cover),
      album: raw.album?.title ?? '',
    };
  }

  /** Tracks (raw TIDAL objects) behind a media of the catalog. */
  async #resolve(media) {
    const config = this.getConfig();
    if (media.type === MUSIC_MEDIA_TYPES.TRACK) return [await this.client.track(config, media.id)];
    if (media.type === MUSIC_MEDIA_TYPES.ALBUM || media.type === MUSIC_MEDIA_TYPES.PLAYLIST) {
      return (await this.client.tracksOf(config, media.type, media.id)).items;
    }
    throw new Error(`Cannot play a ${media.type}`);
  }

  async play(media, mode = 'replace') {
    const entries = (await this.#resolve(media)).map((raw) => this.#entry(raw));
    if (entries.length === 0) throw new Error('Nothing to play: the list is empty');
    if (mode === 'replace' || this.current === null) {
      this.queue = entries;
      await this.#start(0);
    } else if (mode === 'next') {
      this.queue.splice(this.index + 1, 0, ...entries);
    } else {
      this.queue.push(...entries);
    }
    return entries.length;
  }

  async #start(index) {
    this.#clearTimer();
    this.index = index;
    this.elapsed = 0;
    this.startedAt = Date.now();
    this.state = MUSIC_PLAYBACK_STATE.PLAYING;
    const { item, cover, album } = this.queue[index];
    this.#armTimer(item.duration);
    await this.gladys.publishNowPlaying(this.deviceId, {
      playback_state: this.state,
      title: item.title,
      artist: item.subtitle ?? '',
      album,
      artwork_url: cover,
      duration: item.duration ?? 0,
      position: 0,
    });
    await this.gladys.publishSceneEvent(TRACK_STARTED_TRIGGER, {
      device: this.deviceId,
      title: item.title,
      artist: item.subtitle ?? '',
      album,
    });
    this.onChange();
  }

  #armTimer(duration) {
    if (!duration) return;
    const remaining = Math.max(duration - this.elapsed, 0);
    this.timer = this.setTimer(() => this.next().catch(() => {}), remaining * 1000);
    this.timer?.unref?.();
  }

  #clearTimer() {
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
  }

  async pause() {
    if (this.state !== MUSIC_PLAYBACK_STATE.PLAYING) return;
    this.elapsed = this.position();
    this.#clearTimer();
    this.state = MUSIC_PLAYBACK_STATE.PAUSED;
    await this.gladys.publishNowPlaying(this.deviceId, {
      playback_state: this.state,
      position: this.elapsed,
    });
    this.onChange();
  }

  async resume() {
    if (this.state !== MUSIC_PLAYBACK_STATE.PAUSED || !this.current) return;
    this.startedAt = Date.now();
    this.state = MUSIC_PLAYBACK_STATE.PLAYING;
    this.#armTimer(this.current.item.duration);
    await this.gladys.publishNowPlaying(this.deviceId, {
      playback_state: this.state,
      position: this.elapsed,
    });
    this.onChange();
  }

  async stop() {
    this.#clearTimer();
    this.state = MUSIC_PLAYBACK_STATE.IDLE;
    this.index = null;
    this.elapsed = 0;
    this.queue = [];
    await this.gladys.publishNowPlaying(this.deviceId, {
      playback_state: this.state,
      title: '',
      artist: '',
      album: '',
      artwork_url: null,
      duration: 0,
      position: 0,
    });
    this.onChange();
  }

  async next() {
    if (this.index === null) return;
    if (this.index + 1 < this.queue.length) {
      await this.#start(this.index + 1);
      return;
    }
    await this.stop();
    await this.gladys.publishSceneEvent(QUEUE_FINISHED_TRIGGER, { device: this.deviceId });
  }

  async previous() {
    if (this.index === null) return;
    // Like every player: past 3 s, "previous" restarts the track.
    await this.#start(this.position() > 3 ? this.index : Math.max(this.index - 1, 0));
  }

  async playQueueItem(index) {
    if (!this.queue[index]) throw new Error(`No queue item at ${index}`);
    await this.#start(index);
  }

  queuePage({ offset, limit }) {
    return {
      items: this.queue.slice(offset, offset + limit).map((entry) => entry.item),
      currentIndex: this.index,
      total: this.queue.length,
    };
  }

  /** Search the catalog and play the first match of the preferred type. */
  async playSearch(query, type) {
    const results = await this.client.search(this.getConfig(), query, type, 1);
    const found = results[type]?.[0];
    if (!found) return null;
    await this.play({ id: String(found.uuid ?? found.id), type });
    return toMediaItem(this.gladys, type, found);
  }

  shutdown() {
    this.#clearTimer();
  }
}
