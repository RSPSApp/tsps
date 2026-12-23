---
quest: Priest in Peril
key: priest_in_peril
status: passed-with-issues
tested: 2026-11-01
tester: agent
model: claude-opus-5-5
commit: 2b3988c563db
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Priest in Peril

A fresh account completed the quest by the Quest Helper route, watched in a client. The
mausoleum half (monuments, key swap, well, cell gate, blessing, coffin) did not exist before
this run and was added from the Wiki transcripts. Varp 302 now carries live OSRS's values,
and the run checked them after every step. Follow-up runs on fresh accounts checked the
before-quest rules, the gate, the guardian and the fixes made after the first run. What stays
open is outside the quest's code or has no source to settle it. The 2026-11-06 entry under
Runs is a focused check of unmerged changes, not a quest run, so the status block above still
records the 2026-11-01 run; the quest needs a whole run on the merged code.

## Findings

Newest first.

- **fixed (live capture, 2026-12-23)** Handing in the essence and the completion, against rsprox.com recordings on normal
  worlds (ff298b272aa3422bacb43862f3a02bec, e68afb9808ff4aff87ca11799ccae242, f1af1a4548214cc99975ccd2dddb7d5f,
  e17eda3ce5a24aaea111ee7aba5d8353, fe1eb0e6708f4afc83d109e92ec258de, cd06b7e1b28f4a0b89f455018a1cbbd6: 8 November to 6
  December):
  - Varp 302 is 59 with the last essence and 60 on completion (ff298b27 ticks 19989 and 20010, e68afb98 1565 and 1599,
    f1af1a45 1855 and 1884, fe1eb0e6 2151 and 2174, cd06b7e1 2184 and 2204, e17eda3c 10304 and 10339). The two older recordings,
    b63de824bdba4e69aa92d65753388aa8 (16 October, tick 1983) and 2026-11-02 (tick 13457), have 60 with the last essence:
    live changed in between, so this follows the newer six.
  - The essence box comes straight after the player's words; the Wiki's "Quickly, give them to me!" is in no recording. A
    batch after the first is "some more essence" also when it is not the last (f1af1a45 tick 1245, b63de824 tick 1434).
  - Essence used on Drezel is handed in at once (e68afb98 tick 1114, b63de824 tick 1437).
  - The completion scroll opens with the completion, with live's four lines, jingle 153 and the dagger at 76,128, and the
    talk goes on when it is closed (fe1eb0e6 ticks 2174 to 2176, f1af1a45 1884 to 1891). It used to wait for the whole
    talk to end. The level-up comes after the talk (cd06b7e1 tick 2277).
  - The last question is "Is there anything else I can do to help you out?" (cd06b7e1 tick 2268, f1af1a45 tick 1989).
    What it leads to is in no public recording read, so it still ends the talk.
  - Live's completion tick has more, shared by every quest and not sent here (fe1eb0e6 2174, f1af1a45 1884, cd06b7e1 2204,
    e17eda3c 10339, ff298b27 20010): the silence track (147) before the jingle, clientscripts 5931 `[4499, 0]` and 4871
    `[0]`, the recent-quest varps 6230 to 6239, the rating prompt (interface 983) and a full refill of the run energy
    (cd06b7e1: 5563 at 2203, 10000 at 2204).

  **Ours:** closing the scroll by walking off, a teleport or death leaves the rest of the talk for the next click on
  Drezel, where f1af1a45 (tick 1894) also picks it up. Using the very last essence on him is inferred from the others.
  Covered by `tests/priest-in-peril-hand-in.test.cjs`.
- **fixed** The Temple Guardian refused bows and melee when the player had a remembered autocast
  spell but no staff equipped (`Autocasting.isActive` false). `GuardianRoomArea.canAttack` read
  `Combat.getSelectedSpell()`, which still returns the remembered default spell, and answered
  "Your spells do not seem to affect it.". It now refuses only an actual Magic attack (the
  resolved combat method is Magic, or there is a hand cast or active staff autocast), as the Wiki
  and transcript make the guardian immune to Magic alone. Covered by
  `tests/priest-in-peril-guardian.test.cjs`. The large door's cache action is `Open` (object
  3490) and the Wiki has the player attempt to open the door; the cache has no `Knock` option,
  so none was added. rsprox.net has only #365 (rev 231, 23 June 2025) and #4288 (rev 239,
  30 June 2026) for object 3490, with no later public recording of this door or fight.
