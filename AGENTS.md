# Working on gemeida

Read the [knowledge index](knowledgefolder/index.md) first, then open the concept relevant to the discussion.

The project is in game design. Discuss mechanics through concrete encounters. Describe what the player sees, what choices they have, and what happens when they act. Write game code only when the user explicitly requests implementation.

Keep ideas under a proposal heading while they are being discussed. Record a proposal as a design decision only after the user adopts it.

## Branches and commits

Never work directly on `main`. Start every piece of work on a new branch named after it, for example `slime-trail-scenery`. Commit incrementally on that branch: one commit per finished step that stands on its own, such as a design decision recorded, a mechanic built, or a test added. Run `npm test` before committing code. Do not push or merge unless the user asks.

## Keeping the knowledge current

The knowledge folder is the project's memory. Update it in the same branch as the change it describes, so the docs and the game never disagree.

- **A new idea** goes under "Proposals under discussion" in the [game concept](knowledgefolder/game-concept.md). When that section is empty it reads "None at present."
- **When the user adopts a proposal**, move it into the section of the game concept it belongs to, written as a rule of the game, and remove it from the proposals. Note the adoption date in the [implementation notes](knowledgefolder/implementation.md). If the user changes or drops an adopted decision, edit or remove it the same way; the concept describes the game as decided today, not its history.
- **When code changes**, update the implementation notes: what was built and why, the code map, bindings, test count, and the "State as of" date. Say how the change was verified, and say plainly what was not verified.
- **Judgment calls** the user did not decide go under "Implementation choices not yet adopted as design". Move one into the game concept only when the user adopts it.
- **Known gaps**: add what is missing or unchecked, and remove an entry once it is fixed or confirmed.
- **A new topic** that does not fit an existing page gets its own page in the knowledge folder and a one-line entry in the [index](knowledgefolder/index.md). Keep the index entries accurate when a page's scope changes.
- Convert relative dates to absolute ones, and correct or delete anything that is no longer true rather than adding a contradicting note.
