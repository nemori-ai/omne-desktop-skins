import { galleryUseOf } from '../../scripts/lib/licences.mjs'
// The server does not install assets, execute theme CSS, or run external programs.
// It lends public Dream metadata and verified picture bytes to the Gallery client.
import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'

export const API = 'https://api.dreamskin.cc/v1/themes'
const MAX_PACKAGE = 32 * 1024 * 1024
const MAX_UNPACKED = 64 * 1024 * 1024
const MAX_FILES = 64
const CHUNK = 192 * 1024
// Thumbnails the client derived, kept in this plugin's own tenant storage: a version's picture never changes.
const THUMB_MAX = 64 * 1024
const THUMB_BATCH = 8
const thumbKey = id => `thumbs/${versionId(id)}.webp`
const prepared = new Map()
function remember(id, bytes) {
  const now = Date.now()
  for (const [key, value] of prepared) if (value.until < now) prepared.delete(key)
  prepared.delete(id)
  prepared.set(id, { bytes, until: now + 5 * 60_000 })
  let total = [...prepared.values()].reduce((sum, value) => sum + value.bytes.length, 0)
  for (const [key, value] of prepared) {
    if (total <= MAX_UNPACKED) break
    prepared.delete(key); total -= value.bytes.length
  }
}
function chunk(id, offset = 0) {
  offset = Number(offset)
  const value = prepared.get(id)
  if (!value || value.until < Date.now()) { prepared.delete(id); fail('cache-miss', 'Prepare this Dream version again; its picture cache expired.') }
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= value.bytes.length) fail('invalid-offset', 'The picture offset is outside its bytes.')
  const next = Math.min(value.bytes.length, offset + CHUNK)
  return { bytes: value.bytes.subarray(offset, next).toString('base64'), total: value.bytes.length, next: next === value.bytes.length ? null : next }
}
const ID = /^ver_[a-z0-9]{8,64}$/u
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

export class GalleryError extends Error {
  constructor(code, message) { super(message); this.code = code }
}
const fail = (code, message) => { throw new GalleryError(code, message) }
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const versionId = id => {
  if (typeof id !== 'string' || !ID.test(id)) fail('invalid-id', 'A Dream version ID is required.')
  return id
}
const pathSafe = name => typeof name === 'string' && name.length > 0 && !name.includes('\\') && !name.includes('\0') && !name.includes(':') && name.split('/').every(p => p !== '' && p !== '.' && p !== '..')

