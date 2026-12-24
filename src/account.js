// -----------------------------------------------------------------------------
// Account helpers: user-facing messages, the link start and the connection test.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { refreshWidgets } from './widgets.js';

const logger = createLogger({ name: 'account' });

export const linkMessage = {
  notLinked: {
    en: 'TIDAL account not linked: use "Connect" in the configuration.',
    fr: 'Compte TIDAL non lié : utilisez « Connecter » dans la configuration.',
    de: 'TIDAL-Konto nicht verbunden: In der Konfiguration „Verbinden“ wählen.',
    es: 'Cuenta TIDAL no vinculada: use «Conectar» en la configuración.',
  },
  expired: {
    en: 'TIDAL authorization expired or denied, try again.',
    fr: "L'autorisation TIDAL a expiré ou été refusée, réessayez.",
    de: 'Die TIDAL-Autorisierung ist abgelaufen oder abgelehnt, bitte erneut versuchen.',
    es: 'La autorización de TIDAL caducó o fue rechazada, inténtelo de nuevo.',
  },
  unlinked: {
    en: 'TIDAL account unlinked.',
    fr: 'Compte TIDAL délié.',
    de: 'TIDAL-Konto getrennt.',
    es: 'Cuenta TIDAL desvinculada.',
  },
  initFailed: {
    en: 'Initialization failed, check the integration logs.',
    fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
    de: 'Initialisierung fehlgeschlagen, Integrationsprotokolle prüfen.',
    es: 'Falló la inicialización, revise los registros de la integración.',
  },
  ok: {
    en: 'Connection to TIDAL works.',
    fr: 'La connexion à TIDAL fonctionne.',
    de: 'Die Verbindung zu TIDAL funktioniert.',
    es: 'La conexión con TIDAL funciona.',
  },
  failed: {
    en: 'TIDAL is not reachable or the session expired: link the account again.',
    fr: 'TIDAL est injoignable ou la session a expiré : liez à nouveau le compte.',
    de: 'TIDAL ist nicht erreichbar oder die Sitzung ist abgelaufen: Konto erneut verbinden.',
    es: 'TIDAL no responde o la sesión caducó: vuelva a vincular la cuenta.',
  },
};

export const streamMessage = {
  noTrack: {
    en: 'No TIDAL track found to test with.',
    fr: 'Aucun titre TIDAL trouvé pour le test.',
    de: 'Kein TIDAL-Titel für den Test gefunden.',
    es: 'No se encontró ninguna pista de TIDAL para la prueba.',
  },
  done: {
    en: 'Stream test done, details in the integration logs:',
    fr: "Test du flux terminé, détails dans les logs de l'intégration :",
    de: 'Stream-Test abgeschlossen, Details in den Integrationsprotokollen:',
    es: 'Prueba del flujo terminada, detalles en los registros de la integración:',
  },
};

/** One line per token kind: what TIDAL answered, in codes only. */
function summarize(result) {
  if (result.error) return `${result.auth}: ${result.error}`;
  if (result.status !== 200)
    return `${result.auth}: HTTP ${result.status} ${result.code ?? ''}`.trim();
  const keys = result.playlist?.keys?.length ? result.playlist.keys.join('/') : 'none';
  return `${result.auth}: ${result.presentation ?? '?'} ${result.formats.join('/')} drm=${result.drm} keys=${keys}`;
}

// Manifest `actions` (Configuration screen buttons), keyed like the manifest.
export const ACTIONS = {
  // One authenticated catalog call.
  async test_connection({ client, config }) {
    if (!(await client.isLinked())) return linkMessage.notLinked;
    try {
      await client.userPlaylists(config, { offset: 0, limit: 1 });
      return linkMessage.ok;
    } catch {
      return linkMessage.failed;
    }
  },

  // Can a speaker play TIDAL streams? Asks TIDAL for one track's stream and
  // logs what it answers (see TidalClient.probeStream). Diagnostic only.
  async test_stream({ client, config }) {
    if (!(await client.isLinked())) return linkMessage.notLinked;
    let trackId;
    try {
      const favorites = await client.favoriteTracks(config, { offset: 0, limit: 1 });
      trackId = favorites.items[0]?.id;
      if (!trackId) {
        const found = await client.search(config, 'Daft Punk', 'track', 1);
        trackId = found.track[0]?.id;
      }
    } catch {
      return linkMessage.failed;
    }
    if (!trackId) return streamMessage.noTrack;
    const results = await client.probeStream(config, trackId);
    const report = results.map(summarize).join(' | ');
    logger.info(`TIDAL stream test (track ${trackId}): ${JSON.stringify(results)}`);
    return Object.fromEntries(
      Object.entries(streamMessage.done).map(([lang, text]) => [lang, `${text} ${report}`]),
    );
  },

  async unlink_account({ gladys, client, player }) {
    await player.stop();
    await client.unlink();
    await gladys.setConnectionStatus(false, linkMessage.notLinked);
    refreshWidgets(gladys);
    return linkMessage.unlinked;
  },
};
