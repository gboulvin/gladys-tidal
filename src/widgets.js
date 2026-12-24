// -----------------------------------------------------------------------------
// Dashboard widget: what the Tidal player is playing, with its controls.
// Declarative content rendered by the Gladys core (see the SDK README).
// -----------------------------------------------------------------------------

import {
  createLogger,
  MUSIC_PLAYBACK_STATE,
  WIDGET_COLORS,
} from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'widgets' });

export const NOW_PLAYING_WIDGET = 'now_playing';

// Keys of the `button` actions the content declares.
export const WIDGET_ACTIONS = { PAUSE: 'pause', RESUME: 'resume', NEXT: 'next' };

const T = {
  idle: { en: 'Idle', fr: 'Au repos', de: 'Leerlauf', es: 'Inactivo' },
  playing: { en: 'Playing', fr: 'Lecture', de: 'Wiedergabe', es: 'Reproduciendo' },
  paused: { en: 'Paused', fr: 'En pause', de: 'Pausiert', es: 'En pausa' },
  status: { en: 'Status', fr: 'État', de: 'Status', es: 'Estado' },
  account: { en: 'TIDAL account', fr: 'Compte TIDAL', de: 'TIDAL-Konto', es: 'Cuenta TIDAL' },
  linked: { en: 'Linked', fr: 'Lié', de: 'Verbunden', es: 'Vinculada' },
  notLinked: { en: 'Not linked', fr: 'Non lié', de: 'Nicht verbunden', es: 'No vinculada' },
  queue: { en: 'Queue', fr: 'File', de: 'Warteschlange', es: 'Cola' },
  pause: { en: 'Pause', fr: 'Pause', de: 'Pause', es: 'Pausa' },
  resume: { en: 'Resume', fr: 'Reprendre', de: 'Fortsetzen', es: 'Reanudar' },
  next: { en: 'Next', fr: 'Suivant', de: 'Weiter', es: 'Siguiente' },
  // The player only follows what Gladys starts: say so when nothing is queued,
  // or the idle widget looks broken (it does not mirror the TIDAL apps).
  empty: {
    en: 'Start a track from the Tidal player music panel in Gladys.',
    fr: 'Lancez un titre depuis le panneau musique du lecteur Tidal dans Gladys.',
    de: 'Starte einen Titel im Musikbereich des Tidal-Players in Gladys.',
    es: 'Inicie una pista desde el panel de música del reproductor Tidal en Gladys.',
  },
};

const STATE_TEXT = {
  [MUSIC_PLAYBACK_STATE.PLAYING]: [T.playing, WIDGET_COLORS.SUCCESS],
  [MUSIC_PLAYBACK_STATE.PAUSED]: [T.paused, WIDGET_COLORS.WARNING],
  [MUSIC_PLAYBACK_STATE.IDLE]: [T.idle, WIDGET_COLORS.NEUTRAL],
  [MUSIC_PLAYBACK_STATE.BUFFERING]: [T.playing, WIDGET_COLORS.INFO],
};

export const WIDGETS = {
  [NOW_PLAYING_WIDGET]: {
    async get(gladys, { player, client }) {
      logger.debug(`onWidgetGet <- ${NOW_PLAYING_WIDGET}`);
      const linked = await client.isLinked();
      const [stateText, stateColor] =
        STATE_TEXT[player.state] ?? STATE_TEXT[MUSIC_PLAYBACK_STATE.IDLE];
      const current = player.current?.item;
      const components = [];
      if (current) {
        components.push({ type: 'text', text: current.title.slice(0, 40), variant: 'heading' });
        if (current.subtitle) {
          components.push({
            type: 'text',
            text: current.subtitle.slice(0, 80),
            variant: 'caption',
          });
        }
      } else {
        components.push({ type: 'text', text: T.empty, variant: 'caption' });
      }
      components.push({
        type: 'status',
        items: [
          { label: T.status, icon: 'music', value: stateText, color: stateColor },
          {
            label: T.account,
            icon: 'user',
            value: linked ? T.linked : T.notLinked,
            color: linked ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
          },
          {
            label: T.queue,
            icon: 'list',
            value: player.queue.length,
            color: WIDGET_COLORS.NEUTRAL,
          },
        ],
      });
      const playing = player.state === MUSIC_PLAYBACK_STATE.PLAYING;
      components.push(
        {
          type: 'button',
          label: playing ? T.pause : T.resume,
          icon: playing ? 'pause' : 'play',
          style: 'primary',
          action: { key: playing ? WIDGET_ACTIONS.PAUSE : WIDGET_ACTIONS.RESUME },
        },
        {
          type: 'button',
          label: T.next,
          icon: 'skip-forward',
          style: 'secondary',
          action: { key: WIDGET_ACTIONS.NEXT },
        },
      );
      // The device features (title, position...) are live, but this content
      // mixes computed rows: a short TTL plus the nudges of index.js.
      return { ttl_seconds: 60, components };
    },

    async action(gladys, { actionKey, player }) {
      logger.info(`onWidgetAction <- ${NOW_PLAYING_WIDGET}.${actionKey}`);
      if (actionKey === WIDGET_ACTIONS.PAUSE) await player.pause();
      else if (actionKey === WIDGET_ACTIONS.RESUME) await player.resume();
      else if (actionKey === WIDGET_ACTIONS.NEXT) await player.next();
      else throw new Error(`Unknown widget action: ${actionKey}`);
      return { en: 'Done', fr: 'Fait', de: 'Erledigt', es: 'Hecho' };
    },
  },
};

/** Nudge the core to re-pull the widgets now instead of waiting for the TTL. */
export function refreshWidgets(gladys) {
  for (const key of Object.keys(WIDGETS)) {
    gladys.requestWidgetRefresh(key);
  }
}