/** Read regular files only, bounded before inflation. Nothing is written to disk. */
export function unpackZip(input) {
  const zip = Buffer.from(input)
  if (zip.length > MAX_PACKAGE) fail('too-large', 'The package exceeds 32 MiB.')
  let end = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50 && i + 22 + zip.readUInt16LE(i + 20) === zip.length) { end = i; break }
  }
  if (end < 0) fail('invalid-package', 'The package has no ZIP directory.')
  const count = zip.readUInt16LE(end + 10)
  const size = zip.readUInt32LE(end + 12)
  const start = zip.readUInt32LE(end + 16)
  if (zip.readUInt16LE(end + 4) !== 0 || zip.readUInt16LE(end + 6) !== 0 || zip.readUInt16LE(end + 8) !== count || count === 0xffff || start + size !== end || count > MAX_FILES)
    fail('invalid-package', 'Split, ZIP64, or oversized ZIP directories are not supported.')
  const files = new Map()
  const seen = new Set()
  let cursor = start
  let total = 0
  for (let n = 0; n < count; n++) {
    if (cursor + 46 > end || zip.readUInt32LE(cursor) !== 0x02014b50) fail('invalid-package', 'Invalid ZIP entry.')
    const flags = zip.readUInt16LE(cursor + 8)
    const method = zip.readUInt16LE(cursor + 10)
    const compressed = zip.readUInt32LE(cursor + 20)
    const expanded = zip.readUInt32LE(cursor + 24)
    const length = zip.readUInt16LE(cursor + 28)
    const extra = zip.readUInt16LE(cursor + 30)
    const comment = zip.readUInt16LE(cursor + 32)
    const local = zip.readUInt32LE(cursor + 42)
    const mode = zip.readUInt32LE(cursor + 38) >>> 16
    if (cursor + 46 + length + extra + comment > end) fail('invalid-package', 'Truncated ZIP directory.')
    const name = zip.subarray(cursor + 46, cursor + 46 + length).toString('utf8')
    cursor += 46 + length + extra + comment
    const directory = name.endsWith('/')
    const clean = directory ? name.slice(0, -1) : name
    if (!pathSafe(clean) || seen.has(clean) || (mode & 0xf000) === 0xa000 || flags & 1 || ![0, 8].includes(method))
      fail('unsafe-package', 'Unsafe, duplicate, encrypted, or unsupported ZIP entry.')
    seen.add(clean)
    total += expanded
    if (total > MAX_UNPACKED || expanded > MAX_UNPACKED) fail('too-large', 'The package expands beyond 64 MiB.')
    if (local + 30 > start || zip.readUInt32LE(local) !== 0x04034b50) fail('invalid-package', 'Invalid ZIP local entry.')
    const localNameLength = zip.readUInt16LE(local + 26)
    const dataStart = local + 30 + localNameLength + zip.readUInt16LE(local + 28)
    if (dataStart + compressed > start || zip.subarray(local + 30, local + 30 + localNameLength).toString('utf8') !== name || zip.readUInt16LE(local + 8) !== method)
      fail('invalid-package', 'ZIP local and central entries disagree.')
    if (directory) continue
    let bytes
    try {
      const data = zip.subarray(dataStart, dataStart + compressed)
      bytes = method === 0 ? Buffer.from(data) : inflateRawSync(data, { maxOutputLength: MAX_UNPACKED })
    } catch { fail('invalid-package', 'The ZIP data cannot be inflated safely.') }
    if (bytes.length !== expanded) fail('invalid-package', 'ZIP expanded size differs from its directory.')
    files.set(clean, bytes)
  }
  if (cursor !== end) fail('invalid-package', 'ZIP directory length differs.')
  return files
}

function parse(text, label) {
  try { return JSON.parse(text) } catch { fail('invalid-source', `${label} is not JSON.`) }
}
function mimeOf(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png'
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg'
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (bytes.length >= 6 && /^GIF8[79]a$/u.test(bytes.toString('ascii', 0, 6))) return 'image/gif'
  if (bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(bytes.toString('ascii', 8, 12))) return 'image/avif'
  fail('unsupported-image', 'The theme image is not a supported raster image.')
}

// The catalogue snapshot: the whole official catalogue read here, page by page, trimmed to what the gallery shows,
// and kept in memory (public data, the same for every tenant) and in the caller's plugin storage across restarts.
// The client shows the snapshot at once and swaps in a new one only when a full scan has finished.
const SNAPSHOT_KEY = 'catalogue/snapshot.json'
const SNAPSHOT_PART = 500
const FRESH_MS = 10 * 60_000
let snapshotMemory
let scanning
/** Forgets the snapshot kept in memory (storage keeps its own). */
export function forgetSnapshot() { snapshotMemory = undefined; scanning = undefined }
const slimColors = ({ background, panel, panelAlt, accent, text, muted } = {}) => ({ background, panel, panelAlt, accent, text, muted })
const slim = item => ({ id: item.id, themeId: item.themeId, slug: item.slug, name: item.name, authorDisplayName: item.authorDisplayName, license: item.license, version: item.version, applyCompatible: item.applyCompatible === true, downloadCount: item.downloadCount, favoriteCount: item.favoriteCount, displayMeta: { appearance: item.displayMeta?.appearance, colors: slimColors(item.displayMeta?.colors) } })
const validSnapshot = value => record(value) && Array.isArray(value.items) && Number.isSafeInteger(value.syncedAt) && typeof value.version === 'string' && value.items.every(item => record(item) && typeof item.id === 'string' && ID.test(item.id))

