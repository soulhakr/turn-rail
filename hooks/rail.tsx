import type { ClientModule, ClientPointerEvent } from 'claude-code'

type Tick = { kind: 'you' | 'claude'; isActive: boolean; preview: string }
// `step`: cells per bar, gap included; `whole`: the surface draws whole cells
// only; `total`: turns before any were left out.
type RailProps = { ticks: Tick[]; step: number; whole: boolean; total: number }
// `x`: the pointer's column with the fraction of a cell kept, or null when away.
type RailState = { x: number | null }

// One bar per turn, left to right, standing on the bottom of a strip ROWS
// tall. Each bar is a filled Box, not a glyph, so it runs unbroken whatever
// the line height. Heights are in rows (fractions allowed): yours stand twice
// as tall as Claude's, and the bars near the pointer rise like the macOS Dock.
// Bars take a share of their step, so they thin out as the step squeezes.
const BAR_SHARE = 0.5
const ROWS = 2
const BASE = { you: 1.2, claude: 0.6 } as const
const GROW = 0.8
const RADIUS = 2 // in cells, so the Dock effect keeps its width as bars squeeze
const SHADE = { you: '#e8e6e1', claudeActive: '#a8a59f', claude: '#65635f' } as const

// The latest step, read by the pointer handler registered on the first draw.
let step = 1

const Rail: ClientModule<RailProps, RailState> = (props, surface) => {
  const { Box, Text } = surface.elements
  step = props.step

  if (surface.state === undefined) {
    surface.onPointer((ev: ClientPointerEvent) => {
      const inside = ev.y >= 0 && ev.y < ROWS && ev.x >= 0 && ev.x < surface.columns
      if (ev.type === 'leave' || !inside) {
        surface.setState({ x: null })
        return
      }
      const x = ev.fine ? ev.fine.x : ev.x + 0.5
      if (ev.type === 'up' && ev.button === 'left') {
        surface.post({ press: Math.floor(x / step) })
        return
      }
      surface.setState({ x })
    })
    surface.setState({ x: null })
  }

  const x = surface.state?.x ?? null
  const hovered = x === null ? -1 : Math.floor(x / step)
  const heights = props.ticks.map((t, i) => {
    const distance = x === null ? Infinity : Math.abs((i + 0.5) * step - x)
    const lift = distance >= RADIUS ? 0 : Math.cos((distance / RADIUS) * (Math.PI / 2))
    return BASE[t.kind] + GROW * lift
  })

  const strip = (
    <Box flexDirection="row" height={ROWS}>
      {props.ticks.map((t, i) => {
        // Whole cells: Claude's one row, yours two, and a lifted bar of Claude's two.
        const tall = props.whole
          ? Math.min(ROWS, Math.max(1, Math.round(heights[i]! * 1.4)))
          : Math.min(ROWS, heights[i]!)
        const fill = i === hovered ? 'claude'
          : t.kind === 'you' ? SHADE.you
          : t.isActive ? SHADE.claudeActive : SHADE.claude
        return (
          <Box key={`b${i}`} flexDirection="column" justifyContent="flex-end" width={step} height={ROWS} flexShrink={0}>
            <Box width={step * BAR_SHARE} height={tall} backgroundColor={fill} />
          </Box>
        )
      })}
    </Box>
  )

  const tip = hovered >= 0 && hovered < props.ticks.length ? props.ticks[hovered]! : undefined
  return (
    <Box flexDirection="column">
      {strip}
      {tip ? (
        <Text wrap="truncate-end">
          <Text bold color="claude">{tip.kind === 'you' ? 'You: ' : 'Claude: '}</Text>
          <Text>{tip.preview}</Text>
        </Text>
      ) : (
        <Text dimColor wrap="truncate-end">{props.ticks.length < props.total
          ? `${props.ticks.length} of ${props.total} turns · hover to preview, click to reuse`
          : `${props.total} turns · hover to preview, click to reuse`}</Text>
      )}
    </Box>
  )
}

export default Rail
