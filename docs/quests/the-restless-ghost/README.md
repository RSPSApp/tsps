---
quest: The Restless Ghost
key: the_restless_ghost
status: passed-with-issues
tested: 2026-12-02
tester: agent
model: claude-fable-5-2
commit: 67de211ecce1
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# The Restless Ghost

Two RSProx recordings cover the whole route: 105338 (rev 240, a combat level 3 account, with the
optional conversations, the lost amulet, the journal at every stage and the coffin afterwards) and
105419 (rev 241, a straight run). 105336 shows the coffin before the quest and 3171 after it. The
2026-12-02 playthrough matched their stage writes, messages, journal, scroll and rewards. Five
dialogue wordings wait on the dialogue dumper.

## Findings

Newest first.

- **open** Dialogue data, corrected in the dumper and not imported yet: the start menu shows
  "Yes" and a "Goodbye." fallback where live shows "Yes." and "No." (105338 tick 607, 105419 tick
  2325); Father Urhney's menu shows only "He's got a ghost haunting his graveyard." where live
  also offers "You mean he gets himself into lots of problems?" (105338 tick 774); his vow and
  the ghost's "Hurrah!" line differ by a few words; two options read "Ooh, THAT'S interesting."
  and "I don't know. I just wanted this house." where live has "Ooh..." and a comma.
- **open** No recording picks "No." at the start menu, takes the skull with a full inventory,
  confirms destroying the skull or shows when an open coffin closes by itself (still open after
  132 ticks in 105419, closed again within 533 in 105338). Those keep their present behaviour.
- **fixed** Searching the open coffin while carrying the skull did nothing useful; only using the
  skull on the coffin finished the quest. Live places the skull on Search (105338 tick 1570,
  105419 tick 2632).
- **fixed** Searching the open coffin before the ghost's story showed a box; live prints "You
  search the coffin and find some human remains." in chat (105336 tick 2469, 105338 tick 899).
  This follows the recordings over the Wiki transcript, which gives "There's a skeleton without a
  skull in here." for a search after opening the coffin with no stage condition; that box is kept
  from the ghost's story onwards. Raised in review of #7188 for a maintainer to accept or reverse.
- **fixed** Search, Close and using the skull acted during the four ticks the coffin takes to open,
  so a skull placed then let the opening's last tick unblock movement inside the release scene and
  raise a second ghost. Live ignores the click (105419: Search at tick 2477, coffin opened at 2473).
- **fixed** The ghost wandered up to two tiles. In its five recorded risings it never steps off
  3250,3195, up to its full 100 ticks.
- **fixed** The journal was our own wording; it is now live's at every stage (105338 ticks 645,
  860, 1094, 1269 and 1635), and the overview's start sentence reads "talking to Father Aereck in
  the chapel in Lumbridge." (tick 579).
- **fixed** The scroll's third line read "Amulet of ghostspeak"; live: "A Ghostspeak Amulet".
- **fixed** Closing the coffin was silent (live: sound 53), and a finished quest's coffin opened
  with the rising ghost's sound 1743 (3171 tick 389 has only sound 54).
- **fixed** The release scene left NPC menus and side tabs up; live hides and closes them for the
  scene (105419 ticks 2635 and 2654).
- **fixed** The skull skeleton did not attack in the 2026-10-25 community run
  ([#1257](https://github.com/RSPSApp/tsps/issues/1257)). On 2026-12-02 it stood up, walked to
  3119,9567 and attacked with animation 386 two ticks later, as in both recordings.

## Runs

### 2026-12-02 · agent · claude-fable-5-2

- **Start:** fresh account (combat 3, 0 quest points, varp 107 = 0, empty inventory), placed in
  Lumbridge church with `::tele` (the only teleport).
- **Route:** Father Aereck (low-combat warning, start, varp 107 = 1); the graveyard coffin opened
  at stage 1 (ghost rises after four ticks, search message, ghost talk without the amulet, close);
  `travel_to` Father Urhney's shack (amulet box, 107 = 2; journal read; amulet dropped and
  replaced through "I've lost the Amulet of Ghostspeak."); back to the graveyard wearing the
  amulet (story, 107 = 3 after the thankful line; search box); the Wizards' Tower by its doors and
  ladder (skull, 107 = 4, the skeleton attacks; re-search box, Inspect, the drop warning answered
  "No."); back to the still-open coffin and Search with the skull (release scene, 107 = 5).
- **Result:** 1 quest point, 1,125 Prayer XP (level 9), scroll lines "1 Quest Point", "1,125
  Prayer XP", "A Ghostspeak Amulet"; the amulet stays worn and the skull is gone. Afterwards the
  coffin shows the complete skeleton, closes and reopens with no ghost, Father Aereck thanks the
  player, and after a relog varp 107 = 5 and the journal ends on "QUEST COMPLETE!".
- **Not checked:** the release scene's camera, projectiles and fades on a rendered client (packet
  order is covered by the tests); using the skull on the coffin (tests only); killing the
  skeleton; the open findings above. `::infhp` was on while the skeleton attacked.

### 2026-11-02 — agent — Claude Opus 5.5

- **Skipped:** No rsprox database capture covers the quest route. No recording changes varp
  107; every hit (Father Aereck, Father Urhney, the ghostspeak amulet) is an account that
  logs in with varp 107 = 5 already. Not replayed.

### 2026-10-25 · community (thehardcorenoobs1234) · model not recorded

- **Source:** community report ([#1257](https://github.com/RSPSApp/tsps/issues/1257)); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Not checked:** Single account/run report; no full Quest Helper, recovery, multiplayer, dialogue, event or cutscene parity claim.
