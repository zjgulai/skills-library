/**
 * T-W6-04: the honest prerequisite guard for the local trial fixtures.
 *
 * `trial-home/a4`, `probe-a`, `probe-b`, `presets`, `workspace` and `skills` contain private
 * business material that is intentionally kept out of public Git. A missing fixture is not a
 * failed assertion and not a pass: the affected file registers one skipped test with every missing
 * path named, so a fresh machine can see exactly what to install before the real suite runs.
 */
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const supportDir = dirname(fileURLToPath(import.meta.url))

export const TRIAL_HOME = resolve(supportDir, '..', 'trial-home')

export function missingTrialFixtures(relativePaths) {
  return relativePaths.filter((relativePath) => !existsSync(join(TRIAL_HOME, relativePath)))
}

export function trialFixtureSkipReason(relativePaths) {
  const missing = missingTrialFixtures(relativePaths)
  if (missing.length === 0) return null
  return `local trial fixtures not installed: ${missing.join(', ')}`
}
