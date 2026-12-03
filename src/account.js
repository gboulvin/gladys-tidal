// -----------------------------------------------------------------------------
// Account helpers: user-facing messages, the link start and the connection test.
// -----------------------------------------------------------------------------

import { refreshWidgets } from './widgets.js';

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

  async unlink_account({ gladys, client, player }) {
    await player.stop();
    await client.unlink();
    await gladys.setConnectionStatus(false, linkMessage.notLinked);
    refreshWidgets(gladys);
    return linkMessage.unlinked;
  },
};
