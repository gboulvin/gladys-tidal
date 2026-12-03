// -----------------------------------------------------------------------------
// Device: the Tidal player, a Gladys music player (category `music`).
// One per TIDAL account. `platformId` is the fixed word "account": the
// integration links a single TIDAL account, and external ids are forever.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
  MUSIC_PLAYBACK_STATE,
} from '@gladysassistant/integration-sdk';
import { PLAYER_ID } from '../player.js';

const { MUSIC } = DEVICE_FEATURE_TYPES;

// Read-only text state published by publishNowPlaying (min/max mean nothing).
const textFeature = (ids, type, name) => ({
  name,
  external_id: ids.feature(type),
  category: DEVICE_FEATURE_CATEGORIES.MUSIC,
  type,
  min: 0,
  max: 0,
  read_only: true,
  has_feedback: false,
});

const secondsFeature = (ids, type, name) => ({
  name,
  external_id: ids.feature(type),
  category: DEVICE_FEATURE_CATEGORIES.MUSIC,
  type,
  unit: DEVICE_FEATURE_UNITS.SECONDS,
  min: 0,
  max: 86_400,
  read_only: true,
  has_feedback: false,
});

// A command button: a write of 1 triggers it.
const buttonFeature = (ids, type, name) => ({
  name,
  external_id: ids.feature(type),
  category: DEVICE_FEATURE_CATEGORIES.MUSIC,
  type,
  min: 0,
  max: 1,
  read_only: false,
  has_feedback: false,
});

export const playerDevice = {
  key: PLAYER_ID,

  deviceExternalId(gladys) {
    return gladys.externalIds(PLAYER_ID, 'account').device;
  },

  buildDevice(gladys) {
    const ids = gladys.externalIds(PLAYER_ID, 'account');
    return {
      name: 'Tidal',
      external_id: ids.device,
      features: [
        {
          name: 'Playback',
          external_id: ids.feature(MUSIC.PLAYBACK_STATE),
          category: DEVICE_FEATURE_CATEGORIES.MUSIC,
          type: MUSIC.PLAYBACK_STATE,
          min: MUSIC_PLAYBACK_STATE.PAUSED,
          max: MUSIC_PLAYBACK_STATE.BUFFERING,
          read_only: false,
          // The player is the source of truth: the new state is published
          // once the command is applied.
          has_feedback: true,
        },
        textFeature(ids, MUSIC.TITLE, 'Title'),
        textFeature(ids, MUSIC.ARTIST, 'Artist'),
        textFeature(ids, MUSIC.ALBUM, 'Album'),
        textFeature(ids, MUSIC.ARTWORK, 'Artwork'),
        secondsFeature(ids, MUSIC.DURATION, 'Duration'),
        secondsFeature(ids, MUSIC.POSITION, 'Position'),
        buttonFeature(ids, MUSIC.PREVIOUS, 'Previous'),
        buttonFeature(ids, MUSIC.NEXT, 'Next'),
      ],
    };
  },

  /** Run a command written by the user on one of the writable features. */
  async onSetValue(player, { feature, value }) {
    if (feature.type === MUSIC.PLAYBACK_STATE) {
      if (value === MUSIC_PLAYBACK_STATE.PLAYING) await player.resume();
      else if (value === MUSIC_PLAYBACK_STATE.PAUSED) await player.pause();
      else if (value === MUSIC_PLAYBACK_STATE.IDLE) await player.stop();
      else throw new Error(`Unsupported playback state ${value}`);
    } else if (feature.type === MUSIC.NEXT) {
      await player.next();
    } else if (feature.type === MUSIC.PREVIOUS) {
      await player.previous();
    } else {
      throw new Error(`Feature ${feature.external_id} is read-only`);
    }
  },
};