- **fixed (live capture)** Five gaps against rev 241 recording 2026-11-02 (rsprox captures), found
  while comparing with another server's Priest in Peril:
  - The iron key stayed in the inventory after unlocking the cell. Live uses it up: tick 11429
    clears its slot along with "You use the key to unlock the cell gate." and synth 2419.
  - Drezel's blessings showed nothing. Live plays heal_casting (84) on the player at height
    120, Drezel's human_castentangle (710) and synth 166. That happens for the water (tick 11453)
    and for the player (tick 13629).
  - Filling a bucket at the well now plays human_pickuptable (832) and synth 2615 (tick 11068).
  - Blessed water on the coffin now plays throw_bucketofwater (1077), and
    priestperil_coffin_spell (272) on 3413,3486,2 and 3413,3487,2 with delay 34. It also plays
    synth 1733 with delay 30 (tick 11568).
  - (Superseded on 2026-12-23, above: live now sends 59 with the last essence.) Varp 302 went
    straight to 61, and the hand-in capped at 59. Live climbs to 60 with the
    last essence (tick 13457), stays at 60 through "Quest complete!", and goes to 61 when
    Drezel's "Drezel blesses you..." message plays later in the same conversation (tick 13629).
    The gap after completion is kept in `priest-in-peril:awaiting-blessing`. Saves completed
    before this have no such flag and stay at 61.
    **Ours:** someone who walks off in that gap gets the final conversation back from the step
    after "Quest complete!" when they next talk to the mausoleum Drezel. The Holy barrier still
    opens on completion, which is not captured.
  - A lost Wolfbane could not be had back. Drezel's post-quest page (Transcript:Drezel) starts
    with "If the player has lost their wolfbane dagger:", but once the quest is done Nature
    Spirit's variants answer his Talk-to, so that page never played. **Ours (entry point):**
    with the dagger lost, the Talk-to now plays his page. Its lost-dagger branch is answered
    from the inventory, equipment and banks (both Wolfbane ids), along with its inventory-full
    pair, and its "receive" step gives one dagger back.
  - (On a fresh account the Prayer level-up box used to end the conversation at "Quest complete!"; since 2026-12-23, above,
    it waits for the end of the talk.)
  Covered by `tests/priest-in-peril.test.cjs`; checked in game on a headless account, worktree
  slot 40. That covered the well, the unlock (key gone, varp 6), the water blessing, the coffin
  (both 272 graphics, varp 7), the hand-in (60, then 61 after talking again), a relog at 61,
  and getting a dropped Wolfbane back.

- **fixed (live capture, 2026-12-23)** The quest's message lines were chat lines; live shows them in boxes, some with a
  sound that was missing. rsprox.com recordings b63de824bdba4e69aa92d65753388aa8 (b63d), ff298b272aa3422bacb43862f3a02bec
  (ff29), cd06b7e1b28f4a0b89f455018a1cbbd6 (cd06) and fe1eb0e6708f4afc83d109e92ec258de (fe1e), normal worlds:

  | Line | Box | Sound | Where |
  | --- | --- | --- | --- |
  | "You knock at the door..." | plain | 1735 | b63d 473 and 591, ff29 17665, cd06 476, fe1e 470 |
  | "You hear someone moving around..." | plain | | b63d 487, ff29 17678, cd06 495, fe1e 491 |
  | "The gate is securely locked." | plain | 2402 | b63d 566 |
  | The golden key on the cell gate | golden key | 2402 | b63d 1047 |
  | "You use the key to unlock the cell gate." | iron key | 2419 | b63d 1265, ff29 18724, cd06 1211, fe1e 1241 |
  | Looking down the well | plain | | b63d 1187 and 1190 |
  | "You fill the bucket from the well." | murky water | 2615 | b63d 1188, ff29 18423, cd06 1117, fe1e 1144 |
  | "Drezel inspects the water..." | blessed water | 166 | b63d 1278, ff29 18740, cd06 1230, fe1e 1262 |
  | "You pour the blessed water over the coffin..." | blessed water | 1733 | b63d 1286, ff29 18759, cd06 1249, fe1e 1281 |
  | "You give Drezel some essence." | pure essence | | b63d 1422, ff29 19546, cd06 1799, fe1e 1794 |
  | "Drezel blesses you..." | plain | 166 | b63d 2019, ff29 22438, cd06 2261, fe1e 2205 |

  The water is also poured two ticks after the last step to the coffin (b63d 1284 to 1286, ff29 18757 to 18759, cd06 1247
  to 1249, fe1e 1279 to 1281) instead of one. Six varbits of the quest's own, all in varp 5662, are sent on the
  ticks they move and again on login; no NPC or loc in the cache reads them. Three move with these boxes: 15616 is 1 from the golden key on the cell gate (b63d 1047), 15618 from
  Drezel's prayer (b63d 1278, ff29 18740, cd06 1230, fe1e 1262), and 15614 is 1 from the King's warning, 2 from meeting
  Drezel and 1 again from the cell unlocked (b63d 658, 977 and 1265, ff29 18037, 18601 and 18724, cd06 701, 984 and 1211,
  fe1e 695, 1010 and 1241). Three move once each and stay: 15613 with "Okay... I guess I'd better go and let the King know."
  to the voices after the dog (b63d 598, the only recording read with that talk), 16799 with the last essence (ff29 19989, cd06
  2184, fe1e 2151, e68afb9808ff4aff87ca11799ccae242 1565, f1af1a4548214cc99975ccd2dddb7d5f 1855,
  e17eda3ce5a24aaea111ee7aba5d8353 10304; b63d, older, does not have it) and 15617 with "For now though, please take this
  dagger..." (ff29 20003, cd06 2199, fe1e 2168, e68a 1591, f1af 1876, e17e 10331; b63d 2002, on another line). A completed
  save from before this has the last two at 1 and 15613 at 0 (ours). **Inferred:** 15614 is also 2 for a player who meets Drezel without a key; a player already standing there pours at once; the knock
  before the quest and the one before the dog is dead look and sound as the recorded knocks; "Doesn't seem like anyone's
  home." is a plain box; the cell gate says it is locked as the mausoleum's does; rune essence shows itself. Covered by
  `tests/priest-in-peril-boxes.test.cjs`.
