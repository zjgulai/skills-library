import test from 'node:test';
import { trialFixtureSkipReason } from './support/trial-fixtures.mjs';

const reason = trialFixtureSkipReason(["a4/manifest.json","t09-connection.json"]);
if (reason !== null) {
  test('A4 baseline: local trial fixtures unavailable', { skip: reason }, () => {});
} else {
  await import('./a4-baseline.impl.mjs');
}
