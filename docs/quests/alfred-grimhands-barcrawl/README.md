---
quest: Alfred Grimhand's Barcrawl
key: alfred-grimhands-barcrawl
status: passed-with-issues
tested: 2026-12-08
tester: agent
model: claude-opus-5-5
commit: 853ba10ad1e5
cache: osrs-243
start: fresh
travel: travel_to
---

# Alfred Grimhand's Barcrawl

Aligned to Bandit-HaxUnit's rsprox capture AlfredGrimhandsBarcrawl (revision 243, local; not on rsprox.net). It
runs from the guard's first talk (tick 38) through all ten bars, the card's Read, the hand-in (tick 1389) and the
first Agility course lap. The drinks themselves are covered in [docs/barcrawl-drinks.md](../../barcrawl-drinks.md).

## Facts from the capture

Ticks are the capture's.

- **varp 77**: 0, then 1 when the guard's box hands the card over (87). Each signature sets one bit from bit 3 in
  the card's order (Blue Moon Inn 3 ... Rusty Anchor Inn 12), on the tick the bar signs. The first Read with all
  ten signed sets bit 2 (8189, tick 1327). The hand-in sets it to 2 (1389). varbit 13714 goes 0, 1 (87), 2 (1389).
- **The guard (5227)** is a multinpc. Its default (7285) shows at 0, 1 and every bitmask; 7724 (post-crawl) shows
  only at 2. Every guard line's chathead is 7724, before and after the crawl.
- **Read** fills messagescroll (220) with fifteen lines, runs script 2524 and sets busy (varbit 12393) until it
  closes (98-101). With all ten signed, the Read is refused with the too-drunk game message instead (1327, 1332).
- **Hand-in**: one continue of the player's "I tink..." line removes the card, sets varp 77 to 2 and varbit 13714
  to 2, and shows the card in the box. "Yes please" sets auto_smash_vials (5668) to 1, with no game message
  (1402). There is no completion scroll and no jingle.
- **Journal** (285, 1000, 1336): the five opening lines are struck through. Each bar follows, struck through once
  drunk ("I drank ... at ...") or as "I must visit the <bar>." with the bar highlighted. Once all ten are signed,
  "I got quite drunk." is added.
- **Bar talks**: each bar's head, expression and lines, and the drink's lines, ticks and chat types.
  `server/tests/alfred-grimhands-barcrawl-capture.test.cjs` asserts them in the capture's order.

- **Journal wording where the Wiki differs:** the Dead Man's Chest lines follow the capture's `questjournal:qj8`,
  "I must visit the Dead Man's Chest." (tick 285) and "I drank the old Supergrog at the Dead Man's Chest." (tick
  1000). The Wiki's journal transcript has "Dead Man's Bar" and "I drank the Supergrog at the Dead Man's Chest."
  The recorded text is kept because it is first-hand evidence of the exact message, and the same Wiki page has
  plain typos elsewhere ("Blurberr's Bar", "the a Fire Toad Blast"). The same goes for Blurberry's "I drank a Fire
  Toad Blast at Blurberry's Bar." (tick 1336). This needs a maintainer's acceptance on PR #7528.

## Not from the capture

- The completed journal's "QUEST COMPLETE!" and Blue Moon's unvisited line come from the Wiki's
  [journal transcript](https://oldschool.runescape.wiki/w/Transcript:Alfred_Grimhand%27s_Barcrawl/Journal).
- The post-crawl vial talk, lost-card restart, full inventory, card on a bartender and bars' declines come from the
  Wiki transcripts named in barcrawl-drinks.md.
- It is not shown whether the hand-in needs the too-drunk Read first, because the capture read the card before
  handing it in. Here, all ten signatures are enough.
- Live plays `human_hit_2`/`human_hit_4` with the drink hits (278, 499, 975, 1223). Our engine plays no player hurt
  sound for any damage.

## Findings

- **open** The Blue Moon bartender's menu reads "Do you know where I can get some good equipment" without the "?"
  live shows. The text comes from the generated dialogue, so the fix belongs in osrsreboxed-db.
- **open** The outpost gate opens one tick later than live: two ticks after the player reaches the gate tile
  instead of one. This is the shared walk-over gate timing in Doors.plugin.js.
- **fixed** The outpost gate stayed open and left the player outside; a Barbarian walked in through it. It is now
  a pass-through gate built from the capture (ticks 1483-1486 in, 1611-1613 out).

## Runs

### 2026-12-08 · agent · claude-opus-5-5

- **Start:** fresh account given 300 coins and 10 lobsters, placed at the guard with `::tele` (the only teleport).
- **Route:** guard (all three openings), card Read, then the ten bars in this order: Blurberry, Forester's, Flying
  Horse, Dragon, Dead Man's Chest, Karamja, Rusty Anchor, Rising Sun, Blue Moon, Jolly Boar. Travel used
  `travel_to` with walks skipped and real ships/doors. Then the hand-in, the gate, the vial talk and the journal.
- **Result:**
  - Every drink line and signing tick matched the capture, and varp 77 rose bit by bit to 8189 after the
    too-drunk Read, then went to 2.
  - The hand-in set varbit 13714 and 14162; "Yes" set 5668.
  - The Read scroll showed the bars in red and then green.
  - The Rising Sun clip swayed and settled with the player visible.
  - All of it survived a relog.
- **Not checked:** full inventory, lost card and no-coins recovery in game (tests only); the chathead
  expressions by eye; the Quest Helper overlay.
