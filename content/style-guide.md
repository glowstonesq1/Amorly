# Content style guide

Who reads this: two people who live apart and open the app once a day, often on a cheap phone, sometimes on a bus, sometimes next to someone who can see the screen. They read one Tile and decide in a few seconds. Write for that moment.

## The voice

Warm, specific, lightly funny. A friend who knows both of them, not a greeting card.

- **Specific beats sweet.** "Two screens, one film, a three-second lag" says long distance in seven words. "Love knows no distance" says nothing.
- **Name the small, real thing.** Time zones, bad connections, voice notes, parcels, the overlap between one person's morning and the other's night. Long-distance life is the material.
- **Funny comes from noticing**, not from jokes. "Pretending not to be pleased" is funny because it's true.
- **Let a choice be honest.** One option can be the less generous thing people actually do ("Send a quick 'sorry, later?'"). Never make it a trap or a lecture.
- **Short.** A Tile is one or two sentences, under 200 characters. Option labels are under 60.

## Who "you" is

The Partner who landed on the Tile reads it. `{me}` is their name, `{partner}` is the other person. Address the reader as "you"; refer to the other by `{partner}` or "they". Never "he", "she", "his", "her".

## Tokens

| Token | Becomes |
|---|---|
| `{me}` | the reader's display name |
| `{partner}` | the other Partner's display name |
| `{companion}` | cat, puppy, baby or seedling |
| `{companionName}` | the name they chose, or "your cat" before naming |

Write lines that work for every Companion. When a line can't (a plant doesn't follow you around), add a `variants` entry for that Companion only.

## Never

- Anything sexual or suggestive, bodies, bedrooms, undressing. Flirty is fine at the level of "you look nice in that hoodie".
- TMI: health, bathrooms, fights about exes, family conflict.
- Gender, religion, festivals, caste, nationality, family structure, money, jobs, or who earns what. "A visit" not "flying home for Christmas". "A parcel" not "an expensive gift".
- Guilt and streak language: "you missed", "don't forget", "keep your streak".
- Pet names (babe, jaan, schatz) and cheese (soulmate, my everything, forever and always).
- Telling them what a moment means ("this shows how much you care"). Show the moment; they'll know.

`content/lint.ts` enforces the word list and lengths. It can't judge tone, so a person reads every Tile before it moves from `drafts/` to `packs/`.

## Works in Mumbai and Munich

Before approving a Tile, picture it read by a couple in Mumbai and a couple in Munich, and by two men, two women, and a man and a woman. If any of them would have to translate it into their own life, rewrite it.

## Endings

Every Ending is kind. A low Bond is "some stretches were hard and you kept showing up", never a verdict. No winner, no score.
