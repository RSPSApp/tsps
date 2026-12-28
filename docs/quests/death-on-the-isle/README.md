---
quest: Death on the Isle
key: death_on_the_isle
status: passed-with-issues
tested: 2026-12-08
tester: agent
model: claude-opus-5-5
commit: 6f4fba8fae
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Death on the Isle

The earlier headless run checked rewards, repeat talks and a relog. The normal-world recordings
[F](https://rsprox.com/recordings/f56c6e47712843e9a9e87cd26aec2db0/) (310) and
[B](https://rsprox.com/recordings/38f9b57f0467402589c594a3266f8584/) (358) use revision 243.
See also the [Wiki](https://oldschool.runescape.wiki/w/Death_on_the_Isle).
rsprox.net 1695 (revision 226, world 367) is a normal-world recording too: the maintainers'
reviewer of #10898 confirmed it, with all 469 of its dialogue rows matching the table and 1 Agility
XP on each window squeeze (1695 ticks 5944 and 5961). Only its play (ticks 6945 to 7019) was decoded here. The earlier
reports about 1106 remain unverified; it is Leagues VI and supplies no normal-world evidence.
Search hit 2246 was also undecoded.
The historical run log below describes its original build.

## Dialogue and movement

- The first 475 speaker and text keys grew to 485. The prior comparison matched 484
  against F or B. The Fremennik reply is from 1695 alone. The two-row
  window reply uses animation 589 (F416/B3110). Five commas follow F2188, 2237, 2471,
  2487 and 2610. Unrecorded branches retain default heads.
- F369/395 and B3067/3088 give 1 Agility XP per squeeze with chat only. The wardrobe plays 9529 (F384/B3077). The statement remains through the fade (F431-435/B3125-3129). The handler serves fourteen transitions. Tests cover click holds and control release on all fourteen. On uninterrupted runs the arrest and final return continue through equipment refreshes. F1648-1652, F2640-2644 and B5533-5537 show fade-in one tick after the move.
- A displaced talk cannot spend an item or pay a reward through an old reply. Interruption policy (no public recording) cancels a displaced squeeze or fade and preserves a newer mount. Rock landings require stage 34 and stop for pending travel, relocation or another force.
  Cancellation after another feature opens a window is also a local choice.
- The existing completion fields include jingle 154 for 5869 ms (F2667/B5568).

## Villa, accusation and play

- Meeting, asking and questioning a guest and examining the body count at one line of the talk
  (F605-746, F1227-1406, F1675-1907).
- The Head Butler takes everything on the tick of the move (F568/B3275). The case file comes with the move to 1438,2940 (F1115). With a full pack it lies there (ours, no public recording).
- Adala's fight has her bar and the four watchers who step back (F1941-2016/B4800-4868). The hit that
  leaves her on 1 or 0 ends it, and "Stop!" comes three ticks later (2 to 1 at F2006, F2009; 9 to 1 at
  B4858, B4861). The watchers go back a tick after that (F2010/B4862).
  Song 810 plays from the first lit tick upstairs until she gives in (F1652-2009/B4497-4861).
- One of her hits that leaves the player on 10 or less loses the fight at once (ours, no public recording).
- The play needs Hutza's admission, the worn prop sword and a place on the stage. The sword and
  song 242 come together (F2494/B5380), and the song ends at "Bravo!" (F2607/B5497).
- Only the actor whose turn it is can be clicked. Naiatli's hits, state changes and lines come
  one tick after her opponent swings. Clodius changes state on the swing (F2557/B5452).
  The impact and his line, "I'm sorry... You'll have to fight alone.", come one tick later (F2558/B5453).
  Each hit empties the actor's bar: Naiatli's to 24, 10 and 2 of 30 (F2533, F2570, F2591; B5425, B5467, B5492),
  Clodius's to 5 (F2558/B5453). The cast run to their recorded tiles. Naiatli lets go of the player as
  she runs and faces west on each mark (F2539-2542, F2572-2575; B5432-5435, B5473-5476). She turns to the player when
  attacked (F2546, F2581; B5439, B5481), and lets go when the player walks off (F2593) or she falls (F2605/B5495).
  Clodius runs all the way to 1469,2937, struck or not, and faces south a tick later (1695 ticks 6976-6979; F2555-2558,
  B5450-5453). The player strikes at that tile. Hutza faces north and the audience east (F2494-2495/B5380-5381).
  Naiatli falls when her farewell is
  answered (F2605/B5494-5495). F2592 and F2597 are player move clicks. The player reaches
  1469,2937 at F2595 and returns to 1472,2932 at F2600. F2601 reopens the unanswered line.
  After Continue, a retry opens at applause without another fall or blow. During a locked strike or fall, click Hutza again after the cue to leave. A masked Clodius click preserves the play’s own applause (our choices, no public recording).
- Hutza avoids issuing a duplicate prop sword. Hutza looks in the pack, the hand and the Head Butler's stores, and
  gives a new one only when the player owns none anywhere.

## Open differences

- Beyond the recorded walk on the boards, recovery is inferred. The private cast is there again for a player who
  comes back, any guest upstairs goes on with the aftermath at 32-33, Hutza admits a player again,
  the play resumes from the saved turn, and there is no teleport
  off the boards while performing.
- Ours: Hutza takes the one prop sword from the pack, the hand or the Head Butler's stores. One in
  the bank, on the ground, in a grave or at Death's Office has to be fetched first, and a packed prop sword frees its own slot. A non-tray weapon needs a spare slot only when the prop does not free one. At closing, personal villa slots use the Butler's normal claim and retry. Legacy duplicates are not globally purged. The worn sword goes. Copies in the bank, on the ground, in a grave, in the Office or in held gear can remain. A pack copy is cleared only with a hold.
- A finished player whose villa slots were left over gets them back through the Head Butler's ordinary claim, which also takes a
  villa mask they wear or carry (ours). He hands the masks out again for free.
- After the last hit no recording sends anything more for the actors' bars: no refill, and no removal before the scene is left
  (F2643, B5536, 1695 tick 7019). How long a bar stays up is the client's own timing.
- The [prop sword Wiki page](https://oldschool.runescape.wiki/w/Prop_sword_(Death_on_the_Isle)) says the prop cannot be unequipped; here it can, and the play then waits. The exact
  edge of the performance is an inference. Naiatli falls on the tick of the answer (F2605) or one
  tick later (B5494-5495): the server acts on the tick it has the answer.
- A lost fighter or 150 ticks without a resolved hit cancels the fight without credit (our choice). After surrender the
  progress stays. A replacement window cancels villa entry. Close it and ask again. Only first entry requires both uniform pieces through the move. Returning from stage 14 needs neither.
- Pickpockets always succeed here. The observed failures do not establish a rate. 1695 is reported as a level 99 run without failures; that report was not rechecked.
- When the watchers call out in Adala's fight is a guess. No public recording loses the fight.
- Adala's fighting form goes on the tick of the last hit, live a tick later (F2007/B4859).
- The theatre stairs land on 1478,2926, live on 1478,2928, which our collision map blocks.
- Not sent: the second song (774) under 810, Adala's form 13824 already at "Murder!" (ours at the fight's first tick), and the combat-mode varps with the prop sword.
- The scenes use the world's own tiles in a private area; live uses an instance.
- The villa's cupboard door does not give its line ("'Cupboard, keep out!' Why does it say keep out?"). A guest questioned but not yet accused upstairs repeats the whole talk, and so do Patzi and Adala; the Wiki has a short accusation menu.
- The quest does not reproduce every busy (12393) change or the temporary varp 6230 transition at F369 (2949315 to 2949120 and back). Shared recent-quest updates still run.

## Runs

### 2026-12-08 · agent · claude-opus-5-5

- **Start:** fresh account with all skills 99, Children of the Sun complete, invulnerable, a bronze
  shortsword and iron platebody worn and 500 coins held. It was placed by Patzi at 1414,2936 with
  `::tele`; every later move was `travel_to` or a click.
- **Recordings:** local RSProx 1106 (revision 237, ticks 5949-6964) and 1695 (revision 226, ticks
  5884-7030), reported as full runs. 1695 is confirmed as a normal-world recording (above); 1106 is unverified. The seasonal run supplies no normal-world evidence. Instance tiles were mapped to world tiles by matching locs in the
  cache map.
- **Route:** Patzi (2, 4), the window and wardrobe (6), Patzi and Adala (8, 10), the Head Butler (12,
  14), the guests and Patzi (16), the cellar wine (18, 19) and the body (20, 21, 22), the clues, the
  guests and Hutza (24, 26), the four pickpockets, the evidence and Stradius (27, 28), the
  accusations and Adala's fight (30, 32), the departure (33, 34), the rocks (36), backstage (38, 40),
  Naiatli named (42), the stage fight (45, 49) and the wrap-up (50).
- **Found and fixed in the run:** the arrest-room door kept the player in the room; the duplicate Head
  Butler at the staff entrance; the evidence, body and backstage boxes shown as chat messages; the
  Costumer offering clue questions before the clues were found; the spectators not calling out or
  changing back (a transformed NPC reports its form's id).
- **Checked:** every fade landing, the tray removed at the arrest, the case file with no move, no
  duplicate actors upstairs or at the theatre, Adala yielding at 1 HP, the prop sword on stage, the
  exit at 1444,2934 with the gear back (shortsword and uniform worn, platebody and coins held).
  Thieving +40 from the pickpockets. Rewards: +10,000 Thieving, +7,500 Agility, +5,000 Crafting.
- **After:** Patzi's post-quest talk, the Head Butler's equipment menu (bird mask given), and a relog
  at stage 50 with the items kept.
- **Tests:** `server/tests/qh728-q016.test.cjs` (10/10) and
  `server/tests/p2p-varlamore-group-2-parity.test.cjs` (79/79).
- **Not checked:** visuals, audio and camera in a real client.

### 2026-11-03 — capture/source audit (1695 confirmed as a normal-world recording; digest and ticks not rechecked here)

- **Capture:** [RSProx 1695](https://rsprox.net/download/1695), revision 226.1, world 367,
  `rsprox-1695.bin` size 2,503,774, SHA-256
  `12A97E68C11480256C828A63B780A04CCDD676066D11F901046D8DD1192DFA80`.
  Start `RunClientScript` at tick 5882, line 95871; stage first set at tick 5884, line 95896.
  Completion message at tick 7030, line 124690. Relied on lines ~95870-124730.
- **Wire:** varbit 11210 `doti` in varp 4401 bits 0-6. Captured stages:
  `2, 4, 6, 8, 10, 12, 14, 15, 16, 18, 19, 20, 21, 22, 24, 26, 27, 28, 30, 32, 33, 34, 36, 38,
  40, 42, 45, 49, 50`.
- **Auxiliary bits at completion (capture):** met/pickpocket/investigated/questioned/clue flags
  all `1`, `adala_fight_outcome=1`, mask assignment `1`, final fight **6**, backstage clues and
  chats `1`, final-accusation intro `1`, accusations `0`.
- **Rewards observed by the fixture:** 2 quest points, 10,000 Thieving, 7,500 Agility and 5,000
  Crafting XP, no duplicate on repeat completion. The fixture's final-fight bit stayed 0 because
  the command path did not play the staged finale; the unit test covers the natural attribute=6
  login.
- **Not checked:** a full native playthrough, the villa/theatre scenes, Adala's real fight, the
  backstage clue chain, the staged finale, held-gear return, visuals and audio/jingle parity.
  The earlier live 0→50 run recorded in `docs/p2p-varlamore-group-2-parity.md` is not revalidated
  here.
- **Quest Helper:** bridge unavailable; pinned source
  `06da90f982518a093f2fe1c9cfac5547fa7053d3` uses `DOTI_FINAL_FIGHT >= 6` for the downed state.


## Owned bookshelf input follow-up · 2026-12-09

Issue #7571: the backstage shelves were already replaced for the player during stages 36–39,
with Search supplied by their active cache form. The browser correctly sends the placed
multiloc ID (`54734`), but owner-only object lookup accepted only the resolved form
(`54726` or `54727`). The click therefore stopped before routing or the quest handler.
Owner-only lookup now accepts either the visible placed object or its active form; a hidden
form, another player's object and a stale former form remain unavailable.

The two shelf placements, access masks, collision and quest Search handler are unchanged.
This repairs the bookshelf input boundary; it does not claim that all observations in #6291
have been reproduced or resolved. Cache revision 242 supplies the IDs and Search forms;
the expected packet ID is also the current browser scene/menu contract, rather than a new
quest-specific interaction rule.
