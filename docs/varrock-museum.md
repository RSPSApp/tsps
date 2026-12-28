# Varrock Museum: Historian Minas's reports

## Specimen cleaning

Take on the specimen rocks (the three piles beside the tables) gives an uncleaned find with the spam line "You sort
through the pile of finds and take a random rock. Now to clean it!", `human_pickupfloor` (827) and synth 2581 (`pick`),
then another every 4 ticks from the one click until the pack is full, where it stops without a word. For a player who
has just walked up the first find is a tick late (the arrive delay) and the second comes 3 ticks after it. A new click
takes one straight away and starts the 4 ticks again, so clicking is faster, at most one a tick (rsprox 243/923136
ticks 685-779, 243/921773 ticks 18736-18831, normal worlds, and 243/923498 ticks 173-214, a minigame world, all rev 243; the Wiki's Varrock Museum
changes, 14 March 2019). A click with a full pack shows the find in an item box: "You sort through the pile of
finds...they all look a bit like rocks to you. You don't have space so you don't take one." (rsprox 227/910368 tick 32344,
rev 227, a Leagues V world; no normal-world recording shows it). The pile at the Digsite itself (3356,3415) is the same loc and answers "Nothing interesting happens."
(rsprox 232/3230 tick 504, rev 232). Ours: the line before The Dig Site is complete.

Clean on a specimen table, or using a find on it, starts the same cancellable action, then one
ordinary cleaning roll every six ticks. The start and each roll that leaves a find to clean pick a
tool at random: the rock pick (`vm_player_use_rockpick` 6459, spotanim 1076, synth 3593, spam "You
clean the find with your rock pick.") or the brush (`vm_player_use_specimen_brush` 6217, spotanim
1054, synth 3594, "You clean the find with your brush."), as rsprox 923136 and 921773 (rev 243, normal worlds) show. The first result comes 5 ticks after the first swing, then one every 6; every result line is spam except the five unique finds, which are game messages.
Each roll consumes one carried find; the existing dust, unique and common reward tables stay in use.
Walking, another interaction, relocation, logout, death or losing a required tool stops the action
before another find is consumed. Both the starting reach and the player's original tile/instance
are checked, so a stale table callback cannot clean from elsewhere.

Using a clean necklace on any of the six archaeologists selects that item's existing transcript.
Its three narrative steps appear as necklace item dialogue boxes, with the normal one-box-at-a-time
continues and chat echoes. The hand-in consumes one necklace at the canonical taking step and
remembers the discovery; subsequent cleaning cannot award another necklace after it is known.
The lesson also unlocks enchanting ruby necklaces into Digsite pendants with Lvl-3 Enchant:
before it, a ruby necklace cast is refused with "You have not yet discovered the secret to
enchanting ruby necklaces." without spending runes or XP. The generated transcript is unchanged.
No live recording covers that enchant refusal or its precedence over level/rune checks; those
follow the Wiki only.

