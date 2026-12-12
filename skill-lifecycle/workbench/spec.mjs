/**
 * Skill workbench — stage A: static field, provenance and duplicate checks.
 *
 * The workbench is offline and deterministic. Stage A never calls a model; it
 * reads SKILL.md bytes, parses the frontmatter, and reports facts. A skill whose
 * provenance cannot be proven (an external skill without source and license) is
 * marked `pending_provenance` and can never enter the L0–L3 ledger as usable.
 */
import { createHash } from 'node:crypto';

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MIN_DESCRIPTION = 40;
const MIN_BODY_CHARS = 120;
const EXTERNAL_KINDS = new Set(['external', 'third-party', 'third_party', 'imported']);

function failure(code, detail) {
  return Object.assign(new Error(code), { code, detail });
}

export function parseFrontmatter(text) {
  const normalised = String(text).replace(/\r\n/g, '\n');
  if (!normalised.startsWith('---\n')) return { data: null, body: normalised, error: 'MISSING_FRONTMATTER' };
  const end = normalised.indexOf('\n---', 3);
  if (end === -1) return { data: null, body: normalised, error: 'UNCLOSED_FRONTMATTER' };
  const header = normalised.slice(4, end);
  const body = normalised.slice(end + 4).replace(/^\n/, '');
  const data = {};
  for (const rawLine of header.split('\n')) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const match = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (match === null) continue;
    data[match[1]] = unquote(match[2]);
  }
  return { data, body, error: null };
}

function unquote(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"');
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) return trimmed.slice(1, -1);
  return trimmed;
}

function finding(code, severity, detail) {
  return { code, severity, detail };
}

function sourceKindOf(frontmatter) {
  const declared = String(frontmatter.source_kind ?? frontmatter.sourceKind ?? '').trim().toLowerCase();
  if (EXTERNAL_KINDS.has(declared)) return 'external';
  if (declared === 'native' || declared === 'internal' || declared === 'builtin') return 'native';
  const provenanceFields = [frontmatter.source, frontmatter.origin, frontmatter.source_url, frontmatter.repository];
  return provenanceFields.some(value => String(value ?? '').trim() !== '') ? 'external' : 'native';
}

function folderName(relPath) {
  const parts = String(relPath).split('/');
  return parts.length >= 2 ? parts[parts.length - 2] : parts[0].replace(/\.md$/, '');
}

/**
 * Normalise one SKILL.md file and run stage A on it.
 * `source` labels the scan root (for example `library` or `sage-pilot`); it is
 * evidence, not a licence.
 */
export function analyseSkill({ relPath, content, source = 'library' }) {
  const { data, body, error } = parseFrontmatter(content);
  const findings = [];
  if (error !== null) findings.push(finding(error, 'error', 'frontmatter is required'));
  const frontmatter = data ?? {};
  const declaredName = String(frontmatter.name ?? '').trim();
  const folder = folderName(relPath);
  const name = declaredName || folder;
  if (declaredName !== '' && !KEBAB.test(declaredName)) {
    findings.push(finding('INVALID_NAME', 'error', `name "${declaredName}" is not kebab-case`));
  }
  if (declaredName !== '' && declaredName !== folder && folder !== '') {
    findings.push(finding('NAME_FOLDER_MISMATCH', 'error', `name "${declaredName}" != folder "${folder}"`));
  }
  const description = String(frontmatter.description ?? '').trim();
  if (description.length < MIN_DESCRIPTION) {
    findings.push(finding('SHORT_DESCRIPTION', 'warning', `description has ${description.length} chars`));
  }
  const bodyChars = body.trim().length;
  if (bodyChars < MIN_BODY_CHARS) findings.push(finding('EMPTY_BODY', 'error', `body has ${bodyChars} chars`));

  const sourceKind = sourceKindOf(frontmatter);
  const provenance = {
    source_kind: sourceKind,
    source: String(frontmatter.source ?? frontmatter.origin ?? frontmatter.source_url ?? frontmatter.repository ?? '').trim(),
    license: String(frontmatter.license ?? frontmatter.licence ?? '').trim(),
  };
  let status = 'active';
  if (sourceKind === 'external' && (provenance.source === '' || provenance.license === '')) {
    status = 'pending_provenance';
    findings.push(finding('PENDING_PROVENANCE', 'warning',
      `external skill needs source and license; missing ${[
        provenance.source === '' ? 'source' : null,
        provenance.license === '' ? 'license' : null,
      ].filter(Boolean).join(', ')}`));
  }
  return Object.freeze({
    relPath, source, name, title: String(frontmatter.title ?? '').trim(), description,
    bodyChars, frontmatter: Object.freeze({ ...frontmatter }), provenance: Object.freeze(provenance),
    status, findings: Object.freeze(findings.map(item => Object.freeze(item))),
    contentHash: createHash('sha256').update(String(content)).digest('hex'),
    bodyHash: createHash('sha256').update(String(body)).digest('hex'),
  });
}

export function analyseFiles(files) {
  if (!Array.isArray(files)) throw failure('INVALID_FILES');
  return files.map(file => analyseSkill(file));
}

/** Twins are byte-identical files; same-name duplicates are distinct bodies under one name. */
export function scanDuplicates(skills) {
  const byContent = new Map();
  const byName = new Map();
  for (const skill of skills) {
    const content = byContent.get(skill.contentHash) ?? [];
    content.push(skill.relPath);
    byContent.set(skill.contentHash, content);
    const name = byName.get(skill.name) ?? [];
    name.push(skill.relPath);
    byName.set(skill.name, name);
  }
  const twins = [...byContent.values()].filter(paths => paths.length > 1).map(Object.freeze);
  const sameName = [...byName.entries()].filter(([, paths]) => paths.length > 1)
    .map(([name, paths]) => Object.freeze({ name, paths: Object.freeze(paths) }));
  return Object.freeze({ twins: Object.freeze(twins), sameName: Object.freeze(sameName) });
}

export function summariseA(skills) {
  const byCode = {};
  let errors = 0;
  let warnings = 0;
  for (const skill of skills) {
    for (const item of skill.findings) {
      byCode[item.code] = (byCode[item.code] ?? 0) + 1;
      if (item.severity === 'error') errors += 1;
      else warnings += 1;
    }
  }
  return Object.freeze({
    scanned: skills.length,
    errors,
    warnings,
    pendingProvenance: skills.filter(skill => skill.status === 'pending_provenance').length,
    byCode: Object.freeze(byCode),
  });
}
