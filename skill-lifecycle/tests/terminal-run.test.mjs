import test from 'node:test';
import { trialFixtureSkipReason } from './support/trial-fixtures.mjs';

const reason = trialFixtureSkipReason(["t09-connection.json"]);
if (reason !== null) {
  test('terminal run: local trial fixtures unavailable', { skip: reason }, () => {});
} else {
  await import('./terminal-run.impl.mjs');
}
