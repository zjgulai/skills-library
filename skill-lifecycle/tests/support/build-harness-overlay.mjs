/**
 * T-W6-04: build the local harness overlay the lifecycle tests load.
 *
 * The pinned Sage harness (read-only) ships an incomplete `yaml` package: its `package.json`
 * points at `dist/index.js`, but the vendored tree has no `dist/`. Copying the three packages that
 * import `yaml` beside a complete `yaml@2.9.0` install, and symlinking every other package from
 * the pinned tree, gives the tests a resolvable app root **without modifying the pin**.
 *
 * This is a local test-environment setup, not a product dependency: it runs only when the overlay
 * is missing and writes under `.test-harness/` (ignored by git).
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const supportDir = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(supportDir, '../../..')
const overlay = join(repoRoot, '.test-harness/dsh-plugin-desktop')
const pinnedCandidates = [
  process.env.DSH_PINNED_HARNESS,
  join(repoRoot, '../Sage/vendor/dsh-desktop/dsh-plugin-desktop'),
  join(repoRoot, 'vendor/dsh-desktop/dsh-plugin-desktop'),
].filter((entry) => typeof entry === 'string' && entry !== '')
const pinned = pinnedCandidates.find((entry) => existsSync(join(entry, 'package.json')))
if (pinned === undefined) {
  throw new Error(`pinned harness not found; tried: ${pinnedCandidates.join(' | ')}`)
}

if (!existsSync(join(overlay, 'node_modules/yaml/dist/index.js'))) {
  const yamlRoot = mkdtempSync(join(tmpdir(), 'sage-yaml-'))
  try {
    execFileSync('npm', ['install', 'yaml@2.9.0', '--no-audit', '--no-fund', '--ignore-scripts'], {
      cwd: yamlRoot,
      stdio: 'inherit',
    })
    rmSync(overlay, { recursive: true, force: true })
    mkdirSync(join(overlay, 'node_modules/@deepseek-ai'), { recursive: true })
    copyFileSync(join(pinned, 'package.json'), join(overlay, 'package.json'))
    for (const name of readdirSync(join(pinned, 'node_modules'))) {
      if (name === '@deepseek-ai' || name === 'yaml') continue
      symlinkSync(join(pinned, 'node_modules', name), join(overlay, 'node_modules', name))
    }
    cpSync(join(yamlRoot, 'node_modules/yaml'), join(overlay, 'node_modules/yaml'), { recursive: true })
    const yamlImporters = new Set(['dsh-credentials-local', 'dsh-skill-filesystem', 'dsh-settings-file'])
    for (const name of readdirSync(join(pinned, 'node_modules/@deepseek-ai'))) {
      const source = join(pinned, 'node_modules/@deepseek-ai', name)
      const target = join(overlay, 'node_modules/@deepseek-ai', name)
      if (yamlImporters.has(name)) cpSync(source, target, { recursive: true, dereference: true })
      else symlinkSync(source, target)
    }
    process.stdout.write(`harness overlay ready: ${overlay}\n`)
  } finally {
    rmSync(yamlRoot, { recursive: true, force: true })
  }
} else {
  process.stdout.write(`harness overlay already ready: ${overlay}\n`)
}
