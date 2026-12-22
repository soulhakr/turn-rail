import type { On } from 'claude-code'
import { describe, expect, mock, test, type Engine } from 'claude-code/testing'

const PLUGIN = 'turn-rail'
const SURFACES = ['terminal', 'desktop'] as const

type Msg = { role: 'user' | 'assistant'; text: string; toolUses: []; toolResults?: { tool_use_id: string; text: string; isError: boolean }[] }
const you = (text: string): Msg => ({ role: 'user', text, toolUses: [] })
const claude = (text: string): Msg => ({ role: 'assistant', text, toolUses: [] })
const toolResult = (): Msg => ({ role: 'user', text: 'ok', toolUses: [], toolResults: [{ tool_use_id: 't1', text: 'ok', isError: false }] })

// `n` exchanges: a prompt and its reply each.
const chat = (n: number): Msg[] =>
  Array.from({ length: n }, (_, i) => [you(`question number ${i + 1}`), claude(`answer number ${i + 1}`)]).flat()

const band = (bodyColumns = 80, hasSurvey = false) => ({
  component: 'AbovePrompt',
  props: {
    hasSurvey,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
}) as const

// Stands in for the engine beneath the plugin: a session whose history is
// `messages`, and a clock the test moves so the rail's delayed seed runs.
async function start($: Engine, on: On, messages: Msg[]) {
  const clock = mock.clock(on)
  on('session.messages', () => ({ value: messages }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(600)
  return clock
}

describe('seeding from history', () => {
  test('one bar per prompt and per reply, on every surface with a Client', async ($, on) => {
    await start($, on, chat(3))
    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...band() })
      const label = await ui.find({ type: 'Text', text: /hover to preview/, in: 'rail' })
      expect(label?.text).toBe('6 turns · hover to preview, click to reuse')
      await ui.unmount()
    }
  })

  test('tool results and replies with no prompt before them add no bar', async ($, on) => {
    await start($, on, [claude('stray greeting'), you('first'), claude('reply one'), toolResult(), claude('more of reply one'), you('second'), claude('reply two')])
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...band() })
    expect((await ui.find({ type: 'Text', text: /turns/, in: 'rail' }))?.text).toBe('4 turns · hover to preview, click to reuse')
    await ui.unmount()
  })

  test('tagged blocks are left out of a turn, and a turn of only tags is dropped', async ($, on) => {
    await start($, on, [you('<system-reminder>noise</system-reminder>'), you('real one'), claude('r1'), you('real two'), claude('r2')])
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...band() })
    expect((await ui.find({ type: 'Text', text: /turns/, in: 'rail' }))?.text).toBe('4 turns · hover to preview, click to reuse')
    await ui.unmount()
  })
})

describe('when the rail stays out of the way', () => {
  test('fewer than two prompts draw nothing', async ($, on) => {
    await start($, on, chat(1))
    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...band() })
      expect(await ui.find({ type: 'Client' })).toBeUndefined()
      await ui.unmount()
    }
  })

  test('a survey in the band draws nothing', async ($, on) => {
    await start($, on, chat(3))
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...band(80, true) })
    expect(await ui.find({ type: 'Client' })).toBeUndefined()
    await ui.unmount()
  })

  test('surfaces without a Client (vscode, mobile) draw an empty row', async ($, on) => {
    await start($, on, chat(3))
    for (const surface of ['vscode', 'mobile'] as const) {
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...band() })
      expect(await ui.find({ type: 'Client' })).toBeUndefined()
      await ui.unmount()
    }
  })
})

describe('hover', () => {
  test('hovering a bar shows whose turn it is and how it starts', async ($, on) => {
    await start($, on, chat(3))
    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ plugin: PLUGIN, surface, ...band() })
      // A surface measures the Client's region before it reports the pointer.
      await ui.resize({ columns: 80, rows: 3 })
      // Bar 0 is the first prompt; on the terminal a bar's step is 2 cells.
      await ui.pointer({ type: 'move', x: 0, y: 0 })
      expect((await ui.find({ type: 'Text', text: /question number 1/, in: 'rail' }))).toBeDefined()
      expect((await ui.find({ type: 'Text', text: /^You: $/, in: 'rail' }))).toBeDefined()

      await ui.pointer({ type: 'move', x: surface === 'terminal' ? 2 : 1, y: 0 })
      expect((await ui.find({ type: 'Text', text: /answer number 1/, in: 'rail' }))).toBeDefined()
      expect((await ui.find({ type: 'Text', text: /^Claude: $/, in: 'rail' }))).toBeDefined()

      await ui.pointer({ type: 'leave', x: 0, y: 0 })
      expect((await ui.find({ type: 'Text', text: /hover to preview/, in: 'rail' }))).toBeDefined()
      await ui.unmount()
    }
  })

  test('long previews are cut with an ellipsis', async ($, on) => {
    const long = 'word '.repeat(60)
    await start($, on, [you(long), claude('a'), you('b'), claude('c')])
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...band() })
    await ui.resize({ columns: 80, rows: 3 })
    await ui.pointer({ type: 'move', x: 0, y: 0 })
    const tip = await ui.find({ type: 'Text', text: /^word/, in: 'rail' })
        expect(tip?.text.endsWith('…')).toBe(true)
    expect(tip!.text.length).toBeLessThanOrEqual(140)
    await ui.unmount()
  })
})

