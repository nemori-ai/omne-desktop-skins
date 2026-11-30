// The colour checks of a skin, in light and in dark: words read on the grounds the skin lays under them, and no action
// or focus colour can be taken for amber ("waiting for you"), red (failure) or green (success). The host takes a skin
// that fails them; this repository does not ship one. The rules and the built-in values are in rules.mjs.

import { apart, contrast, deltaE, hexOf, hueGap, over, parseColour } from './dream-palette.mjs'
import { APART, BUILT_IN_COLOURS, CONTRAST, FACT_INKS, STYLE_POINT, TOKENS_POINT } from './rules.mjs'

const MODES = ['light', 'dark']
const APP = 'shell.app'
const WORDS = ['--omne-ink-primary', '--omne-ink-muted', '--omne-ink-faint']
const ACTIONS = ['--omne-accent', '--omne-line-focus']
const PAIRS = [
  ['--omne-accent-ink', '--omne-accent'],
  ['--omne-bubble-ink', '--omne-bubble-user'],
  ['--omne-tooltip-ink', '--omne-tooltip'],
]

/** The comma-separated parts of a value at its top level. */
function topLevel(value) {
  const parts = []
  let depth = 0
  let start = 0
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === '(') depth += 1
    else if (value[index] === ')') depth -= 1
    else if (value[index] === ',' && depth === 0) {
      parts.push(value.slice(start, index).trim())
      start = index + 1
    }
  }
  return [...parts, value.slice(start).trim()]
}

/** The colour a value gives in a mode, or undefined when it is not a colour these checks read. */
export function colourIn(value, mode) {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  const pair = /^light-dark\((.*)\)$/su.exec(text)
  if (pair !== null) {
    const sides = topLevel(pair[1])
    return sides.length === 2 ? colourIn(sides[mode === 'light' ? 0 : 1], mode) : undefined
  }
  if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  try {
    return parseColour(text)
  } catch {
    return undefined
  }
}

/** The colour of the last layer of a background, which lies under all the others, or undefined. */
const groundIn = (background, mode) => (typeof background === 'string' ? colourIn(topLevel(background).at(-1), mode) : undefined)

const ratio = value => `${value.toFixed(2)}:1`

/**
 * The faults of a skin's colours. `members` are its client members; `contract` gives the parts and what each is within.
 */
export function legibilityFaults(members, contract) {
  // One fault once: a part inside another that sets nothing new repeats its fault, so it is told at the outer part only.
  const faults = new Map()
  const parts = new Map(contract.parts.map(part => [part.name, part]))
  const tokensAt = new Map(members.filter(m => m.point === TOKENS_POINT).map(m => [m.key, m.data ?? {}]))
  const styleAt = new Map(members.filter(m => m.point === STYLE_POINT).map(m => [m.key, m.data ?? {}]))
  const chain = key => {
    const found = []
    for (let name = key; name !== null && name !== undefined && name !== APP && found.length < 32; name = parts.get(name)?.within)
      found.unshift(name)
    return [APP, ...found]
  }

  for (const mode of MODES) {
    const side = mode === 'light' ? 0 : 1
    /** The value of every colour token under a part, as the cascade gives it. */
    const tokensUnder = key => {
      const values = Object.fromEntries(Object.entries(BUILT_IN_COLOURS).map(([name, both]) => [name, both[side]]))
      for (const name of chain(key)) Object.assign(values, tokensAt.get(name) ?? {})
      return values
    }
    /** The grounds words lie on under a part: the nearest background a skin paints there, else the surfaces. */
    const groundsUnder = key => {
      const names = chain(key)
      const tokens = tokensUnder(key)
      const surfaces = ['--omne-surface-page', '--omne-surface-panel', '--omne-surface-panel-soft']
      let grounds = surfaces.map(name => colourIn(tokens[name], mode)).filter(Boolean)
      const page = grounds[0]
      for (const name of names) {
        const painted = groundIn(styleAt.get(name)?.base?.background, mode)
        if (painted !== undefined && page !== undefined) grounds = [over(painted, grounds[0] ?? page)]
      }
      return grounds.filter(ground => ground !== undefined).map(ground => (ground.a < 1 && page ? over(ground, page) : ground))
    }
    const say = (key, text) => {
      if (!faults.has(`${mode} ${text}`)) faults.set(`${mode} ${text}`, `in ${mode} mode, ${key}: ${text}`)
    }

    const reads = (key, name, colour, grounds, need, what) => {
      if (colour === undefined) return
      for (const ground of grounds) {
        const value = contrast(over(colour, ground), ground)
        if (value < need) say(key, `${name} ${hexOf(colour)} on ${hexOf(ground)} reads ${ratio(value)}; ${what} need ${need}:1`)
      }
    }

    // Every part whose tokens a skin sets: words, actions and fact colours on its grounds, and apart from each other.
    for (const key of new Set([APP, ...tokensAt.keys()])) {
      const tokens = tokensUnder(key)
      const colour = name => colourIn(tokens[name], mode)
      const grounds = groundsUnder(key)
      for (const name of [...WORDS, '--omne-accent', ...FACT_INKS]) reads(key, name, colour(name), grounds, CONTRAST.text, 'words')
      reads(key, '--omne-line-focus', colour('--omne-line-focus'), grounds, CONTRAST.control, 'focus rings')
      for (const [ink, fill] of PAIRS) {
        const under = colour(fill)
        if (under !== undefined && grounds[0] !== undefined) reads(key, ink, colour(ink), [over(under, grounds[0])], CONTRAST.text, 'words')
      }
      for (const action of ACTIONS)
        for (const fact of FACT_INKS) {
          const [a, f] = [colour(action), colour(fact)]
          if (a === undefined || f === undefined || apart(a, f)) continue
          say(
            key,
            `${action} ${hexOf(a)} can be taken for ${fact} ${hexOf(f)} (ΔE ${deltaE(a, f).toFixed(3)}, hue ${hueGap(a, f).toFixed(0)}°); ` +
              `keep the hues ${APART.hue}° apart, or a near-neutral action (chroma < ${APART.neutral}) ΔE ${APART.deltaE} apart`,
          )
        }
    }

    // Every part a skin paints: its own words on its own ground, or the inks under it when it names no colour.
    for (const [key, states] of styleAt) {
      for (const [state, declared] of Object.entries(states)) {
        const painted = groundIn(declared.background, mode)
        if (painted === undefined) continue
        const under = groundsUnder(parts.get(key)?.within ?? APP)[0]
        if (under === undefined) continue
        const ground = over(painted, under)
        const at = state === 'base' ? key : `${key} (${state})`
        if (declared.color !== undefined) reads(at, 'color', colourIn(declared.color, mode), [ground], CONTRAST.text, 'words')
        else if (state === 'base' && !tokensAt.has(key)) {
          const tokens = tokensUnder(key)
          for (const name of [...WORDS, ...FACT_INKS]) reads(at, name, colourIn(tokens[name], mode), [ground], CONTRAST.text, 'words')
        }
      }
    }
  }
  return [...faults.values()]
}
