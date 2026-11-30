// The mapping from a Codex Dream Skin theme (theme.json: ten colours, an appearance, where the art's subject sits) to
// the members of an OMNE skin. One mapping serves every theme, so a new theme is a line in sources/, not a new skin
// written by hand.
//
// A Dream theme carries one palette, for the mode its picture is made for. OMNE lets the person choose light or dark,
// so the other mode is derived here from the same accent, and every colour is written as light-dark(light, dark).

import { APART, BUILT_IN_COLOURS, CONTRAST, FACT_INKS } from './rules.mjs'

export const DREAM_KEYS = ['background', 'panel', 'panelAlt', 'accent', 'accentAlt', 'secondary', 'highlight', 'text', 'muted', 'line']

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))

/** #rgb, #rrggbb, #rrggbbaa, rgb()/rgba() with commas or spaces: { r, g, b, a } in 0..255 and 0..1, or throws. */
export function parseColour(text) {
  const words = String(text).trim().toLowerCase()
  const hex = /^#([0-9a-f]{3,8})$/u.exec(words)
  if (hex !== null && [3, 6, 8].includes(hex[1].length)) {
    const digits = hex[1].length === 3 ? [...hex[1]].map(d => d + d).join('') : hex[1]
    const at = i => Number.parseInt(digits.slice(i, i + 2), 16)
    return { r: at(0), g: at(2), b: at(4), a: digits.length === 8 ? at(6) / 255 : 1 }
  }
  const call = /^rgba?\(([^)]*)\)$/u.exec(words)
  if (call !== null) {
    const parts = call[1].split(/[\s,/]+/u).filter(Boolean)
    if (parts.length === 3 || parts.length === 4) {
      const channel = p => (p.endsWith('%') ? (Number.parseFloat(p) * 255) / 100 : Number.parseFloat(p))
      const alpha = p => (p === undefined ? 1 : p.endsWith('%') ? Number.parseFloat(p) / 100 : Number.parseFloat(p))
      const colour = { r: channel(parts[0]), g: channel(parts[1]), b: channel(parts[2]), a: alpha(parts[3]) }
      if (Object.values(colour).every(Number.isFinite)) return colour
    }
  }
  throw new Error(`not a colour this mapping reads: ${text}`)
}

const byte = value => clamp(Math.round(value), 0, 255)
export const hexOf = ({ r, g, b }) => `#${[r, g, b].map(v => byte(v).toString(16).padStart(2, '0')).join('')}`
/** The colour with an alpha, in the one form the host's value rules let through: rgb(r g b / n%). */
export const alphaOf = ({ r, g, b }, alpha) => `rgb(${byte(r)} ${byte(g)} ${byte(b)} / ${Math.round(clamp(alpha, 0, 1) * 100)}%)`

/** a moved toward b by t (0 keeps a, 1 gives b), in sRGB: enough for tints and shades of one palette. */
export const mix = (a, b, t) => ({ r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t, a: 1 })
/** A colour with an alpha laid on a ground, as the eye sees it. */
export const over = (colour, ground) => mix(ground, { ...colour, a: 1 }, colour.a)

