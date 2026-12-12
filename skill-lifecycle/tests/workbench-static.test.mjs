import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { analyseSkill, scanDuplicates, summariseA } from '../workbench/spec.mjs';

const BODY = '\n## Workflow\n\n1. 读取输入并核对身份，为每个输入记录摘要与来源。\n2. 复算关键数字并记录每一步的依据，缺数据时明确说明而不是猜测。\n3. 输出结构化报告，写明范围、逐条发现、限制与建议。\n4. 交付前再核对一次证据编号与结论，发现矛盾就标出来。\n';

const fm = (name, extra = '') => `---\nname: ${name}\ndescription: Use when the user needs a structured weekly report with fixed sections and cited evidence.${extra}\n---\n${BODY}`;

test('stage A accepts a well-formed native skill', () => {
  const skill = analyseSkill({ relPath: 'good-skill/SKILL.md', content: fm('good-skill', '\nsource_kind: native\n') });
  assert.equal(skill.status, 'active');
  assert.deepEqual(skill.findings, []);
  assert.equal(skill.bodyChars > 120, true);
});

test('stage A reports structural defects with severities', () => {
  const missing = analyseSkill({ relPath: 'no-front/SKILL.md', content: '# body only\n' });
  assert.equal(missing.findings[0].code, 'MISSING_FRONTMATTER');
  assert.equal(missing.findings[0].severity, 'error');

  const renamed = analyseSkill({ relPath: 'renamed/SKILL.md', content: fm('other-name') });
  assert.ok(renamed.findings.some(finding => finding.code === 'NAME_FOLDER_MISMATCH'));

  const invalid = analyseSkill({ relPath: 'bad.name/SKILL.md', content: fm('Bad_Name') });
  assert.ok(invalid.findings.some(finding => finding.code === 'INVALID_NAME'));

  const short = analyseSkill({ relPath: 'short/SKILL.md', content: fm('short', '\n').replace(/description:.*\n/, 'description: too short\n') });
  assert.ok(short.findings.some(finding => finding.code === 'SHORT_DESCRIPTION'));

  const empty = analyseSkill({ relPath: 'empty/SKILL.md', content: '---\nname: empty\ndescription: Use when the user needs a report that is long enough to trigger this skill reliably.\n---\n' });
  assert.ok(empty.findings.some(finding => finding.code === 'EMPTY_BODY'));
});

test('an external skill without source or licence is pending_provenance, never usable', () => {
  const pending = analyseSkill({
    relPath: 'external-skill/SKILL.md',
    content: fm('external-skill', '\nsource_kind: external\nsource: https://example.com/skill\n'),
  });
  assert.equal(pending.status, 'pending_provenance');
  assert.ok(pending.findings.some(finding => finding.code === 'PENDING_PROVENANCE'));

  const licensed = analyseSkill({
    relPath: 'external-skill/SKILL.md',
    content: fm('external-skill', '\nsource_kind: external\nsource: https://example.com/skill\nlicense: Apache-2.0\n'),
  });
  assert.equal(licensed.status, 'active');
  assert.deepEqual(licensed.findings, []);
});

test('twins are byte-identical files; same-name duplicates are distinct bodies', () => {
  const first = analyseSkill({ relPath: 'a/SKILL.md', content: fm('a') });
  const twin = analyseSkill({ relPath: 'b/SKILL.md', content: fm('a') });
  const renamed = analyseSkill({ relPath: 'c/SKILL.md', content: fm('a').replace('读取输入并核对身份', '先列出所有输入并核对身份') });
  const duplicates = scanDuplicates([first, twin, renamed]);
  assert.deepEqual(duplicates.twins.map(group => [...group]), [['a/SKILL.md', 'b/SKILL.md']]);
  assert.equal(duplicates.sameName.length, 1);
  assert.deepEqual([...duplicates.sameName[0].paths], ['a/SKILL.md', 'b/SKILL.md', 'c/SKILL.md']);
});

test('scan-a writes a real ledger with honest counts and exits 0', async () => {
  const root = await mkdtemp(join(tmpdir(), 'workbench-a-'));
  const out = await mkdtemp(join(tmpdir(), 'workbench-out-'));
  try {
    await mkdir(join(root, 'alpha'), { recursive: true });
    await writeFile(join(root, 'alpha', 'SKILL.md'), fm('alpha'));
    await mkdir(join(root, 'beta'), { recursive: true });
    await writeFile(join(root, 'beta', 'SKILL.md'), fm('beta', '\nsource_kind: external\n'));
    const result = spawnSync(process.execPath, [
      new URL('../workbench/cli.mjs', import.meta.url).pathname,
      'scan-a', '--root', root, '--label', 'fixture', '--out', out,
      '--generated-at', '2026-12-12T00:00:00.000Z',
    ], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const summary = JSON.parse(result.stdout);
    assert.equal(summary.summary.scanned, 2);
    assert.equal(summary.summary.pendingProvenance, 1);
    assert.equal(summary.summary.levels.L1, 1);
    assert.equal(summary.summary.levels.L0, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(out, { recursive: true, force: true });
  }
});

test('--fail-on-l0 turns an L0 finding into a non-zero exit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'workbench-a-'));
  const out = await mkdtemp(join(tmpdir(), 'workbench-out-'));
  try {
    await mkdir(join(root, 'gamma'), { recursive: true });
    await writeFile(join(root, 'gamma', 'SKILL.md'), '# no frontmatter\n');
    const result = spawnSync(process.execPath, [
      new URL('../workbench/cli.mjs', import.meta.url).pathname,
      'scan-a', '--root', root, '--out', out, '--fail-on-l0',
    ], { encoding: 'utf8' });
    assert.equal(result.status, 1, result.stderr);
    assert.equal(JSON.parse(result.stdout).summary.levels.L0, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(out, { recursive: true, force: true });
  }
});

test('summariseA counts codes and severities', () => {
  const summary = summariseA([
    analyseSkill({ relPath: 'a/SKILL.md', content: fm('a') }),
    analyseSkill({ relPath: 'b/SKILL.md', content: fm('b', '\nsource_kind: external\n') }),
  ]);
  assert.equal(summary.scanned, 2);
  assert.equal(summary.pendingProvenance, 1);
  assert.equal(summary.byCode.PENDING_PROVENANCE, 1);
});
