# Repository content progress

[osrs-progress.json](osrs-progress.json) records the full content inventory used by
[rsps.app/progress](https://rsps.app/progress): 20 categories and 520 items at initial
import, including task statuses, detailed acceptance criteria, source paths and Wiki
references. Maintain this file with content changes; agents do not need to wait for
the website to refresh before selecting work or documenting delivery.

The initial import is the website's **11 November 2026** assessment. Its statuses and
notes are preserved, not a new audit of current main. Some descriptions are stale.
[import-source.json](import-source.json) identifies the original download. Read the
implementation and newer merged PRs before treating an imported gap as missing.
The numerical estimates discussed outside this repository are not imported scores.

## Updating content

1. Find the item by category and name. Read its `taskDetails`, `devNotes` and
   `implementedIn`, and any [note files](#note-files) waiting for it, then compare
   current source and relevant open/merged PRs.
2. Include the affected item's update in the same PR as the content. Update only
   the relevant `tasks` entries and corresponding detail/remaining-work notes.
   Keep the four task positions aligned with `taskDetails`. A branch's status is
   proposed until that PR merges; the file on main describes delivered main.
3. Add a dated `devNotes` entry describing the player-visible outcome, source or
   immutable commit, verification document/result and limitations. Use public
   repository links, not private session boards, local artifact paths or credentials.
   Link the PR when known; the branch's own source/doc paths suffice before opening it.
   Either edit `devNotes` directly, or add the entry as a [note file](#note-files): the
   better choice when several PRs for one item are open or planned.
4. Mark a task `done` only when its full stated acceptance is met. A partial slice
   stays `in-progress`, even if its PR is merged. Record unsupported mechanics,
   evidence gaps and the condition for resuming them. Tests support a claim but do
   not themselves earn completion credit. Never infer completion from PR counts.
5. Preserve category/item identities, task order and weights. Correct stale criteria
   using cited evidence; explain scope changes rather than deleting unfinished work.
   On conflicts, reconcile the affected entries and retain both deliveries' evidence.
   This is authored progress metadata, not an osrsreboxed generated game-data export.
6. Run `node scripts/check-content-progress.mjs`. Review the JSON diff alongside the
   implementation. No extra runtime run is needed solely for a metadata update.

`updated` is the date of the latest repository assessment recorded in the file, not
an assertion that every item was re-audited that day. Individual dated notes identify
which items were reviewed. Keep older evidence and limitations when adding new notes.
Issue assignment/qualification remains on GitHub; this file does not reserve work.

Example note (replace placeholders with actual evidence):

> 2026-11-14, <commit/PR>: implemented <ordinary player interaction>. Verified by
> <public documentation/tests and actual results>. <Task name> remains in progress:
> <specific remaining behavior or evidence gap>.

### Note files

Two PRs that each append to one item's `devNotes` conflict on that line, even when their
code doesn't. A PR can add one new file under `docs/progress/notes/` instead, one item and
one note per file, named `YYYY-MM-DD-short-slug.json` in lower case:

```json
{
  "item": "Quests/Sea Slug",
  "note": "2026-12-23, branch fix/sea-slug-reward: <the same text a devNotes entry would have>",
  "implementedIn": ["server/tests/sea-slug-reward.test.cjs"]
}
```

`implementedIn` is optional: paths to add to the item's list, which conflicts the same way.
`parity` is optional too: see [Evidence in a note](#evidence-in-a-note). Task statuses and
`taskDetails` are still edited in `osrs-progress.json`.
`node scripts/check-content-progress.mjs` validates waiting notes too, and runs on every PR
that touches `docs/progress/`.

Anyone can collect the waiting notes, in a small PR of its own every so often:
`node scripts/collect-progress-notes.mjs` applies them to their items in file-name order and
deletes the files (`--check` only validates). Don't collect in a content PR. Until then a
note is on main but not in `osrs-progress.json`, so anything that reads only that file,
including the website, doesn't show it.

### Evidence in a note

When a PR follows a recording, list it under `parity` in the note file as well as in the text.
The collection then adds it to the item's [parity block](#parity-block); text alone ends up only
in `devNotes`, where nothing can count it.

```json
{
  "item": "Quests/Sea Slug",
  "note": "2026-12-24, branch fix/sea-slug-rating-prompt: the rating prompt opens with the completion scroll (rsprox.com 82ae8a2e56814a0a9da1d437506f487b t920). Verified by server/tests/sea-slug-reward.test.cjs. Task statuses unchanged.",
  "parity": {
    "aspects": [
      {
        "id": "implement-journal-rewards-and-completion",
        "state": "rsprox-partial",
        "rsprox": [
          {
            "id": "rsprox.com:82ae8a2e56814a0a9da1d437506f487b",
            "visibility": "public",
            "revision": 243,
            "captureDate": "2026-12-10",
            "worldActivity": "normal world 505",
            "qualifiesForTargetMode": true,
            "covered": ["The rating prompt opens with the completion scroll (t920)."]
          }
        ],
        "notes": "The rating prompt now opens as recorded.",
        "uncovered": ["Closing the prompt without an answer: no public recording found."],
        "removeUncovered": ["Live opens the quest rating prompt (interface 983) with the completion scroll; this quest does not send it on main."]
      }
    ]
  }
}
```

An aspect needs its `id` and at least one other field. Except for `removeUncovered`, the fields are
the ledger's own ([schema](../parity/README.md)):

- `id`: an aspect of the item's block. To add an aspect, use a new `id` and give its `name`.
- `rsprox`: recordings in the ledger's form. One the aspect already lists gains the new `covered`
  lines; its other facts must match what is listed, and an existing `excerptRef` stays.
- `notes`: text to add after the aspect's `notes`.
- `uncovered`: gaps to add. `removeUncovered`: gaps this PR closes, copied exactly.
- `state`: what the evidence supports. It never lowers a state. Edit the block itself to lower one,
  or for `known-divergence` and `stale`: a note that sets either is refused, on a new aspect too.
- `audit`: `{ref, date}`, only for an audit. It sets `provenance` to `audited`; otherwise an aspect
  that gains a recording becomes `seeded-from-pr`, unless it was audited before.

The checks apply each note in memory and run the ledger's rules on the result, so a note that would
make the block invalid fails on its own PR. An item with a recording must also have only existing
paths in `implementedIn`: remove a dead one in `osrs-progress.json`. A note that adds a missing path
to such an item is refused, even without `parity`. A note that cites a recording in its text, for an
item with none in its block, gets a warning.

If a collection stops before it has deleted the files, run it again: evidence that is already in the
block is recognised and not applied twice.

## Parity block

All 526 items carry a `parity` block recording aspect-level 1:1 OSRS verification state alongside
generated `rsprox.net` and OSRS Wiki metadata in
[`docs/parity/generated-index.json`](https://github.com/RSPSApp/tsps/blob/main/docs/parity/generated-index.json). See
[`docs/parity/README.md`](../parity/README.md) for the schema and rules.

If you touch an item's `parity` block or `searchHints`, validate it (and refresh the generated index
if `searchHints` or `wiki` changed):

```bash
node scripts/check-parity-ledger.mjs
node scripts/refresh-parity-ledger.mjs --item "<Category>/<Item>"
```

## Website integration

The inventory retains the website's existing JSON structure and status values.
The documented scoring is `done = 1`, `in-progress = 0.5`, `todo = 0`; an item's four
tasks contribute equally. Item `weight` defaults to 1 and 0 excludes an item from
counted progress. Do not store hand-entered percentages or change weights to increase
the score. The checker validates structure; it does not certify gameplay completeness
or reproduce the site's category/overall aggregation.

Every deploy of main copies this file over the one rsps.app/progress reads
(`publishProgress` in `.github/scripts/web-deploy.mjs`), so a merged status shows there
after the next deploy. Only the items' `parity` blocks are left out, because the page doesn't
read them; if it ever shows them, `publishProgress` has to keep them. The copy is written
without line breaks. The page's own code still does the scoring and rendering. If the
copy fails, the previous file stays and the Deploy log says so; where the site has two
copies, each is replaced on its own, the log names the one that failed, and the two differ
until the next deploy that works. Don't edit the website's copy: the next deploy replaces
it. Do not overwrite repository assessments with an older website snapshot; reconcile
changes with their source evidence, preserving newer repository deliveries.

## Post-import deliveries to reconcile

These are concrete merged advances beyond the imported descriptions, not fresh task
scores. They provide starting points for an acceptance-by-acceptance reassessment:

| Item | Merged delivery | Remaining scope / distinction |
| --- | --- | --- |
| Clan Wars | Every arena, mode and combat term of the setup screen, clans and chat-channels, and watching: [clan-wars.md](../clan-wars.md), which compares live with TSPS. | What needs a recording of a team battle: exact messages, landing tiles, the hill's place and rate, and what is restored. |
| Maggot King | [Encounter/recovery #5159](https://github.com/RSPSApp/tsps/pull/5159), [egg Pop #5164](https://github.com/RSPSApp/tsps/pull/5164), [fire burns #5176](https://github.com/RSPSApp/tsps/pull/5176), [bile protection #5223](https://github.com/RSPSApp/tsps/pull/5223); [mechanics and limits](../maggot-king.md). | Corpse-choice/reward acquisition and complete achievement reconciliation are not supplied by these combat slices. |
| Mahogany Homes | [Work orders/client checklists #5049](https://github.com/RSPSApp/tsps/pull/5049), [provenance #5062](https://github.com/RSPSApp/tsps/pull/5062); [Construction](../construction.md). | Reconcile stale cancellation/blueprint claims against current source and Wiki; do not implement a stale missing-work description blindly. |
| Golem crafting | [Regular crafting #5054](https://github.com/RSPSApp/tsps/pull/5054), [continuous-input shaping #5110](https://github.com/RSPSApp/tsps/pull/5110); [mechanics and limits](../golem-crafting.md). | Imported all-todo statuses predate this playable loop. Repeatable monolith and disclosed timing/orientation limits require separate qualification. |

These four rows were reconciled on 24 November 2026 with the other items touched by PRs merged
after the import ([#6691](https://github.com/RSPSApp/tsps/pull/6691)). Each credited item has a dated
`2026-11-24, main 74609edfe` note recording the outcome and what remains; 57 touched items were
reviewed and left unchanged (listed in that PR). Statuses move to done only where a task's full
acceptance is met, and to in-progress where a slice is delivered.