const linear = v => {
  const s = v / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
export const luminance = ({ r, g, b }) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
export function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

const WHITE = { r: 255, g: 255, b: 255, a: 1 }
const BLACK = { r: 0, g: 0, b: 0, a: 1 }

/**
 * colour moved toward white (on dark grounds) or black (on light ones) until it reads on every ground at the ratio. On a
 * mid-tone ground that one way cannot reach, it goes the other way; where neither can, it is the pole that reads best.
 */
export function readable(colour, ground, ratio) {
  const grounds = Array.isArray(ground) ? ground : [ground]
  const least = c => Math.min(...grounds.map(each => contrast(c, each)))
  const poles = luminance(grounds[0]) < 0.2 ? [WHITE, BLACK] : [BLACK, WHITE]
  for (const toward of poles)
    for (let t = 0; t <= 1.0001; t += 0.02) {
      const tried = mix(colour, toward, t)
      if (least(tried) >= ratio) return tried
    }
  return least(WHITE) > least(BLACK) ? WHITE : BLACK
}

/** OKLab of an sRGB colour: [L, a, b]. */
export function oklab({ r, g, b }) {
  const [R, G, B] = [r, g, b].map(linear)
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
/** OKLCH of an sRGB colour: lightness, chroma and hue in degrees. */
export function oklch(colour) {
  const [L, a, b] = oklab(colour)
  return { L, C: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 }
}
const gamma = v => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
/** The sRGB colour of an OKLCH one, its chroma lowered until it fits in sRGB. */
export function fromOklch({ L, C, h }) {
  for (let c = C; c >= 0; c -= 0.002) {
    const [a, b] = [c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)]
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ]
    if (rgb.every(v => v >= -0.0001 && v <= 1.0001)) {
      const [r, g, bl] = rgb.map(v => gamma(clamp(v, 0, 1)))
      return { r, g, b: bl, a: 1 }
    }
  }
  return fromOklch({ L, C: 0, h })
}
/** OKLab ΔE between two colours. */
export const deltaE = (x, y) => Math.hypot(...oklab(x).map((v, i) => v - oklab(y)[i]))
/** How far apart two hues are, in degrees (0 to 180). */
export const hueGap = (x, y) => {
  const d = Math.abs(oklch(x).h - oklch(y).h) % 360
  return d > 180 ? 360 - d : d
}
/** Whether one colour cannot be taken for the other (see APART in rules.mjs). */
export function apart(x, y, rule = APART) {
  if (Math.min(oklch(x).C, oklch(y).C) < rule.neutral) return deltaE(x, y) >= rule.deltaE
  return hueGap(x, y) >= rule.hue
}

/** The mode a theme's picture is made for: its own word for it, else what its background colour says. */
export function modeOf(theme) {
  if (theme.appearance === 'dark' || theme.appearance === 'light') return theme.appearance
  const ground = theme.colors?.background
  if (ground !== undefined) return luminance(parseColour(ground)) < 0.2 ? 'dark' : 'light'
  return 'light'
}

const DARK_BASE = { background: '#0e0e12', panel: '#16161b', panelAlt: '#1e1e25', text: '#f1eee9', muted: '#aba6ad' }
const LIGHT_BASE = { background: '#f8f7f6', panel: '#ffffff', panelAlt: '#f6f3f2', text: '#221e22', muted: '#696368' }

/** The palette of a mode the theme did not draw, from its accent and neutral grounds. */
export function derivePalette(given, mode) {
  const base = Object.fromEntries(Object.entries(mode === 'dark' ? DARK_BASE : LIGHT_BASE).map(([k, v]) => [k, parseColour(v)]))
  const accent = given.accent
  const background = mix(base.background, accent, mode === 'dark' ? 0.06 : 0.04)
  const panel = mix(base.panel, accent, mode === 'dark' ? 0.08 : 0.02)
  const panelAlt = mix(base.panelAlt, accent, mode === 'dark' ? 0.1 : 0.06)
  const shownAccent = readable(accent, panel, 4.5)
  return {
    background,
    panel,
    panelAlt,
    accent: shownAccent,
    accentAlt: readable(given.accentAlt, panel, 3),
    secondary: given.secondary,
    highlight: given.highlight,
    text: base.text,
    muted: mix(base.muted, accent, 0.12),
    line: { ...shownAccent, a: mode === 'dark' ? 0.28 : 0.24 },
  }
}

/** The palette a theme gives, every key read; keys it leaves out come from its accent. */
export function givenPalette(theme, fallbackAccent = '#6b7cff') {
  const colours = theme.colors ?? {}
  const mode = modeOf(theme)
  const accent = parseColour(colours.accent ?? fallbackAccent)
  const base = derivePalette({ accent, accentAlt: accent, secondary: accent, highlight: accent }, mode)
  const read = Object.fromEntries(DREAM_KEYS.map(key => [key, colours[key] === undefined ? base[key] : parseColour(colours[key])]))
  return read
}

/** Both modes: the theme's own palette in its mode, the derived one in the other. */
// Grounds keep this much contrast with the far pole (black on a light page, white on a dark one), so the words, the accent
// and the fact colours all find room to read on them; a mid-tone ground leaves room only for white or black.
const ROOM = 9

