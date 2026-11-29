import { presets } from './generated.js'
import { ask, COLORS, facets, filtered, sourceImage } from './directory.js'
import { communityFiles, nameOf, presetFiles } from './convert.js'
import { currentTenant, installedSkins, installSkin } from './assets.js'
import { galleryUseOf } from './licences.js'
import { sceneOf } from './dream-palette.js'

const STEP = 24
const THUMB_WIDTH = 400
const THUMB_BYTES = 64 * 1024
const THUMB_BATCH = 8
const THUMB_MAKERS = 2
const THUMB_KEEP = 200
const SOURCE = 'https://dreamskin.cc/gallery'
const FRESH_MS = 10 * 60_000
const PREVIEWS_KEPT = 12
const notice = error => error instanceof Error ? error.message : String(error)

// Swatch colours for the colour filter: a representative of each family the catalogue facets use.
const SWATCH = { red: '#e04848', orange: '#ef8a3c', yellow: '#e8c547', green: '#4caf6a', cyan: '#36b5c2', blue: '#4a7bea', purple: '#8f5fe0', pink: '#e86aa6', neutral: '#8a8f98' }

const t = {
  ink: 'var(--omne-ink-primary)',
  muted: 'var(--omne-ink-muted)',
  faint: 'var(--omne-ink-faint)',
  line: 'var(--omne-line-subtle)',
  panel: 'var(--omne-surface-panel)',
  soft: 'var(--omne-surface-panel-soft)',
  page: 'var(--omne-surface-page)',
  accent: 'var(--omne-accent)',
  card: 'var(--omne-radius-card)',
  chip: 'var(--omne-radius-pill)',
  caption: 'var(--omne-text-caption)',
  body: 'var(--omne-text-body)',
  title: 'var(--omne-text-title)',
  strong: 'var(--omne-weight-strong)',
  motion: 'var(--omne-motion-state) var(--omne-motion-ease)',
}
const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
const row = (gap = 8) => ({ display: 'flex', alignItems: 'center', gap, minWidth: 0 })
const srOnly = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }

function status(item) {
  if (item.preset) return { label: '仓库预设', install: true, tone: 'accent' }
  if (!item.applyCompatible) return { label: '仅预览 · 旧格式', install: false, tone: 'muted', why: '这个版本是 DreamSkin 的旧格式，官方只提供预览。' }
  const use = galleryUseOf(item.license)
  if (use === 'open') return { label: '可安装', install: true, tone: 'good' }
  if (use === 'non-commercial') return { label: '非商业自用', install: true, tone: 'info', why: '发布者声明为非商业许可，只宜自用。' }
  if (use === 'personal') return { label: '仅个人使用', install: true, tone: 'info', why: '发布者只允许个人使用，请勿再分发。' }
  return { label: '仅预览', install: false, tone: 'muted', why: '发布者没有声明允许安装的许可，只能预览。' }
}

const TONES = {
  accent: { background: 'var(--omne-accent-tint)', color: 'var(--omne-accent)' },
  good: { background: 'var(--omne-good-fill)', color: 'var(--omne-good-ink)' },
  info: { background: 'var(--omne-info-fill)', color: 'var(--omne-info-ink)' },
  muted: { background: 'var(--omne-surface-panel-soft)', color: 'var(--omne-ink-muted)' },
}

function paletteOf(item) {
  const c = item.preset ? item.palette : item.displayMeta?.colors ?? {}
  const dark = facets(item).ground === 'dark'
  return {
    ground: c.background ?? (dark ? '#16171c' : '#f5f4f1'),
    panel: c.panel ?? c.panelAlt ?? (dark ? '#22242b' : '#ffffff'),
    accent: c.accent ?? '#6b7cff',
    ink: c.text ?? (dark ? '#f2f2f4' : '#1d1d20'),
    muted: c.muted ?? (dark ? '#9a9ca6' : '#6d6f78'),
  }
}

