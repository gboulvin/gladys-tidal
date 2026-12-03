// -----------------------------------------------------------------------------
// Integration configuration, filled in by the user from the manifest
// `config_schema`. This module provides defaults and normalizes the received
// object so the rest of the code never deals with `undefined`.
// -----------------------------------------------------------------------------

// Defaults: they MUST stay consistent with the `default` values of the manifest.
export const DEFAULT_CONFIG = {
  client_id: '',
  client_secret: '',
  // ISO 3166-1 alpha-2 code: TIDAL's catalog depends on the country.
  country_code: 'US',
};

/**
 * Merge the user config with the defaults.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const country = String(raw.country_code ?? '')
    .trim()
    .toUpperCase();
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    client_id: String(raw.client_id ?? '').trim(),
    client_secret: String(raw.client_secret ?? '').trim(),
    country_code: /^[A-Z]{2}$/.test(country) ? country : DEFAULT_CONFIG.country_code,
  };
}