- **fixed (live capture, issue 4130)** The temple's large doors and Drezel's cell gate teleported
  the player across. Live opens them like doors (rev 241 recording 2026-11-02 ticks 10840-10847 in
  and 10980-10982 out; for the cell, recording 2026-10-17 ticks 1311-1317 and rsprox.net #365):
  `inviswall`
  (38848) goes on the doorway tile(s), the open leaves (3491/3492 east of the large doors, 3464
  east of the cell gate) on the tiles beyond, sound 62 (doors) or 71 (gate), the player walks one
  tile across in the same tick and the closed locs are back two ticks later. Both are now Doors
  `PASS_THROUGH_GATES`; the quest still decides who may open the large doors. The locked cell gate's
  Open is how the player talks to Drezel (tick 11162-11168: "Hello." and his first line, no Talk-to),
  so it now plays Drezel's conversation for the stage. With the iron key held, Open unlocks it with
  sound 2419 and the player stays outside (2026-11-02 tick 11429). Using the iron key on the unlocked gate opens
  it like Open (ours: not captured). The issue asked for a "Talk-through" option; the rev 242 cache's
  only option on the gate is Open, and live talks through it. Covered by
  `tests/priest-in-peril-doors.test.cjs`; checked in-game on a headless account (both doors, the
  meeting, the unlock and the cell both ways).
- **fixed (live capture)** The temple's Monks of Zamorak only punched. Two rev 241 RSProx
  recordings (2026-10-17 and 2026-11-02) show them casting too: 3484 Weaken and Curse, 3485
  Weaken and Confuse, 3486 Fire Bolt (a small sample: 3, 5 and 2 casts), with casts
  11426/11424/11428 or 9144, projectiles 106/103/109/127 launched at cycle 44/61/51/51, cast
  graphics at height 92 and impacts at 124. Every cast was from the next tile: Weaken's
  projectile ends at cycle 60 and lands 2 ticks after the cast, Confuse, Curse and Fire Bolt end
  at 90 and land after 3. A splash and a landed Weaken/Confuse/Curse show no hitsplat. A landed
  one says "You feel weakened." and drains 5% plus 1 (strength 63 to 59 and 28 to 26, attack 27
  to 25, defence 1 to 0; rounding 5% up fits the same numbers). The quest registers a combat
  method for the six monk ids that mixes punches and these casts, with all of the above. Fire
  Bolt hits up to 5, the Monk of Zamorak (Paterdomus) infobox's max hit (one captured hit, 4).
  **Not from the captures:** the cast share is the captured share of swings (3 of 26, 5 of 20,
  2 of 4), a small sample, not a measured rate; a monk picks evenly between its two spells; an
  already lowered skill is left alone, as the standard curses do (every captured drain started
  from a full level). Only Weaken landing was seen in a headless run (on the first version of
  this change); the timing, splat and Fire Bolt changes are unit-tested only.
- **fixed (live capture, 2026-12-23)** The temple's monks, against eight rsprox.com recordings on normal worlds
  (b63de824bdba4e69aa92d65753388aa8, 3fcb0403010546d3b54fd899e04a13cc, ff298b272aa3422bacb43862f3a02bec,
  fa1a85db5eac42f38cefcc2750ca4b91, 6128eda81d784b418a1c97bb20e92d65, e17eda3ce5a24aaea111ee7aba5d8353,
  cd06b7e1b28f4a0b89f455018a1cbbd6, fe1eb0e6708f4afc83d109e92ec258de), which agree:
  - The ground floor has two 3484, two 3485 and one hooded 3486, the first floor three 3484 and two 3485. Ours had three
    hooded monks. The Wiki says all but one were removed on 30 June 2026.
  - The hooded monk is gone for a player who has had his key: varbit 15615 is 1 on the tick of the drop (b63de824 919,
    3fcb0403 10948, ff298b27 18275, fa1a85db 20572, 6128eda8 1181, e17eda3c 8358, cd06b7e1 862, fe1eb0e6 889), which hides
    3486 in the cache, and none of the eight shows him again.
  - All three monks cast Weaken, Confuse and Curse, and the hooded one also Fire Bolt: counted per id, 3484 cast 13 of 76
    swings, 3485 11 of 64 and 3486 7 of 11. New since the entry above: 3484 Confuse (ff298b27 18224), 3485 Curse (e17eda3c
    8306), 3486 Curse (ff298b27 18270), Weaken (cd06b7e1 856) and Confuse (6128eda8 1176).

  The Wiki (Monk of Zamorak (Paterdomus)): "After killing the level 30 hooded monk for the golden key, he will not respawn
  unless the player loses the key." So a save from before this that holds the golden or the iron key, carried or banked,
  counts him as gone from its first login, and so does one with the cell already unlocked. **Ours:** which of the spawn
  tiles has which monk follows the order of the recordings' NPC indexes; a player who has lost both keys finds him again on
  logging in or at the temple door, as no public recording read shows where or when he is back; and he never drops a key for
  a player who has one.
  Covered by `tests/priest-in-peril-monks.test.cjs`.
- **fixed (live capture)** The hooded monk's golden-key drop tells the killer
  "Untradeable drop: Golden key", as live does.
- **checked, unchanged (live capture)** Varp 302 (1-8, 10, 11-60, 61), the knock, trapdoor,
  key swap, well, cell gate, coffin, essence hand-ins and closing dialogue match both
  recordings. "Mysterious Voice 2" and "Drevil" come from the Wiki transcript's own speakers.
- **fixed (live capture)** Mausoleum gates 3444 and 3445 now swing in the inactive leaf 3446
  on the tile beyond (3405,9894 and 3432,9897), let the player through and are back two ticks
  later with sound 69 on opening, as in both recordings (2026-10-17 tick 1117, 2026-11-02 ticks
  11016, 11664 and 11708-11710). The quest's golden-key rule still runs first and keeps the
  first gate shut without the key. Covered by `tests/wooden-gate.test.cjs`. Checked in-game from
  the monument side for 3444 only, before the blocker below was added.
- **fixed (live capture)** While a mausoleum gate stands open, live replaces the gate leaf with
  `inviswall` (38848) on the gate tile, yet the opener crosses with an ordinary walk (no
  exactmove in either recording). Doors now does the same: the blocker goes up with the leaf, and
  the opener's one step walks over it (the movement ignore-clipping flag, held until they are
  across and never past two ticks). Nobody else can walk through behind them; without the
  blocker, a player with no golden key could follow someone through the first gate. Unit-tested
  against the real map collision; not seen in-game.
