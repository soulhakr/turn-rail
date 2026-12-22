# turn-rail

[![CI](https://github.com/soulhakr/turn-rail/actions/workflows/ci.yml/badge.svg)](https://github.com/soulhakr/turn-rail/actions/workflows/ci.yml)

A Claude Code mod that outlines a conversation as a strip of bars above the prompt, one bar per turn.

![Hovering a turn in the desktop app: the bar rises and turns orange, and the line below previews the prompt](assets/hover-desktop.png)

![Hovering the first turn of a long session](assets/hover-first-turn.png)

- Your turns are tall light bars; Claude's replies are short grey ones, brighter for the turn in view.
- Hovering magnifies the bars near the pointer, like the macOS Dock, turns the one under it orange, and previews the start of that turn on the line below.
- Clicking a bar puts that turn in the prompt: yours as typed, Claude's quoted. A draft already there is kept, and the turn is added on a new line. If the prompt box is busy, a toast says so.
- Long conversations squeeze the bars to half width before any turn is left out; past that, turns are sampled evenly and the idle line reads "N of M turns".

## In the terminal

![The rail in a terminal: six whole-cell bars under a short session, with the idle line](assets/terminal.png)

The terminal draws whole character cells only, so there the rail switches to a coarser look: each bar is one cell wide with a one-cell gap, your turns are two rows tall and Claude's one, and a hovered bar of Claude's rises to two rows. Hover, the orange highlight and the preview line work the same way, in terminals that report mouse movement. The squeeze for long conversations is off there; past one bar per two cells, turns are sampled evenly.

## Install

This repository is its own marketplace. In Claude Code 2.1.275 or later:

```
/plugin install turn-rail --marketplace soulhakr/turn-rail
```

Licensed under MIT; see LICENSE.

## Limits

- Clicking a bar does not scroll to the turn: the desktop app refuses mod requests to scroll the transcript. A click puts the turn in the prompt instead.
- The rail reads the session's latest 400 messages, so the oldest turns of a very long session drop off its start.

## Roadmap

- **Click to jump to a turn.** Waits on Claude Code letting mods scroll the transcript (requested from Anthropic). Once allowed, a click could scroll that turn to the top.
- **Vertical orientation.** A column of bars down the side, like an outline. The desktop app clips mod content floating over the transcript, so this would likely live in a side pane and be offered as a setting beside the current band.
- **Choosing the color scheme.** Plugin settings for the bar colors (yours, Claude's, the turn in view, the hover highlight), with a few presets and a default that follows the active theme.

Ideas and votes are welcome as issues.

## Development

The tests in `tests/` run against Claude Code's own engine, on each surface (terminal, desktop, VS Code, mobile):

```
claude plugin test .
claude plugin validate . --profile directory --strict
```

CI runs both on every push and pull request, against the `stable` and `latest` Claude Code releases, and again weekly. To release, bump `version` in `.claude-plugin/plugin.json`, push, then run the **Release** workflow from the Actions tab: it reruns the checks, tags `turn-rail--v<version>` and publishes a GitHub release.

## Files

- `hooks/register.tsx`: collects turns from the transcript and session history and draws the rail in the band above the prompt.
- `hooks/rail.tsx`: the rail itself, a Client module that handles the pointer, magnification and preview.
- `tests/rail.test.tsx`: tests for seeding, hover, squeezing and sampling.
- `.github/workflows/`: CI and the release workflow.
