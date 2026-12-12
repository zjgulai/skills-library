import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertNoLeak, evaluateTrigger, evaluateSamples, evaluateConsistency, evaluatePaired, reviewSkill,
} from '../workbench/checks.mjs';
import { buildLedger, gradeSkill, renderLedgerHtml } from '../workbench/ledger.mjs';
import { analyseSkill, scanDuplicates } from '../workbench/spec.mjs';

const skill = { id: 'demo-skill', provenanceId: 'task-001' };
const positive = (id, predicted = true) => ({ id, shouldTrigger: true, predictedTrigger: predicted, provenanceTaskId: 'other-task' });
const negative = (id, predicted = false) => ({ id, shouldTrigger: false, predictedTrigger: predicted, provenanceTaskId: 'other-task' });

test('B: coverage at 97% passes; below fails', () => {
  const cases = [
    ...Array.from({ length: 33 }, (_, index) => positive(`p${index}`)),
    positive('p-miss', false), // 33/34 = 97.06%
    ...Array.from({ length: 20 }, (_, index) => negative(`n${index}`)),
  ];
  const pass = evaluateTrigger({ skill, cases });
  assert.equal(pass.coverage >= 0.97, true);
  assert.equal(pass.pass, true);
  const fail = evaluateTrigger({ skill, cases: [...cases, positive('p-miss-2', false), positive('p-miss-3', false)] });
  assert.equal(fail.coverage < 0.97, true);
  assert.equal(fail.pass, false);
});

test('B: false-trigger at 5% passes; above fails', () => {
  const cases = [
    ...Array.from({ length: 20 }, (_, index) => positive(`p${index}`)),
    ...Array.from({ length: 19 }, (_, index) => negative(`n${index}`)),
    negative('n-false', true), // 1/20 = 5%
  ];
  assert.equal(evaluateTrigger({ skill, cases }).pass, true);
  const worse = [...cases, negative('n-false-2', true), negative('n-false-3', true)];
  assert.equal(evaluateTrigger({ skill, cases: worse }).pass, false);
});

test('A12: a case generated from the skill itself is rejected before scoring', () => {
  assert.throws(() => assertNoLeak({ skill, cases: [{ id: 'leak', provenanceTaskId: 'task-001' }] }), /PROVENANCE_OVERLAP/);
  assert.throws(() => assertNoLeak({ skill, cases: [{ id: 'leak', originSkillId: 'demo-skill' }] }), /PROVENANCE_OVERLAP/);
  assert.throws(() => evaluateTrigger({ skill, cases: [positive('p', true), { ...negative('n'), provenanceTaskId: 'task-001' }] }),
    /PROVENANCE_OVERLAP/);
  assert.doesNotThrow(() => assertNoLeak({ skill, cases: [positive('ok')] }));
});

test('C: missing samples fail', () => {
  assert.equal(evaluateSamples({ samples: [{ id: 's1', output: 'ok' }, { id: 's2', output: '' }] }).pass, false);
  assert.equal(evaluateSamples({ samples: [{ id: 's1', output: 'ok' }], required: ['s1', 's2'] }).pass, false);
  assert.equal(evaluateSamples({ samples: [{ id: 's1', output: 'ok' }], required: ['s1'] }).pass, true);
});

test('consistency: 20 runs for normal, 100 for release candidate, 90% stability', () => {
  const stable = Array.from({ length: 25 }, (_, index) => ({ verdict: index < 23 ? 'ok' : 'drift' }));
  assert.equal(evaluateConsistency({ runs: stable }).pass, true);
  assert.equal(evaluateConsistency({ runs: stable.slice(0, 19) }).pass, false);
  assert.equal(evaluateConsistency({ runs: stable, candidate: true }).pass, false);
  const candidate = Array.from({ length: 100 }, (_, index) => ({ verdict: index < 91 ? 'ok' : 'drift' }));
  assert.equal(evaluateConsistency({ runs: candidate, candidate: true }).pass, true);
  const unstable = Array.from({ length: 20 }, (_, index) => ({ verdict: index % 2 === 0 ? 'ok' : 'drift' }));
  assert.equal(evaluateConsistency({ runs: unstable }).pass, false);
});

