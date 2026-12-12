import test from 'node:test';
import { trialFixtureSkipReason } from './support/trial-fixtures.mjs';

const reason = trialFixtureSkipReason(["probe-a/tasks.json"]);
if (reason !== null) {
  test('Probe A: local trial fixtures unavailable', { skip: reason }, () => {});
} else {
  await import('./probe-a-run.impl.mjs');
}
