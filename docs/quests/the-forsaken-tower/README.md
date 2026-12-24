---
quest: The Forsaken Tower
key: the_forsaken_tower
status: passed-with-issues
tested: 2026-11-29
tester: agent
model: claude-opus-5-5
commit: 2adc64f9b
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# The Forsaken Tower

Rebuilt from two whole live runs (the user's rsprox captures, rsprox.net index ids local 1002135 and
local 1002193, revision 242, `lovaquest` 0 -> 11 in both, the same route). The plugin is
`server/plugins/quests/quests/ForsakenTower.Quest.js` with its units in
`server/plugins/quests/forsakentower/`; the words are the transcript pages, Undor's briefing corrected
from the same captures in osrsreboxed-db's `capture-sources.json`. Ticks below are 1002135's, where no
other recording is named.

Both runs are public on rsprox.com, as [1782b288b9004348bfb07c657de11ee6](https://rsprox.com/recordings/1782b288b9004348bfb07c657de11ee6/)
(1002135) and [f99671c50f71449c8822fde429a62191](https://rsprox.com/recordings/f99671c50f71449c8822fde429a62191/)
(1002193). Two later runs of the whole quest, revision 243 on normal worlds, are compared with them:
[7880cf747f0049b1a5e6c89c08dac5d5](https://rsprox.com/recordings/7880cf747f0049b1a5e6c89c08dac5d5/)
(13 December 2026) and [cbed7c4d713e4d48982bcdebf46c57e0](https://rsprox.com/recordings/cbed7c4d713e4d48982bcdebf46c57e0/)
(11 December 2026).

## What live sends

- **State.** Varp 2066 holds `lovaquest` (7796, bits 0-3) and the machines: `lovaquest_electricity`
  (7797), `_furnace` (7798), `_refinery` (7799), `_altar` (7800), `_reward` (7801), the grid's
  `_shuffle` (7803) and the found/setup flags 7804-7810. Varps 2067-2069 hold the 36 grid tiles
  (7811-7846, two bits each) and the three pylons (7847-7849, five bits each). The stage goes 1 at
  Lady Lovakengj's "Ah yes, the urgent matter..." (26742, with the start message, `lovaquest_pylon_1`
  15, `_pylon_setup` and `_fluid_setup`), 2 at Unkar's "Could you go to him..." (26788), 3 at Undor's
  "The Forsaken Tower, as it's now known..." (27273), 4 as the tower's door opens (27386), then one
  more per machine: the grid 5 (27610), the furnace 6 (27898), the refinery 7 (28020), the pylons 8
  (29393), the hammer taken 9 (29449), given 10 (29503), complete 11 (29906).
- **The start.** Live asks its own prompt, "Start The Forsaken Tower quest?" Yes./No. (26707), in place
  of the transcript's two options; Yes plays "I'm looking for a quest." on. The heads are the spawned
  multinpcs: Lady Lovakengj 11145, Unkar 11146, Jorra 11147, Undor 8626, whatever variant shows. The quest's
  recorded lines carry live's animations: `chathead-animations.json` has the NPCs' and the player's from the first
  two runs, `the-forsaken-tower-chatheads.json` the rest (all four runs, Ignisia's first talk and the
  hammer handed over in talk included; Undor's topics from rsprox.net 3265 ticks 864-1830 and Ignisia's from 727
  ticks 2856-4087, revision 233). After the quest Lady Lovakengj's head is still 11145
  ([9405d683](https://rsprox.com/recordings/9405d6837b8244138374f753124a1f84/?from=9082&to=9087#t9084)) and Undor's
  8626 (3265); Unkar's and Jorra's there, and a recorded line repeated in a talk no public recording shows, are inferred.
- **Ignisia.** The first talk is her first-time transcript ("Welcome, brother.", 26825); having had it
  is what Undor waits for before his briefing. Its menu is "Tell me about the Wintertodt.|Tell me about the
  Pyromancers.|Tell me about yourself.|That's all thanks." (26955; the other three runs' ticks 434, 377 and 469):
  she has just told them how to help, so the Wiki's "What can I do to help?" is not on it. "That's all thanks."
  has the Wiki's answer to "I'm fine thanks.", "May the sacred flame guide you, brother." (26958-26962). No run
  asks a topic first; ours keeps the menu's form after one. Her later talk, "Welcome back, brother. How may I be of
  assistance?", goes on to the Wiki's whole menu, without the topic just heard (rsprox.net 727 ticks 2856-4087).
- **The door.** The entrance (33491) is the pass-through gate of #6912; the music unlock "The Forsaken
  Tower" follows on the next tick.
- **The display case** (34588, by the stage): Inspect to 7 sets `_foundhammer` and shows the sealed case
  beside the hammer (27393). Continue opens the panel beneath the case, interface 623
  (`lovaquest_locks`; 7880cf74 tick 682, cbed7c4d tick 828): Dinh's words and a lock per machine, which the panel's own script
  2736 turns by `lovaquest_electricity`, `_furnace`, `_refinery` and `_altar`. Search at 8 takes the hammer (sound pick, 29449).
- **The basement.** The ladders land at (1382, 10228, 0) and (1382, 3824, 0) with climb animations
  827/828. The crate (33498) gives the crank in the item box (27421). The generator's Inspect sets
  electricity 1 and shows the "crank is missing" message box; with the crank, the "You have a crank that
  can start the generator." menu follows, and "Start the generator." uses the crank up (electricity 2,
  27443). The grid's Inspect sets 3 (27457), "Align the power grid?" Yes shuffles the tiles (all on one
  tick, 27466) and opens interface 624. Each tile is a client-drawn model (enum 2177: T-junctions 36225
  and 36246, the corner 36250, the straight 36235); a click is Rotate-right (op 1, +1) or Rotate-left
  (op 2, -1) and the server sends the tile's varbit. Aligned (every tile at its solution rotation, a
  straight at either of its two; both runs end on the same grid, and Quest Helper's PowerPuzzle has the
  same table), electricity 4, the stage, the interface closes, found_gem and the message box (27610).
- **The furnace room.** The cupboard (33514) is a menu titled "There are some coolant jugs in the
  cupboard." (27681); "Take both." shows the two-item box. Check on an empty jug is the item box "This
  5-gallon jug is empty."; on a jug with coolant, the menu "This 8-gallon jug contains 8 gallons of
  coolant." Empty the jug./Do nothing. (27781). The dispenser's (34593) Fill-jug asks "Would you like to
  fill a jug with coolant?" 5-gallon jug./8-gallon jug./No. and fills the pick (7880cf74 ticks 713-718, cbed7c4d
  ticks 861-867); a jug
  used on it asks "Would you like to fill your 5-gallon jug with coolant?" and fills it (human_pickuptable 832, tap_fill). A jug used on the other
  asks "Add N gallons of coolant to your 8-gallon jug?" and the box beside the jug poured into says what
  moved, "It now contains" only when it held some, and what is left (27740-27852). The coolant container
  (34594) goes to 2 when a jug is first used on it, asks "Would you like to add your 5-gallon jug to the
  container?", and with exactly 4 gallons it is 3 and both jugs go (27873). The tinderbox on the furnace
  (34591) asks "Light the furnace?"; "You attempt to light the furnace..." with no continue and
  human_createfire 733, then four ticks on the furnace is 4, fire_lit, "You light the furnace." (27894-27898).
