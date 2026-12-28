---
quest: The Tourist Trap
key: the_tourist_trap
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# The Tourist Trap

No native playthrough recorded; natural completion pending.

## Findings

- **fixed, automated checks only** Compared with recordings of the whole quest on live (rsprox.com, revision 243, December
  2026; `c4d5249a` ticks 14484-17401 from the first line to the scroll, with `8292afa5`, `002fadcb` and `294bc829` for parts of it).
  Varp 197 now has live's value at every step (the list is in `server/plugins/quests/touristtrap/Stages.TouristTrap.js`), and
  older saves are moved to the value they mean on login. The slave's chains are picked before he trades, an arrest takes its
  recorded eight ticks, the mine's doors open and are walked through, and the captain's talk, Al Shabim's, the office, the
  anvil, the feathers and the hand-in show their boxes and hand over their items when live does. The barrel route is played
  as recorded, under live's stages 17 to 26: the empty barrel, Ana's two pick-ups, the wooden cart, its driver and the ride
  (the carts, lift and winch are the finding below), and Ana at the pass. Irena's talk completes the quest with live's scroll item, place, jingle and reward lines. The speakers' chat heads are live's.
  The rest of the scroll's tick comes from the code all quests share (`docs/quest-completion.md`): the recent quests, the
  cures of disease and bleeding, the run energy, the area's song going silent and the rating box, which closes with the
  scroll and holds nobody. Not sent there, though live does: client script 4871, and for a player with neither, the pulse
  of the disease varp (456) and script 5931.
  No public recording was found of: a guard finding Ana, the driver's bribe, a talk with the
  slave after the clothes are lost, or failed feathers; those follow the Wiki and its transcript.
  The way out of the cell follows one recording (`8292afa5` ticks 4980-5041): the bars, the window, the rock, a slip on the
  cliff that costs 2 hitpoints, and the drop. How often a player slips, 1 in 4, is a guess of ours: no recording or Wiki page
  gives a chance. Not recorded: a slip on the rock, the cliff without one, and the way back down the rock.
  Stage 8 comes with the slave's line before the clothes, as in all four recordings of the trade (`c4d5249a` tick 15276,
  `8292afa5` 5125, `002fadcb` 2907, `a17834c9` 1342). Ours, as none shows it: a trade left or spoilt on that line stays open,
  the journal does not call the player disguised yet, and the next talk with the slave offers the trade again.
  Ours too, for the same reason: a talk belongs to where it was begun, so a line continued by a player who was moved away or
  died does nothing; and a guard's call-out does not start while a scene holds the player, and ends as one begins.
  Not reproduced: the private copy of the mine live uses for the cart that takes Ana away. Covered by
  `server/tests/tourist-trap-*.test.cjs`, real packets with every plugin loaded.