const compactCount = n => (typeof n !== 'number' ? '' : n >= 10000 ? `${(n / 10000).toFixed(1)}万` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

export function gallery({ React, ui, shell, ports, files }) {
  const h = React.createElement
  const dream = ports['skin-gallery/v1']
  const assets = ports['assets/v1']
  const presetImage = item => files.url(item.paths.find(([path]) => path === 'art/background.webp')?.[1])

  /*
   * Thumbnails, for the cards on screen only:
   * 1. memory: object URLs of this session, the newest THUMB_KEEP kept;
   * 2. the plugin's tenant storage: small WebP files kept across restarts, read THUMB_BATCH at a time;
   * 3. otherwise the official picture is fetched, scaled down here, shown, and written back to storage.
   * A version id names one immutable picture, so a kept thumbnail never goes stale.
   */
  const thumbs = new Map()
  const wanted = new Set()
  const toMake = []
  const listeners = new Set()
  let flushing = false
  let making = 0
  let flushTimer
  const told = () => { for (const listener of listeners) listener() }
  const bytesOf = text => Uint8Array.from(atob(text), char => char.charCodeAt(0))
  const base64Of = bytes => { let text = ''; for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(text) }
  function keep(id, url) {
    thumbs.delete(id)
    thumbs.set(id, url)
    const kept = [...thumbs].filter(([, value]) => value.startsWith('blob:'))
    for (const [old, oldUrl] of kept.slice(0, Math.max(0, kept.length - THUMB_KEEP))) { URL.revokeObjectURL(oldUrl); thumbs.delete(old) }
  }
  async function shrink(blob) {
    const bitmap = await createImageBitmap(blob, { resizeWidth: THUMB_WIDTH, resizeQuality: 'medium' })
    try {
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      canvas.getContext('2d').drawImage(bitmap, 0, 0)
      for (const quality of [0.72, 0.55, 0.4]) {
        const small = await new Promise(done => canvas.toBlob(done, 'image/webp', quality))
        if (small?.type === 'image/webp' && small.size <= THUMB_BYTES) return new Uint8Array(await small.arrayBuffer())
      }
      throw new Error('缩略图超出体积上限')
    } finally {
      bitmap.close()
    }
  }
  function make() {
    while (making < THUMB_MAKERS && toMake.length > 0) {
      const id = toMake.shift()
      if (!wanted.has(id)) { thumbs.delete(id); continue }
      making++
      sourceImage(dream, id, 'preview')
        .then(data => shrink(new Blob([data.bytes], { type: data.mime })))
        .then(small => {
          keep(id, URL.createObjectURL(new Blob([small], { type: 'image/webp' })))
          // Best effort: a thumbnail that could not be kept is made again next time.
          void ask(dream, 'store-thumb', { id, bytes: base64Of(small) }).catch(() => {})
        }, () => thumbs.set(id, 'failed'))
        .finally(() => { making--; wanted.delete(id); told(); make() })
    }
  }
  async function flush() {
    if (flushing) return
    flushing = true
    try {
      for (;;) {
        const batch = [...wanted].filter(id => thumbs.get(id) === 'queued').slice(0, THUMB_BATCH)
        if (batch.length === 0) break
        for (const id of batch) thumbs.set(id, 'reading')
        let answer
        try { answer = await ask(dream, 'thumbs', { ids: batch.join(',') }) } catch { answer = { found: {}, missing: batch } }
        for (const id of batch) {
          const kept = answer.found?.[id]
          if (typeof kept === 'string') { keep(id, URL.createObjectURL(new Blob([bytesOf(kept)], { type: 'image/webp' }))); wanted.delete(id) }
          else if (wanted.has(id)) { thumbs.set(id, 'making'); toMake.push(id) }
          else thumbs.delete(id)
        }
        told()
        make()
      }
    } finally {
      flushing = false
    }
  }
  function wantThumb(id) {
    if (thumbs.has(id)) return
    thumbs.set(id, 'queued')
    wanted.add(id)
    clearTimeout(flushTimer)
    flushTimer = setTimeout(() => void flush(), 60)
  }
  function dropThumb(id) {
    wanted.delete(id)
    if (thumbs.get(id) === 'queued') thumbs.delete(id)
  }
  function useThumb(item, node) {
    const [, redraw] = React.useReducer(x => x + 1, 0)
    React.useEffect(() => { listeners.add(redraw); return () => void listeners.delete(redraw) }, [])
    React.useEffect(() => {
      if (item.preset || !node.current) return undefined
      const watch = new IntersectionObserver(([entry]) => entry.isIntersecting ? wantThumb(item.id) : dropThumb(item.id), { rootMargin: '300px' })
      watch.observe(node.current)
      return () => { watch.disconnect(); dropThumb(item.id) }
    }, [item.id])
    if (item.preset) return presetImage(item)
    const value = thumbs.get(item.id)
    return value?.startsWith('blob:') ? value : undefined
  }

  /*
   * The catalogue, kept for as long as the plugin is loaded: the gallery shows it at once when it is opened again and
   * swaps in a new snapshot only when the server has scanned the whole official catalogue. Order never shifts while
   * a scan runs, because nothing is shown from a partial scan.
   */
  let catalogue = { items: null, syncedAt: null, version: null, refreshing: false, error: '' }
  const catalogueWatchers = new Set()
  const setCatalogue = change => { catalogue = { ...catalogue, ...change }; for (const watch of catalogueWatchers) watch() }
  async function gather(first) {
    if (first.empty) return null
    const items = [...first.items]
    for (let part = 1; part < first.parts; part++) {
      const next = await ask(dream, 'snapshot', { part: String(part) })
      if (next.version !== first.version) throw new Error('社区目录刚刚更新过，请重试')
      items.push(...next.items)
    }
    if (items.length !== first.total) throw new Error('社区目录快照不完整')
    return { items, syncedAt: first.syncedAt, version: first.version, stale: first.stale }
  }
  async function loadCatalogue(force = false) {
    if (catalogue.refreshing) return
    setCatalogue({ refreshing: true, error: '' })
    try {
      if (catalogue.items === null) {
        const kept = await gather(await ask(dream, 'snapshot', { part: '0' }))
        if (kept) {
          setCatalogue({ items: kept.items, syncedAt: kept.syncedAt, version: kept.version })
          if (!kept.stale && !force) return
        }
      }
      const next = await gather(await ask(dream, 'refresh', { force: String(force) }))
      if (next && next.version !== catalogue.version) setCatalogue({ items: next.items, version: next.version })
      if (next) setCatalogue({ syncedAt: next.syncedAt })
    } catch (error) {
      setCatalogue({ error: notice(error) })
    } finally {
      setCatalogue({ refreshing: false })
    }
  }
  const useCatalogue = () => React.useSyncExternalStore(watch => { catalogueWatchers.add(watch); return () => void catalogueWatchers.delete(watch) }, () => catalogue)
  const agoText = at => { const minutes = Math.floor((Date.now() - at) / 60_000); return minutes < 1 ? '刚刚' : minutes < 60 ? `${minutes} 分钟前` : `${Math.floor(minutes / 60)} 小时前` }

  // What a person was looking at, per tenant, so the gallery comes back as they left it.
  const views = new Map()
  function useKept(scope, key, initial) {
    const [value, setValue] = React.useState(() => views.get(scope)?.[key] ?? initial)
    const keep = React.useCallback(next => setValue(previous => {
      const resolved = typeof next === 'function' ? next(previous) : next
      views.set(scope, { ...views.get(scope), [key]: resolved })
      return resolved
    }), [scope, key])
    return [value, keep]
  }

  // Preview pictures of this session, the newest PREVIEWS_KEPT.
  const previews = new Map()
  async function previewData(id) {
    if (previews.has(id)) { const kept = previews.get(id); previews.delete(id); previews.set(id, kept); return kept }
    const data = await sourceImage(dream, id, 'preview')
    previews.set(id, data)
    for (const old of [...previews.keys()].slice(0, Math.max(0, previews.size - PREVIEWS_KEPT))) previews.delete(old)
    return data
  }

  function Badge({ tone, children }) {
    return h('span', { style: { ...TONES[tone], fontSize: t.caption, lineHeight: '18px', padding: '0 8px', borderRadius: t.chip, whiteSpace: 'nowrap', fontWeight: t.strong } }, children)
  }

  /** A small OMNE window drawn in the theme's colours: what stands in while the picture loads, or when it cannot. */
  function PaletteCover({ item }) {
    const p = paletteOf(item)
    return h('div', { 'aria-hidden': true, style: { position: 'absolute', inset: 0, background: `linear-gradient(135deg, ${p.ground} 0%, ${p.panel} 100%)`, display: 'grid', gridTemplateColumns: '24% 1fr' } },
      h('div', { style: { background: p.panel, borderInlineEnd: `2px solid ${p.accent}`, padding: '12% 10%', display: 'grid', alignContent: 'start', gap: 6 } },
        h('span', { style: { height: 6, borderRadius: 3, background: p.accent } }), h('span', { style: { height: 4, borderRadius: 2, background: p.muted, opacity: 0.5 } }), h('span', { style: { height: 4, width: '70%', borderRadius: 2, background: p.muted, opacity: 0.5 } })),
      h('div', { style: { display: 'grid', alignContent: 'end', gap: 6, padding: '10%' } },
        h('span', { style: { justifySelf: 'end', width: '45%', height: 10, borderRadius: 5, background: p.accent, opacity: 0.85 } }),
        h('span', { style: { width: '60%', height: 10, borderRadius: 5, background: p.ink, opacity: 0.15 } }),
        h('span', { style: { height: 14, borderRadius: 7, border: `1px solid ${p.accent}`, background: p.panel } })))
  }

  /** The theme's palette laid over its picture as a sketch of the OMNE window: a sidebar band and a composer. */
  function Frame({ item }) {
    const p = paletteOf(item)
    return h('div', { 'aria-hidden': true, style: { position: 'absolute', inset: 0, display: 'grid', gridTemplateColumns: '22% 1fr', pointerEvents: 'none' } },
      h('div', { style: { background: `color-mix(in srgb, ${p.panel} 78%, transparent)`, borderInlineEnd: `1.5px solid ${p.accent}`, padding: '14% 9%', display: 'grid', alignContent: 'start', gap: 5 } },
        h('span', { style: { height: 7, borderRadius: 4, background: p.accent } }),
        h('span', { style: { height: 4, borderRadius: 2, background: p.ink, opacity: 0.35 } }),
        h('span', { style: { height: 4, width: '72%', borderRadius: 2, background: p.ink, opacity: 0.35 } })),
      h('div', { style: { display: 'grid', alignContent: 'end', padding: '0 8% 7%' } },
        h('span', { style: { height: 12, borderRadius: 6, background: `color-mix(in srgb, ${p.panel} 82%, transparent)`, border: `1px solid ${p.accent}` } })))
  }

  function Cover({ item, ratio = '16 / 10', hovered = false, framed = false }) {
    const node = React.useRef(null)
    const image = useThumb(item, node)
    const [shown, setShown] = React.useState(false)
    React.useEffect(() => setShown(false), [image])
    return h('div', { ref: node, style: { position: 'relative', aspectRatio: ratio, overflow: 'hidden', background: t.soft } },
      h(PaletteCover, { item }),
      image && h('img', { src: image, alt: '', decoding: 'async', onLoad: () => setShown(true), style: { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: shown ? 1 : 0, transform: hovered ? 'scale(1.04)' : 'scale(1)', transition: 'opacity 240ms ease, transform 400ms ease' } }),
      image && shown && framed && h(Frame, { item }))
  }

  function Card({ item, held, busy, state, onPreview, onInstall }) {
    const [hovered, setHovered] = React.useState(false)
    const availability = status(item)
    const done = held.has(nameOf(item))
    return h('li', {
      onPointerEnter: () => setHovered(true), onPointerLeave: () => setHovered(false),
      style: { listStyle: 'none', display: 'flex', flexDirection: 'column', background: t.panel, borderRadius: t.card, overflow: 'hidden', border: `1px solid ${t.line}`, boxShadow: hovered ? 'var(--omne-elevation-raised)' : 'var(--omne-elevation-hairline)', transform: hovered ? 'translateY(-2px)' : 'none', transition: `box-shadow ${t.motion}, transform ${t.motion}` },
    },
      h('button', { type: 'button', onClick: onPreview, 'aria-label': `预览 ${item.name}`, style: { all: 'unset', cursor: 'pointer', display: 'block', position: 'relative' } },
        h(Cover, { item, hovered, framed: true }),
        h('div', { style: { position: 'absolute', insetInlineEnd: 8, top: 8 } },
          h(Badge, { tone: done ? 'good' : availability.tone }, done ? '已安装' : availability.label))),
      h('div', { style: { display: 'grid', gap: 2, padding: '10px 12px 4px' } },
        h('h3', { style: { margin: 0, fontSize: t.body, fontWeight: t.strong, color: t.ink, ...clip }, title: item.name }, item.name),
        h('p', { style: { margin: 0, fontSize: t.caption, color: t.muted, ...clip } }, [item.authorDisplayName ?? '未知作者', item.downloadCount ? `${compactCount(item.downloadCount)} 次下载` : null].filter(Boolean).join(' · '))),
      h('div', { style: { ...row(8), padding: '6px 12px 12px', marginTop: 'auto' } },
        h('span', { style: { flex: 1, fontSize: t.caption, color: state?.error ? 'var(--omne-danger-ink)' : t.muted, ...clip }, role: state?.error ? 'alert' : state?.text ? 'status' : undefined }, state?.error ?? state?.text ?? ''),
        availability.install && h(ui.Button, {
          type: 'button', size: 'compact', variant: done ? 'ghost' : 'default', disabled: done || busy,
          'aria-label': `${done ? '已安装' : '安装'} ${item.name}`, onClick: onInstall,
        }, done ? '已安装' : state?.error ? '重试' : state?.busy ? '安装中…' : '安装')))
  }

  /** The preview: the theme's picture behind an OMNE window drawn in its palette. Nothing is installed or worn. */
  function Stage({ look }) {
    const { scene, image, onError } = look
    const mode = scene.mode
    const ground = scene.ground[mode]
    const accent = scene.accent[mode]
    const ink = mode === 'dark' ? '#f4f4f6' : '#1b1b1f'
    const glass = mode === 'dark' ? 'rgb(20 20 24 / 72%)' : 'rgb(255 255 255 / 78%)'
    return h('div', { 'aria-label': 'OMNE 侧栏和会话预览', style: { position: 'relative', isolation: 'isolate', aspectRatio: '16 / 10', borderRadius: t.card, overflow: 'hidden', background: ground, color: ink, display: 'grid', gridTemplateColumns: '28% 1fr', boxShadow: 'var(--omne-elevation-raised)' } },
      image && h('img', { src: image, alt: `${scene.name || '主题'}的背景图`, onError, style: { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${scene.focusX * 100}% ${scene.focusY * 100}%`, zIndex: -1 } }),
      h('div', { style: { background: glass, borderInlineEnd: `1px solid ${accent}`, padding: 12, display: 'grid', alignContent: 'start', gap: 8, fontSize: 11 } },
        h('span', { style: { background: accent, color: '#fff', borderRadius: 999, padding: '4px 10px', fontWeight: 600, textAlign: 'center' } }, '新建会话'),
        h('span', { style: { borderInlineStart: `3px solid ${accent}`, paddingInlineStart: 6, background: `color-mix(in srgb, ${accent} 16%, transparent)`, borderRadius: 4, paddingBlock: 3 } }, '会话示例'),
        h('span', { style: { opacity: 0.7, paddingInlineStart: 9 } }, '整理周报'),
        h('span', { style: { opacity: 0.7, paddingInlineStart: 9 } }, '资产')),
      h('div', { style: { display: 'grid', gridTemplateRows: '1fr auto', padding: 14, gap: 10, minWidth: 0 } },
        h('div', { style: { display: 'grid', alignContent: 'end', gap: 8, fontSize: 11 } },
          h('span', { style: { justifySelf: 'end', maxWidth: '75%', background: accent, color: '#fff', padding: '6px 10px', borderRadius: 12 } }, '帮我换一套好看的皮肤'),
          h('span', { style: { maxWidth: '80%', background: glass, padding: '6px 10px', borderRadius: 12 } }, scene.quote || '你好，今天想做什么？')),
        h('div', { style: { background: glass, border: `1px solid ${accent}`, borderRadius: 12, padding: '7px 10px', fontSize: 11, opacity: 0.95, ...row(6), justifyContent: 'space-between' } }, h('span', { style: { opacity: 0.6 } }, '发送消息…'), h('span', { style: { width: 16, height: 16, borderRadius: '50%', background: accent } }))))
  }

  function Fact({ label, children }) {
    return h('div', { style: { display: 'grid', gridTemplateColumns: '4.5em 1fr', gap: 8, fontSize: t.caption } }, h('dt', { style: { color: t.muted } }, label), h('dd', { style: { margin: 0, color: t.ink, overflowWrap: 'anywhere' } }, children))
  }

  function Preview({ preview, held, busy, state, onClose, onRetry, onInstall }) {
    const item = preview?.item
    const open = preview !== null
    const availability = item ? status(item) : null
    const done = item ? held.has(nameOf(item)) : false
    const p = item ? paletteOf(item) : null
    return h(ui.Sheet, { open, onOpenChange: next => { if (!next) onClose() } },
      h(ui.SheetContent, { side: 'right', closeLabel: '关闭预览', 'aria-label': '皮肤预览', style: { width: 'min(560px, 92vw)', maxWidth: 'none', overflowY: 'auto' } },
        item && h(React.Fragment, null,
          h(ui.SheetHeader, { style: { paddingBottom: 0 } },
            h(ui.SheetTitle, { style: { fontSize: t.title, paddingInlineEnd: 32 } }, item.name),
            h(ui.SheetDescription, null, item.authorDisplayName ?? '未知作者')),
          h('div', { style: { display: 'grid', gap: 16, padding: '0 16px 16px' } },
            preview.loading && h('div', { style: { aspectRatio: '16 / 10', borderRadius: t.card, overflow: 'hidden', position: 'relative' } }, h(PaletteCover, { item }), h('p', { role: 'status', style: { position: 'absolute', insetInline: 0, bottom: 8, textAlign: 'center', fontSize: t.caption, color: '#fff', textShadow: '0 1px 2px rgb(0 0 0 / 60%)' } }, '正在读取预览…')),
            preview.error && h(ui.InlineNotice, { tone: 'danger', title: preview.error, action: { label: '重试预览', onClick: onRetry } }),
            preview.look && h(Stage, { look: preview.look }),
            preview.look && h('p', { style: { margin: 0, fontSize: t.caption, color: t.muted } }, preview.look.officialOnly ? '官方原图，仅供预览。' : 'OMNE 会话示意，不会切换当前皮肤。'),
            h('div', { style: row(6), 'aria-label': '主题配色' }, ...[p.ground, p.panel, p.accent, p.ink, p.muted].map((colour, index) => h('span', { key: index, title: colour, style: { width: 28, height: 28, borderRadius: 8, background: colour, boxShadow: `inset 0 0 0 1px ${t.line}` } }))),
            h('dl', { style: { display: 'grid', gap: 6, margin: 0 } },
              h(Fact, { label: '状态' }, h(Badge, { tone: done ? 'good' : availability.tone }, done ? '已安装' : availability.label)),
              h(Fact, { label: '许可' }, item.license || '未声明'),
              h(Fact, { label: '版本' }, item.preset ? item.version.slice(0, 8) : `${item.version ?? ''} · ${item.id}`),
              h(Fact, { label: '来源' }, h('a', { href: item.preset ? item.source : SOURCE, target: '_blank', rel: 'noreferrer', style: { color: t.accent } }, item.preset ? 'Codex Dream Skin' : 'DreamSkin 社区'))),
            availability.why && h('p', { style: { margin: 0, fontSize: t.caption, color: t.muted } }, availability.why)),
          h(ui.SheetFooter, { style: { borderTop: `1px solid ${t.line}` } },
            availability.install
              ? h(ui.Button, { type: 'button', disabled: done || busy, onClick: onInstall, 'aria-label': `在预览中${done ? '已安装' : '安装'} ${item.name}` }, done ? '已安装' : state?.busy ? state.text : state?.error ? '重试安装' : '安装这套皮肤')
              : h('p', { style: { margin: 0, fontSize: t.caption, color: t.muted } }, '这一款不能安装。'),
            state?.error && h('p', { role: 'alert', style: { margin: 0, fontSize: t.caption, color: 'var(--omne-danger-ink)' } }, state.error),
            h('p', { style: { margin: 0, fontSize: t.caption, color: t.faint } }, '安装后在下方「在用的皮肤」里切换。')))))
  }

  function Banner({ count, onOpen, openId }) {
    const covers = presets.slice(0, 3)
    return h('div', { style: { ...row(16), justifyContent: 'space-between', padding: 16, flexWrap: 'wrap' } },
      h('div', { style: { display: 'grid', gap: 4, minWidth: 0 } },
        h('h2', { style: { margin: 0, fontSize: t.title, fontWeight: t.strong, color: t.ink } }, 'Dream 皮肤商城'),
        h('p', { style: { margin: 0, fontSize: t.caption, color: t.muted } }, count === null ? '上千套 DreamSkin 社区主题与仓库预设，先预览，再一键安装。' : `${count} 套主题，先预览，再一键安装。`)),
      h('div', { style: row(16) },
        h('div', { 'aria-hidden': true, style: { display: 'flex', paddingInlineStart: 24 } }, ...covers.map((item, index) => h('div', { key: item.id, style: { width: 88, marginInlineStart: -24, borderRadius: 10, overflow: 'hidden', border: `2px solid ${t.panel}`, boxShadow: 'var(--omne-elevation-control)', transform: `rotate(${(index - 1) * 5}deg)` } }, h(Cover, { item })))),
        h(ui.Button, { type: 'button', onClick: onOpen, 'aria-expanded': false, 'aria-controls': openId }, '浏览商城')))
  }

  function Swatches({ value, onChange }) {
    return h('div', { role: 'group', 'aria-label': '主色', style: row(6) },
      ...Object.entries(COLORS).map(([key, label]) => {
        const on = value === key
        return h('button', { key, type: 'button', 'aria-label': label, 'aria-pressed': on, title: label, onClick: () => onChange(on ? '' : key), style: { all: 'unset', cursor: 'pointer', width: 18, height: 18, borderRadius: '50%', background: SWATCH[key], boxShadow: on ? `0 0 0 2px ${t.panel}, 0 0 0 4px ${t.accent}` : `inset 0 0 0 1px rgb(0 0 0 / 12%)`, transition: `box-shadow ${t.motion}` } })
      }))
  }

  function Gallery({ scope }) {
    const [open, setOpen] = useKept(scope, 'open', true)
    const [round, refresh] = React.useReducer(x => x + 1, 0)
    const shownCatalogue = useCatalogue()
    const [held, setHeld] = React.useState(new Map())
    const [heldError, setHeldError] = React.useState('')
    const [tenant, setTenant] = React.useState(null)
    const [word, setWord] = useKept(scope, 'word', '')
    const [ground, setGround] = useKept(scope, 'ground', 'all')
    const [family, setFamily] = useKept(scope, 'family', '')
    const [onlyInstallable, setOnlyInstallable] = useKept(scope, 'onlyInstallable', 'all')
    const [shownCount, setShownCount] = useKept(scope, 'shownCount', STEP)
    const [preview, setPreview] = React.useState(null)
    const [working, setWorking] = React.useState(null)
    const attempts = React.useRef(new Map())
    const active = React.useRef(false)
    const previewTurn = React.useRef(0)
    const mounted = React.useRef(true)
    const current = () => mounted.current && shell.scope.get() === scope
    const previewBlob = preview?.look?.blob
    React.useEffect(() => () => { if (previewBlob) URL.revokeObjectURL(previewBlob) }, [previewBlob])
    React.useEffect(() => {
      mounted.current = true
      return () => { mounted.current = false }
    }, [])
    React.useEffect(() => {
      if (!open) return
      if (catalogue.items === null || Date.now() - catalogue.syncedAt > FRESH_MS) void loadCatalogue()
    }, [open])
    React.useEffect(() => {
      if (!open) return
      let live = true
      setHeldError('')
      setTenant(null)
      void currentTenant(ports['identity/v1'], scope).then(async identified => {
        const items = await installedSkins(assets, identified)
        if (live) { setHeld(items); setTenant(identified) }
      }).catch(error => { if (live) setHeldError(notice(error)) })
      return () => { live = false }
    }, [open, round])

    const choosePreview = async item => {
      const turn = ++previewTurn.current
      setPreview({ item, loading: true })
      try {
        const data = item.preset ? null : await previewData(item.id)
        const scene = item.preset ? item.scene : data.theme ? sceneOf(data.theme, '') : null
        if (!current() || turn !== previewTurn.current) return
        const blob = data && URL.createObjectURL(new Blob([data.bytes], { type: data.mime }))
        const image = blob || presetImage(item)
        if (!image) throw new Error('没有可显示的预览图')
        const onError = () => setPreview(state => state?.item.id === item.id ? { item, error: '预览图片无法加载。' } : state)
        const fallback = { mode: facets(item).ground ?? 'light', ground: { light: paletteOf(item).ground, dark: paletteOf(item).ground }, accent: { light: paletteOf(item).accent, dark: paletteOf(item).accent }, focusX: 0.5, focusY: 0.5, name: item.name, quote: '' }
        setPreview({ item, look: { image, blob, scene: scene ?? fallback, onError, officialOnly: !scene || !item.applyCompatible } })
      } catch (error) {
        if (current() && turn === previewTurn.current) setPreview({ item, error: notice(error) })
      }
    }

    const install = async item => {
      if (active.current || !tenant || !current() || !status(item).install) return
      active.current = true
      const tell = update => { if (current()) setWorking({ id: item.id, ...update }) }
      try {
        tell({ busy: true, text: '正在准备…' })
        let attempt = attempts.current.get(item.id)
        if (!attempt) {
          const prepared = item.preset ? await presetFiles(item, files) : await communityFiles(item, await sourceImage(dream, item.id, 'install', (done, total) => tell({ busy: true, text: `取得素材 ${Math.floor(done / total * 100)}%` })))
          attempt = { operation: `skin-gallery-${crypto.randomUUID()}`, files: prepared }
          attempts.current.set(item.id, attempt)
        }
        const run = () => installSkin({ client: assets, tenant, name: nameOf(item), ...attempt, stillCurrent: current, progress: (done, total) => tell({ busy: true, text: `安装中 ${Math.floor(done / total * 100)}%` }) })
        const receipt = await (navigator.locks ? navigator.locks.request(`skin-gallery:${scope}:${nameOf(item)}`, run) : run())
        attempts.current.delete(item.id)
        if (current()) setHeld(previous => new Map(previous).set(nameOf(item), { name: nameOf(item), ...receipt }))
        tell({ text: '已安装，可在下方切换。' })
      } catch (error) {
        tell({ error: notice(error) })
      } finally {
        active.current = false
      }
    }

    const matching = React.useMemo(() => {
      const found = filtered([...presets, ...(shownCatalogue.items ?? [])], word, ground === 'all' ? '' : ground, family)
      const kept = onlyInstallable === 'installable' ? found.filter(item => status(item).install) : found
      return kept.sort((a, b) => (b.preset === true) - (a.preset === true) || (b.downloadCount ?? 0) - (a.downloadCount ?? 0))
    }, [shownCatalogue.items, word, ground, family, onlyInstallable])
    React.useEffect(() => setShownCount(STEP), [word, ground, family, onlyInstallable])
    const filtering = Boolean(word) || ground !== 'all' || Boolean(family) || onlyInstallable !== 'all'
    const clear = () => { setWord(''); setGround('all'); setFamily(''); setOnlyInstallable('all') }
    const openId = React.useId()
    const busy = Boolean(working?.busy)
    const stateOf = item => (working?.id === item.id ? working : null)
    const frame = { margin: '12px 0', background: t.panel, border: `1px solid ${t.line}`, borderRadius: t.card, boxShadow: 'var(--omne-elevation-hairline)', overflow: 'hidden' }

    if (!open) return h('section', { 'aria-label': 'Dream 皮肤商城', style: frame }, h(Banner, { count: null, openId, onOpen: () => setOpen(true) }))

    const loading = shownCatalogue.items === null && shownCatalogue.refreshing
    const everything = presets.length + (shownCatalogue.items?.length ?? 0)
    const totalText = filtering ? `${matching.length} / ${everything} 套主题` : `${everything} 套主题`
    const syncText = shownCatalogue.items === null ? (shownCatalogue.refreshing ? '正在获取社区目录…' : '社区目录未同步') : shownCatalogue.refreshing ? '社区目录正在后台更新…' : shownCatalogue.error ? `社区目录未更新（显示 ${agoText(shownCatalogue.syncedAt)}的版本）` : `社区目录已同步 · ${agoText(shownCatalogue.syncedAt)}`
    return h('section', { 'aria-label': 'Dream 皮肤商城', style: { ...frame, overflow: 'visible' } },
      h('header', { style: { display: 'grid', gap: 12, padding: 16, borderBottom: `1px solid ${t.line}`, background: t.panel, borderRadius: `${t.card} ${t.card} 0 0` } },
        h('div', { style: { ...row(12), justifyContent: 'space-between' } },
          h('div', { style: { display: 'grid', gap: 2, minWidth: 0 } },
            h('h2', { style: { margin: 0, fontSize: t.title, fontWeight: t.strong, color: t.ink } }, 'Dream 皮肤商城'),
            h('p', { role: 'status', style: { margin: 0, fontSize: t.caption, color: t.muted } }, `${totalText} · ${syncText}`)),
          h('div', { style: row(4) }, h(ui.Button, { type: 'button', variant: 'ghost', size: 'compact', disabled: shownCatalogue.refreshing, onClick: () => void loadCatalogue(true) }, '刷新目录'), h(ui.Button, { type: 'button', variant: 'ghost', size: 'compact', 'aria-expanded': true, 'aria-controls': openId, onClick: () => { setOpen(false); setPreview(null) } }, '收起商城'))),
        h('div', { id: openId, style: { ...row(10), flexWrap: 'wrap' } },
          h('label', { style: { ...row(6), flex: '1 1 220px', minWidth: 180, background: 'var(--omne-surface-field)', border: `1px solid ${t.line}`, borderRadius: 'var(--omne-radius-control)', paddingInline: 10, height: 'var(--omne-control-height)' } },
            h(ui.SearchIcon, { 'aria-hidden': true, style: { width: 16, height: 16, color: t.muted, flex: 'none' } }),
            h('span', { style: srOnly }, '搜索皮肤'),
            h('input', { type: 'search', value: word, placeholder: '搜名称、作者或关键词', onChange: event => setWord(event.target.value), style: { all: 'unset', flex: 1, minWidth: 0, fontSize: t.body, color: t.ink } })),
          h(ui.Segmented, { label: '明暗', value: ground, onValueChange: setGround, options: [{ value: 'all', label: '全部' }, { value: 'light', label: '亮' }, { value: 'dark', label: '暗' }] }),
          h(Swatches, { value: family, onChange: setFamily }),
          h(ui.Segmented, { label: '可用性', value: onlyInstallable, onValueChange: setOnlyInstallable, options: [{ value: 'all', label: '全部' }, { value: 'installable', label: '可安装' }] }),
          filtering && h(ui.Button, { type: 'button', variant: 'ghost', size: 'compact', onClick: clear }, '清除筛选'))),
      h('div', { style: { padding: 16, display: 'grid', gap: 12 } },
        shownCatalogue.error && !shownCatalogue.refreshing && h(ui.InlineNotice, { tone: 'caution', title: `社区目录未完整读取：${shownCatalogue.error}`, action: { label: '重试目录', onClick: () => void loadCatalogue(true) } }),
        heldError && h(ui.InlineNotice, { tone: 'caution', title: heldError, action: { label: '重新读取', onClick: refresh } }),
        !matching.length && !loading && h('div', { style: { display: 'grid', justifyItems: 'center', gap: 8, padding: '40px 0', color: t.muted } },
          h('p', { style: { margin: 0, fontSize: t.body } }, '没有匹配的皮肤。'),
          filtering && h(ui.Button, { type: 'button', size: 'compact', variant: 'outline', onClick: clear }, '换个条件试试')),
        h('ul', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 200px), 1fr))', gap: 14, margin: 0, padding: 0 } },
          ...matching.slice(0, shownCount).map(item => h(Card, { key: item.id, item, held, busy: busy || !tenant, state: stateOf(item), onPreview: () => void choosePreview(item), onInstall: () => void install(item) }))),
        loading && h('ul', { 'aria-hidden': true, style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 14, margin: 0, padding: 0 } }, ...Array.from({ length: 6 }, (_, index) => h('li', { key: index, style: { listStyle: 'none', aspectRatio: '16 / 13', borderRadius: t.card, background: t.soft } }))),
        matching.length > shownCount && h('div', { style: { display: 'grid', justifyItems: 'center', gap: 4, paddingTop: 4 } },
          h(ui.Button, { type: 'button', variant: 'outline', onClick: () => setShownCount(count => count + STEP) }, '显示更多'),
          h('span', { style: { fontSize: t.caption, color: t.faint } }, `已显示 ${shownCount} / ${matching.length}`))),
      h(Preview, {
        preview, held, busy: busy || !tenant, state: preview ? stateOf(preview.item) : null,
        onClose: () => { previewTurn.current++; setPreview(null) },
        onRetry: () => preview && void choosePreview(preview.item),
        onInstall: () => preview && void install(preview.item),
      }))
  }

  return { id: 'skin-gallery', order: -10, anchor: 'assets.category:skin', render: ({ scope }) => {
    if (scope === undefined) return null
    return h(Gallery, { key: scope, scope })
  } }
}
