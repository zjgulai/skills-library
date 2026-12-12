import test from 'node:test';
import { trialFixtureSkipReason } from './support/trial-fixtures.mjs';

const reason = trialFixtureSkipReason(["skills/validate-data/SKILL.md"]);
if (reason !== null) {
  test('W4 native skill: local trial fixtures unavailable', { skip: reason }, () => {});
} else {
  await import('./w4-native-skill.impl.mjs');
}
