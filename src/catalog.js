// -----------------------------------------------------------------------------
// Catalog browsing for the Gladys music panel: a root of folders (playlists,
// favorite albums, favorite tracks), then the tracks of a playlist or album.
// -----------------------------------------------------------------------------

import { MUSIC_MEDIA_TYPES } from '@gladysassistant/integration-sdk';
import { toMediaItem } from './tidal.js';

export const ROOT_FOLDERS = {
  playlists: { en: 'My playlists', fr: 'Mes playlists', de: 'Meine Playlists', es: 'Mis listas' },
  albums: {
    en: 'Favorite albums',
    fr: 'Albums favoris',
    de: 'Lieblingsalben',
    es: 'Álbumes favoritos',
  },
  tracks: {
    en: 'Favorite tracks',
    fr: 'Titres favoris',
    de: 'Lieblingstitel',
    es: 'Canciones favoritas',
  },
};

// The folder ids are the prefix of the ids the root hands back.
const FOLDER_PREFIX = 'folder:';

/** Pick the user's language when known, English otherwise. */
const label = (texts, language) => texts[language] ?? texts.en;

export async function browse(gladys, client, config, { parentId, offset, limit }, language = 'en') {
  if (parentId === null) {
    const items = Object.entries(ROOT_FOLDERS).map(([key, texts]) => ({
      id: `${FOLDER_PREFIX}${key}`,
      type: MUSIC_MEDIA_TYPES.FOLDER,
      title: label(texts, language),
      browsable: true,
      playable: false,
    }));
    return { items, total: items.length };
  }
  const page = { offset, limit };
  if (parentId === `${FOLDER_PREFIX}playlists`) {
    const { items, total } = await client.userPlaylists(config, page);
    return {
      items: items.map((raw) => toMediaItem(gladys, MUSIC_MEDIA_TYPES.PLAYLIST, raw)),
      total,
    };
  }
  if (parentId === `${FOLDER_PREFIX}albums`) {
    const { items, total } = await client.favoriteAlbums(config, page);
    return { items: items.map((raw) => toMediaItem(gladys, MUSIC_MEDIA_TYPES.ALBUM, raw)), total };
  }
  if (parentId === `${FOLDER_PREFIX}tracks`) {
    const { items, total } = await client.favoriteTracks(config, page);
    return { items: items.map((raw) => toMediaItem(gladys, MUSIC_MEDIA_TYPES.TRACK, raw)), total };
  }
  // Otherwise: an album or a playlist the user opened. The browse call only
  // carries the id: TIDAL albums are numeric, playlists are UUIDs.
  const type = /^\d+$/.test(parentId) ? MUSIC_MEDIA_TYPES.ALBUM : MUSIC_MEDIA_TYPES.PLAYLIST;
  const { items, total } = await client.tracksOf(config, type, parentId, page);
  return {
    items: items.map((raw) => toMediaItem(gladys, MUSIC_MEDIA_TYPES.TRACK, raw.item ?? raw)),
    total,
  };
}

export async function search(gladys, client, config, { query, type, limit }) {
  const results = await client.search(config, query, type, limit);
  const types = type ? [type] : ['track', 'album', 'playlist'];
  return {
    items: types
      .flatMap((kind) => results[kind].map((raw) => toMediaItem(gladys, kind, raw)))
      .slice(0, limit),
  };
}
