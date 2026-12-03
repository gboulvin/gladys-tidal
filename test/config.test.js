import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, DEFAULT_CONFIG } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
});

test('normalizeConfig trims the credentials and keeps user values', () => {
  const config = normalizeConfig({ client_id: ' abc ', client_secret: 's ', country_code: 'fr' });
  assert.equal(config.client_id, 'abc');
  assert.equal(config.client_secret, 's');
  assert.equal(config.country_code, 'FR');
});

test('an invalid country code falls back to the default', () => {
  assert.equal(normalizeConfig({ country_code: 'France' }).country_code, 'US');
});