test('D: improvement without key regression passes; overlap and regression fail', () => {
  const pairs = Array.from({ length: 6 }, (_, index) => ({
    taskId: `t${index}`, provenanceTaskId: 'other-task',
    criteria: [{ name: 'evidence', key: true, baseline: 6, candidate: 8 }, { name: 'style', key: false, baseline: 8, candidate: 7 }],
  }));
  assert.equal(evaluatePaired({ skill, pairs }).pass, true);
  const regression = pairs.map(pair => ({ ...pair, criteria: [{ name: 'evidence', key: true, baseline: 8, candidate: 6 }] }));
  assert.equal(evaluatePaired({ skill, pairs: regression }).pass, false);
  const overlap = pairs.map(pair => ({ ...pair, provenanceTaskId: 'task-001' }));
  assert.throws(() => evaluatePaired({ skill, pairs: overlap }), /PROVENANCE_OVERLAP/);
});

test('E requires a named reviewer and an explicit approval', () => {
  assert.equal(reviewSkill({ review: { reviewer: '', decision: 'approved' } }).pass, false);
  assert.equal(reviewSkill({ review: { reviewer: 'LL', decision: 'rejected' } }).pass, false);
  assert.equal(reviewSkill({ review: { reviewer: 'LL', decision: 'approved' } }).pass, true);
});

function baseSkill(extra = '') {
  return analyseSkill({
    relPath: 'demo-skill/SKILL.md',
    content: `---\nname: demo-skill\ndescription: Use when the user needs a structured report with cited evidence and fixed sections.${extra}\n---\n\n## Workflow\n\n1. 读取输入并核对身份，为每个输入记录摘要与来源。\n2. 复算关键数字并记录每一步的依据，缺数据时明确说明而不是猜测。\n3. 输出结构化报告，写明范围、逐条发现、限制与建议。\n4. 交付前复核证据编号与结论，遇到矛盾就明确标出。\n5. 不编造无法回溯的 URL。\n`,
  });
}

const passing = {
  trigger: { pass: true }, samples: { pass: true }, consistency: { pass: true }, paired: { pass: true },
  review: { pass: true },
};

test('grading: L3 requires every stage; L0 blocks pending provenance', () => {
  assert.equal(gradeSkill({ skill: baseSkill(), ...passing }).level, 'L3');
  assert.equal(gradeSkill({ skill: baseSkill(), trigger: { pass: false } }).level, 'L1');
  assert.equal(gradeSkill({ skill: baseSkill(), trigger: { pass: true }, samples: { pass: true }, consistency: { pass: true } }).level, 'L2');
  assert.equal(gradeSkill({ skill: baseSkill('\nsource_kind: external\n') }).level, 'L0');
});

test('ledger is JSON-stable and the HTML escapes user text', () => {
  const flagged = analyseSkill({
    relPath: 'xss/SKILL.md',
    content: `---\nname: xss\ntitle: <script>alert(1)</script>\ndescription: Use when the user needs a test skill with enough description length to pass the floor.\n---\n\n## Workflow\n\n1. <script>alert(1)</script> 读取输入并核对身份，为每个输入记录摘要与来源。\n2. 复算关键数字并记录每一步的依据，缺数据时明确说明而不是猜测。\n3. 输出结构化报告，写明范围、逐条发现、限制与建议。\n4. 交付前复核证据编号与结论，遇到矛盾就明确标出。\n`,
  });
  const ledger = buildLedger({
    skills: [baseSkill(), flagged], duplicates: scanDuplicates([]),
    generatedAt: '2026-12-12T00:00:00.000Z', roots: [{ label: 'fixture', scanned: 2 }],
  });
  assert.equal(ledger.summary.levels.L1, 2);
  const html = renderLedgerHtml(ledger);
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.equal(html.includes('&lt;script&gt;'), true);
  assert.equal(JSON.stringify(buildLedger({ skills: [baseSkill()], duplicates: scanDuplicates([]), generatedAt: 'x' }))
    .includes('sage-skill-ledger-v1'), true);
});
