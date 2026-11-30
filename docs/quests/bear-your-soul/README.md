---
quest: Bear Your Soul
key: bear_your_soul
status: passed-with-issues
tested: 2026-11-29
tester: agent
model: claude-sonnet-5-5
commit: f3e5f4181
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Bear Your Soul

A fresh account played the miniquest from the Arceuus Library shelves to the Key Master's
repair, then used the soul bearer, lost and recovered it, and relogged. The words, stages and
timings were compared with rsprox captures [1702](https://rsprox.net/database) (the whole
miniquest) and 3250 (the Key Master afterwards). No capture shows a soul bearer being used,
so its charging and Fill rules follow the Wiki and its messages are this server's own.

## Findings

Newest first.

- **open** Before the miniquest the Key Master (NPC 12599) plays the Wiki's standard dialogue,
  which a later local capture no longer matches ("Why?" / "Can you hear many other people
  around here?" / "Okay, I'll leave."). The text comes from the dialogue dumper.
- **open** The Key Master's reply to "What voices?" after the repair is in no capture and not on
  the Wiki, so the option ends the conversation as the generated transcript has it.
- **fixed** Fill banked noted ensouled heads as notes, and the Listen answer did not break after
  each sentence as live does (review of the PR; focused tests, not a live run).
- **fixed** The soul bearer reward had no behaviour: Fill, Check, Uncharge, charging with blood
  and soul runes and bank Configure-Charges now work (`server/plugins/items/SoulBearer.plugin.js`).
- **fixed** The repair swapped the item and finished at once. Live holds the item box for two
  ticks without "Click here to continue", then swaps the bearer in its slot.
- **fixed** The repair menu lacked "Can you hear many other people around here?", the Key
  Master had no post-quest greeting and his Listen option did nothing.
- **fixed** The damaged soul bearer's Check did nothing and its Destroy note was the default.
- **fixed** The Arceuus church stairs on the crypt route asked "Which way would you like to
  climb?"; live climbs them directly.
- **fixed** The shelf search animation now starts 15 client cycles in, as captured.
- **fixed** Completion used the generic quest scroll/jingle/chat line. Live only
  sends sound 1595 and the repair item box, so the repair now calls
  `quest.complete(player, { scroll: false, announce: false })`.
- **fixed** The shelf search used an invented chat message. It now plays
  `human_pickuptable` (832), then sends the inventory add and item box 19637
  together on the next tick with the live "You find:" text.
- **fixed** Reading advanced the stage and sent a chat message as the book
  opened. It now plays `human_readbook` (1350), advances 0 -> 1 and shows item
  box 19637 only when the book is closed.
- **fixed** The book had 8 uncoloured spreads. It now has the live 9 spreads
  (pages 1-18), with `<col=7f0000>` headings and the capture's `if_settext`
  pagination.
- **fixed** Digging sent a chat line. It now plays `human_dig` (830), sound 1470
  and item box 19636 ("You have found the soul bearer.").
- **fixed** Aretha's directions branch was only offered at stage 1. It is now
  also offered at stage 2 until the bearer is dug up, and the stage changes 1 ->
  2 on the "Now, we buried the artefact..." line rather than on "Yes please.".
- **fixed** Full inventory now uses the server's standard
  "Not enough space in your inventory." message.
- **fixed** (was an approximation: any library shelf found the book.) The Arceuus Library plugin now
  places it on its rotating shelf layout.
- **approximation** Digging is scoped to the crypt area rather than a single
  tile, matching the Wiki's "dig anywhere" wording.

## What is implemented

- The four stages of varbit **5078** (`arceuus_soulbearer_story`, varp **695**, bits 30-31):
  0 unread, 1 book read, 2 sent to the crypt, 3 complete.
- The Journey of Souls on the Arceuus Library's rotating shelf layout, its book interface text,
  Aretha, digging in the church crypt, the Key Master's repair and the recovery loop.
- The soul bearer: up to 1,000 charges, one ensouled head banked per charge.
- Digging is scoped to the crypt area rather than a single tile (Wiki: "dig anywhere").

## Runs

Newest first.

### 2026-11-29 · agent · claude-sonnet-5-5

- **Code:** the quest plugin as committed in `f3e5f4181`, run on its base (`28baaea26`, then
  `338157756` for the reward, recovery and relog checks).
- **Start:** fresh account placed in the Arceuus Library with `::tele` (the only teleport
  command during the miniquest).
- **Setup:** `::master`, a spade, a dusty key and runes for Falador Teleport. The inventory was
  cleared once on the way to drop the other library books.
- **Route:** shelves searched one at a time until one gave the book (about the 190th, on the
  middle floor); `travel_to` to Aretha and the church crypt; Falador Teleport to leave Kourend
  (`travel_to` found no route off the island); `travel_to` through Taverley Dungeon and the
  Cerberus cave to the Key Master.
- **Result:** 5078 went 0 → 1 on closing the book, 1 → 2 during Aretha and 2 → 3 at the repair,
  with no completion scroll. The post-quest talk and Listen matched the captured menus.
- **Reward checks** (placed with `::tele`, runes and heads supplied): charged 25, Fill banked
  three heads, Configure-Charges at 100 topped up from 22 to 27 with the shortfall message,
  Uncharge returned 27 of each rune, and charges and the stage survived a relog.
- **Recovery:** digging while holding a bearer was refused; after losing it, digging gave a new
  damaged one and Aretha played the damaged-bearer reminder.
- **Not checked:** the repair box and shelf animation in a real client, the destroy prompt,
  an ultimate ironman live (covered by `server/tests/soul-bearer.test.cjs`), and a Cerberus
  cave head count with players inside.

### 2026-10-31 - capture 1702 review fixes (source, focused test, live handlers)

Recording 1702 (revision 226) was used as the live reference. The stage order
(0 -> 1 on book close, 1 -> 2 during Aretha, 2 -> 3 at the repair) and the
Aretha/Key Master words matched. The book pagination is the recording's exact
`if_settext` lines for pages 1-18; the Wiki's live interface screenshots were
used only to confirm the heading colours.

Two timing differences were found in the review and fixed:

- Spread 2 (pages 3-4) now wraps as the capture sends it: `fetters of its
  flesh-temple, and` / `from the constraints of the` / `material world, the soul
  is at` / `last free.`
- The shelf now plays 832 on tick N and sends the inventory add and item box
  together on N+1, instead of adding the book on the search tick.

A live handler run on slot 25 confirmed the corrected behaviour:

- Bookshelf `Search` showed item box 19637 with `You find: / The Journey of
  Souls, by Aretha. / You take a copy.`; the quest stayed at stage 0.
- `Read` stayed at stage 0 while the book was open; closing it moved to stage 1
  and showed item box 19637 with the artefact hint.
- Aretha's dialogue stayed at stage 1 through `Yes please.` and moved to stage 2
  on the `Now, we buried the artefact...` line. Returning at stage 2 without the
  bearer still offered `I've been reading your book...`.
- Crypt `Dig` showed item box 19636 (`You have found the soul bearer.`).
- The Key Master repair showed item box 19634, advanced to stage 3, and produced
  no completion jingle, scroll or `Congratulations` chat line (`messages: []`).

### 2026-10-31 — focused live handler checks (not a full playthrough)

Account `bearqh` on slot 25. Quest stages were moved with `::quest bear your
soul <n>`, `::clearinv`/`::item` supplied or removed test items, and every move
used `::tele`; this is handler evidence, not a natural route.

- **Library:** `Bookshelf` object 28199 at (1620, 3814): `Search` added item
  19637 (Soul Journey). `Read` opened the book interface; closing it left the
  quest at stage 1 (varbit 5078 = 1).
- **Aretha:** nearest-spawn NPC 7042 at the Soul Altar. The menu offered
  "I've been reading your book..."; choosing it and then "Yes please." played
  the generated transcript and moved the quest to stage 2 (varbit 5078 = 2).
  *Pre-review timing; the capture-fix run above moved the stage on the following
  crypt-directions line.*
- **Crypt:** spade `Dig` at (1699, 3794, 0) added item 19636 (Damaged soul
  bearer); the helper's next step became "Go to Taverley Dungeon...".
- **Key Master:** NPC 12599 at (1311, 1251). `Talk-to` played
  `during-bear-your-soul`, showed the item box "The Key Master repairs your
  soul bearer.", replaced one 19636 with one 19634, and moved the quest to
  stage 3 (varbit 5078 = 3); `helperStatus` became `complete` and the contract
  agreed.
- **Not checked:** natural travel, full inventory at the hand-in, relog,
  post-quest Aretha dialogue, losing and reclaiming the bearer.

### 2026-10-31 — headless Quest Helper pre-flight (not a playthrough)

Stages were set with `::quest bear your soul <n>`; no route was walked. The
server was on this worktree's slot with the pinned bridge at `06da90f`.

| Saved stage | Wire / contract | Helper step |
| --- | --- | --- |
| 0 | varbit 5078 = 0; row 5 endstate 3, agrees | "Go to the Arceuus library and find The Soul journey book..." |
| 1 | varbit 5078 = 1; agrees | "Talk to Aretha at the Soul Altar." choices "I've been reading your book...", "Yes please."; NPC 7042 cache known |
| 2 | varbit 5078 = 2; agrees | "Go to the Arceuus church and dig for the Damaged soul bearer." |
| 2 + damaged bearer | varbit 5078 = 2; agrees | "Go to Taverley Dungeon..." ladder object 16680 cache known |
| 3 | varbit 5078 = 3; complete, agrees | `helperStatus: complete`, "Quest completed!" |

This confirms the stage order and the wire value Quest Helper reads. It does not
prove the book search, dialogue hand-offs or item swap in a live client; the
focused test covers those handlers.