- **fixed (live capture)** The two voices behind the temple door now wear the monks' chat heads
  the recording shows: "Mysterious Voice" 3484, "Mysterious Voice 2" 3486 (the plugin used one
  head, 12240, for both). Unit-tested; the head itself was not seen in a client.
- **fixed (live capture, 2026-12-23)** Chat heads: 137 of the quest's lines carry the animation live sends with them,
  where nearly every line had the default (589, right for 10 of them). Ten rsprox.com recordings on normal worlds were read:
  b63de824bdba4e69aa92d65753388aa8, 3fcb0403010546d3b54fd899e04a13cc, ff298b272aa3422bacb43862f3a02bec,
  fa1a85db5eac42f38cefcc2750ca4b91, 6128eda81d784b418a1c97bb20e92d65, e68afb9808ff4aff87ca11799ccae242,
  f1af1a4548214cc99975ccd2dddb7d5f, e17eda3ce5a24aaea111ee7aba5d8353, cd06b7e1b28f4a0b89f455018a1cbbd6 and
  fe1eb0e6708f4afc83d109e92ec258de. They agree on every line but two. "You have news of Drezel for me?" is 588 and "Well, I
  went to the temple and spoke to... Drezel. ..." 589 in the two oldest (b63de824 tick 643, 16 October; 3fcb0403 tick
  10582, 2 November), 554 and 576 in the six since (ff298b27 18003, fa1a85db 20253, 6128eda8 844, e17eda3c 8038, cd06b7e1
  665, fe1eb0e6 657): live updated the quest between 2 and 8 November, so the newer ones are used. Two rsprox.net
  recordings (normal worlds, varp 302 at 61) add what follows the quest: "Not really." to the King is 588 (3220, revision
  232, ticks 9195-9198), and the lost dagger has -1, 590, 588 and 588, or -1 and 589 with a full inventory (365, revision
  231, ticks 4930-4933 and 4810-4812). There the player asks once and "It's a family heirloom after all!" is a box of its
  own; ours now does the same. Both are older than live's rewrite of 30 June 2026; our words there are the same.
  Every line without a recorded head was searched on both sites. Lines none of them
  shows keep the default. A recorded line repeated in a talk none of them shows gets its head there too: inferred.
  Covered by `tests/priest-in-peril-chat-heads.test.cjs`.
