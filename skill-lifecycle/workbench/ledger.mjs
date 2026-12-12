/**
 * Skill workbench — L0–L3 grading and the static ledger (JSON + self-contained HTML).
 *
 * Level contract (project-locked):
 *   L0  stage A fails, or provenance is unproven (`pending_provenance`)
 *   L1  stage A passes, trigger check (B) not passed
 *   L2  A + B + C + consistency passed; paired evaluation (D) and review (E) pending
 *   L3  A through E all passed, including a named human reviewer
 * Only L3 is allowed to render a 「已验证」 badge in the desktop app.
 */
import { escapeHtml } from './html.mjs';

export const LEVELS = Object.freeze(['L0', 'L1', 'L2', 'L3']);

function blockingA(skill) {
  if (skill.status === 'pending_provenance') return 'PENDING_PROVENANCE';
  const error = skill.findings.find(item => item.severity === 'error');
  return error === undefined ? null : error.code;
}

export function gradeSkill({ skill, trigger = null, samples = null, consistency = null, paired = null, review = null }) {
  const reasons = [];
  const blocked = blockingA(skill);
  if (blocked !== null) {
    reasons.push(`A:${blocked}`);
    return Object.freeze({ id: skill.name, level: 'L0', reasons: Object.freeze(reasons), stageA: 'blocked' });
  }
  reasons.push('A:pass');
  if (trigger === null || trigger.pass !== true) {
    reasons.push(trigger === null ? 'B:missing' : 'B:fail');
    return Object.freeze({ id: skill.name, level: 'L1', reasons: Object.freeze(reasons), stageA: 'pass' });
  }
  reasons.push('B:pass');
  if (samples === null || samples.pass !== true) {
    reasons.push(samples === null ? 'C:missing' : 'C:fail');
    return Object.freeze({ id: skill.name, level: 'L1', reasons: Object.freeze(reasons), stageA: 'pass' });
  }
  reasons.push('C:pass');
  if (consistency === null || consistency.pass !== true) {
    reasons.push(consistency === null ? 'consistency:missing' : 'consistency:fail');
    return Object.freeze({ id: skill.name, level: 'L1', reasons: Object.freeze(reasons), stageA: 'pass' });
  }
  reasons.push('consistency:pass');
  if (paired === null || paired.pass !== true) {
    reasons.push(paired === null ? 'D:missing' : 'D:fail');
    return Object.freeze({ id: skill.name, level: 'L2', reasons: Object.freeze(reasons), stageA: 'pass' });
  }
  reasons.push('D:pass');
  if (review === null || review.pass !== true) {
    reasons.push(review === null ? 'E:missing' : 'E:fail');
    return Object.freeze({ id: skill.name, level: 'L2', reasons: Object.freeze(reasons), stageA: 'pass' });
  }
  reasons.push('E:pass');
  return Object.freeze({ id: skill.name, level: 'L3', reasons: Object.freeze(reasons), stageA: 'pass' });
}

export function buildLedger({ skills, duplicates, generatedAt, roots = [], evaluations = new Map() }) {
  if (!Array.isArray(skills)) throw new Error('INVALID_SKILLS');
  const rows = skills.map(skill => {
    const evaluation = evaluations.get(skill.relPath) ?? {};
    const grade = gradeSkill({ skill, ...evaluation });
    return Object.freeze({
      id: skill.name, relPath: skill.relPath, source: skill.source, status: skill.status,
      level: grade.level, reasons: grade.reasons,
      title: skill.title, description: skill.description,
      findings: skill.findings, provenance: skill.provenance,
      evidence: evaluation.summary ?? null,
    });
  });
  const byLevel = { L0: 0, L1: 0, L2: 0, L3: 0 };
  for (const row of rows) byLevel[row.level] += 1;
  const summary = Object.freeze({
    scanned: rows.length,
    levels: Object.freeze(byLevel),
    pendingProvenance: rows.filter(row => row.status === 'pending_provenance').length,
    twins: duplicates?.twins?.length ?? 0,
    sameName: duplicates?.sameName?.length ?? 0,
  });
  return Object.freeze({
    schema: 'sage-skill-ledger-v1',
    generatedAt: String(generatedAt ?? ''),
    roots: Object.freeze(roots.map(root => Object.freeze({ ...root }))),
    summary,
    duplicates: Object.freeze({
      twins: Object.freeze((duplicates?.twins ?? []).map(group => Object.freeze([...group]))),
      sameName: Object.freeze((duplicates?.sameName ?? []).map(group => Object.freeze({
        name: group.name, paths: Object.freeze([...group.paths]),
      }))),
    }),
    skills: Object.freeze(rows),
  });
}

export function renderLedgerHtml(ledger) {
  const rows = ledger.skills.map(skill => `<tr data-level="${escapeHtml(skill.level)}">
      <td><code>${escapeHtml(skill.id)}</code>${skill.title ? `<br><span class="skill-title">${escapeHtml(skill.title)}</span>` : ''}</td>
      <td>${escapeHtml(skill.source)}</td>
      <td><span class="level level-${escapeHtml(skill.level)}">${escapeHtml(skill.level)}</span></td>
      <td>${escapeHtml(skill.status)}</td>
      <td>${escapeHtml(skill.reasons.join(' · '))}</td>
      <td>${escapeHtml(skill.relPath)}</td>
    </tr>`).join('\n');
  const duplicates = ledger.duplicates.twins.length + ledger.duplicates.sameName.length;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sage 技能静态台账</title>
<style>
  :root { color-scheme: light dark; --line: #d7dbe0; --muted: #5b636d; }
  body { font: 14px/1.5 -apple-system, "Segoe UI", "PingFang SC", sans-serif; margin: 32px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  p.meta { color: var(--muted); margin: 0 0 20px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border-bottom: 1px solid var(--line); padding: 6px 8px; text-align: left; vertical-align: top; }
  td code { font-size: 12px; }
  .level { display: inline-block; min-width: 28px; padding: 1px 6px; border: 1px solid var(--line); border-radius: 999px; font-size: 12px; text-align: center; }
  .level-L3 { border-color: #2f8f5b; }
  .cards { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 20px; }
  .card { border: 1px solid var(--line); border-radius: 8px; padding: 8px 12px; }
  .card b { display: block; font-size: 18px; }
</style>
</head>
<body>
<h1>Sage 技能静态台账</h1>
<p class="meta">schema ${escapeHtml(ledger.schema)} · 生成于 ${escapeHtml(ledger.generatedAt)} · 来源 ${escapeHtml(ledger.roots.map(root => `${root.label}(${root.scanned})`).join('、'))}</p>
<div class="cards">
  <div class="card"><b>${ledger.summary.scanned}</b>扫描技能</div>
  <div class="card"><b>${ledger.summary.levels.L3}</b>L3 已验证</div>
  <div class="card"><b>${ledger.summary.levels.L2}</b>L2</div>
  <div class="card"><b>${ledger.summary.levels.L1}</b>L1</div>
  <div class="card"><b>${ledger.summary.levels.L0}</b>L0</div>
  <div class="card"><b>${ledger.summary.pendingProvenance}</b>待补来源</div>
  <div class="card"><b>${duplicates}</b>重复组</div>
</div>
<table>
<thead><tr><th>技能</th><th>来源</th><th>等级</th><th>状态</th><th>判据</th><th>路径</th></tr></thead>
<tbody>
${rows}
</tbody>
</table>
<p class="meta">L0–L2 不显示等级徽标；桌面端只有 L3 显示「已验证」。本台账是离线静态检查结果，不代表模型实跑成绩。</p>
</body>
</html>
`;
}