- **The first floor.** The east stairs land at (1387, 3826, 1) and (1386, 3823, 0), the west ones (33550,
  33552) at (1377, 3826, 1) and (1378, 3823, 0) (7880cf74 ticks 1090 and 1698,
  cbed7c4d ticks 1218 and 1859), two rows of
  `server/plugins/world/data/loc-teleports.json`. The notes cupboard (33522)
  gives the old notes (27933). Read opens note interface 291: lines 5-8 are a riddle over the table's
  five fluids, which live deals out per player at the start: "<1> is directly left of <2>.", "<2> is next
  to <3>.", "<5> is directly right of <4>.", "<1> is opposite <5>." with the five names (Cleansing fluid,
  Sulphuric acid, Toadflax blend, Hydrogen peroxide, Sodium hydroxide) at their positions (27940; 1002193
  tick 1214 has another order). The table (34596) opens menu_new "Which would you like to take?" with
  "Fluid 1 (Far Left)" .. "Fluid 5 (Far Right)" and "(Cancel)" (27953). The refinery (34595): a fluid used
  on it at 0 shows "It's an old chemical refinery..." (1), "Activate the refinery?" Yes fails with the
  "must be cleansed" warning (2), "Cleanse the refinery?" Yes pours the fluid and takes the notes too (3),
  and "Activate the refinery?" Yes runs it (4, the stage, found_gem; 27973-28020).
- **The top floor.** The ladder lands at (1382, 3826, 2) and back at (1382, 3828, 1). Rebalance on a
  pylon takes its top disk into the inventory (pick2) or puts the carried one on top (put_down), each in
  the item box beside the disk; the first take marks the altar 1. With the fourth disk on the middle
  pylon the three pylons go to 16, the altar to 2 and the stage to 8 (29393).
- **The hand-in.** The hammer used on Undor: the item box "You give Dinh's Hammer to Undor." and the stage
  10 (29503), then his thanks. In talk, "Let's talk about my quest.", "Give Dinh's Hammer to Undor?" Yes. does the same
  (7880cf74 ticks 1724-1762, cbed7c4d ticks 1884-1926).