- **checked, no change (travel_to)** `travel_to` climbs the temple's stairs: it finds the real
  stairs by name (61189 up at 3417,3492 landing 3416,3493,1; 61190 at the south stairs landing
  3416,3484,1; the click note says the data's id 16671 differs). The captured landings match.
  `transports.json` is generated from Shortest Path and stays unedited.

- **fixed (bounded inference)** During the quest, monument Study now opens the cache's
  quest-specific `priestperil_gravemonument` window (group 272, title "Grave Monument") and
  writes the existing inscription to 272:7, instead of the 229 messagebox. The emblem on
  272:8 is set with the canonical item through IF_SETITEM (golden souvenir; iron key for the
  key monument), so it uses the item's own mesh and cache camera. The cache supplies the
  window, text target, item target and close path (scripts 227/228/29 and the global IF_CLOSE
  close); no raw model id, camera, animation or timing is invented. The after-quest Study
  text and the Take-from refusal stay in the 229 messagebox, matching primary capture #365.
  It was a cache and user-report inference then; recordings read on 2026-12-23 confirm the window, the words and the
  emblems (see the key monument below). References #2207.
- **fixed** The temple's large doors stayed open after a quester used them (Doors keeps
  them open), so a player who hadn't started the quest could walk in. Live swings them shut
  two ticks later (rsprox.net #365). The quest walked the player through instead: from stage 30, or
  from inside at any stage. Fixed in #1817; the walk-through became a teleport, replaced for
  issue 4130 (above).
- **fixed (live capture, 2026-12-23)** The dog is fought in a copy of the mausoleum of the player's own. Once the player has
  agreed to deal with it, the climb down the north trapdoor lands in the copy, where a guardian has just been made at
  3405,9900: rsprox.com recordings b63de824bdba4e69aa92d65753388aa8 tick 522, ff298b272aa3422bacb43862f3a02bec 17755,
  fa1a85db5eac42f38cefcc2750ca4b91 19932, 6128eda81d784b418a1c97bb20e92d65 624, e17eda3ce5a24aaea111ee7aba5d8353 7847,
  cd06b7e1b28f4a0b89f455018a1cbbd6 587 and fe1eb0e6708f4afc83d109e92ec258de 578, normal worlds; the Wiki has it from 19
  January 2017. It used to be the guardian everyone shares. There is no climb message on that climb; on any other it is a
  spam line (b63de824 1106, cd06b7e1 1042). The quest moves on two ticks after the dog dies, and nobody speaks: the Wiki's
  "There we go, one dead dog..." is in none of the seven.
  The copy's gate stays shut with its box and sound (b63de824 566) and its ladder goes up
  to the yard (b63de824 575 to 577, cd06b7e1 611 to 613). These ticks also show, and this does not send, `busy` (varbit
  12393) during the climb up (b63de824 576), and clientscript 7191 (`loottracker_register_source_npc`) as varp 302 moves
  (ff298b27 17903, fa1a85db 20180, 6128eda8 766, cd06b7e1 604, fe1eb0e6 592). **Ours:** a player who has started the quest
  but not agreed yet still climbs down to the shared mausoleum; a logout in the copy is saved in the yard, and a death
  there leaves the grave in the yard. Covered by `tests/priest-in-peril-dog-fight.test.cjs`.
- **fixed** The guardian could be attacked before the quest and was not immune to magic.
  An Area over the ladder room refuses both with the transcript's "You have no reason to do
  that!" and "Your spells do not seem to affect it.". Fixed in #1817.
- **fixed** The mausoleum's first gate (3444) opened for anyone. It is now "securely locked"
  until the golden key opens it once (Wiki, Golden key); the monument side and every stage
  from the unlocked cell on open freely. Using the golden key on the key monument with an
  iron key held or banked gives "You have already swapped the golden key for the iron key.".
  Fixed in #1817.
- **fixed** Both mausoleum trapdoors climbed straight down on Open, and the church one
  (3432) landed at 3422,9885. The quest no longer claims them: LocTeleports plays the
  captured Open/Close swaps (`loc-swaps.json`), the church Climb-down to 3440,9887 and the
  mausoleum ladder. The quest keeps only the open north trapdoor's (1581) Climb-down,
  which the capture sync left to it ("You climb down through the trapdoor...", 3405,9906;
  rsprox.net #365, #4288). The captures show no confirmation prompt; Quest Helper's "Yes."
  is out of date. Fixed in #1817.
- **fixed (live capture, 2026-12-23)** What the talks say and when they count, against rsprox.com recordings on normal
  worlds: b63de824bdba4e69aa92d65753388aa8 (b63d, 16 October), ff298b272aa3422bacb43862f3a02bec (ff29, 8 November),
  fa1a85db5eac42f38cefcc2750ca4b91 (fa1a), 6128eda81d784b418a1c97bb20e92d65 (6128) and e68afb9808ff4aff87ca11799ccae242
  (e68a, all 18 November), e17eda3ce5a24aaea111ee7aba5d8353 (e17e, 3 December),
  cd06b7e1b28f4a0b89f455018a1cbbd6 (cd06) and fe1eb0e6708f4afc83d109e92ec258de (fe1e, both 6 December).
  - Varp 302 moves as a line is shown, not as the talk starts, so a talk broken off before it is told again: 4 with "Now
    you get back there..." (b63d 658, ff29 18037, fa1a 20322, e17e 8088, cd06 701, fe1e 695), 5 with "Right. So..." (b63d
    977, ff29 18601, fa1a 21032, cd06 984, fe1e 1010), 8 with "...Now, meet me down in the mausoleum..." (b63d 1293, ff29
    18769, fa1a 21245, cd06 1274, fe1e 1300), 10 with "Exactly. If you could bring me fifty essence..." (b63d 1413, ff29
    19003, cd06 1433, fe1e 1467).
  - A player who meets Drezel with the golden or iron key says so, and Drezel's plan is shorter (b63d 965-977, ff29
    18551-18601, fa1a 20946-21032, cd06 935-984, 6128 1575-1634, e17e 8654-8720, fe1e
    958-1010). Its last line is "Right. So I need to unlock your cell..." in the newer six; the two older recordings, b63d
    (977) and 3fcb0403010546d3b54fd899e04a13cc (2 November, 11296), have "Right. So, I need to find the key..." although the
    player had it. "What do we do?" is said aloud.
  - In the mausoleum Drezel knows the guardian is dead in all six recordings since 8 November that have this talk (ff29
    18935-18959, 6128 1991-1998, e68a 153-166, e17e 9017-9029, cd06 1389-1397, fe1e 1418-1429). b63d (1402-1404) and
    3fcb0403 (11715-11727) have the Wiki's words: live changed between 2 and 8 November, and this follows the newer six.
  - "Well, it was a bit suspicious, but you told me to help Drezel!" (every recording with this talk, e.g. cd06 679).
    None of them had spoken to the King between the voice and the dog. The Wiki's "I tried to tell you it was a bit
    suspicious..." is kept for a player who had (inferred).
  - Drezel's talk at the unlocked cell starts again with "The key fit the lock!" (b63d 1274).

  **Inferred:** a player without a key says "What do we do?" as well; the rest of that meeting is the Wiki's. Covered by
  `tests/priest-in-peril-talks.test.cjs`.
