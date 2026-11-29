import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createGalleryServer } from '../gallery/server/protocol.js'
import { galleryUseOf } from './lib/licences.mjs'

const checkedAt = new Date().toISOString()
const registry = JSON.parse(await readFile(new URL('../sources/codex-dream-skin.json', import.meta.url), 'utf8'))
const directory = createGalleryServer({
  async fetch({ url }) {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) })
    return response.ok ? { outcome: 'done', value: { finalUrl: response.url, text: await response.text(), truncated: false } } : { outcome: `HTTP ${response.status}` }
  },
})
const seen = new Set()
const states = {}
let total
let pages = 0
for (let offset = 0; total === undefined || offset < total; offset += 48) {
  const page = await directory.catalogue({ offset, limit: 48 })
  pages++
  if (total !== undefined && total !== page.total) throw new Error('The upstream total changed during the scan. Retry.')
  total = page.total
  if (page.items.length !== Math.min(48, total - offset)) throw new Error(`Incomplete page at offset ${offset}`)
  for (const item of page.items) {
    if (seen.has(item.id)) throw new Error(`Duplicate upstream version: ${item.id}`)
    seen.add(item.id)
    const state = item.applyCompatible === true ? galleryUseOf(item.license) : 'preview-old-format'
    states[state] = (states[state] ?? 0) + 1
  }
}
const ids = [...seen].sort()
if (ids.length !== total) throw new Error('The catalogue does not match its stated total')
console.log(JSON.stringify({ checkedAt, presets: registry.themes.map(item => item.skin), community: { pages, total, unique: ids.length, missing: total - ids.length, states, versionSetSha256: createHash('sha256').update(ids.join('\n')).digest('hex') } }, null, 2))
