---
quest: Legends' Quest
key: legends_quest
status: passed-with-issues
tested: 2026-12-20
tester: agent
model: claude-opus-5-5
commit: a3c49e7f45
cache: osrs-243
start: fresh
travel: travel_to
---

# Legends' Quest

Rebuilt from a whole-quest capture (rev 243, local recording 1003238, ticks 0-8845). What the capture
lacks comes from the OSRS Wiki (the quest page, its quick guide and transcript, and the pages of its
items, NPCs and obstacles); anything with neither source is marked **Ours** below and in the code.

## State

- Varp 139 (`legendsquest`), 0 to 75: 1 started, 2 mapped, 3 the forester's bullroarer, 4 Gujuo met,
  5 agreed to help, 6 the caves found, 7 Ungadulu spoken to, 8 the vessel, 10 sacred water, 11 the Book of
  Binding used, 12 the first fight won, 13 seeds germinated, 14 the pool dry, 15 the potion told of,
  16 down the winch, 17 the heart crystal, 18 the recess opened, 19 Echned met, 20 the dagger, 22 the
  second fight won, 25 source water, 30 the totem carved, 32 the third fight, 35 won, 40 the pole replaced,
  45 the gilded totem, 50 handed in, 55 to 70 the training claims, 75 complete.
- Saves from the older plugin: its finished quest was 70, which is now the fourth claim. Such a save moves to
  75 once at login, with no reward paid again.
- Nezikchened, Gujuo, Viyeldi, Echned Zekin, the open pool, the filled recess, the ropes, the fire wall's gaps
  and the Yommi tree are each player's own.

## Sources by section

- **Guild, guards, Radimus, foresters:** capture t57-550, t1010-1020 and t8268-8766. Wiki: the requirements and the guards'
  refusal, the guards' "madam", Radimus without 30 coins, the cupboard's texts, the oomlie wrap trade,
  a lost bullroarer. Ours: which guard shouts, leaving by the doors, the skills not being asked for at the
  start (the Wiki marks only the quest points), the journal's stages the capture did not open.
- **Jungle:** capture t530-1400 and t1840-1880. Wiki: the failed map, 50 Crafting to map, 50 Agility for the crevice,
  other vessels at the pool. Ours: the chances of hacking through, of a log, of a failed map and a failed crawl,
  the lines for a missing tool, the jungle's bounds, and how often cutting dries a full bowl (it did at t7626). The Wiki's rule that
  a teleport always dries it is contradicted by t7276.