- **fixed** Varp 302 moved to 2 when the Mysterious Voice conversation started, so turning
  the voice away also counted as agreeing. It now moves once the player continues past "Then please, deal
  with that dog for me.". Fixed in #1817.
- **fixed** Drezel skipped his "It's as I feared..." lines on the first blessing: the
  blessing was marked done at the message just before the "First time blessing water"
  condition. Fixed in #1817 (replayed in the second follow-up).
- **fixed** No golden key: the plugin's grant was removed, and the generated
  `monk_of_zamorak_paterdomus` row is a 1/1 tertiary with no quest condition, which NpcDrops
  skips. The hooded level 30 monk (3486/16273) now drops it on the ground from the King's
  warning until the coffin is sealed. Fixed in #1817.
- **fixed** The mausoleum half was missing, so the quest could only be finished through a
  Drezel shortcut. Monuments had no Study/Take-from/item use, there was no golden-to-iron
  key swap, the well, cell gate and coffin had no handlers, and talking to Drezel with the
  golden key handed out blessed water. Reported in #1811 ("No monument contains a key"). Fixed in #1817.
- **fixed** Varp 302 was sent as 3/3/4/5/8/61 for the plugin's 10-60 stages, so the world
  Temple Guardian (3487, shown at 0-2) was hidden and a private copy was spawned. The wire
  now follows Quest Helper: 1, 2, 3, 4, 5, 6, 7, 8, 10-59 (60 minus the essence still owed),
  61. Old saves keep their meaning (an old 50 maps to 8). Fixed in #1817.
- **fixed** Any monk kill put a golden key in the inventory, and an unreachable monk
  "Talk-to" hook handed one out. Removed in #1817.
- **fixed (live capture, 2026-12-23)** The iron key is not on the same monument for everyone. The seven items always
  follow each other in the same order around the monuments' ids, 3493 to 3499 (key, tinderbox, candle, pot, hammer,
  feather, needle), and the player's own arrangement says where the key is: north-west in rsprox.com recording
  b63de824bdba4e69aa92d65753388aa8 (all seven studied, ticks 1137 to 1171; swap at tick 1180) and
  3fcb0403010546d3b54fd899e04a13cc (ticks 11053 to 11060), east in
  ff298b272aa3422bacb43862f3a02bec (ticks 18376 to 18415) and cd06b7e1b28f4a0b89f455018a1cbbd6 (tick 1107), south-east in
  fe1eb0e6708f4afc83d109e92ec258de (tick 1130), south in fa1a85db5eac42f38cefcc2750ca4b91 (six studied, ticks 20674 to
  20791; swap at tick 20800) and 6128eda81d784b418a1c97bb20e92d65 (five studied, ticks 1286 to 1381; swap at tick 1390),
  west in e17eda3ce5a24aaea111ee7aba5d8353 (six studied, ticks 8448 to 8501;
  swap at tick 8508). That is also why the Wiki's pages disagree: the arrangement of its golden
  item pages, key north-east, fits the same order. **Ours:** the place is drawn, all seven alike, the first time a
  monument is used in the quest, and saved; when live draws it is not known. Study opens its window with live's line
  breaks and emblem zoom (250), and Study, Take-from and every item used on a monument act two ticks after the last step,
  or at once for a player standing there. The swap plays 538 and sound 2582 and says "You swap the golden key for the iron
  key."; on another monument the key gives "Nothing interesting happens.". Take-from and items other than the golden key
  are in no public recording read, and follow the same timing by inference. Covered by
  `tests/priest-in-peril-monuments.test.cjs`.
