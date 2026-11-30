// The colour checks: words read on the grounds a skin lays, and actions are not taken for amber, red or green.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { apart, parseColour } from '../scripts/lib/dream-palette.mjs'
import { colourIn, legibilityFaults } from '../scripts/lib/legibility.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const contract = JSON.parse(readFileSync(join(ROOT, 'contract', 'omne-contract.json'), 'utf8'))
const tokens = (key, data) => ({ point: 'shell.tokens', key, data })
const style = (key, data) => ({ point: 'shell.part-style', key, data })
const faultsOf = (...members) => legibilityFaults(members, contract)
const expect = (faults, pattern) => assert.ok(faults.some(fault => pattern.test(fault)), `expected a fault like ${pattern}\n${faults.join('\n')}`)

describe('legibility', () => {
  it('reads a colour in each mode', () => {
    assert.deepEqual(colourIn('light-dark(#ffffff, rgb(0 0 0 / 50%))', 'dark'), { r: 0, g: 0, b: 0, a: 0.5 })
    assert.deepEqual(colourIn('#123', 'light'), { r: 17, g: 34, b: 51, a: 1 })
    assert.equal(colourIn('var(--omne-accent)', 'light'), undefined)
  })
  it('passes the built-in look', () => assert.deepEqual(faultsOf(), []))
  it('tells an action that can be taken for amber or for failure red, in the mode it happens', () => {
    // dream-gothic-void-crusade and dream-red-white before: a gold and a red accent.
    expect(faultsOf(tokens('shell.app', { '--omne-accent': 'light-dark(#88703d, #c8a55a)' })), /light mode, shell\.app: --omne-accent #88703d can be taken for --omne-caution-ink/u)
    expect(faultsOf(tokens('shell.app', { '--omne-line-focus': 'light-dark(#a8843f, #d8bb80)' })), /dark mode, shell\.app: --omne-line-focus #d8bb80 can be taken for --omne-caution-ink #dfbf87 \(ΔE 0\.017/u)
    expect(faultsOf(tokens('shell.app', { '--omne-accent': '#e25563' })), /--omne-accent #e25563 can be taken for --omne-danger-ink/u)
  })
  it('lets a near-neutral action stand beside amber, and a hue well apart', () => {
    assert.ok(apart(parseColour('#f1e7d2'), parseColour('#dfbf87')))
    assert.ok(apart(parseColour('#b93a7e'), parseColour('#963f36')))
    assert.ok(!apart(parseColour('#c8a55a'), parseColour('#dfbf87')))
  })
  it('tells words that do not read on the ground the skin lays under them', () => {
    expect(faultsOf(tokens('shell.app', { '--omne-ink-faint': '#928b87' })), /--omne-ink-faint #928b87 on #f5f4ed reads 3\.\d\d:1; words need 4\.5:1/u)
    // deepseek-skin before: a navy sidebar in light mode left the light-mode amber on it.
    const navy = style('shell.sidebar', { base: { background: 'file(art/a.webp) left top no-repeat, light-dark(#13225a, #0b1534)' } })
    const inks = tokens('shell.sidebar', { '--omne-ink-primary': '#eef1fc', '--omne-ink-muted': '#bcc6e8', '--omne-ink-faint': '#8e9ac6' })
    const faults = faultsOf(inks, navy)
    expect(faults, /light mode, shell\.sidebar: --omne-caution-ink #79562a on #13225a reads 2\.26:1/u)
    assert.ok(!faults.some(fault => /--omne-ink-/u.test(fault)), faults.join('\n'))
    expect(faultsOf(tokens('shell.app', { '--omne-accent': '#e25563', '--omne-accent-ink': '#2b2224' })), /--omne-accent-ink #2b2224 on #e25563 reads 4\.21:1/u)
  })
  it('reads a painted part with its own colour, or with the inks under it', () => {
    expect(faultsOf(style('session.list.new', { base: { background: '#e25563', color: '#2b2224' } })), /session\.list\.new: color #2b2224 on #e25563/u)
    expect(faultsOf(style('session.composer', { base: { background: 'rgb(0 0 0 / 80%)' } })), /session\.composer: --omne-ink-primary #141413/u)
  })
  it('tells a fault once, at the outermost part it comes from', () => {
    const faults = faultsOf(tokens('shell.sidebar', { '--omne-accent': '#e25563' }), tokens('session.list', { '--omne-selected': 'transparent' }))
    assert.equal(faults.filter(fault => fault.includes('#e25563 can be taken for --omne-danger-ink #963f36')).length, 1)
  })
})
