/**
 * Skill workbench — stages B–E with the project-locked thresholds.
 *
 * B trigger: coverage >= 97% and false-trigger <= 5%.
 * C samples: every declared sample is present and non-empty.
 * Consistency: 20–30 runs per skill, 100 for a release candidate, verdict must be stable.
 * D paired blind evaluation: the candidate improves and no key criterion regresses.
 *
 * A12 hard gate: an evaluation case carries the provenance id of the task or
 * skill that generated it. If that id equals the candidate skill's provenance id,
 * the case is rejected before it can be scored. This is the anti-leak guard: a
 * skill may never be graded on the question used to generate it.
 */
const COVERAGE_MIN = 0.97;
const FALSE_TRIGGER_MAX = 0.05;
const STABLE_RATIO = 0.9;
const MIN_RUNS = 20;
const CANDIDATE_RUNS = 100;

function failure(code, detail) {
  return Object.assign(new Error(code), { code, detail });
}

function ratio(numerator, denominator) {
  return denominator === 0 ? 0 : numerator / denominator;
}

/**
 * Reject a case whose provenance lineage overlaps the skill under test.
 * `lineage` covers both the generating task (`provenanceTaskId`) and any skill
 * that produced the case (`originSkillId`), because either one leaks the answer.
 */
export function assertNoLeak({ skill, cases }) {
  if (skill === null || typeof skill !== 'object') throw failure('INVALID_SKILL');
  if (!Array.isArray(cases)) throw failure('INVALID_CASES');
  const skillProvenance = String(skill.provenanceId ?? skill.id ?? '').trim();
  const overlap = cases.find(item => {
    const taskProvenance = String(item.provenanceTaskId ?? '').trim();
    const originSkill = String(item.originSkillId ?? '').trim();
    return (taskProvenance !== '' && taskProvenance === skillProvenance) ||
      (originSkill !== '' && originSkill === String(skill.id ?? '').trim());
  });
  if (overlap !== undefined) {
    throw failure('PROVENANCE_OVERLAP', `case "${overlap.id}" shares provenance with skill "${skillProvenance}"`);
  }
}

export function evaluateTrigger({ skill, cases, thresholds = {} } = {}) {
  assertNoLeak({ skill, cases });
  const coverageMin = thresholds.coverageMin ?? COVERAGE_MIN;
  const falseMax = thresholds.falseTriggerMax ?? FALSE_TRIGGER_MAX;
  const positives = cases.filter(item => item.shouldTrigger === true);
  const negatives = cases.filter(item => item.shouldTrigger === false);
  if (positives.length === 0 || negatives.length === 0) throw failure('INCOMPLETE_CASES');
  const covered = positives.filter(item => item.predictedTrigger === true).length;
  const falseTriggered = negatives.filter(item => item.predictedTrigger === true).length;
  const coverage = ratio(covered, positives.length);
  const falseTrigger = ratio(falseTriggered, negatives.length);
  return Object.freeze({
    stage: 'B',
    total: cases.length,
    positives: positives.length,
    negatives: negatives.length,
    covered,
    falseTriggered,
    coverage,
    falseTrigger,
    pass: coverage >= coverageMin && falseTrigger <= falseMax,
    thresholds: Object.freeze({ coverageMin, falseTriggerMax: falseMax }),
  });
}

export function evaluateSamples({ samples, required = null } = {}) {
  if (!Array.isArray(samples) || samples.length === 0) throw failure('INCOMPLETE_SAMPLES');
  const missing = [];
  samples.forEach((sample, index) => {
    const id = String(sample.id ?? `sample-${index + 1}`);
    if (typeof sample.output !== 'string' || sample.output.trim() === '') missing.push(id);
  });
  if (Array.isArray(required)) {
    const present = new Set(samples.map(sample => String(sample.id ?? '')));
    for (const id of required) if (!present.has(String(id))) missing.push(String(id));
  }
  return Object.freeze({ stage: 'C', total: samples.length, missing: Object.freeze(missing), pass: missing.length === 0 });
}

export function evaluateConsistency({ runs, candidate = false, stableRatio = STABLE_RATIO } = {}) {
  if (!Array.isArray(runs) || runs.length === 0) throw failure('INCOMPLETE_RUNS');
  const minimum = candidate ? CANDIDATE_RUNS : MIN_RUNS;
  const counts = new Map();
  for (const run of runs) {
    const verdict = String(run.verdict ?? '').trim();
    if (verdict === '') throw failure('INVALID_RUN');
    counts.set(verdict, (counts.get(verdict) ?? 0) + 1);
  }
  const dominant = Math.max(...counts.values());
  const stability = ratio(dominant, runs.length);
  return Object.freeze({
    stage: 'consistency',
    runs: runs.length,
    minimum,
    stability,
    pass: runs.length >= minimum && stability >= stableRatio,
  });
}

/**
 * Paired blind evaluation. `pairs` carry both arms' scores per criterion.
 * A key-criterion regression blocks the pass even when the mean improves.
 */
export function evaluatePaired({ skill, pairs, minPairs = 5 } = {}) {
  if (!Array.isArray(pairs) || pairs.length < minPairs) throw failure('INCOMPLETE_PAIRS');
  const overlaps = [];
  const deidentified = pairs.map((pair, index) => {
    const taskProvenance = String(pair.provenanceTaskId ?? '').trim();
    const skillProvenance = String(skill.provenanceId ?? skill.id ?? '').trim();
    if (taskProvenance !== '' && taskProvenance === skillProvenance) overlaps.push(String(pair.taskId ?? index + 1));
    return pair;
  });
  if (overlaps.length > 0) throw failure('PROVENANCE_OVERLAP', overlaps.join(','));
  let baselineTotal = 0;
  let candidateTotal = 0;
  const regressions = [];
  for (const pair of deidentified) {
    if (!Array.isArray(pair.criteria) || pair.criteria.length === 0) throw failure('INVALID_PAIR');
    for (const criterion of pair.criteria) {
      const baseline = Number(criterion.baseline);
      const candidate = Number(criterion.candidate);
      if (!Number.isFinite(baseline) || !Number.isFinite(candidate)) throw failure('INVALID_SCORE');
      baselineTotal += baseline;
      candidateTotal += candidate;
      if (criterion.key === true && candidate < baseline) {
        regressions.push({ taskId: String(pair.taskId ?? ''), criterion: String(criterion.name ?? '') });
      }
    }
  }
  const meanDelta = (candidateTotal - baselineTotal) / (baselineTotal === 0 ? 1 : baselineTotal);
  return Object.freeze({
    stage: 'D',
    pairs: deidentified.length,
    meanDelta,
    improved: meanDelta > 0,
    regressions: Object.freeze(regressions),
    pass: meanDelta > 0 && regressions.length === 0,
  });
}

export function reviewSkill({ review } = {}) {
  if (review === null || typeof review !== 'object') throw failure('MISSING_REVIEW');
  const approved = review.decision === 'approved' && typeof review.reviewer === 'string' && review.reviewer.trim() !== '';
  return Object.freeze({ stage: 'E', reviewer: String(review.reviewer ?? ''), decision: String(review.decision ?? ''),
    pass: approved });
}

export const THRESHOLDS = Object.freeze({
  coverageMin: COVERAGE_MIN, falseTriggerMax: FALSE_TRIGGER_MAX, stableRatio: STABLE_RATIO,
  minRuns: MIN_RUNS, candidateRuns: CANDIDATE_RUNS,
});