- **resolved (2026-11-06)** The earlier note that Mysterious Voice 2's lines show under
  Mysterious Voice's name no longer holds: the transcript's speaker names are used and the
  2026-11-02 recording gave the speakers and heads (see the chat-head finding above).
- **fixed (live capture, 2026-12-23)** The journal is live's: the story so far struck through and the current step, line by
  line as rsprox.com recording b63de824bdba4e69aa92d65753388aa8 (normal world, revision 241) opens it at ticks 275, 507,
  559, 660, 1005, 1271, 1298, 1415, 1426, 1442, 1994 and 2026. It is the only public recording read that does,
  and is older than live's update of early November 2026, so newer wording would not show. Lines are at
  most 350 pixels of font 495 wide, which places every recorded break and lays out the other numbers of essence. **Ours:**
  the current step where it is not opened (Drezel met without the golden key, the cell unlocked without murky water, the
  coffin sealed but not reported) keeps our words. Covered by `tests/priest-in-peril-journal.test.cjs`.
- **open (data)** `monk_of_zamorak_paterdomus` is shared by all six monk ids (17/22/30) and its golden-key row
  carries no quest condition. Needs an osrsreboxed-db dumper fix.

## Runs

Newest first. A rerun adds an entry; it never rewrites an older one.

### 2026-11-06 · agent · claude-sonnet-5-5

- **Start:** a focused check of this branch's unmerged changes, not a whole-quest run, so the
  status block keeps the 2026-11-01 run.
  Two fresh headless accounts; neither had the quest started at the time of the monk fights
  (varp 302 = 0), which is enough for the monks to attack. Placement used `::tele` to the
  temple yard (3411,3488) and, for the knock, beside the large door.
  Declared aids: `::master` (all 99s), `::heal`, `::setlevel` to lower Magic and Defence to 1
  and Strength to 28 so the drain showed, and a worktree server started with a non-default
  agent MCP port (39818). The monk fights used the real combat path.
- **Source:** the two rev 241 RSProx recordings of the quest (2026-10-17 and 2026-11-02),
  decoded with RSProx's transcriber and compared by hand and with grep against the plugin.
- **Route:** repeatedly attacked the Monks of Zamorak in the yard; knocked on the large door
  at stage 0.
- **Result:** monks 3484, 3485 and 3486 each cast (server log counts), Weaken drained
  Strength with "You feel weakened." once seen over several fights. The knock at stage 0
  gave "You knock at the door..." then "Doesn't seem like anyone's home.". The plugin test
  file passes (17 tests), including new ones for the monk spells, the 5% plus 1 drain and the
  key-drop message.
- **Also checked:** gate 3444 from the monument side (opened, player crossed to 3405,9895,
  the gate returned); `travel_to` up both temple stairs (see Findings). A third account was
  put at stage 10 with `::quest priest in peril 10` (a declared aid) to play the door
  conversation; the MCP reader names speakers from the NPC definition, so it cannot show the
  chat-head fix, which is covered by a unit test only.
- **Not checked:** Confuse and Curse landing in-game (only unit-tested), Fire Bolt damage
  numbers, the cast share against live (estimated), the key-drop message in-game, a relog, the
  chat heads in a client, gate 3445 in-game (unit-tested only).
- **Changed after this run:** a review against the recordings found the monks' Confuse, Curse
  and Fire Bolt landing a tick early, invented projectile end cycles, 0 hitsplats on splashes
  and curses, Fire Bolt's 12 max hit and a 1 in 5 cast share; these were fixed from the
  captures and the Wiki (see Findings) and are unit-tested only. Nothing in this run covers them.

### 2026-11-01 (second follow-up) · agent · claude-opus-5-5

- **Start:** two fresh headless accounts. Account A continued from the knock check (302 = 2);
  account B started at 0. Placement and focused checks used `::tele`, and the King was talked to normally.
  Declared aids on the test accounts: `::infhp`, `::master`, a dragon scimitar, Varrock teleport
  tablets, a bucket, a hammer, runes.
- **Account A:** gate 3444 without the key: "The gate is securely locked." (twice, gate shut).
  Guardian killed in melee (302 → 3), King (→ 4), hooded monk: golden key on the ground, Drezel
  (→ 5). The gate then opened with the key. Take-from with invulnerability off: the holy-power
  message and 99 → 98 HP. Hammer on the north monument: item box "You swap your hammer for the
  golden hammer.", the golden hammer back: "rather keep the valuable solid gold hammer". Golden
  key on the north-east monument, bucket on the well, cell unlocked with murky water: Drezel's
  "It's as I feared... purify this water..." and "I'll do that right away." played (→ 6).
- **Account B (before the quest):** from inside the temple the door walked it out; a knock
  gave "You knock at the door..." and "Doesn't seem like anyone's home." and stayed shut. North
  trapdoor opened and climbed as captured; attacking the guardian: "You have no reason to do
  that!"; gate 3444: "The gate is securely locked.". After starting the quest, Wind Strike on
  the guardian: "Your spells do not seem to affect it.", no runes used, guardian at 45/45.