- **Shaman's caves and trials:** capture t1400-4800. Wiki: the searches, notes and tome, a wrong rune or gem,
  holy water, the jagged wall's chance, the bowl's failure without the sketch (allowed once the sacred water is drawn, so a lost bowl
  can't end the quest), any Charge Orb spell. Ours:
  boulder and gate failure rates (from the recorded swings), burn and fall damage, level refusals' wording.
- **Viyeldi caves:** capture t4800-7200. Wiki: the hat's later texts, the heroes when their piece is held, stabbing Viyeldi.
  Ours: the obstacles' chances and damage, where the boulder can be pushed from, where Echned appears.
- **Nezikchened:** capture t3369-3660, t6872-7122 and t8005-8154. The dark path with its three heroes:
  [rsprox.com e3c9417b](https://rsprox.com/recordings/e3c9417b978a45c0ba8c3d662e8fe1f9/) t2186-2755 and
  [fa746e61](https://rsprox.com/recordings/fa746e61c0834004a78ca44d04ed3a17/) t7889-8251. Wiki: the dagger, holy water's lines, and that
  the heroes stay beaten. Ours: the drains' remainders, bolt hits of 1 to 20, the dagger's rate, when he or a hero leaves.
- **Yommi tree and totem:** capture t7200-8180. The bowl, and the pole replaced:
  [e3c9417b](https://rsprox.com/recordings/e3c9417b978a45c0ba8c3d662e8fe1f9/) t2116-2123 and t2753-2766,
  [fa746e61](https://rsprox.com/recordings/fa746e61c0834004a78ca44d04ed3a17/) t7803-7809 and t8247-8263. Wiki: 45 Herblore, a seed's chance of growing, 50 Woodcutting and a rune axe, the log table. Ours: the
  rot time past the sapling (53 ticks, the sapling's), one tree per player.

## Not built

- Holy water weakening Nezikchened, a breaking lockpick, Enchant-Vials' amount prompt and breaking charcoal: the Wiki
  mentions them without numbers or texts.
- Smashing the barrels by the winch: the Wiki lists monsters and items with no rates for most and no texts.
- A failed blessing (Wiki: drains 5 Prayer points): no source has its chance or its text. The long rope rock's refusal.
- Ranalph Devere attacking by himself while his piece is missing (Wiki).
- The dialogue page still differs from the capture in places; the units play the recorded words over it.

## Findings

- **fixed** (2026-12-23) Gold bars in the pack closed every anvil to other smithing for anyone who had learned the golden
  bowl: Smith asked about the bowl and "No." did nothing. With nothing else to make that is live's answer (t2604: the box
  closes and nothing follows; the Wiki's talk ends there too), and it stays. Ours: with something else to make, "No." goes on
  to it (Lunar Diplomacy's helm, then the anvil's usual work).
- **fixed** (2026-12-23) Confuse, Weaken or Curse clicked on Ungadulu started a fight, or was refused, instead of playing the
  Wiki's scene: he can be attacked, so the cast never reached the quest. **Ours:** the scene's casts keep a fight's pace,
  and do nothing and cost nothing while Nezikchened is out.
- **fixed** (2026-12-23) A Yommi seed never failed. The Wiki gives 40 to 243 in 256 from level 1 to 99 and "You planted the
  seed incorrectly in the fertile soil". **Second source only:** "The plant withers and dies.", and that a
  failure costs the one seed and leaves the soil, from LostCity's rebuild (quest_legends.rs2).
- **fixed** (2026-12-27) A box, menu or line of the quest went on for a player moved away, dead or with another feature's box or
  window over it, and its end closed that window: the quest started, the totem was handed in and seeds were given that way.
  Every chatbox is now the quest's own (`Talk.LegendsQuest.js`), as is what follows one a tick or more later. A box
  opened on a walk stays up while the steps already queued are walked; a new walk click ends it. **Ours:** no recording has a talk
  cut short, or a box opened on a walk.
- **fixed** (2026-12-27) Echned did not see a glowing dagger the player wore, though live takes it from the hand, and it went
  with the box that says so instead of as Nezikchened comes, whose first line, "A terrible fear comes over you...", was
  missing ([rsprox.com e3c9417b](https://rsprox.com/recordings/e3c9417b978a45c0ba8c3d662e8fe1f9/) t1356, worn slot 3 on Continue).
  [fa746e61](https://rsprox.com/recordings/fa746e61c0834004a78ca44d04ed3a17/) shows 747 in pack slot 2 at t7148,
  Continue at t7198 and removal at t7199. Attack changes the weapon on the thrust and removes Viyeldi 14 ticks later (e3c9417b t1174-1188, fa746e61 t6852-6866).
  **Ours:** from further off Attack walks up to Viyeldi first, as Talk-to does, and strikes on arrival if the dagger is still worn;
  both recorded clicks come from the tile beside him. Echned checks all stores before replacing a dark dagger. Each dagger handed to Echned, Ungadulu or
  Viyeldi is the very one offered, or nothing is taken.
- **fixed** (2026-12-27) Radimus, talked to between two training claims, welcomed the player to the hall again. He says "Hello
  again! Would you like to continue with your training?" and asks Yes or No
  ([rsprox.com fa746e61](https://rsprox.com/recordings/fa746e61c0834004a78ca44d04ed3a17/) t8632-8637, t8656-8660 and t8679-8683, one
  recording).
- **fixed** (2026-12-27) Radimus, talked to with the four claims made, said his last line again. The quest ends on that click, as
  it did with the line still up (fa746e61 t8699-8700, one recording). After an interruption, or clicked over any other chatbox, he says the line again at once.
- **fixed** (2026-12-27) Gujuo's parting lines had the default head, whatever was recorded for them, and eleven lines that the
  private table lacks now have public evidence: [rsprox.com 827919fb](https://rsprox.com/recordings/827919fbaf5a48eebdce9056b9ef46e5/) t961 and t5210-5250,
  [rsprox.com 189a3dd8](https://rsprox.com/recordings/189a3dd87a9e497aace800f48c3bfed1/) t4931-4935 and e3c9417b t1342, t1352 and t2796.
- **fixed** (2026-12-27) Radimus took any gilded totem and any finished notes in the pack at the hand-in. **Ours:** he takes the
  two he was shown, or neither.
- **fixed** (2026-12-27) At the totem on the dark path the heroes came with the Wiki's words at the server's own pace, on the player's
  tile, with Nezikchened standing by. Live has other words; he speaks for 18 ticks, is gone as the hero comes, and is back with the
  whole speech three ticks after a hero's last line. The scripted lines and handoffs agree (e3c9417b t2186-2554,
  fa746e61 t7889-8161). Approaches, first swings and fight lengths vary. Four hits land with each hero. Only San and
  Irvig keep swinging without damage during their farewells. On the final return, three hits land at +16 and one at +17.
  **Ours** (no public recording of an interruption): a forced move ends the dark-path encounter in a hold or in combat.
  Each hero stays beaten however he reaches zero. The Wiki covers retention of all three together. At 20 tiles from the
  current NPC (larger coordinate difference) or 1,000 ticks since the hero appeared or the demon was released, combat
  continues. At 21 tiles or +1,001 it ends. Use the totem again to resume. Spawn selection and fallback are inferred.
  A server stop that is called off ends the fight if it falls in a hero's last lines, in the gap before the demon is back or in
  the demon's own last lines. Whoever was beaten stays beaten and the totem carries on from there. A player who dies on the
  tick the demon falls has not won: the stage stays 32 and he is fought again.
- **fixed** (2027-01-01) Watering the sapling and replacing the pole took the first bowl or totem in the pack, not the one used, and
  the empty bowl stayed in its slot; live puts it in the first free one. Replacing the pole came a tick after the Continue,
  `busy` was not held while the pole's box was up, and Gujuo stood by the pole without a word. The pole is now replaced on the
  Continue, or on the second tick after the box for a Continue on the first (t8157-8159). Gujuo walks up and speaks first to a player who stands still; one on the move, as in
  e3c9417b, hears nothing until they talk to him or stop. **Ours:** with a box or window up he waits to be talked to.
  Inferred: the slot with two bowls or totems in the pack (the recordings show only that the slot clicked is the one emptied),
  and that he speaks once the player stops (189a3dd8 t3673-3676 has it after the bullroarer). Where he comes out
  varies in live: two tiles west and four north of the player in e3c9417b and fa746e61, three east and two north in the capture
  (t8159), from the same player tile as in e3c9417b. **Ours:** always the first of these.
- **fixed** (2027-01-01) A seed dropped while it was being planted still grew a tree, and a watering cut short by a death, a teleport
  or a server stop cost the water for nothing. A logout while the seed or the sapling grows left the tree's loc in the server until a
  restart; it is now only saved, and shown at the next login. **Ours:** no recording shows any of these.
- **open** The pole's two other faces show to everybody near it in live (fee5a648 t17610-17676); here only to the player.
- **open** With the pole replaced Gujuo takes the germinated seeds left in the pack; the
  [Wiki](https://oldschool.runescape.wiki/w/Legends%27_Quest?oldid=15443066) says "even from your bank".
- **open** After the bullroarer he waits to be talked to, as in the capture; in public recordings he speaks first on four such visits
  to a player who stands or comes to stand (827919fb t1329, t3640 and t5210; 189a3dd8 t3676).
- **open** A gold bowl used on Gujuo, and Empty on a full bowl, take the first bowl in the pack.
- **open** The barrels by the winch do nothing when smashed (see Not built).
- **open** Echned's hit for "I don't have the dagger" is a tenth of the player's hitpoints; the Wiki notes one hit of 13 at 75.
- **fixed** (2026-12-25) An item with no use on an NPC said nothing; it says "Nothing interesting happens.", as live does and
  as an item used on another item already did. This is the server's item handling, not the quest's.
- **fixed** The boulders of the Viyeldi caves walked about; a full unblessed bowl could not be emptied; the bowl shown to
  Gujuo and declined ended the talk; he stepped out where he could not walk to the player.

## Runs

- **2026-12-19**, a fresh account from stage 0 to completion through the agent MCP, following Quest Helper: no stage, varbit or
  hitpoint setting. 338 quest points (+4), 30,000 XP for each of the four claims, once; kept after a relog and in the saved
  player. The fixes above were made after it.
- **2026-12-20**, accounts set up part-way: all three Nezikchened fights left and started again, two deaths, the dark path
  to source water and the pole with its three heroes, logouts and closed boxes mid-step, and the caves walked both ways. All
  passed; the magic gate took two orbs from a player carrying several (fixed after it).
