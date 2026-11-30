# Amorly

A private, slow, cooperative space for two people who live apart: one Roll each per Day on a shared Road, one small Daily Moment, and a quiet sense of where the other one is. Installable web app (PWA) on Cloudflare.

- Vocabulary: [`docs/GLOSSARY.md`](docs/GLOSSARY.md)
- Architecture decisions: [`docs/adr/`](docs/adr/) and the running log in [`docs/decisions.md`](docs/decisions.md)
- Milestones: [`docs/milestones/`](docs/milestones/)
- Content rules: [`content/style-guide.md`](content/style-guide.md)

## Layout

| Path | What |
|---|---|
| `packages/engine` | Pure Road reducer shared by the Device and `SpaceDO`. No I/O, no clock, no randomness of its own. |
| `content` | Zod schema, packs, lint, token rendering. `drafts/` is unreviewed; only `packs/` ships. |
| `inspiration/` | The original one-device prototype. Reference only. |

## Commands

```bash
pnpm install
pnpm test           # all packages
pnpm typecheck
pnpm lint:content   # schema + style rules for content/packs
```
