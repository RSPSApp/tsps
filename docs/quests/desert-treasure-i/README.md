---
quest: Desert Treasure I
key: desert_treasure_i
status: passed-with-issues
tested: 2026-12-19
tester: agent
model: claude-opus-5-5
commit: fb52309ca1
cache: osrs-243_2026-12-09
start: fresh
travel: travel_to
---

# Desert Treasure I

A 2026-12-06/07 agent run completed the quest from a fresh quest state with player tools only, Quest
Helper as the route and no teleport, item or stage command after the start. Quest Helper lost track of
the diamond hunt and of the early stages; those findings are fixed below and checked live in game. A
2026-12-08 pass against an rsprox capture of a full run (rev 243) added the mirrors' views, the Smoke
Dungeon's torches and smoke, the bosses' combat rules and the Stranger. A 2026-12-19 pass against the
same capture (the user's full run, indexed as 243/930043, world 337) answered the player report in
[#8561](https://github.com/RSPSApp/tsps/issues/8561): the chest, the four fights, the ice gates and
blocks and the cold. Tick numbers below are that capture's.

## Findings

- **fixed** The diamond hunt's sub-quest varbits were never sent (373 Malak, 376 Fareed killed, 377 Kamil
  killed, 383 Rasolo and Damis, 384 the bandit chest, 386 Fareed's gate), so Quest Helper stayed on "Enter
  the smokey well" from Fareed's death to the last diamond. They are now sent from the quest's state, and
  again at login.
- **fixed** The stage values differed from the ones Quest Helper reads from varbit 358: Terry's first talk
  left stage 1, the translation set 2 (Quest Helper's "talk to Terry again"), and the obelisks stayed at 12
  ("place the diamonds") with all four placed. Stages now follow Quest Helper (2 etchings given, 4
  translation, 5 delivered, 6 agreed, 7 drink bought, 8 sent to Eblis, 12 all four diamonds earned, 13
  all placed, 14 inside); saves from the earlier values move over once at login.
- **fixed** After a relog the obelisks lost their diamonds: the login bootstrap rewrites varp 440 after the
  login hooks. The column varbits are sent again once it completes.
- **fixed** Azzanadra's portal (6550, shown as Portal 6551 at stage 15) did nothing; Use now leads out to
  3233,2887 by the back tunnel, as the live transport table has it.
- **fixed** The bosses' combat rules: Fareed takes only water spells and a hit on him from beside him
  without ice gloves or Smiths gloves (i) moves the weapon to the inventory, "The heat from the warrior
  causes you to drop your weapon." (Wiki; capture tick 2878); Kamil takes only fire spells; Damis' second
  form drains 5% + 1 of the player's prayer every tick he is in melee distance (Wiki; capture ticks
  4027-4048), and the forced removals recalculate the worn bonuses.
- **fixed** The Smoke Dungeon: each lit torch burns out 500 ticks later, "The North-east torch burns
  out...", waiting for an open chat or bank, wherever the player is (capture ticks 2573-3300); the smoke
  hits 20 every 20 ticks without a facemask, gas mask or Slayer helmet, never below 1 hitpoint (Wiki),
  capped as it lands so damage on the same tick can't make it lethal.
- **fixed** Look-into on a mirror now shows its view: the mirror's animation, projectile and sound, a
  fade, the player taken to the view with the capture's camera and the minimap off, "You gaze into the
  mirror...", black at once before the return, and back 20 ticks later (capture ticks 1248-1300 for all
  six mirrors). Dying during the view ends it beside the mirror.
- **fixed** The Stranger comes for a player still carrying a diamond on the Wiki's timers after each
  kill, diamond or mirror, each attempt on its own timer and checked once when due (never in the
  warriors' areas, underground or upstairs); banking the diamonds stops him, and once killed he never
  comes again. He says the diamond's line as he appears ("Hand over the Diamond of Smoke, or suffer!",
  capture tick 3142), hits up to 115% of the player's own max hit (Wiki), and stays when the player
  leaves (capture tick 3723). He punctures with his dragon dagger without a special bar ("capable of
  using the dragon dagger's special attack repeatedly", Wiki): animation 1062 with spotanim 252 at
  height 96 and no sound, two hits (rsprox 231/00414 ticks 1119, 1131, 1147, a Stranger fought at the
  Grand Exchange). Ours: a 3 in 11 chance per swing, that recording's share, as no source gives a rate.
- **fixed** Asgarnia's "Read book" opens the Translation Primer (book 392, capture ticks 464-470) and
  keeps the translation; it no longer advanced the stage with an invented message.
- **fixed** Spiked boots go on only on the Ice Path ("Trying to walk in those would be difficult. I'll
  carry them for now.", the Wiki's wording; the capture says "these") and come off when the player leaves
  it, "You remove your spiked boots." (capture ticks 7715-8888).
- **fixed** The freed troll parents' lift starts on Continue past the father's last line: the chat
  closes, the screen fades, the player is beside the child three ticks later (2836,3739) and the child
  speaks on the fourth (capture ticks 8845-8852). Closing the chat on that line no longer leaves the
  screen black.
- **fixed** Eblis's last ingredient is thanked for like the others and the next talk moves to the
  mirrors; each item handed over has its own "You hand over ..." (capture ticks 1177-1223).
- **fixed** "I should make sure I have all four diamonds..." is the player's own chat line, not a game
  message (capture tick 8884); the invented Malak and troll child hand-over messages are gone; the
  pyramid's sarcophagi search ("You search the sarcophagus...", then nothing, capture ticks 9500-9528);
  Damis vanishes with "Damis has vanished once more into the shadows..." when the player dies (Wiki).
- **fixed** Closing the completion scroll switches to the Ancient spellbook, "A strange wisdom has filled
  your mind...", then the player's "I should go and let Eblis know what's happened here..." (capture ticks
  9953-9959); the line used to come before the scroll and the spellbook waited for the altar.
- **fixed** The pyramid's floor traps (#8561 item 19): on Levels 1-3 one opens under the player now and then
  and puts them outside by the south side, unhurt; Agility and Thieving both help (Wiki, Mod Ash), and an open
  interface or House Options holds them off (Wiki) until a click to walk or a hit closes it. Ours: the chance, 1 in 400 a step down to 1 in 800 at 99 in
  both skills (the shortest way through is 427 steps), and no message, since none is known. No recording found of
  one firing. The player report's "spiked boots can be removed on
  the trail" has no source and was left as it is.
- **fixed** Kamil now takes no effect from non-fire magic, as he already took no damage from it: Bind, Snare, Entangle, the
  ice spells' freezes, curses and an Arceuus grasp's bind are refused on him; fire spells keep theirs
  (Wiki, Kamil: "immune to all other magic damage and effects, including ... bind, snare, and
  entangle").
- **open** Eblis's "Thank you, that is all the molten glass that I will need for the spell." (capture
  tick 1177) and the transcript's "take a ready of this" are generated transcript issues, for the
  osrsreboxed-db dumper.
- **fixed** The generated drop table mapped the Shadow diamond to Damis' first form 682 as well as 683:
  the dumper ignored the Wiki row's `dropversion=Second form`. The regenerated import gives the table to
  683 only, and `npc-drop-overrides.json` removes 683's copy because the quest drops the diamond itself
  ([npc-drops.md](../../npc-drops.md#a-rows-own-drop-version)).
- **fixed** The Shadow Dungeon's ladder landed in a one-tile rock pocket (2688,5088) and its exit was an
  invented ladder behind the same rock; the Smokey well landed away from the dungeon's own rope and
  exited by another invented ladder. They now use the live transport table's tiles (2630,5071 and the
  dungeon ladder 6450 to 2547,3422; 3206,9379 and the rope 6439 to 3310,2961).
- **fixed** The Ice Path ledge landed outside the path (2840,3806,1) and the ice gate outside the bridge
  walls (2854,3810,2), so the second frozen troll was unreachable. They land at 2838,3803,1 and
  2851,3810,2, inside Quest Helper's `icePath` and `iceBridge` zones.
- **fixed** Smashing a frozen troll removed the world block for every player and spawned the parent
  outside the bridge; the ice cave's entrance was deregistered instead of thawing. Both now follow the
  cache's varbits per player (380/381, 378), as do the troll child (382), the mirrors (392), the Smoke
  Dungeon torches (360-363) and Azzanadra's chamber spawn (1973).
- **fixed** Kamil, Damis, Dessous and Fareed were permanent world spawns that anyone could kill, and
  Damis' split spawned an unowned second form. Each is now raised owner-only for the fighting player at
  the Wiki's trigger and removed when they leave; Damis' first form no longer drops a Shadow diamond.
- **fixed** Eblis took everything on one item and ignored noted items; Rasolo replayed his introduction
  and never replaced a lost ring; Malak's opening never played and a full inventory lost the Blood
  diamond; the chest, the burnt chest and the bridge gate lost items or skipped transcript lines; the
  obelisks did not check 50 Magic; the Ancient staff was given at completion instead of sold by Eblis
  for 80,000 coins.

- **fixed** ([#8561](https://github.com/RSPSApp/tsps/issues/8561), capture 243/930043) The bandit chest
  picks one lock a tick: the attempt line on the click, the lock's outcome the tick after, "You manage to
  pick the final lock." (it said "pick final lock" three times at once), the lid's 537 and sound two ticks
  on and the cross four ticks on; a failure adds the trap's graphic 184 and sound 1930 (ticks 3563-3636).
- **fixed** (#8561) Damis: the voice from the walls comes at x 2730 and y 5071 or beyond with the ring on
  (the player stood west and north of there without it, ticks 3893-3958, and got it at 2730,5073 on 3959),
  then he rises twelve ticks later two tiles west and south of the player (3971; he used to stand at a
  fixed tile). His first form becomes the second where it stands with no death animation: the last hit
  (4021), the transform to 683 the tick after, "This armour... is for restraint, not... protection..."
  on the next and "Now I show... you... my true... power!" with his swing on the one after (4022-4024).
  His leash box is the voice box with ten tiles more on every side.
- **fixed** (#8561) Malak's blood: his swing of 1264 with the pot, a 5 with "Ow!" the tick after (ticks
  6366-6367).
- **fixed** (#8561) Dessous: the pour opens the tomb four ticks later with its spray, eight blood
  projectiles 350 to the tiles around it and one 351 (the coffin's jump, 40 to 85, height 30) to the first
  of them, he rises on the seventh beside the player with the hint arrow and the tomb closes on the
  thirteenth (ticks 7063-7076); he swings 1264 every three ticks, and under Protect from Melee hisses and sends the bats
  (1914, projectile 350, one 5 of Magic and one of Ranged three ticks later, ten ticks to recover: ticks
  7109-7119); every ten ticks a player out of his reach is jumped to (graphic 86, sound 1931), and he
  never gives his target up for distance. His combat is `dt1/Dessous.DesertTreasureI.js`.
- **fixed** (#8561) Kamil rises nine ticks after "You can feel an evil presence nearby..." at 2856,3756
  (ticks 8335-8344), walks in and closes to melee while casting (`combat:close-in`), so he swings his
  sword from beside the player instead of casting at range for ever.
- **fixed** (#8561) The ice gates are walked, not teleported through: the squeeze set (757/756 by the
  troll valley, 755/754 on the path), onto the gate's tile and past it, the bars' sound 2451, the squeeze
  sequence and the set back (ticks 8035-8040; 8648-8656 with the landing on the bridge at 2852,3809,2
  eight ticks after the click).
- **fixed** (#8561) The ice blocks are fought: Smash-ice starts the fight like Attack, a spell on one is
  allowed once Kamil is dead (it said "You can't attack this npc."), the block never fights back, and the
  parent is freed for this player as its hitpoints go, with their line at once (ticks 8762-8787); the
  blocks face north and south as live (angles 1024 and 0) and the troll child stands still.
- **fixed** (#8561) The cold empties the special attack energy on every drain, not only the first, and
  starts its restore timer so it comes back once the player leaves (varp 300: 0 on each cold tick, 100,
  200, ... afterwards; ticks 8306-8955); the hit of 1 lands the tick after the stats drain; the snow
  overlay (167) is up over the whole troll area and sent again after a fade took its slot.
- **fixed** (#8561) The Ice Path slips: each cold drain on the path or the bridge rolls Agility (the
  Wiki chart's 50% at 1 to 100% at 99; 0.5 Agility xp when kept), a fall is 767, four held ticks and a 2
  three ticks later (ticks 8571-8574; five slips in the run).
- **fixed** (#8561) Dunstan makes spiked boots on the Troll Stronghold page too: its one branch is the
  refusal, so the hand-over happens as that condition is answered (he used to say nothing and keep the
  boots as they were).
- **fixed** (review of [#7475](https://github.com/RSPSApp/tsps/pull/7475)) The warm key opened Fareed's
  gate on every entry and was never used up. It is now taken on the first unlock and the gate stays open
  (varbit 386, sent again at login); the burnt chest then says "There is nothing inside the chest." (Wiki,
  Warm key and Fareed). A full inventory drops the key on the ground instead of refusing it (Wiki).
- **fixed** (review) The bandit chest always opened. Each of its three locks now opens with the Wiki's
  chance (52/256 at Thieving 1 to 128/256 at 99, linear); a failure plays the transcript's lines, snaps the
  lockpick, hits for 2-3 and may poison (6). The Wiki gives no poison chance; one in two is used. Opening
  gives 150 Thieving XP, and Rasolo must have been spoken to first ("These bandits are hostile enough
  without me trying to rob them!" until then, the Wiki's line for the chest without a reason to rob it).
- **fixed** (review) Stage 12 came with the first diamond placed; it now comes with the fourth diamond
  earned (Fareed and Damis dead, Malak's and the troll child's hand-overs), as live does, with "I should
  make sure I have all four diamonds with me before speaking to Eblis again."
- **fixed** (review) The first try at the ice gate is the troll child's lines alone; the next squeezes
  through (Wiki). After the second frozen troll is smashed, the parents' talk starts, they take the player
  back beside the child, and the child hands the Ice diamond over on his "Here ya go!".
- **fixed** (review) Damis appears when the Ring of visibility is put on inside his area (Wiki); the
  mirrors stay up after the quest (Wiki, Eblis); Rasolo's earlier question no longer turns his wares'
  Yes/No into an answer to his bargain; Kamil's area says "You can feel an evil presence nearby..."
  (Wiki); the Smokey well warns of the smoke once during the hunt, then "You climb down the well.".
- **fixed** (review) Ruantun makes the pot only after Malak has told the player how to kill Dessous
  (Wiki; varbit 373 is 1 when met, 2 when told); Malak takes the pots from the bank too, and again when a
  lost Blood diamond is reclaimed (Wiki); varbit 383 is 4 once Damis' first form is dead (live).
- **fixed** (second review) A boss was taken away only after a check that threw while the boss was dying
  (`isDying` is a field; the method is `isDyingFunction()`), so a player who logged out or left during the
  death of Damis' first form left his second form standing. A dying boss is now left to die, the rest are
  taken away, and no fresh boss rises in the place of a dying one.

- **Fixed** exterior Pyramid entrance Open ([#2163](https://github.com/RSPSApp/tsps/issues/2163)).
  The two top entrance leaves remain outdoor passages, separate from Ladder6497 and
  the postquest southern altar shortcut. Each clicked leaf opens for the acting player,
  who walks onto its tile and steps off the other side two ticks later; the closed model
  then returns. The four-diamond prerequisite and the separate ladder progress remain.
- Primary packet evidence: [RSProx3017](https://rsprox.net/download/3017), revision231,
  records6547→6548 at3232,2899,0 (ticks955–957 northbound,1014–1016 southbound), and
  6545→6546 at3233,2899,0 (4288–4290 northbound). Every replacement is shape10,
  rotation1; opening sends sound62,loops1,delay0, with no player animation or teleport.
  [3020](https://rsprox.net/download/3020), revision231, corroborates the two-tick passage.
  [1858](https://rsprox.net/download/1858), revision227, separately records the exterior
  crossing8845–8847 and the6497 ladder animation828/underground arrival8853–8854.
- These recordings use completed accounts; they establish passage mechanics, not early
  quest refusal text. The prerequisite follows the existing quest gate and
  [Wiki top-entrance route](https://oldschool.runescape.wiki/w/Desert_Treasure_I).
  The [southern altar shortcut](https://oldschool.runescape.wiki/w/Ancient_Magicks)
  is a different entrance. Revision241 cache confirms the two 1×1 leaf pairs and their
  Open actions; no generated definitions were changed.
- Offline native regression coverage extends `server/tests/qh728-q020.test.cjs`:
  real four-diamond hand-ins, client object-option dispatch, both leaves/directions,
  ordinary movement and native sync/sound, scene replay, cancellation/disconnect,
  independent players, and the connected entrance ladder. This is not a live playthrough
  or visual rendering check; the quest's overall status remains untested.

## Runs

### 2026-12-08 · agent · claude-opus-5-5

- **Start:** main `e7cf0396bd46` with this change (`27989d79acc8`); accounts set to the stage of each check with
  `::quest` and placed with `::tele`. A check of the changed mechanics, not a full playthrough.
- **Checked in game:** a mirror's view (Ardougne mirror: view, message, overlay and return on the
  capture's ticks); the north-east torch burning out in Edgeville 500 ticks after it was lit; the smoke
  hitting 20 and stopping at 1 hitpoint; spiked boots refused near Kamil, worn at the ledge's foot and
  taken off on leaving the path; Read book keeping the Translation Primer open and Asgarnia asking again
  on the next talk; the sarcophagus search; Eblis's seven hand-overs, stage 9 after the last and 10 on
  the next talk; completion, with the scroll, the Ancient spellbook (varbit 4070) on its close button
  and the player's last line after it.
- **Not checked in game:** Fareed's disarm, Kamil's and Damis' rules and the Stranger (offline tests
  only); a full run from stage 0.

### 2026-12-07 · agent · claude-opus-5-5

- **Start:** a fresh quest state (stage 0, no quest attributes, nothing of the quest in the bank,
  inventory, equipment, grave or Death's office) on an account with the requirements met; supplies
  spawned and `::tele` to Bedabin Camp before the start. Main `62be69bb904b` with the Desert Treasure I
  change of this PR, before its Quest Helper fixes. One logout and relog at stage 11, for a pause.
- **Route:** Asgarnia Smith to Azzanadra, following Quest Helper, with player tools only and no `::tele`,
  `::item` or stage command after the start: jewellery teleports, the Shantay gate, magic carpet, ferry,
  Entrana boat and the quest's own wells, ropes, cave, ledge, gates and ladders. Smoke, Ice, Blood and
  Shadow diamonds in that order. One death to Fareed, recovered through the grave and the burnt chest.
- **Result:** varbit 358 = 15; +3 quest points; +20,000 Magic XP, once. Praying at the altar switches to
  the Ancient spellbook. Eblis sells the Ancient staff for 80,000 coins. Relog kept the stage and the ice
  varbits.
- **Quest Helper fixes checked live afterwards,** with the state set before each check: a save at the
  earlier stage 3 moved to 5 at login; Terry's two talks gave stages 2 and 4; at stage 11 Quest Helper
  followed Fareed, Rasolo's bargain and ring, Damis and Malak; the first diamond gave 12, the fourth 13,
  and the obelisks kept their diamonds over a relog; the portal led out at stage 15. Quest Helper agreed
  with the stage at every check.
- **Not checked:** the chests with a full inventory in game; Rasolo's replacement ring in game; two
  players on the ice bridge.

### 2026-12-03 · agent · claude-opus-5-5

- **Start:** an account with the requirements met; not a fresh account. Run on main `99bbfe5f8` with the
  fixes above applied in rounds, then re-run end to end.
- **Route:** Asgarnia Smith to the reward scroll with the agent MCP's player tools; no `::quest` stage
  was set. Not protocol travel: `::tele` between regions, ingredients and supplies spawned, `::mortal`
  for the four bosses. The Shadow Dungeon, Smokey well, ice cave, Ice Path, ice bridge, pyramid entry
  and ladders were all walked.
- **Result:** completed. Two deaths exercised the recovery paths: Malak gave the Blood diamond again, the
  burnt chest a new key, the gate the Smoke diamond, and the Shadow diamond reappeared on re-entry.
- **Not checked:** the last fixes (Rasolo's in-quest ring, the warm key used on Fareed's gate, Damis'
  leash, the burnt chest with a full inventory) have offline tests only; two players on the ice bridge;
  whether the client shows a boss's line on the tick it is raised.

### 2026-11-03 — bounded native ladder regression

- The real cache, PlayerSession object input, movement/reach and generic-before-quest dispatch are covered for the entrance and every interior ascent/descent. Zero and three placed diamonds retain the entrance barrier; consuming all four enters the first floor and sets stage 13. Every landing is walkable and reaches its paired return ladder.
- The quest claims its ladder links through `ladders:climb` before the generic underground search can skip to the basement. Exact ladder anchors and adjacent landing tiles come from the active cache; no live playthrough or captured landing side is claimed.
- Exterior door-opening behavior remains unresolved in [#2163](https://github.com/RSPSApp/tsps/issues/2163). This ladder check does not establish full quest, trap or door parity.

No full live run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) deferred (q020); PRs: [#1110](https://github.com/RSPSApp/tsps/pull/1110).