/** The palette with its grounds moved toward their own pole as far as ROOM asks. */
function settled(p) {
  // The ground as modeTokens lays it: its own colour, whatever its alpha.
  const ground = { ...p.background, a: 1 }
  const far = luminance(ground) < 0.2 ? WHITE : BLACK
  const keep = colour => {
    const solid = colour.a !== undefined && colour.a < 1 ? over(colour, ground) : colour
    return contrast(solid, far) >= ROOM ? colour : readable(solid, far, ROOM)
  }
  return { ...p, background: keep(p.background), panel: keep(p.panel), panelAlt: keep(p.panelAlt) }
}

export function palettesOf(theme, fallbackAccent) {
  const mode = modeOf(theme)
  const own = settled(givenPalette(theme, fallbackAccent))
  const other = settled(derivePalette(own, mode === 'dark' ? 'light' : 'dark'))
  return mode === 'dark' ? { mode, light: other, dark: own } : { mode, light: own, dark: other }
}

// Words read a little above WCAG AA, so rounding to hex and laying glass over the ground keeps them at AA or more.
const WORDS = CONTRAST.text + 0.1
// Secondary words keep a step of their own above the faintest ones, as in the built-in look.
const MUTED = 6
// The furthest a theme's accent turns round the hue circle to clear a fact colour; past it the hue has another name
// (gold turns olive, red turns violet), so the action falls back to the theme's ink instead.
const TURN = 30
// The action clears the fact colours by a margin over APART, and by ΔE as well as by hue, so it is apart at a glance.
const CLEAR = { deltaE: APART.deltaE + 0.02, hue: APART.hue + 6, neutral: APART.neutral - 0.01 }

/**
 * The colour of actions, links and focus in one mode: the theme's accent, readable on every ground. An accent that can
 * be taken for one of the fact colours (amber, red, green, as this mode shows them) turns round the hue circle, at most TURN degrees, until it clears them; one that
 * cannot is mixed into the theme's ink, keeping as much of the accent as stays clear. The theme's accent itself still
 * colours the decoration: the sidebar band, the edges of the glass, the picture's medallion and quote.
 */
export function actionOf(accent, grounds, facts, text) {
  const shown = colour => readable(colour, grounds, WORDS)
  const clear = colour => facts.every(fact => apart(colour, fact, CLEAR) && deltaE(colour, fact) >= CLEAR.deltaE)
  const first = shown(accent)
  if (clear(first)) return first
  // Turned at the lightness it reads at, with the theme's own chroma, which making it readable may have washed out.
  const { L, C, h } = oklch(first)
  const chroma = Math.max(C, oklch(accent).C)
  for (let turn = 1; turn <= TURN; turn += 1)
    for (const way of [-1, 1]) {
      const turned = shown(fromOklch({ L, C: chroma, h: h + way * turn }))
      if (clear(turned)) return turned
    }
  for (let t = 0.3; t > 0; t -= 0.02) {
    const inked = shown(mix(text, accent, t))
    if (clear(inked)) return inked
  }
  // The theme's ink may itself be a fact colour's hue: then it is the ink with next to no chroma, taken further from the
  // ground until its lightness tells it from the fact colours too.
  const grey = fromOklch({ ...oklch(text), C: Math.min(oklch(text).C, CLEAR.neutral / 2) })
  for (let ratio = WORDS; ratio < 21; ratio += 0.5) {
    const inked = readable(grey, grounds, ratio)
    if (clear(inked)) return inked
  }
  return readable(grey, grounds, 21)
}

/** A fill of `colour` over `panel` at up to `share`, as strong as it can be while every ink still reads on it. */
function fillUnder(inks, panel, colour, share) {
  for (let t = share; t > 0; t -= 0.02) {
    const fill = mix(panel, colour, t)
    if ([inks].flat().every(ink => contrast(ink, fill) >= WORDS)) return fill
  }
  return panel
}

/**
 * The fact colours of one mode on this theme's grounds: the host's amber, red and green for a ground of this
 * lightness, made readable on it. Their fills are tints that their inks and the body text read on.
 */
