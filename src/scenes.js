// -----------------------------------------------------------------------------
// Scene actions: operations a scene author places in a scene. Declared in the
// manifest `scene_actions` and registered by index.js with `onSceneAction`.
// Scene TRIGGERS (`track_started`, `queue_finished`) are fired by the player,
// see src/player.js.
// -----------------------------------------------------------------------------

import { createLogger, MUSIC_MEDIA_TYPES } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'scenes' });

const PLAYABLE_TYPES = [
  MUSIC_MEDIA_TYPES.TRACK,
  MUSIC_MEDIA_TYPES.ALBUM,
  MUSIC_MEDIA_TYPES.PLAYLIST,
];

export const SCENE_ACTIONS = {
  // Search TIDAL and play the first match. A scene action is never a
  // condition: not finding anything is reported through `found`, not thrown.
  async play_search(player, { fields }) {
    const type = PLAYABLE_TYPES.includes(fields.type) ? fields.type : MUSIC_MEDIA_TYPES.PLAYLIST;
    logger.info(`Scene action play_search <- ${type}`);
    const item = await player.playSearch(String(fields.query), type);
    return { found: item !== null, title: item?.title ?? '' };
  },

  async pause_playback(player) {
    await player.pause();
    return {};
  },

  async resume_playback(player) {
    await player.resume();
    return {};
  },

  async next_track(player) {
    await player.next();
    return {};
  },

  async stop_playback(player) {
    await player.stop();
    return {};
  },
};
