---
quest: The Enchanted Key
key: the_enchanted_key
status: passed
tested: 2026-11-28
tester: agent
model: claude-opus-5-5
commit: 7b4080869
cache: osrs-242_2026-11-03
start: checkpoint
travel: travel_to
---

# The Enchanted Key

Aligned with the user's RSProx capture of the whole miniquest (local 1002311, revision 243.1: the
key from the bank, Destroy and buying it back, all eleven treasures, the journal before, part-way and
after) and rsprox.net 1702 (revision 226, another account, all eleven treasures and journals at zero and nine).
The treasure route itself is from PR #5302 ([docs/enchanted-key.md](../../enchanted-key.md)). Ticks
below are 1002311's unless another recording is named.

## Findings

- **fixed** Making History's completion left the row unstarted (13717 = 0) until a relog; it now starts at once (playthrough, 2026-11-28).
- **fixed** The quest list row opened nothing. It is now its own miniquest (quest row 41, list id 98): the journal opens as live sends it, and it counts as a completed miniquest. #5656
- **fixed** Feel used the Wiki's eight-band table. The recordings together show six readings (below). 48 of the 74 recorded Feels came out wrong; all 74 now match, each with its own synth.
- **fixed** "It's very hot" had no synth: it is history_key_hot (1200).
- **fixed** Destroy showed the default note. It is live's "Hopefully Erin has a copy!".
- **fixed** After Making History the silver merchant skipped his opener and menu, so his silver stall could not be opened. osrsreboxed-db correction: the opener and "Yes please." / "Ask about the outpost." / "No thank you." (t492-495).

## Capture facts

