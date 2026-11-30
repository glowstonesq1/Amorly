# 0002. A pure, shared Road engine; dice and draws are decided on the server

Date: 2026-11-30 · Status: accepted

## Context
The prototype rolled dice with `Math.random` on the client. With two Devices and a real shared story, a client that decides its own dice can cheat or desync, and we want the UI to show the same thing the server stored.

## Decision
`packages/engine` is a pure TypeScript reducer `apply(state, action, content)` with no I/O, no clock and no randomness of its own. The die value arrives inside the `ROLL` action and is produced by `SpaceDO` with `crypto.getRandomValues`. Tile draws use a seeded PRNG whose seed and counter live in the Road state, so the same state plus the same action always gives the same result. The current time is passed in on the action. The client imports the same engine only to render and to animate results the server has already confirmed.

## Alternatives
- **Dice from the seeded PRNG too**: fully deterministic, but anyone who reads the seed could predict their Rolls.
- **Engine only on the server**: the client would have to duplicate rules to render state.

## Consequences
- Engine tests need no mocks: property tests drive it with any sequence of actions.
- The engine never sees personal text. It refers to Tiles, Choices and Story Entries by id; names and answers live in `ContentBlob` (ADR 0004).