function factTokens(grounds, panel, text, dark) {
  // Amber, red and green: the host's values for a ground of this lightness, readable on these grounds.
  const tokens = {}
  for (const [fact, name] of [['caution', '--omne-caution-ink'], ['danger', '--omne-danger-ink'], ['good', '--omne-good-ink']]) {
    const ink = readable(parseColour(BUILT_IN_COLOURS[name][dark ? 1 : 0]), grounds, WORDS)
    tokens[`--omne-${fact}-ink`] = hexOf(ink)
    tokens[`--omne-${fact}-line`] = hexOf(ink)
    tokens[`--omne-${fact}-fill`] = hexOf(fillUnder([ink, text], panel, ink, dark ? 0.18 : 0.12))
  }
  const danger = parseColour(tokens['--omne-danger-ink'])
  tokens['--omne-danger-foreground'] = hexOf([WHITE, BLACK, grounds[0]].reduce((best, c) => (contrast(c, danger) > contrast(best, danger) ? c : best)))
  return tokens
}

/** One mode's tokens, before they are paired: every value a colour string. */
function modeTokens(p) {
  const solid = c => (c.a !== undefined && c.a < 1 ? over(c, p.background) : c)
  const panel = solid(p.panel)
  const ground = solid(p.background)
  const soft = solid(p.panelAlt)
  const dark = luminance(ground) < 0.2
  const grounds = [ground, panel, soft]
  const text = readable(solid(p.text), grounds, WORDS)
  const muted = readable(solid(p.muted), grounds, MUTED)
  const faint = readable(mix(muted, ground, 0.3), grounds, WORDS)
  const facts = factTokens(grounds, panel, text, dark)
  // Actions read on every ground, and the ink on an action's fill (white on light pages, the ground on dark) reads on it.
  const accent = actionOf(solid(p.accent), [...grounds, dark ? ground : WHITE], FACT_INKS.map(name => parseColour(facts[name])), text)
  // The ink on an accent fill: whichever of white, the page ground and the body text reads best on it.
  const ink = [WHITE, ground, text].reduce((best, c) => (contrast(c, accent) > contrast(best, accent) ? c : best))
  const tint = fillUnder(text, panel, accent, dark ? 0.2 : 0.14)
  const theme = solid(p.accent)
  return {
    '--omne-surface-page': hexOf(ground),
    '--omne-surface-panel': hexOf(panel),
    '--omne-surface-panel-soft': hexOf(soft),
    '--omne-surface-overlay': hexOf(dark ? mix(panel, text, 0.04) : panel),
    '--omne-surface-field': hexOf(dark ? mix(panel, text, 0.05) : panel),
    '--omne-hover': hexOf(mix(panel, text, 0.07)),
    '--omne-press': hexOf(mix(panel, text, 0.12)),
    '--omne-selected': hexOf(fillUnder(text, panel, accent, dark ? 0.24 : 0.18)),
    '--omne-accent': hexOf(accent),
    '--omne-accent-hover': hexOf(mix(accent, text, 0.14)),
    '--omne-accent-press': hexOf(mix(accent, text, 0.26)),
    '--omne-accent-tint': hexOf(tint),
    '--omne-accent-ink': hexOf(ink),
    '--omne-ink-primary': hexOf(text),
    '--omne-ink-muted': hexOf(muted),
    '--omne-ink-faint': hexOf(faint),
    '--omne-line-subtle': hexOf(solid(p.line)),
    '--omne-line': hexOf(mix(ground, muted, 0.45)),
    '--omne-line-focus': hexOf(accent),
    '--omne-info-ink': hexOf(accent),
    '--omne-info-fill': hexOf(tint),
    '--omne-info-line': hexOf(accent),
    '--omne-bubble-user': hexOf(fillUnder(text, panel, theme, dark ? 0.22 : 0.12)),
    '--omne-bubble-assistant': alphaOf(panel, 0.88),
    '--omne-bubble-ink': hexOf(text),
    '--omne-tooltip': hexOf(text),
    '--omne-tooltip-ink': hexOf(ground),
    '--omne-selection': alphaOf(accent, 0.3),
    ...facts,
  }
}

const pair = (light, dark) => (light === dark ? light : `light-dark(${light}, ${dark})`)

/**
 * The sidebar's palette in one mode: the panel leans further into the accent than the page does, so the sidebar reads as
 * the theme's own band (as deepseek-skin's navy one does), in both modes, and every token under it follows.
 */
