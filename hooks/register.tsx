import type { EngineInterface, Register } from 'claude-code'

type Kind = 'you' | 'claude'
// One entry per turn, in transcript order. `requestId` is set once the
// transcript has drawn the turn's row; `isVisible` while that row is on screen.
type Turn = { key: string; requestId: string; kind: Kind; preview: string; text: string; isVisible: boolean }

// The narrowest a bar's cell may get, gap included, before turns are sampled.
const MIN_STEP = 0.5
// How many of the session's latest messages the rail reads.
const HISTORY = 400
const PREVIEW_CHARS = 140

// Origins of a message the person typed, as opposed to one a hook or task sent.
const PERSON = new Set(['composer', 'bridge', 'sdk', 'unclassified'])
// A tagged block such as <system-reminder>…</system-reminder>, opening to closing tag.
const TAGGED = /<([a-z][a-z0-9-]*)[^>]*>[\s\S]*?<\/\1>/gi

const hash = (s: string): string => {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

// What a turn is known by: its opening words with tagged blocks and whitespace
// folded, so a row the screen drew and the same message read from history agree.
const norm = (s: string): string => s.replace(TAGGED, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)

// A message whole, tagged blocks dropped, line breaks kept: what a click puts in the prompt.
const full = (s: string): string => s.replace(TAGGED, '').replace(/\n{3,}/g, '\n\n').trim()

// Your turn goes in as typed; Claude's goes in quoted, with a blank line after so you can write below it.
const insertion = (t: Turn): string =>
  t.kind === 'you' ? t.text : t.text.split('\n').map(l => (l === '' ? '>' : `> ${l}`)).join('\n') + '\n\n'

// The start of a message as one plain line, for the hover preview.
const preview = (s: string): string => {
  const flat = s.replace(TAGGED, ' ').replace(/[#*`>_]/g, '').replace(/\s+/g, ' ').trim()
  return flat.length > PREVIEW_CHARS ? flat.slice(0, PREVIEW_CHARS - 1) + '…' : flat
}

// Picks at most `max` indices spread evenly over 0..n-1, always keeping `must`.
const sample = (n: number, max: number, must: number): number[] => {
  if (n <= max) return [...Array(n).keys()]
  const out = new Set<number>()
  for (let i = 0; i < max; i++) out.add(Math.round((i * (n - 1)) / (max - 1)))
  if (must >= 0 && !out.has(must)) {
    let nearest = 0
    for (const i of out) if (Math.abs(i - must) < Math.abs(nearest - must)) nearest = i
    out.delete(nearest)
    out.add(must)
  }
  return [...out].sort((a, b) => a - b)
}

// Render hooks may not write $.state, so the rail's facts live at module level.
const turns = new Map<string, Turn>()
// Keys of the turns the rail last drew, so a click on bar i finds its turn.
let shownKeys: string[] = []
let redrawQueued = false

// Many rows report in one pass; one redraw shortly after covers them all.
function queueRedraw($: EngineInterface): void {
  if (redrawQueued) return
  redrawQueued = true
  void $.clock.sleep(50).then(() => {
    redrawQueued = false
    $.ui.invalidate('ui.render')
  })
}

// Records what a drawn transcript row says about its turn.
function record($: EngineInterface, turn: Turn): void {
  const known = turns.get(turn.key)
  if (
    known &&
    known.isVisible === turn.isVisible &&
    known.requestId === turn.requestId &&
    known.preview === turn.preview &&
    known.text === turn.text
  ) return
  turns.set(turn.key, turn)
  queueRedraw($)
}

// The screen draws only the rows in view, so the list is also rebuilt from
// the session's own history: one tick per message typed, one per reply.
async function seed($: EngineInterface): Promise<void> {
  const messages = await $.session.messages({ last: HISTORY })
  if (!Array.isArray(messages)) return
  const next = new Map<string, Turn>()
  let awaitingReply = false
  for (const m of messages) {
    const isPrompt = m.role === 'user'
    if (isPrompt && m.toolResults && m.toolResults.length > 0) continue
    if (!isPrompt && !awaitingReply) continue
    const text = norm(m.text)
    if (text === '') continue
    const kind: Kind = isPrompt ? 'you' : 'claude'
    const key = `${kind}-${hash(text)}`
    next.set(key, turns.get(key) ?? { key, requestId: '', kind, preview: preview(m.text), text: full(m.text), isVisible: false })
    awaitingReply = isPrompt
  }
  // Rows the screen drew that the history read missed go at the end.
  for (const [key, t] of turns) if (!next.has(key)) next.set(key, t)
  turns.clear()
  for (const [key, t] of next) turns.set(key, t)
  $.ui.invalidate('ui.render')
}

export const register: Register = on => {
  // Refill after a reload or restart, and keep up as turns come and go.
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    void $.clock.sleep(500).then(() => seed($)).catch(() => {})
    return result
  })

  on('prompt.submit', async ($, e, next) => {
    const result = await next(e)
    void $.clock.sleep(300).then(() => seed($)).catch(() => {})
    return result
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    void seed($).catch(() => {})
    return result
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const row = await next(e)
    if (!PERSON.has(e.props.origin.kind) || e.props.from || e.props.task) return row
    const key = `you-${hash(norm(e.props.text))}`
    record($, { key, requestId: e.requestId, kind: 'you', preview: preview(e.props.text), text: full(e.props.text), isVisible: e.props.onScreen != null })
    const { Box } = $.ui.resolve(e)
    return <Box key={key} flexDirection="column">{row}</Box>
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const row = await next(e)
    // One tick per reply: its opening block marks where the reply starts.
    if (!e.props.isFirstOfReply || e.props.isSummary) return row
    const key = `claude-${hash(norm(e.props.text))}`
    record($, { key, requestId: e.requestId, kind: 'claude', preview: preview(e.props.text), text: full(e.props.text), isVisible: e.props.onScreen != null })
    const { Box } = $.ui.resolve(e)
    return <Box key={key} flexDirection="column">{row}</Box>
  })

  // Click a bar to put its turn in the prompt: yours as typed, Claude's quoted.
  // The desktop app does not let mods scroll the transcript, so this is what a click does.
  // A draft already there is kept: the turn is added on a new line.
  on('ui.message', async ($, e, next) => {
    const data = e.data as { press?: number } | null
    const turn = typeof data?.press === 'number' ? turns.get(shownKeys[data.press] ?? '') : undefined
    if (turn && turn.text !== '') {
      let filled = false
      try {
        const draft = (await $.prompt.read()).text
        const text = insertion(turn)
        filled = (await $.prompt.fill({ text: draft.trim() === '' ? text : `\n${text}`, mode: 'append' })).isFilled
      } catch {
        // A failed fill is a refused one.
      }
      if (!filled) $.ui.toast("turn-rail: the prompt box is busy, try again")
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
    const els = $.ui.resolve(e)
    const { Box } = els
    if (!('Client' in els) || e.props.hasSurvey) return <Box />
    const { Client } = els

    const list = [...turns.values()]
    if (list.filter(t => t.kind === 'you').length < 2) {
      shownKeys = []
      return <Box />
    }

    // The active turn: the last one with a row on screen, else the newest.
    let active = list.length - 1
    list.forEach((t, i) => { if (t.isVisible) active = i })

    // The terminal draws whole cells only: a bar a cell wide with a cell of
    // gap. Elsewhere bars squeeze from a full cell each down to MIN_STEP before
    // any turn is left out. Past that, turns are sampled evenly, the active
    // one kept.
    const whole = e.surface === 'terminal'
    const width = Math.max(10, e.props.bodyColumns)
    const shown = sample(list.length, Math.floor(width / (whole ? 2 : MIN_STEP)), active)
    const step = whole ? 2 : Math.max(MIN_STEP, Math.min(1, width / shown.length))
    shownKeys = shown.map(i => list[i]!.key)
    const ticks = shown.map(i => ({ kind: list[i]!.kind, isActive: i === active, preview: list[i]!.preview }))

    return <Client key="rail" module="./rail.tsx" width={width} height={3} props={{ ticks, step, whole, total: list.length }} />
  })
}
