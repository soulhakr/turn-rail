# turn-rail

A Claude Code mod that outlines a conversation as a strip of bars above the prompt, one bar per turn.

- Your turns are tall light bars; Claude's replies are short grey ones, brighter for the turn in view.
- Hovering magnifies the bars near the pointer, like the macOS Dock, turns the one under it orange, and previews the start of that turn on the line below.
- Long conversations squeeze the bars to half width before any turn is left out; past that, turns are sampled evenly and the idle line reads "N of M turns".

## Install

This repository is its own marketplace. In Claude Code 2.1.275 or later:

```
/plugin install turn-rail --marketplace soulhakr/turn-rail
```

The repository is private, so the install uses your own git access to GitHub.

## Limits

- Click to jump to a turn is wired up but does nothing yet: the desktop app refuses mod requests to scroll the transcript.
- The rail reads the session's latest 400 messages, so the oldest turns of a very long session drop off its start.

## Files

- `hooks/register.tsx`: collects turns from the transcript and session history and draws the rail in the band above the prompt.
- `hooks/rail.tsx`: the rail itself, a Client module that handles the pointer, magnification and preview.
