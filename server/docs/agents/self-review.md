# Reviewing your own change before the PR

Run this after the change works and before you open the PR or mark it ready. It lists what
PR review on this repo checks, so you find it before the reviewer does. A small fix gets a
short pass: skip a section only when the change can't touch it, and say so under "Not
verified" in the PR.

Two things make the pass worth doing:

- **Use a reviewer that didn't write the code.** With an agent, start a fresh session (or a
  subagent without your conversation) and give it the diff and this page. The session that
  wrote the change tends to confirm its own claims instead of attacking them.
- **Probe, don't read.** "I read it and it looks safe" is where most missed bugs were. Drive the
  case through the real entry point (a test, or the agent MCP in [testing.md](testing.md)) and
  look at the result.

## 1. The branch

- Rebase on current `main` and re-run your tests afterwards. A conflict or a test broken by a
  newer merge is a common reason a PR comes back.
- Run your new and changed test files and the other tests of the same plugin or event, from
  `server/`: `yarn build` if the test loads `dist/`, then `node --test tests/<name>.test.cjs`.
  All of them pass, and the log has no caught errors (a save failing on a null, a hook
  `TypeError`).
- When `server/plugins/` changed: `cd server && yarn world-config-docs`, and commit any change
  to `docs/world-configuration.md`.
- Search `docs/` and `server/docs/` for the feature and correct every sentence your change
  makes untrue.
- For content, update its entry in `docs/progress/osrs-progress.json`
  ([guide](../../../docs/progress/README.md)), then run
  `node scripts/check-content-progress.mjs`. The root `AGENTS.md` lists what the PR must say
  about it: task statuses, delivered behaviour, public evidence and remaining scope. List each
  recording you followed as [evidence in the note](../../../docs/progress/README.md#evidence-in-a-note).

## 2. Behaviour matches live

Sources and their order are in [sources.md](sources.md).

- Read the Wiki page again, in full: infobox, Requirements, Notes, Trivia and Changes. List
  every condition it attaches to the action, reward or unlock, and point at the line that
  enforces each one.
- Dialogue and messages are the Wiki transcript's or a recording's words. Nothing invented.
- Re-read the cited recording (<https://rsprox.net/database>) instead of your notes on it:
  which tick the input was on and which tick the response was on, every sound, animation and
  varbit in between, and what a second click or a walk click during the delay did.
- Where the Wiki and a recording disagree, follow the recording (one that qualifies under
  [sources.md](sources.md)) and note the difference in the PR: the recording's id, tick,
  revision and world type, and the Wiki text it contradicts.
- Say plainly when no recording exists and the Wiki is the only source.

## 3. The tests cover the change

- **Revert check:** commit first (the next command overwrites uncommitted work). Restore
  `main`'s production files and keep your tests:
  `git restore --source=<main sha> --staged --worktree -- <production paths>`. A directory
  works, and handles files your change added, renamed or deleted. If you reverted TypeScript,
  run `yarn build` before the tests: they load `dist/`, which git doesn't touch. The new tests
  must fail. If they pass, they don't test the change. Put your files back with the same
  command and `--source=HEAD`, and run `yarn build` again.
- Tests go through the real producer: the object, NPC or item option, the real dialogue, real
  ticks. A test that emits the event by hand or calls the callback directly passes while the
  real emitter is broken.
- A test asserts what the recording or the Wiki says, not what the code happens to do.
- A rewritten or deleted test file keeps the old assertions for behaviour that still exists.
- A mock of `Math.random`, `Date` or time is scoped to the test. Run such a file three times.
- Checks that look like proof and aren't are listed in the bugfix skill's
  [verification lessons](../../../.agents/skills/tsps-bugfix-loop/references/verification.md).

## 4. Every variant and every way in

- Every cache variant of the loc, NPC or item: noted, charged, ornamented and (e) versions,
  wall and standing forms, quest-form NPCs.
- Every route to the same action: inventory, ground, equipment, widget, item-on-object,
  commands, bots, and other plugins on the same name or event.
- The hook is no wider than the feature: a name hook that also catches a same-named NPC or loc
  elsewhere, a counter that other content also raises.
- Gates: members (rule 6), quest stage, Ironman, an existing setting or toggle that should turn
  the feature off. For a gate that reads a counter or flag, read where that value is written.

## 5. Try to break it

State the invariant the change claims ("only one reward per kill"), then attack it:

- **Refusals first.** Every refusal comes before any animation, consumption, movement or state
  change. The room check covers the whole reward before anything is taken.
- **Delays.** For every task, countdown, dialogue or walk, list what changed before it and what
  changes after it. Put logout, a save, death and a teleport in that window. Half the change
  must never be saved.
- **Stale callbacks.** When the delayed step runs, check it still belongs to what started it:
  the same interface session, the same attempt, the item found by id and not by a remembered
  slot, the tool and level still held, the player still alive and on the spot.
- **Every way out.** Escape, the close button, another dialogue or interface replacing it,
  walking, teleport, death and logout. Afterwards the camera, movement lock, tabs, chatbox,
  varbits and area ownership are restored, and no pending step keeps running.
- **Timing.** Two clicks on one tick, a click during the animation, two triggers on one tick. A
  damage cap is applied when the hit lands, not when it's queued.
- **Inventory and values.** Full inventory, noted and stacked copies, a stack near
  2,147,483,647, 0, -1, a missing data row. Use integer math before a floor.
- **Persistence.** Relog in the middle and at the end. An old save without the new key loads
  (rule 14). Objects and NPCs owned by a session are removed on logout.
- **Other players.** Only the acting player is affected; instances and bystanders are untouched.

## 6. Rules and data

- Check the diff against [server/AGENTS.md](../../AGENTS.md) rule by rule. Watch especially
  for generated JSON edited by hand instead of a dumper fix (16), id-filtered hooks where a
  name hook works (4), core `require`s (2), one-offs (13) and data placement (15).
- Ids come from the cache ([cache.md](cache.md)), checked against the current revision.

## 7. The PR body

- Every sentence matches the code. Remove claims the change doesn't deliver.
- `Fixes #N` only when the issue is completely fixed; otherwise `Refs #N`.
- Review holds a PR for a maintainer when it adds a mode, a non-OSRS feature or default,
  touches accounts, saves, trust or tooling, or knowingly deviates from OSRS. If yours does,
  say so at the top.
- End the body with:

```
## Verified
<tests with counts, the revert check and which tests failed in it, recording ids and ticks,
Wiki pages read, what was checked in game>

## Not verified
<what wasn't checked and why: no recording exists, not run in game, cases read but not probed>
```
