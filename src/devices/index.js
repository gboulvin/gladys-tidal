// -----------------------------------------------------------------------------
// Device registry: the integration exposes one device, the Tidal player.
// -----------------------------------------------------------------------------

import { playerDevice } from './player.js';

export const DEVICE_BLUEPRINTS = [playerDevice];

/** Build the discovery payload for Gladys (all devices). */
export function buildDiscoveredDevices(gladys) {
  return DEVICE_BLUEPRINTS.map((bp) => bp.buildDevice(gladys));
}
