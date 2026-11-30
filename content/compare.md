# Comparing Haiku and Sonnet drafts

`generate.ts` drafts tiles with the Anthropic Messages API and keeps only the ones that pass the Tile schema and `lint-rules.ts`. This is how to compare the two allowed models on the same brief. It needs an API key; the environment this was written in had none, so the comparison has not been run.

## Run it

```sh
cd content
export ANTHROPIC_API_KEY=...   # never commit this

BRIEF="Choice tiles about voice notes, time zones and small ordinary things missed; mostly sweet, a few playful"

npx tsx generate.ts --model claude-sonnet-5-5 --count 20 --brief "$BRIEF" --out drafts/sonnet.json
npx tsx generate.ts --model claude-haiku-5-5  --count 20 --brief "$BRIEF" --out drafts/haiku.json
```

Without the key the script exits with code 1 and a clear message. `--print-prompt` prints the exact system and user prompt without calling the API.

## What the script reports

- How many tiles passed, and where they were written.
- Every rejected tile, with the reason (schema error, banned word, unknown token, too long, unset flag, duplicate id, companion tile without `companion.arrived`).

Compare the pass rate first. It is a cheap, objective signal.

## What a person has to judge

Lint cannot judge voice. Read both files against `style-guide.md` and score each tile, blind to the model (shuffle the tiles into one list first):

1. Specific or generic? ("Two screens, one film, a three-second lag" versus "love knows no distance".)
2. Funny by noticing, or by joking?
3. Is one option honestly the less generous thing people do, without being a trap or a lecture?
4. Would it read the same in Mumbai and Munich, for any two people?
5. Does it tell the reader what the moment means? (It must not.)

Also check Bond balance by eye: about a third of options at 0 or below, and no tile where every option is strongly positive.

## Recording the result

Note per model: tiles passing lint out of 20, tiles a reader would keep unchanged, tiles worth keeping after an edit, and cost and time per run. Accepted tiles move from `drafts/` into `packs/` by hand, after which `npx tsx lint.ts packs && npx vitest run` must still pass. Adding tiles changes the balance numbers, so re-run `test/balance.test.ts` too.