- **Not checked:** the souvenirs other than the hammer; the second hammer's "already taken"
  statement in-game (statement boxes don't reach the MCP dialogue reader; tests cover it).

### 2026-11-01 (follow-up) · agent · claude-opus-5-5

- **Start:** the same server build with the trapdoor and knock fixes. Tester (quest complete)
  for the trapdoors; a fresh headless account for the knock, placed beside King Roald with
  `::tele` and started there (302: 0 → 1).
- **Route:** knock > "Hi, I just moved in next door." (loops back to the menu) > "More..." >
  "Nothing. Never mind.": 302 stayed 1. Knock > "King Roald sent me to check on Drezel.": 1 at
  "Then please, deal with that dog for me.", 2 at the player's "Hmm...". A third knock played
  "Have you dealt with that dog yet?". North trapdoor: Open ("The trapdoor opens...", 1579 →
  1581), Close ("You close the trapdoor.", → 1579), Open, Climb-down ("You climb down through
  the trapdoor...", 3405,9906). Mausoleum ladder up to 3405,3506. Church trapdoor: Open (3432 →
  3433, no message), Close, Open, Climb-down to 3440,9887.
- **Result:** all match the rsprox.net captures.
- **Not checked:** the swap sounds by ear. (The trapdoors before the quest were checked in the
  second follow-up.)

### 2026-11-01 · agent · claude-opus-5-5

- **Start:** fresh account Tester (varp 302 = 0, quest points 0, all skills 99, Prayer
  13,034,431 XP, Torva and Ghrazi rapier worn). Declared setup: a bucket, 26 rune essence
  and 3 Varrock teleport tablets. Placed beside King Roald with `::tele` (the only
  teleport). Run on the branch's quest code over `2b3988c56`; the user watched in a client.
  The Quest Helper bridge was not running, so the route followed the pinned
  `PriestInPeril.java` (06da90f9).
- **Route:** King Roald > "I'm looking for a quest!" > "Yes, I think I've heard of it." >
  "Yes." > "I'll get going." (302: 0 → 1). `travel_to` to the temple (palace door, Varrock
  east gate); knocked on the large door > "King Roald sent me to check on Drezel." (→ 2).
  North trapdoor Open by hand (`travel_to` blocked, see findings); the world Temple Guardian
  (7620) was killed in melee and "There we go, one dead dog." played (→ 3). Ladder up, Varrock
  teleport tablet, King Roald > "About that job I'm doing..." (→ 4). Back to the temple
  (large door now opens). **Server restarted here** to load the golden-key drop fix; the stage held at 4
  after the relog. Killed the hooded level 30 monk: Golden key on the ground with bones
  (dropped one essence to pick it up). Stairs and ladder to Drezel > "What do we do?" (→ 5).
  Golden key on the cell gate ("does not fit" + the player's line); Open: "The gate is
  securely locked."; coffin Open: "something alive inside". Down the trapdoor, through gate
  3444; monument Study (statement box), Take-from ("You try to take the hammer ... holy
  power stops you!"), golden key on the north-east monument (item box "You swap your Golden key for the
  iron key."), bucket on the well ("You fill the bucket from the well." → murky water). Up
  to the cell; Open with the iron key: "You use the key to unlock the cell gate.", the player
  steps in, Drezel blesses the water (→ 6). Out of the cell; blessed water on the coffin:
  "You pour the blessed water over the coffin..." (→ 7, empty bucket back); coffin Open now
  gives the rsprox.net #365 line. Drezel: "meet me down in the mausoleum" (→ 8). Trapdoor,
  gates 3444 and 3445 to Drezel: "repairing the barrier" (→ 10). The Holy barrier played Drezel's
  "Stop!". 25 essence handed in (→ 35, "I need 25 more."); a noted essence got the
  "notes" reply. Disclosed supplemental aid: 25 + 1 more rune essence spawned (one did not
  fit the first time; → 59, then the last hand-in).
- **Result:** varp 302 → 61, quest points (varp 101) 0 → 1, Prayer 13,034,431 → 13,035,837
  (+1,406; no other Prayer XP during the route), one Wolfbane dagger. Drezel's full
  closing conversation played. Repeat talks: Drezel goes to Nature Spirit's conversation,
  King Roald plays "About that job you gave me..."; no duplicate rewards. The Holy barrier
  now passes ("You pass through the holy barrier."). Relog: varp 302 61, QP 1, Prayer XP
  and the dagger unchanged.
- **Not checked:** Drezel's first-blessing lines in-game (fixed after the run, covered by
  `tests/priest-in-peril.test.cjs`). The 1 damage from Take-from (the account took no
  damage in any fight, so it is probably invulnerable). The souvenir swaps in-game (tests only). Guardian
  magic immunity, the pre-quest guardian and door. Losing and reclaiming the keys or the water. The
  offline save outside the relog. The Quest Helper overlay.
