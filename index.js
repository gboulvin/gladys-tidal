// -----------------------------------------------------------------------------
// Entry point of the Gladys external integration: SDK wiring only. The logic
// lives in src/ (TIDAL client, player, catalog, scenes, widgets).
//
// Handlers are registered BEFORE connect(). The container environment
// (GLADYS_HOST_API_URL, GLADYS_INTEGRATION_TOKEN...) is read by the SDK.
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './src/config.js';
import { TidalClient } from './src/tidal.js';
import { Player } from './src/player.js';
import { browse, search } from './src/catalog.js';
import { playerDevice } from './src/devices/player.js';
import { buildDiscoveredDevices } from './src/devices/index.js';
import { SCENE_ACTIONS } from './src/scenes.js';
import { WIDGETS, refreshWidgets } from './src/widgets.js';
import { ACTIONS, linkMessage } from './src/account.js';

const gladys = new GladysIntegration();

// Current configuration (hot-reloaded via onConfigUpdated).
let config = normalizeConfig();
const getConfig = () => config;

const client = new TidalClient();
const player = new Player({
  gladys,
  client,
  getConfig,
  onChange: () => refreshWidgets(gladys),
});

// The player is the only device: ignore any other device id.
const isPlayer = (device) => device.external_id === playerDevice.deviceExternalId(gladys);

// --- Discovery ---------------------------------------------------------------
gladys.onScanRequest(async () => {
  await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys));
});

// --- Commands: playback state, previous, next --------------------------------
gladys.onSetValue(async (device, feature, value) => {
  if (!isPlayer(device)) throw new Error(`Unknown device ${device.external_id}`);
  await playerDevice.onSetValue(player, { feature, value });
});

// --- Music panel: catalog, search, play, queue -------------------------------
gladys.onMusicBrowse((device, options) => browse(gladys, client, config, options));
gladys.onMusicSearch((device, options) => search(gladys, client, config, options));
gladys.onMusicPlay(async (device, media, mode) => {
  await player.play(media, mode);
});
gladys.onMusicQueueGet((device, options) => player.queuePage(options));
gladys.onMusicQueuePlay((device, index) => player.playQueueItem(index));

// --- Account link (TIDAL device authorization, `account_link` field) ---------
// The user opens the returned URL and approves; we wait for it in the
// background, then report the connection.
gladys.onOAuthAuthorizeUrl(async () => {
  const link = await client.startLink(config);
  client
    .waitForLink(config, link)
    .then(async (linked) => {
      await gladys.setConnectionStatus(linked, linked ? undefined : linkMessage.expired);
      refreshWidgets(gladys);
    })
    .catch((err) => logger.error('TIDAL account link failed', err.message));
  return link.url;
});

// --- Manifest actions (Configuration screen buttons) -------------------------
for (const [key, handler] of Object.entries(ACTIONS)) {
  gladys.onAction(key, () => handler({ gladys, client, player, config }));
}

// --- Scene actions and widgets -----------------------------------------------
for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
  gladys.onSceneAction(key, (fields) => handler(player, { fields, config }));
}
for (const [key, widget] of Object.entries(WIDGETS)) {
  gladys.onWidgetGet(key, (request) => widget.get(gladys, { ...request, player, client }));
  gladys.onWidgetAction(key, (actionKey, params, { settings }) =>
    widget.action(gladys, { actionKey, params, settings, player }),
  );
}

// --- Configuration updated by the user ---------------------------------------
gladys.onConfigUpdated(async (newConfig) => {
  config = normalizeConfig(newConfig);
  refreshWidgets(gladys);
});

// --- Connection lifecycle ----------------------------------------------------
gladys.on('connected', async () => {
  try {
    config = normalizeConfig(await gladys.getConfig());
    await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys));
    const linked = await client.isLinked();
    await gladys.setConnectionStatus(linked, linked ? undefined : linkMessage.notLinked);
    refreshWidgets(gladys);
  } catch (err) {
    logger.error('Post-connection initialization failed', err);
    await gladys.setConnectionStatus(false, linkMessage.initFailed).catch(() => {});
  }
});

// --- Graceful shutdown -------------------------------------------------------
gladys.handleShutdown((signal) => {
  logger.info(`Received ${signal} -> graceful shutdown`);
  player.shutdown();
});

logger.info('Starting the Tidal integration...');
gladys.connect().catch((err) => {
  logger.error('Initial connection failed', err);
  process.exit(1);
});