/** web is the host's caller-bound web port; no direct networking or arbitrary URL input. */
export function createGalleryServer(web, storage) {
  async function get(url, binary = false) {
    if (!web) fail('unavailable', 'The host web port is not available.')
    const answer = await web[binary ? 'fetch-bytes' : 'fetch']({ url })
    if (answer.outcome !== 'done') fail('source-unavailable', `DreamSkin could not be read (${answer.outcome}).`)
    const value = answer.value
    if (value.finalUrl !== url) fail('unexpected-redirect', 'DreamSkin redirected outside the requested resource.')
    if (binary) {
      if (!Number.isSafeInteger(value.bytes) || value.bytes < 0 || value.bytes > MAX_PACKAGE) fail('too-large', 'The package exceeds the download budget.')
      const bytes = Buffer.from(value.data, 'base64')
      if (bytes.length !== value.bytes) fail('invalid-source', 'The web port byte count differs.')
      return bytes
    }
    if (value.truncated || typeof value.text !== 'string' || value.text.length > 2 * 1024 * 1024) fail('truncated-source', 'Dream metadata was truncated or oversized.')
    return parse(value.text, 'Dream metadata')
  }
  async function scanAll() {
    const seen = new Map()
    let total
    for (let offset = 0; total === undefined || offset < total; offset += 48) {
      const page = await get(`${API}?limit=48&offset=${offset}`)
      if (!record(page) || !Array.isArray(page.items) || !Number.isSafeInteger(page.total) || page.total < 0) fail('invalid-source', 'DreamSkin returned an invalid catalogue page.')
      if (total !== undefined && page.total !== total) fail('catalogue-changed', 'The DreamSkin catalogue changed during the scan; try again.')
      total = page.total
      if (page.items.length !== Math.min(48, total - offset)) fail('catalogue-incomplete', 'A DreamSkin catalogue page was incomplete; try again.')
      for (const item of page.items) {
        if (!record(item) || typeof item.id !== 'string' || !ID.test(item.id) || seen.has(item.id)) fail('invalid-source', 'The DreamSkin catalogue has a duplicate or invalid version.')
        seen.set(item.id, slim(item))
      }
    }
    const items = [...seen.values()]
    return { items, total, syncedAt: Date.now(), version: sha(Buffer.from(JSON.stringify(items))).slice(0, 16) }
  }
  async function remembered() {
    if (snapshotMemory || !storage) return snapshotMemory
    const answer = await storage.get({ key: SNAPSHOT_KEY }).catch(() => undefined)
    const value = answer?.outcome === 'done' && answer.value?.found ? answer.value.value : undefined
    if (validSnapshot(value)) snapshotMemory = value
    return snapshotMemory
  }
  function partOf(snapshot, part) {
    const parts = Math.max(1, Math.ceil(snapshot.items.length / SNAPSHOT_PART))
    if (!Number.isSafeInteger(part) || part < 0 || part >= parts) fail('invalid-part', 'The snapshot part is outside the snapshot.')
    return { version: snapshot.version, syncedAt: snapshot.syncedAt, total: snapshot.items.length, part, parts, items: snapshot.items.slice(part * SNAPSHOT_PART, (part + 1) * SNAPSHOT_PART) }
  }
  return {
    /** The kept snapshot, without asking DreamSkin; { empty: true } before the first scan. */
    async snapshot({ part = '0' } = {}) {
      const kept = await remembered()
      return kept ? { ...partOf(kept, Number(part)), stale: Date.now() - kept.syncedAt > FRESH_MS } : { empty: true }
    },
    /** Scans the official catalogue unless the kept snapshot is fresh (or force), keeps it, and answers its first part. */
    async refresh({ force = 'false' } = {}) {
      const kept = await remembered()
      if (kept && force !== 'true' && Date.now() - kept.syncedAt <= FRESH_MS) return { ...partOf(kept, 0), stale: false }
      scanning ??= scanAll().then(async next => {
        snapshotMemory = next
        if (storage) await storage.put({ key: SNAPSHOT_KEY, value: next }).catch(() => undefined)
        return next
      }).finally(() => { scanning = undefined })
      return { ...partOf(await scanning, 0), stale: false }
    },
    async thumbs({ ids }) {
      const list = String(ids ?? '').split(',').filter(Boolean)
      if (list.length === 0 || list.length > THUMB_BATCH || new Set(list).size !== list.length) fail('invalid-ids', `Ask for 1–${THUMB_BATCH} distinct versions.`)
      list.forEach(versionId)
      const found = {}
      const missing = []
      for (const id of list) {
        const answer = storage ? await storage.read({ key: thumbKey(id) }) : undefined
        const value = answer?.outcome === 'done' ? answer.value : undefined
        if (value?.found === true && value.next === null && Number.isSafeInteger(value.bytes) && value.bytes > 0 && value.bytes <= THUMB_MAX && typeof value.data === 'string') found[id] = value.data
        else missing.push(id)
      }
      return { found, missing }
    },
    async 'store-thumb'({ id, bytes }) {
      versionId(id)
      if (!storage) fail('unavailable', 'The host storage port is not available.')
      const data = Buffer.from(String(bytes ?? ''), 'base64')
      if (data.length === 0 || data.length > THUMB_MAX || data.toString('base64') !== bytes) fail('invalid-thumb', `A thumbnail is canonical base64 of at most ${THUMB_MAX} bytes.`)
      if (mimeOf(data) !== 'image/webp') fail('invalid-thumb', 'A thumbnail must be WebP.')
      const answer = await storage.write({ key: thumbKey(id), data: bytes })
      if (answer?.outcome !== 'done') fail('storage-unavailable', `The thumbnail could not be kept (${answer?.outcome ?? 'no answer'}).`)
      return { stored: true }
    },
    async read({ id, offset }) { return chunk(`install:${versionId(id)}`, offset) },
    async 'read-preview'({ id, offset }) { return chunk(`preview:${versionId(id)}`, offset) },
    async catalogue({ offset = 0, limit = 48 } = {}) {
      offset = Number(offset); limit = Number(limit)
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 48) fail('invalid-page', 'Offset must be nonnegative; limit is 1–48.')
      const page = await get(`${API}?limit=${limit}&offset=${offset}`)
      if (!record(page) || !Array.isArray(page.items) || !Number.isSafeInteger(page.total) || page.total < 0 || page.items.length > limit || page.items.some(item => !record(item) || typeof item.id !== 'string' || !ID.test(item.id)))
        fail('invalid-source', 'DreamSkin returned an invalid catalogue page.')
      return { items: page.items, total: page.total }
    },
    async preview({ id }) {
      const value = await get(`${API}/${versionId(id)}/preview`)
      if (!record(value?.theme)) fail('invalid-source', 'DreamSkin returned no preview theme.')
      const imageUrl = `${API}/${id}/preview/background`
      if (value.background?.url !== undefined && value.background.url !== imageUrl) fail('unexpected-image', 'The preview image is outside its fixed source.')
      const picture = await get(imageUrl, true)
      const key = `preview:${id}`
      const mime = mimeOf(picture)
      remember(key, picture)
      return { theme: value.theme, mime, ...chunk(key) }
    },
    async prepare({ id }) {
      const meta = await get(`${API}/${versionId(id)}`)
      if (meta?.id !== id) fail('invalid-source', 'DreamSkin returned another version.')
      if (meta.applyCompatible !== true) fail('preview-only', 'This Dream version is preview-only, not convertible.')
      const use = galleryUseOf(meta.license)
      if (use === 'preview') fail('licence-unavailable', 'No compatible personal installation licence is declared for this version.')
      if (!Number.isSafeInteger(meta.packageBytes) || meta.packageBytes < 1 || meta.packageBytes > MAX_PACKAGE || !/^[a-f0-9]{64}$/u.test(meta.packageSha256)) fail('invalid-source', 'DreamSkin returned invalid package integrity metadata.')
      const bytes = await get(`${API}/${id}/download`, true)
      if (bytes.length !== meta.packageBytes || sha(bytes) !== meta.packageSha256) fail('integrity', 'The package differs from the requested Dream version.')
      const files = unpackZip(bytes)
      if (!files.has('manifest.json') || !files.has('theme.json')) fail('invalid-package', 'The package has no manifest.json or theme.json.')
      const manifest = parse(files.get('manifest.json').toString('utf8'), 'Package manifest')
      if (!record(manifest) || !Array.isArray(manifest.files) || manifest.files.length > MAX_FILES) fail('invalid-package', 'The package manifest has no valid file list.')
      const listed = new Set()
      for (const entry of manifest.files) {
        if (!record(entry) || !pathSafe(entry.path) || listed.has(entry.path) || !files.has(entry.path) || sha(files.get(entry.path)) !== entry.sha256) fail('integrity', 'A package file does not match its manifest.')
        listed.add(entry.path)
      }
      const theme = parse(files.get('theme.json').toString('utf8'), 'Theme')
      if (!record(theme) || !pathSafe(theme.image) || !listed.has('theme.json') || !listed.has(theme.image)) fail('invalid-package', 'The manifest must cover the theme and its picture.')
      const picture = files.get(theme.image)
      const mime = mimeOf(picture)
      const key = `install:${id}`
      remember(key, picture)
      return {
        theme, mime, ...chunk(key),
        credits: {
          sourceId: id,
          useCategory: use,
          artwork: {
            licence: meta.license, declaredBy: 'the publisher, on DreamSkin; not independently verified', by: meta.authorDisplayName,
            ...(manifest.provenance === undefined ? {} : { provenance: manifest.provenance }),
            derivedFrom: { catalogue: 'https://dreamskin.cc/gallery', version: id, package: `${API}/${id}/download`, sha256: meta.packageSha256 },
          },
          source: meta,
          licenceFiles: Object.fromEntries([...files].filter(([name, content]) => /(?:^|\/)(?:licen[cs]e|notice|copyright)(?:[._-]|$)/iu.test(name) && content.length <= 64 * 1024).map(([name, content]) => [name, content.toString('utf8')])),
          use: 'Converted on demand for the installing user. Respect the publisher’s declared licence; do not redistribute without the necessary rights.',
        },
      }
    },
  }
}