- **The end.** On the continue after "Well here you go, have this then." (29906): the stage 11, the memoir
  page (21768), 6,000 coins, 500 Smithing and 500 Mining XP, `lovaquest_reward` 1, jingle 154 and the
  scroll ("1 Quest Point", "Free use of the Lovakengj", "Minecarts", "6,000 Coins", "500 Mining XP", "500
  Smithing XP", "A Memoir Page", the hammer at zoom 400 and 78,128). Once it closes, "Oh. The human is still here."
  (29913), and Continue opens the menu of her talk after the quest, "Tell me about yourself.|Tell me about
  Lovakengj.|Tell me about your plans.|Goodbye." (7880cf74 ticks 1963-1966, cbed7c4d ticks
  2204-2208).

## Not from the capture

The Wiki or Quest Helper gives these; nothing records them:

- The stage counts the machines done rather than following one order: both runs went grid, furnace,
  refinery, pylons; Quest Helper's route takes the furnace first.
- Ignisia's first talk as the gate of Undor's briefing (the Wiki's transcript; 7880cf74 ticks 283-468 and cbed7c4d
  ticks 365-569 talk to him before and after it); ours saves the talk as `forsaken-tower:talked-to-ignisia`.
- A lost hammer or crank is in the display case or the crate again (the Wiki's item pages); the notes
  are gone once the refinery is cleansed.
- A memoir page lost before it is put in the memoirs comes back with Lady Lovakengj's "Apparently you need a
  reward or something? Here you go." (Transcript:Lady Vulcana Lovakengj, Jewellery of Jubilation).
- The tinderbox cupboard (33515) gives a tinderbox (the Wiki); the message is ours.
- Reset on a pylon puts the disks back on the west pylon (the Wiki, Energy Pylon).
- The journal lines are ours; no capture opens the journal.
- The Ancient letter: the crate (the Wiki's walkthrough and item page) and its text
  (Transcript:Ancient letter), broken into lines as the Wiki's picture of the read letter shows them,
  on the handwritten scroll that picture matches. The search lines are ours, and so is the plain
  cupboards' "find nothing".

- A wrong fluid hurts (up to 40) and poisons; lighting the furnace before the coolant takes 40% of total
  hitpoints (the Wiki's walkthrough; its quick guide says 25+ for the fluid and its Assembly tip up to
  34 for the furnace). The poison's strength is ours (6): the Wiki doesn't give it.
- A save completed before this rework, or a completion not played through, shows every machine done
  on login (the lit furnace keeps Smelt, the pylons 16).

Ours, where neither a recording nor the Wiki has the text: a pour into a full jug, the container
refusing a wrong amount, the furnace refusing to light without coolant, the refinery refusing a wrong
fluid, a jug already carried,
a disk placed on a smaller one, an empty pylon, Reset, the grid before the generator runs, the
container's and furnace's Inspect (the Wiki's examine text), and Fill-jug/Fill without a jug.

## Recorded differences

- Undor's greetings and hammer question take the comma before [laddie/lassie], as 243/922981 and 923305
  play them (osrsreboxed-db#222). His talking-again variants are not captured; they take the comma because
  the Wiki repeats the captured line there.
- "Hello there, [laddie/lass]." (the Undor page) and "Until next time, [laddie/lass]." (shared by both pages) take
  the comma that 233/03265 plays (t864 head 588, t1830 head 567; osrsreboxed-db#226).

## Findings

- **fixed** Search on the south-west crate 33565 answered nothing; it now gives the optional Ancient
  letter (22775), whose Read shows the Wiki transcript on the handwritten scroll (222). The plain
  cupboards 33513 now say they hold nothing.

- **fixed** The Kourend & Kebos diary's "smelt an adamantite bar in the Forsaken Tower" checked loc
  56366 (`cof_furnace`); the tower's furnace is 34591.
- **fixed** The jug cupboard emptied after one jug was taken, and the steam generator's options did
  nothing with the crank. #6979

## Runs

### 2026-11-29 · agent · claude-opus-5-5

- **Start:** fresh account; Client of Kourend completed as a declared fixture (the stage stayed 0);
  Games necklace and Battlefront teleports declared; `::tele` to Lovakengj before the baseline only.
- **Route:** the Assembly, the Wintertodt camp (walked: the necklace refuses the camp on a fresh
  account until it is visited, not quest code), the tower by Battlefront teleport. Machines in Quest
  Helper's order (furnace, grid, refinery, pylons; live went grid first), the stage +1 for each. A
  wrong fluid tried first. Undor's "No." to the hand-in, then the hammer used on him. Every ladder,
  stair and the door landed on the recorded tile.
- **Result:** stage 0 -> 11 with every live variable sequence; 1 QP, 500 Mining, 500 Smithing, 6,000
  coins and the memoir page once; repeat talks give no second reward; puzzle state kept over relogs
  (jugs, grid, pylons with a disk carried); the offline save had stage 11 and the rewards.
- **Not checked:** the Quest Helper overlay (not enabled on the world), sounds and animations by ear,
  Undor at stage 11, the hand-in through talk's "Yes." (the tests cover it).
