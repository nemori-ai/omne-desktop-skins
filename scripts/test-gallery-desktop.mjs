import { execFileSync, spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
if (!process.argv[2]) throw new Error('Usage: npm run gallery:e2e -- <omne-harness-lite checkout with a built desktop test profile> [--shots <dir>]')
const at = process.argv.indexOf('--shots')
const shots = at > 0 && process.argv[at + 1] ? resolve(process.argv[at + 1]) : undefined
const host = resolve(process.argv[2])
const out = execFileSync(process.execPath, [join(root, 'scripts/build-gallery.mjs')], { cwd: root, encoding: 'utf8' }).trim()
const playwright = join(host, 'apps', 'desktop', 'node_modules', '.bin', 'playwright')
const result = spawnSync(playwright, ['test', '--config', join(root, 'tests/gallery-playwright.config.mjs')], {
  cwd: root,
  env: { ...process.env, OMNE_GALLERY_HOST: host, OMNE_GALLERY_PACKAGE: out, ...(shots === undefined ? {} : { OMNE_GALLERY_SHOTS: shots }) },
  stdio: 'inherit',
})
if (result.error) throw result.error
process.exitCode = result.status ?? 1
