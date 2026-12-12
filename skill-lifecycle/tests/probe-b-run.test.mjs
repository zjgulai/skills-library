import test from 'node:test';
import { trialFixtureSkipReason } from './support/trial-fixtures.mjs';

const reason = trialFixtureSkipReason(["probe-b/tasks.json"]);
if (reason !== null) {
  test('Probe B: local trial fixtures unavailable', { skip: reason }, () => {});
} else {
  await import('./probe-b-run.impl.mjs');
}
