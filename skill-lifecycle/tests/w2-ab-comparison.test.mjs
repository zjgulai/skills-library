import test from 'node:test';
import { trialFixtureSkipReason } from './support/trial-fixtures.mjs';

const reason = trialFixtureSkipReason(["a4/manifest.json"]);
if (reason !== null) {
  test('W2 A/B comparison: local trial fixtures unavailable', { skip: reason }, () => {});
} else {
  await import('./w2-ab-comparison.impl.mjs');
}