- **Miniquest state:** enchantedkey (13717) is 1 from Making History's end, and 2 with the last treasure's dig (t2111). makinghistory_locstatus (1391) gains each site's bit with its dig (0 -> 2047, t769-2111).
- **Completion (t2111-2115):** the dig sends "You found some treasure.", 1391 = 2047 and 13717 = 2, then the objectbox with the key (6754, zoom 400): "You find some items, but the key dissolves in your hand." On its continue, miniquests_completed_count goes 5 -> 6. No scroll, jingle or chat line.
  - The miniquest goes first among the quests in progress as Making History completes, and from there to the front of those last completed with this continue (16741-16773; `ba7ba008` tick 6134; [newest first](../../quest-journal.md#the-quests-in-progress-newest-first)).
- **Journal (119), list child 98, latest_quest_journal 41:**
  - Five struck-out story lines (t343, t481).
  - Then a struck-out "I found some treasure <place>." for each site found, in locstatus bit order, not the order found (1702 t3112 with nine; t2140 with all eleven).
  - Then the navy "I should see what else I can find with the help of the key.". Once all eleven are found it is instead "The key doesn't seem to do anything anymore.", a blank line and the red "MINIQUEST COMPLETE!".
  - With the key destroyed the journal is unchanged (t481).
- **Feel:** a game message and one synth, from the tile the click was sent on (a running player's next step doesn't count, t939). Chebyshev distance to the next site:

  | Reading | Squares (Wiki) | Synth |
  |---|---|---|
  | The key is steaming. It must be right below your feet. | up to 4 | 1201 history_key_steaming |
  | Ouch! It's burning hot | 5-29 | 1197 history_key_burning |
  | It's very hot | 30-59 | 1200 history_key_hot |
  | It's warm | 60-119 | 1202 history_key_warm |
  | It's cold | 120-499 | 1198 history_key_cold |
  | It's freezing | 500 or more | 1199 history_key_freezing |

  - Past 4 squares a reading after an earlier one adds " and warmer than last time", " but colder than last time" or " and the same temperature as last time".
  - The comparison starts over after a treasure is found (t777), but not when the key is destroyed and bought back (t512).
  - A double-click in one tick is answered one per tick (t1942-1943), engine pacing that isn't part of this miniquest.
- **Dig:** human_dig (830) and digspade (1470) on every dig. Every find was within 4 squares, diagonals included (several at exactly 4). Digging again on a found site: "Nothing interesting happens." (t772).
- **Destroy (t471-474):** confirmdestroy_init with "Are you sure you want to destroy this item?" / "Hopefully Erin has a copy!"; Yes removes the key with synth 2381.
- **Silver merchant, key lost (t492-510):**
  - "Silver! Silver! Best prices for buying and selling in all Kandarin!" (chatneu2), then the menu "Yes please." / "Ask about the outpost." / "No thank you.".
  - "Ask about the outpost." isn't said back: "Hello again." ... "What I came to ask was: I lost that key you gave me." / "Oh dear, luckily I found it, but it'll cost you 500gp as I know it's valuable." (chatneu2), then "Yes please." / "No thanks.".
  - "Yes please." takes the 500 coins and gives the key on "Thank you, enjoy!". The route is unchanged.

## Recorded differences and Ours

- **Feel's cuts are the Wiki's table of six readings** (read 2026-12-25; it replaced the older eight-band one). All 151 Feels agree across 1002311 (74), rsprox.com `ba7ba008e2e84947a5ee401cb30b2ea4` (revision 243, the whole miniquest, ticks 4245-6130, 29) and [rsprox.net 1702](https://rsprox.net/download/1702) (revision 226.1, normal world 367, 2024-11-01, 48). Only the 4/5 boundary has readings on both sides at adjacent distances. The Wiki supplies the other four cuts across gaps at 17..42, 59, 115..122 and 451..504. Only 1002311 records very hot, at 43 and 58.
- **Five sites stand away from the Wiki's pin.** `ba7ba008` felt "steaming" and dug the treasure up five or six squares from four pins (Rellekka at 2717,3612, tick 4247; Lumbridge Swamp at 3156,3176, 4733; South Ardougne at 2619,3245, 4769; south of Falador at 2967,3298, 5089), and "the same temperature" at 3293,3220 as at 3034,3437 (5715) rules out Mudskipper Point's. Each now stands on the tile nearest its pin that agrees with every reading and dig of all three recordings: 2716,3608; 3160,3176; 2621,3241; 2971,3302; 3019,3163. The exact tile is ours: 36 fit for Rellekka and 49 for south of Falador, 21 for South Ardougne, 14 for Lumbridge Swamp and 3 for Mudskipper Point.
- **1702 t1837-3379** agrees at all eleven treasure digs and all 48 Feels. The dig at 2714,3609 (t1918) narrows Rellekka from 49 tiles to 36 (x 2713..2718, y 3608..3613). Warm at 3220,3219 (t2215) rules out the Lumbridge Swamp pin 3161,3176 under the Wiki cuts, since that would be 59 squares away. At t3379-3383 the last dig opens 193 with key 6754 at zoom 400, without scroll 153 or a jingle.
- **Post-quest Erin, 1702 t1705-1728.** With the keyring banked, asking about the outpost gives heads 588, 588, 588 and 590 (t1713-1716). On the next visit "Yes please." opens 300/301 directly at t1725 without a player box (217). The same choice during Making History is unrecorded.
- Not captured, from the Wiki: the merchant's "You don't have enough money, sorry." and full-inventory answers; "No thanks."; and his talk once the key has dissolved.
- Not captured: the merchant's "No thank you." after Making History. The quest list row before Making History opens nothing (live's overview text for it isn't recorded).

## To record

- Feel and Dig on tiles four and five squares from each site, to fix its centre.
- The silver merchant after the key has dissolved, and "No thank you." on his first menu after Making History.
- The quest list row before Making History is complete (the overview's start text).

## Runs

### 2026-11-28 · agent · claude-opus-5-5

- **Start:** checkpoint. New account with Making History completed by `::quest` (its only use), and supplies given: spade, coins, runes, Magic level. Its key came from Making History.
- **Route:** all eleven sites in that account's random order, using Feel only: Rellekka, north of Falador, Port Sarim, the GE, Gnome Stronghold, south of Falador, south-east Varrock, Lumbridge Swamp, Clock Tower, Jorral's Outpost, Al Kharid. Travel by travel_to, teleport spells and a glory. Destroy and buy-back after the third site.
- **Result:** 1391 reached 2047 and 13717 went 1 -> 2 on the last dig. Each site's rewards matched the Wiki once. The key dissolved with its box, and digging again gave "Nothing interesting happens.". The journal was right at the start, at 2, 3 and 7 found (bit order) and at the end; screenshots checked. Every Feel fit the six bands. All of the merchant's branches matched: the first menu (stall, no thanks), the lost-key buy (enough coins, too few, full inventory, "No thanks."), key held, key banked, and after the dissolve. Relog part way and after completion kept everything.
- **Not checked:** synths and animations in game (unit-tested), the steel key ring, the box's continue path in game (the vision logout closed it; unit-tested), Examine.

