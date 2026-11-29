import { presets } from './generated.js'
import { COLORS, communityDirectory, facets, filtered, sourceImage } from './directory.js'
import { communityFiles, nameOf, presetFiles } from './convert.js'
import { currentTenant, installedSkins, installSkin } from './assets.js'
import { galleryUseOf } from './licences.js'
import { sceneOf } from './dream-palette.js'

const PAGE = 24
const source = 'https://dreamskin.cc/gallery'
const notice = error => error instanceof Error ? error.message : String(error)
const panel = { border: '1px solid var(--omne-line)', borderRadius: 12, padding: 12 }
const flex = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 13rem), 1fr))', gap: 10, listStyle: 'none', padding: 0 }
const compact = { margin: '6px 0' }

function status(item) {
  if (item.preset) return { label: '仓库预设', install: true }
  if (!item.applyCompatible) return { label: '仅预览 · 旧格式', install: false }
  const use = galleryUseOf(item.license)
  if (use === 'open') return { label: '可安装', install: true }
  if (use === 'non-commercial') return { label: '仅非商业自用', install: true }
  if (use === 'personal') return { label: '仅个人使用', install: true }
  return { label: '仅预览 · 未确定安装授权', install: false }
}

export function gallery({ React, ui, shell, ports, files }) {
  const h = React.createElement
  const dream = ports['skin-gallery/v1']
  const assets = ports['assets/v1']
  const button = (children, props = {}) => h(ui.Button, { type: 'button', variant: 'outline', ...props }, children)

  function Sample({ look, onError }) {
    const { scene, image, officialOnly } = look
    if (officialOnly) return h('img', { src: image, alt: '官方上游预览', onError, style: { width: '100%', maxHeight: 320, objectFit: 'contain' }, referrerPolicy: 'no-referrer' })
    const mode = scene.mode
    const ground = scene.ground[mode]
    const accent = scene.accent[mode]
    const ink = mode === 'dark' ? '#fff' : '#181818'
    return h('div', { style: { ...panel, display: 'grid', gridTemplateColumns: 'minmax(6rem, 1fr) 3fr', overflow: 'hidden', padding: 0, background: ground, color: ink, minHeight: 190 }, 'aria-label': 'OMNE 侧栏和会话预览' },
      h('div', { style: { display: 'grid', alignContent: 'start', gap: 8, padding: 10, borderInlineEnd: `2px solid ${accent}` } },
        h('strong', { style: { color: ink, borderBottom: `2px solid ${accent}` } }, '新建会话'), h('span', null, '资产'), h('span', null, '最近会话')),
      h('div', { style: { position: 'relative', isolation: 'isolate', display: 'grid', gridTemplateRows: 'auto 1fr auto', padding: 10, gap: 10, minWidth: 0 } },
        image && h('img', { src: image, alt: '', onError, referrerPolicy: 'no-referrer', style: { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${scene.focusX * 100}% ${scene.focusY * 100}%`, opacity: 0.68, zIndex: -1 } }),
        h('strong', { style: { ...panel, background: ground, padding: 6 } }, '会话示例'),
        h('div', { style: { alignSelf: 'end', padding: 8, background: ground, borderRadius: 8 } }, scene.quote || '你好，今天想做什么？'),
        h('div', { style: { ...panel, background: ground, padding: 6, borderColor: accent } }, '发送消息…')))
  }

  function Gallery({ scope }) {
    const [open, setOpen] = React.useState(false)
    const [round, refresh] = React.useReducer(x => x + 1, 0)
    const [catalogue, setCatalogue] = React.useState({ items: [], total: null, loading: true })
    const [held, setHeld] = React.useState(new Map())
    const [heldError, setHeldError] = React.useState('')
    const [tenant, setTenant] = React.useState(null)
    const [word, setWord] = React.useState('')
    const [ground, setGround] = React.useState('')
    const [family, setFamily] = React.useState('')
    const [page, setPage] = React.useState(0)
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
      let live = true
      setCatalogue({ items: [], total: null, loading: true })
      setHeldError('')
      setTenant(null)
      void currentTenant(ports['identity/v1'], scope).then(async identified => {
        const items = await installedSkins(assets, identified)
        if (live) { setHeld(items); setTenant(identified) }
      }).catch(error => { if (live) setHeldError(notice(error)) })
      void communityDirectory(dream, {
        changed: (items, total) => { if (live) setCatalogue({ items, total, loading: true }) },
        cancelled: () => !live,
      }).then(items => { if (live) setCatalogue({ items, total: items.length, loading: false }) }, error => {
        if (live) setCatalogue(state => ({ ...state, loading: false, error: notice(error) }))
      })
      return () => { live = false }
    }, [open, round])

    const choosePreview = async item => {
      const turn = ++previewTurn.current
      setPreview({ item, loading: true })
      try {
        const data = item.preset ? null : await sourceImage(dream, item.id, 'preview')
        const scene = item.preset ? item.scene : data.theme ? sceneOf(data.theme, '') : null
        if (!current() || turn !== previewTurn.current) return
        const blob = data && URL.createObjectURL(new Blob([data.bytes], { type: data.mime }))
        const image = blob || files.url(item.paths.find(([path]) => path === 'art/background.webp')?.[1])
        if (!image) throw new Error('没有可显示的预览图')
        setPreview({ item, look: { image, blob, scene, officialOnly: !scene || !item.applyCompatible } })
      } catch (error) {
        if (current() && turn === previewTurn.current) setPreview({ item, error: notice(error) })
      }
    }

    const install = async item => {
      if (active.current || !tenant || !current() || !status(item).install) return
      active.current = true
      const tell = update => { if (current()) setWorking({ id: item.id, ...update }) }
      try {
        tell({ busy: true, text: '正在准备皮肤…' })
        let attempt = attempts.current.get(item.id)
        if (!attempt) {
          const prepared = item.preset ? await presetFiles(item, files) : await communityFiles(item, await sourceImage(dream, item.id, 'install', (done, total) => tell({ busy: true, text: `正在取得 Dream 素材 ${Math.floor(done / total * 100)}%` })))
          attempt = { operation: `skin-gallery-${crypto.randomUUID()}`, files: prepared }
          attempts.current.set(item.id, attempt)
        }
        const run = () => installSkin({ client: assets, tenant, name: nameOf(item), ...attempt, stillCurrent: current, progress: (done, total) => tell({ busy: true, text: `正在安装 ${Math.floor(done / total * 100)}%` }) })
        const receipt = await (navigator.locks ? navigator.locks.request(`skin-gallery:${scope}:${nameOf(item)}`, run) : run())
        attempts.current.delete(item.id)
        if (current()) setHeld(previous => new Map(previous).set(nameOf(item), { name: nameOf(item), ...receipt }))
        tell({ text: '已安装，可在原有皮肤管理中选择。' })
      } catch (error) {
        tell({ error: notice(error) })
      } finally {
        active.current = false
      }
    }

    const matching = React.useMemo(() => filtered([...presets, ...catalogue.items], word, ground, family), [catalogue.items, word, ground, family])
    const pageCount = Math.max(1, Math.ceil(matching.length / PAGE))
    const shown = Math.min(page, pageCount - 1)
    const clear = () => { setWord(''); setGround(''); setFamily(''); setPage(0) }
    const select = (label, values, value, set) => h('label', null, label + ' ', h('select', { value, onChange: event => { set(event.target.value); setPage(0) } }, h('option', { value: '' }, '不限'), ...Object.entries(values).map(([key, text]) => h('option', { key, value: key }, text))))
    const openId = React.useId()
    return h('section', { style: { ...panel, marginBlock: 10 }, 'aria-label': 'Dream 皮肤商城' },
      h('div', { style: { ...flex, justifyContent: 'space-between' } }, h('h2', { style: compact }, 'Dream 皮肤商城'), button(open ? '收起商城' : '浏览商城', { 'aria-expanded': open, 'aria-controls': openId, onClick: () => setOpen(!open) })),
      h('div', { id: openId, hidden: !open }, open && h(React.Fragment, null,
        h('div', { style: flex }, h('label', null, '搜索皮肤 ', h('input', { type: 'search', value: word, placeholder: '名称、作者、标签', onChange: event => { setWord(event.target.value); setPage(0) } })),
          select('明暗', { light: '亮', dark: '暗' }, ground, setGround), select('主色', COLORS, family, setFamily), button('清除筛选', { onClick: clear, disabled: !word && !ground && !family })),
        h('p', { role: 'status' }, `${matching.length} 条匹配 · ${presets.length} 款仓库预设 · 社区 ${catalogue.items.length}${catalogue.total === null ? '' : ` / ${catalogue.total}`} ${catalogue.loading ? '（正在读取全量目录）' : ''}`),
        catalogue.error && h('p', { role: 'alert' }, `社区目录未完整读取：${catalogue.error} `, button('重试目录', { onClick: refresh })),
        heldError && h('p', { role: 'alert' }, heldError + ' ', button('重新读取', { onClick: refresh })),
        !matching.length && !catalogue.loading && h('p', null, '没有匹配的皮肤。'),
        preview && h('section', { style: panel, 'aria-label': '皮肤预览' },
          h('div', { style: flex }, h('h3', { style: compact }, `预览：${preview.item.name}`), button('关闭预览', { onClick: () => { previewTurn.current++; setPreview(null) } })),
          preview.loading && h('p', { role: 'status' }, '正在读取预览…'),
          preview.error && h('p', { role: 'alert' }, preview.error + ' ', button('重试预览', { onClick: () => void choosePreview(preview.item) })),
          preview.look && h(React.Fragment, null, h('p', null, preview.look.officialOnly ? '官方原图，仅供预览。' : 'OMNE 会话示意，不会切换当前皮肤。'), h(Sample, { look: preview.look, onError: () => setPreview(state => state?.item.id === preview.item.id ? { item: state.item, error: '预览图片无法加载。' } : state) }))),
        h('ul', { style: grid }, ...matching.slice(shown * PAGE, (shown + 1) * PAGE).map(item => {
          const availability = status(item)
          const f = facets(item)
          const done = held.has(nameOf(item))
          const state = working?.id === item.id ? working : null
          return h('li', { key: item.id, style: panel },
            h('h3', { style: compact }, item.name), h('p', { style: compact }, `${item.authorDisplayName ?? '未知作者'} · ${item.license || '未声明许可'}`),
            h('p', { style: compact }, [availability.label, f.ground === 'light' ? '亮' : f.ground === 'dark' ? '暗' : null, COLORS[f.family], done && '已安装'].filter(Boolean).join(' · ')),
            h('p', { style: compact }, h('a', { href: item.preset ? item.source : source, target: '_blank', rel: 'noreferrer' }, '来源'), ` · ${item.preset ? item.version.slice(0, 8) : item.version ?? item.id}`),
            h('div', { style: flex }, button('预览', { 'aria-label': `预览 ${item.name}`, onClick: () => void choosePreview(item) }), availability.install && button(done ? '已安装' : state?.error ? '重试安装' : '安装', { 'aria-label': `${done ? '已安装' : '安装'} ${item.name}`, disabled: done || Boolean(working?.busy) || !tenant, onClick: () => void install(item) })),
            state?.text && h('p', { role: 'status', style: compact }, state.text), state?.error && h('p', { role: 'alert', style: compact }, state.error))
        })),
        pageCount > 1 && h('nav', { 'aria-label': 'Gallery 分页', style: flex }, button('上一页', { disabled: shown === 0, onClick: () => setPage(shown - 1) }), h('span', null, `${shown + 1} / ${pageCount}`), button('下一页', { disabled: shown + 1 === pageCount, onClick: () => setPage(shown + 1) })))))
  }

  return { id: 'skin-gallery', order: 50, anchor: 'assets.category:skin', render: ({ scope }) => {
    if (scope === undefined) return null
    return h(Gallery, { key: scope, scope })
  } }
}