function sidePalette(p) {
  const panel = over(p.panel, p.background)
  const dark = luminance(panel) < 0.2
  const band = mix(panel, p.accent, dark ? 0.16 : 0.09)
  return settled({ ...p, background: band, panel: band, panelAlt: mix(band, p.accent, dark ? 0.1 : 0.07) })
}

// The tokens the sidebar sets for its own subtree: its surfaces, inks, lines, the accent and the fact colours on its ground.
const SIDE_TOKENS = [
  '--omne-surface-panel', '--omne-surface-panel-soft', '--omne-surface-field', '--omne-surface-overlay',
  '--omne-ink-primary', '--omne-ink-muted', '--omne-ink-faint', '--omne-hover', '--omne-press', '--omne-selected',
  '--omne-line-subtle', '--omne-line', '--omne-line-focus', '--omne-accent', '--omne-accent-hover', '--omne-accent-press',
  '--omne-accent-tint', '--omne-accent-ink',
  ...['caution', 'danger', 'good'].flatMap(fact => ['ink', 'line', 'fill'].map(kind => `--omne-${fact}-${kind}`)),
  '--omne-danger-foreground',
]

// The most the sidebar picture covers the band, at its foot (scripts/lib/dream_art.py: up to 55 %).
const ART_ALPHA = 0.55

/** The least alpha of a scrim of the band under which the ink reads over the picture, whatever the picture there is. */
function scrimOf(band, ink) {
  const pictured = [BLACK, WHITE].map(each => over({ ...each, a: ART_ALPHA }, band))
  for (let alpha = 0.5; alpha < 1; alpha += 0.02)
    if (pictured.every(under => contrast(ink, over({ ...band, a: alpha }, under)) >= WORDS)) return alpha
  return 1
}

const pairTokens = (l, d, names = Object.keys(l)) => Object.fromEntries(names.map(name => [name, pair(l[name], d[name])]))

/**
 * The members of the skin for a theme. They cover what deepseek-skin covers, the most complete skin here: the app's
 * tokens, the sidebar as a band of the theme with the picture at its foot and a scrim under the words there, the selected
 * rows and the new-session button, the glass of the header and composer, the backdrop, and the figure of the agent (in the
 * sidebar's home) as a medallion cut from the picture; the floating companion keeps the host's motes.
 */
