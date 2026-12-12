/**
 * T-W6-04: one honest resolver for the DSH harness app root the lifecycle tests load.
 *
 * The old inline candidate lists pinned one developer's home directory. This helper
 * resolves the same root from, in order: an explicit override (`T_APP_ROOT` / `DSH_APP_ROOT`),
 * the vendored harness beside this repository, the sibling Sage checkout's pinned harness, the
 * packaged app inside that harness, and finally the machine-wide app. A path that does not exist
 * is never guessed and never silently skipped: the caller gets a named error listing every tried
 * path.
 */
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const supportDir = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(supportDir, '../../..')

export const HARNESS_APP_ROOT_CANDIDATES = Object.freeze([
  process.env.T_APP_ROOT,
  process.env.DSH_APP_ROOT,
  join(repoRoot, 'vendor/dsh-desktop/dsh-plugin-desktop'),
  join(repoRoot, '.test-harness/dsh-plugin-desktop'),
  join(repoRoot, '../Sage/vendor/dsh-desktop/dsh-plugin-desktop'),
  join(repoRoot, '../Sage/vendor/dsh-desktop/dsh-plugin-desktop/dist/mac-arm64/DSH Desktop.app/Contents/Resources/app'),
  '/Applications/DSH Desktop.app/Contents/Resources/app',
].filter((candidate) => typeof candidate === 'string' && candidate !== ''))

export function resolveHarnessAppRoot() {
  const found = HARNESS_APP_ROOT_CANDIDATES.find((candidate) => existsSync(join(candidate, 'package.json')))
  if (found !== undefined) return found
  throw new Error(
    'harness app root 未找到（试过：'
    + `${HARNESS_APP_ROOT_CANDIDATES.join(' | ')}；`
    + '可用 T_APP_ROOT 或 DSH_APP_ROOT 指定）',
  )
}