// A prompt box the test controls: `draft` is what is typed, `fills` what the rail put in.
function box(on: On, draft = '', isFilled = true) {
  const fills: { text: string; mode?: string }[] = []
  on('prompt.read', () => ({ value: { text: draft, cursor: draft.length } }))
  on('prompt.fill', (_, e) => {
    fills.push({ text: e.text, mode: e.mode })
    return { isFilled } as never
  })
  return fills
}
const toasts = (on: On) => {
  const seen: string[] = []
  on('ui.toast', (_, e) => { seen.push(JSON.stringify(e)); return { value: undefined } as never })
  return seen
}

describe('click', () => {
  test('a click on your bar puts your turn in the prompt as typed', async ($, on) => {
    const fills = box(on)
    await start($, on, chat(3))
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...band() })
    await ui.resize({ columns: 80, rows: 3 })
    await ui.pointer({ type: 'up', button: 'left', x: 0, y: 0 })
    expect(fills).toEqual([{ text: 'question number 1', mode: 'append' }])
    await ui.unmount()
  })

  test("a click on Claude's bar quotes the turn", async ($, on) => {
    const fills = box(on)
    await start($, on, [you('q1'), claude('line one\n\nline two'), you('q2'), claude('r2')])
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...band() })
    await ui.resize({ columns: 80, rows: 3 })
    await ui.pointer({ type: 'up', button: 'left', x: 1, y: 0 })
    expect(fills).toEqual([{ text: '> line one\n>\n> line two\n\n', mode: 'append' }])
    await ui.unmount()
  })

  test('a draft already typed is kept: the turn goes on a new line', async ($, on) => {
    const fills = box(on, 'half a thought')
    await start($, on, chat(3))
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...band() })
    await ui.resize({ columns: 80, rows: 3 })
    await ui.pointer({ type: 'up', button: 'left', x: 0, y: 0 })
    expect(fills).toEqual([{ text: '\nquestion number 1', mode: 'append' }])
    await ui.unmount()
  })

  test('tagged blocks stay out of what is inserted', async ($, on) => {
    const fills = box(on)
    await start($, on, [you('real one <system-reminder>noise</system-reminder>'), claude('r1'), you('real two'), claude('r2')])
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...band() })
    await ui.resize({ columns: 80, rows: 3 })
    await ui.pointer({ type: 'up', button: 'left', x: 0, y: 0 })
    expect(fills[0]?.text).toBe('real one')
    await ui.unmount()
  })

  test('a refused fill shows a toast', async ($, on) => {
    box(on, '', false)
    const seen = toasts(on)
    await start($, on, chat(3))
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...band() })
    await ui.resize({ columns: 80, rows: 3 })
    await ui.pointer({ type: 'up', button: 'left', x: 0, y: 0 })
    expect(seen.some(t => /prompt box is busy/.test(t))).toBe(true)
    await ui.unmount()
  })
})

describe('long chats', () => {
  test('on the desktop, bars squeeze before any turn is left out', async ($, on) => {
    // 40 columns at a minimum step of 0.5 hold 80 bars.
    await start($, on, chat(40))
    const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...band(40) })
    expect((await ui.find({ type: 'Text', text: /turns/, in: 'rail' }))?.text).toBe('80 turns · hover to preview, click to reuse')
    await ui.unmount()
  })

  test('past what fits, turns are sampled and the label says how many show', async ($, on) => {
    await start($, on, chat(60))
    const desktop = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', ...band(40) })
    expect((await desktop.find({ type: 'Text', text: /turns/, in: 'rail' }))?.text).toBe('80 of 120 turns · hover to preview, click to reuse')
    await desktop.unmount()

    // The terminal draws whole cells, 2 per bar: 40 columns hold 20.
    const terminal = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', ...band(40) })
    expect((await terminal.find({ type: 'Text', text: /turns/, in: 'rail' }))?.text).toBe('20 of 120 turns · hover to preview, click to reuse')
    await terminal.unmount()
  })
})