export function membersOf(theme, { fallbackAccent, module = 'draw/dream.js', sidebarArt = 'art/sidebar.webp' } = {}) {
  const { light, dark } = palettesOf(theme, fallbackAccent)
  const tokens = pairTokens(modeTokens(light), modeTokens(dark))
  tokens['--omne-elevation-raised'] = `0 0 0 1px ${tokens['--omne-line-subtle']}, 0 8px 24px rgb(0 0 0 / 16%)`
  tokens['--omne-elevation-overlay'] = `0 0 0 1px ${tokens['--omne-line-subtle']}, 0 12px 32px rgb(0 0 0 / 24%)`
  tokens['--omne-radius-control'] = 'calc(var(--omne-size) * 10px)'
  tokens['--omne-radius-card'] = 'calc(var(--omne-size) * 12px)'
  tokens['--omne-radius-window'] = 'calc(var(--omne-size) * 18px)'

  const [sideLight, sideDark] = [sidePalette(light), sidePalette(dark)]
  const [sideLightTokens, sideDarkTokens] = [modeTokens(sideLight), modeTokens(sideDark)]
  const side = pairTokens(sideLightTokens, sideDarkTokens, SIDE_TOKENS)
  const band = pair(hexOf(sideLight.panel), hexOf(sideDark.panel))
  const scrimIn = (p, t) => alphaOf(p.panel, scrimOf(p.panel, parseColour(t['--omne-ink-faint'])))
  const scrim = pair(scrimIn(sideLight, sideLightTokens), scrimIn(sideDark, sideDarkTokens))
  const glass = alpha => pair(alphaOf(over(light.panel, light.background), alpha), alphaOf(over(dark.panel, dark.background), alpha))
  const edge = alpha => pair(alphaOf(light.accent, alpha), alphaOf(dark.accent, alpha))
  const selectedRow = {
    background: side['--omne-accent-tint'],
    'box-shadow': `inset 3px 0 0 ${side['--omne-accent']}`,
    color: side['--omne-ink-primary'],
  }
  return [
    { point: 'shell.tokens', key: 'shell.app', data: tokens },
    { point: 'shell.tokens', key: 'shell.sidebar', data: side },
    {
      point: 'shell.part-style',
      key: 'shell.sidebar',
      data: {
        base: {
          background: `file(${sidebarArt}) center bottom / 100% auto no-repeat, ${band}`,
          'box-shadow': `inset -1px 0 0 ${edge(0.4)}`,
          color: side['--omne-ink-primary'],
        },
      },
    },
    // The picture lies at the sidebar's foot; the words there (search, settings, commands, usage, the account) sit on a
    // scrim of the band, spread a little past each block so the two meet, and read over any part of the picture.
    ...['shell.sidebar.utility', 'shell.sidebar.footer'].map(key => ({
      point: 'shell.part-style',
      key,
      data: {
        base: {
          background: scrim,
          'border-radius': 'var(--omne-radius-control)',
          'box-shadow': `0 0 0 calc(var(--omne-size) * 6px) ${scrim}`,
        },
      },
    })),
    { point: 'shell.part-style', key: 'shell.sidebar.nav.row', data: { selected: selectedRow } },
    { point: 'shell.part-style', key: 'session.list.item', data: { selected: selectedRow } },
    {
      point: 'shell.part-style',
      key: 'session.list.new',
      data: {
        base: {
          background: side['--omne-accent'],
          color: side['--omne-accent-ink'],
          'border-radius': '999px',
          'box-shadow': `0 2px 8px ${edge(0.3)}`,
        },
        hover: { background: side['--omne-accent-hover'] },
      },
    },
    {
      point: 'shell.part-style',
      key: 'session.header',
      data: {
        base: {
          background: glass(0.72),
          'box-shadow': `0 1px 0 ${edge(0.3)}`,
          'border-radius': '0 0 calc(var(--omne-size) * 14px) calc(var(--omne-size) * 14px)',
        },
      },
    },
    {
      point: 'shell.part-style',
      key: 'session.composer',
      data: {
        base: {
          background: glass(0.86),
          border: `1px solid ${edge(0.42)}`,
          'border-radius': 'calc(var(--omne-size) * 16px)',
          'box-shadow': `0 6px 20px ${edge(0.12)}`,
        },
      },
    },
    {
      point: 'shell.part-style',
      key: 'session.composer.send',
      data: { base: { 'border-radius': '999px', 'box-shadow': `0 0 0 2px ${edge(0.35)}` } },
    },
    { point: 'shell.part-render', key: 'session.backdrop', module, export: 'backdrop' },
    { point: 'shell.piece', key: 'figure', module, export: 'figure' },
  ]
}

/** What the backdrop drawing needs to know of the theme, put into its module as a constant. */
export function sceneOf(theme, image, fallbackAccent, figure = 'art/figure.webp') {
  const { mode, light, dark } = palettesOf(theme, fallbackAccent)
  const art = theme.art ?? {}
  const focus = value => (typeof value === 'number' && value >= 0 && value <= 1 ? value : 0.5)
  return {
    image,
    figure,
    mode,
    focusX: focus(art.focusX),
    focusY: focus(art.focusY),
    safeArea: ['left', 'right', 'center', 'none'].includes(art.safeArea) ? art.safeArea : 'auto',
    name: typeof theme.name === 'string' ? theme.name : '',
    quote: typeof theme.quote === 'string' ? theme.quote : '',
    ground: { light: hexOf(over(light.background, WHITE)), dark: hexOf(over(dark.background, BLACK)) },
    accent: { light: hexOf(light.accent), dark: hexOf(dark.accent) },
  }
}

/** The skin name a theme gets: dream-<its slug>, in the letters the host allows. */
export function skinName(slug, fallback) {
  const words = String(slug ?? '').toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '')
  const core = words === '' ? String(fallback).toLowerCase().replace(/[^a-z0-9]+/gu, '-') : words
  return `dream-${core}`.slice(0, 64).replace(/-+$/u, '')
}