Sources: the reporter's [video](https://www.youtube.com/watch?v=Ex2EkL8Q4BE), Take at 12:23,
Clean at 12:28 and the necklace hand-in at 13:13–13:20; the accelerated cleaning segment's in-game
clock and inventory changes support the six-tick cadence. The sequence names/ids come from the
revision-242 cache. The [Uncleaned find](https://oldschool.runescape.wiki/w/Uncleaned_find) page
confirms the cleaning kit, existing reward probabilities and necklace consumption/no further drops.
The [Barnabus Hurma transcript](https://oldschool.runescape.wiki/w/Transcript:Barnabus_Hurma)
supplies the item-box words. The [Clean necklace](https://oldschool.runescape.wiki/w/Clean_necklace)
and [Digsite pendant](https://oldschool.runescape.wiki/w/Digsite_pendant) pages supply the
enchantment lesson and its refusal message. `server/tests/qh728-museum.test.cjs` covers the
registered actions, canonical dialogue, input costs, repeated use and interrupted cleaning, and
`server/tests/museum-specimen-rocks.test.cjs` the specimen rocks. Existing
museum display, Kudos and storage-crate behavior remains covered by its neighboring suites. The
content inventory has no separate Museum entry; no content-task completion status changes with
this repair.

## Cleaning-area entrance

`server/plugins/areas/MuseumEntrance.plugin.js` guards the cleaning-area gate at
(3261,3446). A members-world player who has completed The Dig Site receives the
canonical Museum guard Welcome and Yes/No choice on their first admission after
login. Yes opens the gate and walks them through; subsequent entries in that login
are direct. Leaving is free. The guard remains loaded on free worlds to refuse entry
even when the members-only Museum activity is filtered out.

The words and first-login distinction come from the [Museum guard
transcript](https://oldschool.runescape.wiki/w/Transcript:Museum_guard), already imported
without generated-data changes. RSProx recordings [1702](https://rsprox.net/download/1702)
(revision 226, normal world, ticks 4066–4069) and [1704](https://rsprox.net/download/1704)
(revision 227, Leagues, ticks 450–453) show the shared world swap: closed gate
24536 at (3261,3446), shape 0/face 1, becomes actionless barrier 24564 there and
the same gate at (3261,3447), shape 0/face 0, then restores three ticks later.
The active revision-242 cache gamevals are `vm_barrier_guard_gate` and `vm_invisbarrier`.

Those recordings observe someone else's gate opening from a distance: they establish
the scenery and restore time, not the opener's dialogue, crossing, or audio. Crossing
uses the existing checked-player-only pass-through gate movement and default gate
sound; its exact retail movement/audio timing remains unverified.
`server/tests/museum-entrance-native.test.cjs` exercises real map clipping, native
object/dialogue packets and World turns for entry, No, repeat entry, logout reset,
incomplete/free-world refusals, free exit, stale choices and a blocked bystander.

### South doors

The two doors on the street side (24565 at 3265,3441 and 24567 at 3264,3441, both north-edge walls)
lead into the same area. `MuseumEntrance` checks who may enter, with no welcome prompt, and
`Doors.plugin.js` opens them as pass-through doors. rsprox local recordings (main world):

- Only the clicked leaf opens. Its doorway gets `inviswall` (38848), and the tile north gets the
  *other* leaf's open loc: 24568 (rotation 2) for 24565, 24566 (rotation 0) for 24567. Sound
  `door_open` (62). The player steps through on that tick and the door is back two ticks later:
  1003041 ticks 670-672, 1003208 ticks 2777-2779, 1002900 ticks 18708-18713 (in by one leaf, out by
  the other) and 18731-18733 (rev 243).
- Without The Dig Site the guard (1910) says "Sorry, you can't come in here unless you've completed
  the Dig Site quest." and the door stays shut: 1002760 ticks 4820-4823 (rev 242).

Ours: a free world refuses with the guard's free-to-play line, as at the gate, and leaving is free.
Live lets a player use the door from the tile beside it (3266,3441), then steps them onto its column
before they cross; ours walks them to the door's own tile first, like every wall door here.
Not implemented: the workman whose wheelbarrow holds both leaves open (`vm_invisdoor` 24563 in the
doorways; 1003041 ticks 801-819), and the guard's "Hold up there" line that goes with him.
`server/tests/museum-dig-side-doors.test.cjs` covers the doors.

## Information booth

"Look at" on the booth (24452) opens the menu of the Information clerk beside it, at once and without her greeting: "What would you
like to do?" and her five options (rsprox 235/960 ticks 1599-1601; 227/1757 tick 10064, a Leagues world). Neither picks one there,
and I found no other on rsprox.net or rsprox.com (searched for the booth, the map, its words and the menu's). The Wiki (Information
booth, oldid=15364225) has the booth tell about the museum and give its map, so what follows is what the clerk answers.

## Historian Minas

Historian Minas pays Kudos for completed quests. Choose "I have some information which might be
of use in your displays." and he hears every unreported quest in one conversation: 5 Kudos each,
10 for Curse of the Empty Lord, and an antique lamp for five of them.

- Code: `server/plugins/world/Museum.plugin.js` (the dig site and display cases are there too;
  the basement quiz is [natural-history-quiz.md](natural-history-quiz.md)).
- Words: Minas's transcript in `npc-dialogues.json`, from osrsreboxed-db. Its report lines follow
  the captures through that repo's `capture-sources.json` (RSPSApp/osrsreboxed-db#72).
- Test: `server/tests/qh728-museum.test.cjs`.

## From rsprox captures

rsprox.net recordings 3278 (rev 234, Grid Master) and 1757 (rev 227, Leagues V) report most
quests in one conversation each; 1843 (rev 227, Leagues V) has Curse of the Empty Lord. Dialogue
and Kudos agree across the three and with the Wiki's Kudos page.

- **Narration boxes:** Temple of Ikov's "You describe the staff in detail…", Curse of the Empty
  Lord's "You recount the tale…", Hazeel Cult's "The historian pulls out his writing implements…"
  and What Lies Below's two are message boxes (`messagebox`, 229).
- **When a report pays:** the display varbit, then `vm_kudos`, the spam message "You have earned
  Kudos with the Museum!" and sound 3653, on one tick:
  - with a lamp, once the player continues past Minas's "You're welcome!"; the game message and
    the message box "You receive an old lamp." follow, then the next report;
  - otherwise just before Minas's closing display line shows (after Hazeel Cult's and Ikov's
    boxes, straight after Demon Slayer's player line).
- **Every Kudos rise** (reports, dig site display cases, the quiz, salvaging finds in 960) has the
  same spam message and sound 3653.
- **Display varbits** (varp 1011):

  | Report | Varbit |
  | --- | --- |
  | Demon Slayer | `vm_silverlight` 3653 = 1 |
  | Shield of Arrav | `vm_soa` 3656 = 1, `vm_soa_vis` 9679 = 1 |
  | Rune Mysteries | `vm_runes` 3661 = 1 |
  | Merlin's Crystal | `vm_excalibur` 3655 = 1 |
  | The Grand Tree | `vm_glider` 3658 = 1 |
  | Priest in Peril | `vm_salveknights` 3651 = 1 |
  | In Aid of the Myreque | `vm_salveknights` 3651 = 2 |
  | A Tail of Two Cats | `vm_robert` 3657 = 1 |
  | Making History | `vm_lathas` 3654 = 1 |
  | Temple of Ikov | `vm_staff_of_armadyl` 3650 = 1 |
  | Curse of the Empty Lord | `vm_staff_of_armadyl` 3650 = 2 |
  | Hazeel Cult | `vm_ardy` 3659 = 1 |
  | Defender of Varrock | `vm_dov` 9678 = 1 |

  Not captured: Observatory Quest and What Lies Below. The cache names `vm_observatory` (3652) and
  `vm_surok` (3660), whose display cases (locs 24642, 24662) show the display at 1.
- **Report order:** live plays them as Ikov, Shield of Arrav, Merlin's Crystal, Demon Slayer, The
  Grand Tree, A Tail of Two Cats, Making History, Priest in Peril, In Aid of the Myreque, Hazeel
  Cult, What Lies Below, Rune Mysteries, Defender of Varrock. The transcript keeps the Wiki's order
  (Observatory Quest's place is not captured).

- **Curse of the Empty Lord** (1843): after "You're welcome!" live sent `vm_staff_of_armadyl`
  1 -> 2 and +10 Kudos only: no lamp, no lamp line and no box, and the player was not carrying
  one. The Wiki's Kudos page gives this report a 10,000 XP lamp; we hand it out (silently, as
  the transcript has no lamp line). Whether live skips it once claimed is not captured.

## Ours

- A shared varbit shows the highest value any reported quest gives it, whatever the order.
- A full bag on a lamp report says "You need at least 1 free inventory space to receive the
  lamp." and ends the conversation there; the report stays open for the next talk.
- A player still holding a report's lamp gets no second one and no lamp line.

# Dig Site display cases

The five finds (old and ancient symbol, old and ancient coin, pottery) go in cases 36, 37, 45,
44 and 22. Each is accepted only by its own case.

## From rsprox captures (1723, 1757, 1843; revision 227)

- Every placement recorded follows the player showing that find to an archaeologist, who names
  its case.
- Used on its case before that (1843 tick 7894), the find stays in the backpack and the player
  says "Perhaps I should talk to the archaeologists before updating their displays." (animation
  555). After showing it (ticks 7906-7912) the same click places it (tick 7926).

## From rsprox captures (1723, 1757, 1843, local 100664, 101177)

- A find used on a case that isn't its own stays in the backpack and the player says "I don't
  think that should go in there." (animation 575). Recorded for symbols, pottery and arrowheads
  (local 100664, 101177).
- A placement plays animation 832 and sounds 2739 and 3653, and shows an item box: "You carefully
  place the symbol|coin|pottery in the display and update the information."

## Ours

- The check is per find. Only one before-showing refusal is recorded, for the old coin.
- Jewellery and the old chipped vase get the wrong-case line too; no capture uses them on a case.
- A find used on an archaeologist is assessed itself, whatever else is carried. Talk-to's "I found
  something interesting." keeps the transcript's order.

# Timeline painting: King Lathas (display 46)

The painting (loc 24620, "Painting", option Study) on the second floor, by the north wall at
3256,3455, opens the timeline display (vm_timeline, 534) like the display cases do.

## From rsprox captures (local 1002305 ticks 932-939; revision 242)

- Study, on arrival: busy (12393) 1, sequence 6383, the Kudos HUD closed, the text and display
  number "46", `vm_timeline_map_text` hidden, then the painting's 16 model components
  (`vm_timeline_king_lathas_painting_model_1`-`_16`, 534:66-81) get models 25520 and
  25532-25546. No spinner script (the cases run `set_spinner`), then script 2524 `[0, 100]`
  and the modal. Closing it is the display cases' reset.

## From the Wiki (Transcript:Painting (Varrock Museum))

- "5th Age - yr 98" and "A portrait of King Lathas of Ardougne.", and after telling Historian
  Minas about Making History the longer text on the king's line and the marketplace.

## Ours

- Local 1002305 studied the painting (tick 932) before reporting Making History (`vm_lathas`
  0 to 1 at tick 1728), so only the short text is recorded; the post-report text is the Wiki
  transcript's.
- Museum's Study hides `vm_timeline_map_text` on every timeline display it opens (live does for
  the cases and the painting). The Golem's case 30 is that quest's own Study. Display 34 (world
  map) differs live: 5 models, no spinner, and the caption shown again (1002305 tick 803); not
  done yet.

# Curator Haig Halen: Sailing salvaging relics

Code: `server/plugins/world/museum/SalvagingRelics.Museum.js`; test:
`server/tests/salvaging-relics.test.cjs`.

## From rsprox captures (revision 235: 908, 958, 960, 968, 3848, 3911, 4292)

- **Inspect** (op3) on the compass, mirror, coin and doll opens objectbox (193) with the relic
  at zoom 400, the examine sentence then "You get the feeling that an item this old belongs in a
  museum." with live's line breaks (the chatbox layout reproduces all four), and the same text as
  a `mesbox` chat line.
- **Hand-in** (the relic used on `curator`, 960 and 3848): the player's "I found a strange relic
  while salvaging...", an objectbox with the relic "You show the <relic> to Curator Haig Halen.",
  Haig's offer, then `chatbox_multi_init` "Trade the <relic> in for a lamp?" "Yes.|No." The
  mirror's prompt names the mirror (the Wiki transcript says "broken compass" there).
- On "Yes.", one tick: `salvaging_rare_<relic>_claimed` 0 -> 1 (a bit of
  `salvaging_rare_all_claimed`, varp 5208 bits 0-7), `vm_kudos` +1, the Kudos spam line, the
  objectbox (the relic) "You hand Curator Haig Halen the <relic> and he gives you the promised
  lamp in return.", the relic out and the lamp into the first free slot, sound 3653. Then the
  inscription line and "Anyway, thank you for bringing it to us...".
- Lamps: mirror and doll the large lamp, coin and compass the medium one.

## From the Wiki (Transcript:Curator Haig Halen, Antique lamp (salvaging))

- The inscriptions of the locket, mouldy block, dull knife and sextant, the repeat offer (5,000
  coins, "The museum thanks you for your generosity.") and "No." ("Actually, I think I'll keep
  it." / "Oh... very well.").
- Lamps: small (5,000 xp, level 30) for the locket, block and knife; medium (10,000 xp, level 40)
  for the compass, coin and sextant; large (15,000 xp, level 50) for the mirror and doll. A lamp
  only for the first of each relic; 1 Kudos each.
- Talk-to offers "I found a strange relic while salvaging..." only while a relic is carried.

## Ours

- With several relics carried, Talk-to shows the first in item order.
- The repeat hand-in's box shows the relic, as the first-time one does (not captured).
- A relic gone from the inventory by the time "Yes." is picked ends the conversation unpaid.
- Not played: the lines after all eight are handed in (their trigger is not documented).
- Talk-to: the option is hooked (shown only with a relic, then the same hand-in), but the parsed
  standard dialogue puts Fossil Island's sub-options in Haig's first menu, so his real menu,
  where the option sits, is reached only through "Talk about Fossil Island." after Bone Voyage.

# Storage crate: common finds for a reward

`server/plugins/world/museum/StorageCrate.Museum.js`, table in
`server/plugins/world/data/museum-storage-crate.json`.

## From rsprox captures (local 1000153, revision 227, Leagues V)

Arrowheads used on the crate (`vm_crate`, 24534):

- On arrival: chatmenu 219 via script 58, titled "Finds placed in this crate cannot be
  retrieved.", options "Place all your finds in the crate.", "Place that item in the crate:
  Arrowheads", "Place all your finds, and don't ask this again.", "Keep your items.".
- Choosing "Place all your finds in the crate." with only the arrowheads carried (tick 1317): spam line "You place the find into the crate with all
  the others and pick up your reward from the crate.", `human_pickupfloor` (827), the reward
  (coal) in the find's own inventory slot, synth sound 2739 with delay 15, then Tinse Torpe
  (`vm_archaeologist6_npc_dummy`, 1908, `chathap1`): "Thanks for helping us out; we really do
  appreciate it."
- "Don't ask this again" is the cache's varbit `vm_crate_warningdisabled` (11466). With it set the
  finds go in without the menu.

## From the Wiki (Storage crate, Specimen cleaning, Antique lamp (Varrock Museum))

- Pottery, jewellery, arrowheads and old chipped vases go in; each gives one item from a
  195-weight table (coins 19-69, bowl, pot, iron bolts 1-10, iron dagger, bronze limbs, wooden
  stock, ores, iron knife, iron darts 1-50, iron arrowtips 1-49, uncut jade/opal, big bones, and
  the antique lamp at 2/195).
- That lamp (11189) is 500 XP in a skill of at least level 10.
- The crate's left-click "Add finds" option came with the 14 March 2019 update.

## Ours

- "Add finds" opens the same menu without the single-item line (only use-on-crate was recorded).
- "Place that item in the crate" is not recorded: it places just the used find, with the same
  feedback.
- With no finds carried, "Add finds" says "You don't have any finds to put in the crate.".
- Several finds at once give one spam line and one thanks; only one find was recorded.
- The thanks always comes from Tinse Torpe, the recorded speaker.
- A stackable reward goes onto a stack already carried; otherwise it takes the find's slot.

# Fossil displays

The 36 displays on the museum's lowest floor (around 1606-1654, 4950-4984), filled with cleaned
Fossil Island fossils. `server/plugins/world/museum/FossilDisplays.Museum.js`, data in
`server/plugins/world/data/fossil-displays.json`.

## From rsprox captures (local 1000338, local 1000342, 1843; revision 227)

- Each display is a multiloc on its own varbit `fossil_vm_display_<n>_state` (5876-5911), states
  0-5. Its unfinished states are named Small/Medium/Large/Plant Fossil Display (or Large Fossil
  Support) with the one option "Add to"; state 5 is the finished creature with no options.
  Displays 27-30 are clicked on their `b` half; 25 has two halves on one varbit.
- Add to with the next piece carried: `human_pickuptable` (832) and synth sound 2739 on the
  click tick, then on the next tick the fossil leaves the pack and the state rises by one
  (local 1000338 ticks 6623-6632, display 6). Each click adds one piece.
- The pieces go in a fixed order: state 0 limbs (plant: roots), 1 spine, 2 ribs, 3 pelvis,
  4 skull, which is the cache's `fossil_<size>_1`-`_5` order. Without the next piece the
  game message is "You're missing part of the display:  Small fossilised ribs." (two spaces
  after the colon, on every recording) and nothing changes (local 1000338 tick 4940,
  display 10 at state 2; 1843 tick 7310, display 3 at state 1).
- The fifth piece: `vm_kudos` +2, spam "You have earned Kudos with the Museum!", the lamp in the
  pack, sound 3653, and an objectbox with the lamp and "Congratulations, you have completed this
  display!" (local 1000338 tick 4916, display 34; tick 6632, display 6). A small display gives
  `fossil_display_reward_lamp_small`, a plant display (34) the large lamp.
- The Kudos HUD stays up in the hall and is re-opened at each completion.
- Rub on a display lamp: xpreward titled "Choose the stat you wish to be advanced!", then
  "Your wish has been granted! You have been awarded 5,000 Runecraft experience!" (local
  1000338 tick 4971).

## From the Wiki (Kudos, Antique lamp (fossil display))

- 14 small, 12 medium, 5 large and 5 plant displays, 2 Kudos each.
- Lamps: small 2,000 XP (level 20), medium 3,500 XP (level 30), large/plant 5,000 XP (level 35),
  any skill.

## Ours

- The plant order past the roots follows the same `fossil_plant_1`-`_5` numbering; only the
  roots were recorded as missing.
- Using a fossil on a display does nothing special; no recording uses one.
- The busy varbit (12393) set around the completion box is not sent.

# Museum wall maps

The three wall maps (`vm_museum_wallmounted_map_01`-`_03`, "Map") open the museum map,
`vm_museum_map` (527), on Look-at. Code: `server/plugins/world/museum/Map.Museum.js`.

## From rsprox captures (1757, 1723, local 1000153, local 1000808; revision 227-228)

- **Open** (the tick the player arrives, 1757 tick 10075): busy (12393) 1, sequence
  `vm_display_case_ponder` (6383), the floor layers basement hidden, Dig Site shown, first and
  second floor hidden (the Dig Site floor even when read upstairs, 1000153 tick 1995), then
  `Empty<br>display` on each exhibit not yet filled, `toplevel_mainmodal_open` (2524)
  `[12632226, 150]` and the modal.
- **Empty exhibits:** in all four recordings an exhibit is marked empty exactly when its display
  varbit is 0: the Saranthium and Senntisten coins, both Saradomin symbols, the Zaros tablet,
  the ancient talisman (`vm_digsite_*`), the staff of Armadyl, the seven knights' helms
  (`vm_salveknights`), the observatory, Robert the Strong, Surok's tomb and Excalibur. The
  terracotta statue is empty while The Golem's statuette is out of its case
  (`golem_retrieved_statuette` 1, 1000808). Pottery, the Shield of Arrav, Silverlight, the
  runes, the glider, the Ardougne map and the king's painting were never marked, even at 0.
- **Stairs:** a stairs button shows its floor on the next tick (1757 tick 10085 -> 10086,
  1000153 tick 2005), hiding Dig Site, first floor, second floor, basement in that order.
- **Close** (1757 tick 10082): busy 0, sequence -1, the modal closed, and the Kudos HUD
  (`vm_kudos`) opened again. The Close button closes it the tick after the click (1723 tick
  14968).

## Ours

- The basement stairs (to the Natural History floor) were never clicked; they follow the same
  pattern. Its exhibits (the Natural History displays) were never marked empty, so none are.
- The Museum map item's Look-at and the wall map's Take were not recorded and aren't handled.