- **fixed, replayed through the agent MCP** Ana's way out of the mine (23 December 2026). Dropping the barrel with her
  in it, walking it out of the mine door or the camp gate, or losing it before this fix puts her back in the mine for
  the barrel to be used on her again; it used to leave the quest without her. Teleports, the cell window and the mine
  carts refuse the player holding her, she can't be banked or alchemised, and in the desert away from the camp she won't
  be dropped; anywhere else she climbs out and is back in the mine. Both carts carry the player at any stage, and a jump
  into one can fail: the player falls off for 3 damage. The guard at the lift takes the barrel, and only then does the
  winch raise it, once, in twelve ticks. The six bronze darts, the replacement pineapple, the slave's talk, the cave
  guards, the unstarted player at the mine door and Irena's key with a full pack are fixed with it.
  - The desert, for her refusal: where its heat strikes (`desert-heat.json`: its towns inside, Al Kharid outside), and the
    dungeons below it, named by map square in `Places.TouristTrap.js` from the areas and dungeons the Wiki lists for the
    Kharidian Desert. The Tears of Guthix cave is not one. The rooms of the Tombs of Amascut raid are not listed.
  - Words: the imported transcript, and the Wiki's "Ana in a barrel", which has a teleporting player drop her first where
    the transcript refuses the teleport; the transcript is followed.
  - Order, waits, animations and sounds of the carts, lift, winch, barrels, cave and mine doors: five live recordings of
    rev 243 on rsprox.com, in brackets the number the maintainers know them by: 8292afa5a81342a999bd711229848baf (923978),
    002fadcbc3784031bff52c7ae9f75e85 (970707), c4d5249a9b7c4705a3eb9f0c0816b148 (970705),
    294bc8295cd847f58509ad03f54636ba (970021) and a17834c9dc0d47048b76d86e705849bd (923641).
  - Ours: the chance of a failed jump, 2 in 9, is an estimate from those recordings (8292afa5 tick 6245 and 002fadcb tick
    4259 fail, seven others land). Live counts a failed jump until the next ride (varbit 2806); that is not built. None
    shows Ana dropped, taken by the guards, teleported with or banked.
  - The player's own cart ride is live's scene on the track (`CartRide.TouristTrap.js`); Ana's ride in her barrel, a scene there too, is not shown here; the transcript's other failed
    jump, a banged head, is not recorded and left out.
  - Covered by `server/tests/tourist-trap-escape.test.cjs`.

- **fixed, automated checks only** Follow-up player reports (10 December 2026): the male slave
  gives his introduction before the clothing offer, whose state is saved separately; the guard's
  pineapple request saves its stage (10) before walking out or teleporting; the seated Captain Siad's
  transform-parent spawn has zero wander radius, including queued spawns and respawn clones;
  Technical plans Read shows the live item box "Some technical looking plans..."; inventory
  Ana's Look plays the imported barrel reply; both halves of each mine cave mouth lead to the opposite side. From stage 17,
  the player’s side determines the landing: (3286,9415) going east and (3278,9415) going west.
  Sources: imported transcript, cache placements/identifiers, the
  [Wiki walkthrough](https://oldschool.runescape.wiki/w/The_Tourist_Trap), and two rev 243 recordings
  of Read mid-quest (923641 tick 2052, 923978 tick 5918), which outrank the Wiki's bronze bar/feathers text.
  No recording reads the plans after completion; the same line is used there.
  Native packet regressions cover these interactions, both cave directions from stage 17 on,
  the teleport route and the normal-guard control. Full natural playthrough remains pending.

- **fixed, automated checks only** Al Shabim's seven missing-material branches now distinguish
  all combinations of bronze bar, ten feathers and hammer. Any one kind of feather counts, coloured ones included (Wiki, Prototype dart); the ten come from the stack used on the tip. Finishing the plans conversation
  records tent permission (stage 13), with a fresh inventory check on continue. Showing the plans to the guard leaves them in the inventory and plays his usual response.
  The tent curtain opens briefly for a crossing and then closes. A player standing diagonally inside
  can leave in a single step. Exit remains available without permission; anvil use requires permission during
  the active quest. Use gives instructions. Using the bronze bar or the plans on the anvil opens the crafting choice. Cancelling spends nothing.
  The forge keeps the existing success roll and retains the bar on failure; the rate of a more costly failure is unknown.
  Source: [OSRS Wiki walkthrough](https://oldschool.runescape.wiki/w/The_Tourist_Trap),
  the imported transcript and active cache placements. Guard interactions and the tent door use the existing dialogue renderer.
  Entry rechecks the plans, permission and position at the final dialogue step.
  Reading the plans uses the recorded item box. Covered by `server/tests/tourist-trap-dart.test.cjs`, including
  actual dialogue/door/item packets and negative inventory/permission cases. Full natural
  quest completion and real-client visual acceptance remain unverified.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q115); PRs: [#1180](https://github.com/RSPSApp/tsps/pull/1180), [#1250](https://github.com/RSPSApp/tsps/pull/1250).