// Native plain objects stay inside the plugin. The wire uses a JSON string so
// dynamic upstream fields are not confused with OMNE's tagged JsonValue tree.
export function protocol() {
  const field = kind => ({ rule: { kind } })
  const body = fields => ({ kind: 'object', fields })
  const result = body({ json: field('string') })
  const operation = fields => ({ effect: 'read', limit: 'small', body: body(fields), result })
  const run = method => async (input, { ports }) => {
    try {
      const json = JSON.stringify(await createGalleryServer(ports.web, ports.storage)[method](input))
      if (Buffer.byteLength(json) > 900 * 1024) fail('too-large', 'The result exceeds the wire budget; use a smaller catalogue page.')
      return { outcome: 'succeeded', body: { json } }
    }
    catch (error) {
      if (!(error instanceof GalleryError)) throw error
      return { outcome: 'succeeded', body: { json: JSON.stringify({ error: { code: error.code, message: error.message } }) } }
    }
  }
  return {
    contract: { name: 'skin-gallery', major: 1, operations: { catalogue: operation({ offset: field('string'), limit: field('string') }), preview: operation({ id: field('text') }), prepare: operation({ id: field('text') }), snapshot: operation({ part: field('string') }), refresh: operation({ force: field('string') }), thumbs: operation({ ids: field('string') }), 'store-thumb': { effect: 'commit', limit: 'input', body: body({ id: field('text'), bytes: field('string') }), result }, read: operation({ id: field('text'), offset: field('string') }), 'read-preview': operation({ id: field('text'), offset: field('string') }) } },
    handlers: { catalogue: run('catalogue'), preview: run('preview'), prepare: run('prepare'), snapshot: run('snapshot'), refresh: run('refresh'), thumbs: run('thumbs'), 'store-thumb': run('store-thumb'), read: run('read'), 'read-preview': run('read-preview') },
  }
}
