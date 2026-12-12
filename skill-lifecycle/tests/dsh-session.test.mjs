import test from 'node:test';
import { trialFixtureSkipReason } from './support/trial-fixtures.mjs';

const reason = trialFixtureSkipReason(["presets/trial-validate-data/agent.cordis.yml","workspace/inputs/report.md"]);
if (reason !== null) {
  test('DSH session: local trial fixtures unavailable', { skip: reason }, () => {});
} else {
  await import('./dsh-session.impl.mjs');
}
