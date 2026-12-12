#!/usr/bin/env node
/**
 * Skill workbench CLI.
 *
 *   node skill-lifecycle/workbench/cli.mjs scan-a --root <dir> --label <name> [--root ...] --out <dir>
 *   node skill-lifecycle/workbench/cli.mjs pipeline --input <file.json> --out <dir>
 *
 * `scan-a` runs the offline stage A (fields, provenance, twins, same-name) on
 * every `SKILL.md` under the given roots and writes a static JSON + HTML ledger.
 * `pipeline` takes recorded B–E materials from a JSON file, applies the locked
 * thresholds and provenance-overlap guard, and writes the same ledger format.
 *
 * Exit codes: 0 job completed (findings are data), 1 fatal error, 2 usage error.
 * With `--fail-on-l0` the command exits 1 when at least one skill is L0.
 */
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import { analyseSkill, scanDuplicates, summariseA } from './spec.mjs';
import { evaluateTrigger, evaluateSamples, evaluateConsistency, evaluatePaired, reviewSkill } from './checks.mjs';
import { buildLedger, renderLedgerHtml } from './ledger.mjs';

const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build', 'trial-home']);

function usage(message) {
  if (message) process.stderr.write(`error: ${message}\n`);
  process.stderr.write('usage: cli.mjs scan-a --root <dir> [--label <name>] [--root ...] --out <dir> [--fail-on-l0]\n' +
    '       cli.mjs pipeline --input <file.json> --out <dir> [--fail-on-l0]\n');
  process.exit(2);
}

function parseArgs(argv) {
  const parsed = { command: argv[0], roots: [], out: null, input: null, failOnL0: false, generatedAt: null };
  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--root') {
      const value = argv[index + 1];
      if (!value) usage('--root needs a value');
      parsed.roots.push({ path: resolve(value), label: null });
      index += 1;
    } else if (arg === '--label') {
      const value = argv[index + 1];
      if (!value) usage('--label needs a value');
      if (parsed.roots.length === 0) usage('--label must follow --root');
      parsed.roots[parsed.roots.length - 1].label = value;
      index += 1;
    } else if (arg === '--out') {
      parsed.out = resolve(argv[index + 1] ?? '');
      index += 1;
    } else if (arg === '--input') {
      parsed.input = resolve(argv[index + 1] ?? '');
      index += 1;
    } else if (arg === '--generated-at') {
      parsed.generatedAt = argv[index + 1] ?? null;
      index += 1;
    } else if (arg === '--fail-on-l0') {
      parsed.failOnL0 = true;
    } else {
      usage(`unknown argument ${arg}`);
    }
  }
  return parsed;
}

async function walkSkillFiles(root) {
  const found = [];
  async function visit(directory) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('library-backup-')) continue;
        await visit(join(directory, entry.name));
      } else if (entry.isFile() && entry.name === 'SKILL.md') {
        found.push(join(directory, entry.name));
      }
    }
  }
  await visit(root);
  return found.sort();
}

function evaluationFor(materials) {
  if (materials === null || typeof materials !== 'object') return {};
  const skill = { id: materials.skillId, provenanceId: materials.provenanceId };
  const evaluation = { summary: {} };
  if (materials.cases !== undefined) {
    evaluation.trigger = evaluateTrigger({ skill, cases: materials.cases, thresholds: materials.thresholds ?? {} });
    evaluation.summary.B = { coverage: evaluation.trigger.coverage, falseTrigger: evaluation.trigger.falseTrigger, pass: evaluation.trigger.pass };
  }
  if (materials.samples !== undefined) {
    evaluation.samples = evaluateSamples({ samples: materials.samples, required: materials.requiredSamples ?? null });
    evaluation.summary.C = { missing: evaluation.samples.missing.length, pass: evaluation.samples.pass };
  }
  if (materials.runs !== undefined) {
    evaluation.consistency = evaluateConsistency({ runs: materials.runs, candidate: materials.candidate === true });
    evaluation.summary.consistency = { runs: evaluation.consistency.runs, stability: evaluation.consistency.stability, pass: evaluation.consistency.pass };
  }
  if (materials.pairs !== undefined) {
    evaluation.paired = evaluatePaired({ skill, pairs: materials.pairs });
    evaluation.summary.D = { meanDelta: evaluation.paired.meanDelta, regressions: evaluation.paired.regressions.length, pass: evaluation.paired.pass };
  }
  if (materials.review !== undefined) {
    evaluation.review = reviewSkill({ review: materials.review });
    evaluation.summary.E = { decision: evaluation.review.decision, pass: evaluation.review.pass };
  }
  return evaluation;
}

async function writeLedger(ledger, outDirectory) {
  await mkdir(outDirectory, { recursive: true });
  await writeFile(join(outDirectory, 'ledger.json'), JSON.stringify(ledger, null, 2) + '\n', 'utf8');
  await writeFile(join(outDirectory, 'ledger.html'), renderLedgerHtml(ledger), 'utf8');
}

function report(ledger, outDirectory, failOnL0) {
  const payload = {
    ok: true, out: outDirectory, schema: ledger.schema, generatedAt: ledger.generatedAt,
    summary: ledger.summary, roots: ledger.roots,
  };
  process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
  if (failOnL0 && ledger.summary.levels.L0 > 0) process.exit(1);
}

async function runScanA(options) {
  if (options.roots.length === 0 || options.out === null) usage('scan-a needs --root and --out');
  const skills = [];
  const roots = [];
  for (const root of options.roots) {
    const files = await walkSkillFiles(root.path);
    for (const file of files) {
      const content = await readFile(file, 'utf8');
      skills.push(analyseSkill({ relPath: relative(root.path, file), content, source: root.label ?? 'library' }));
    }
    roots.push({ label: root.label ?? 'library', scanned: files.length });
  }
  const duplicates = scanDuplicates(skills);
  const ledger = buildLedger({ skills, duplicates, generatedAt: options.generatedAt ?? new Date().toISOString(), roots });
  await writeLedger(ledger, options.out);
  process.stderr.write(`stage A: ${JSON.stringify(summariseA(skills))}\n`);
  report(ledger, options.out, options.failOnL0);
}

async function runPipeline(options) {
  if (options.input === null || options.out === null) usage('pipeline needs --input and --out');
  const input = JSON.parse(await readFile(options.input, 'utf8'));
  if (!Array.isArray(input.files)) throw new Error('pipeline input needs a files array');
  const materials = input.evaluations ?? {};
  const skills = input.files.map(file => analyseSkill({ relPath: file.relPath, content: file.content, source: file.source ?? 'library' }));
  const evaluations = new Map();
  const roots = new Map();
  for (const skill of skills) {
    roots.set(skill.source, (roots.get(skill.source) ?? 0) + 1);
    evaluations.set(skill.relPath, evaluationFor(materials[skill.relPath] ?? null));
  }
  const duplicates = scanDuplicates(skills);
  const ledger = buildLedger({
    skills, duplicates, evaluations, generatedAt: options.generatedAt ?? input.generatedAt ?? new Date().toISOString(),
    roots: [...roots.entries()].map(([label, scanned]) => ({ label, scanned })),
  });
  await writeLedger(ledger, options.out);
  report(ledger, options.out, options.failOnL0);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.command === 'scan-a') await runScanA(options);
  else if (options.command === 'pipeline') await runPipeline(options);
  else usage(options.command ? `unknown command ${options.command}` : 'missing command');
}

main().catch(error => {
  process.stderr.write(`fatal: ${error.code ?? 'ERROR'}: ${error.message}\n`);
  process.exit(1);
});
